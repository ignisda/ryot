import { expect } from "bun:test";

import { DatabaseSession } from "@ryot-io/kernel-backend/platform/db/session";
import * as tables from "@ryot-io/kernel-backend/schema/tables/combined";
import { ExecutedStatements } from "@ryot-io/kernel-backend/testing/query-plan.test-support";
import { withLayer } from "@ryot-io/testing/effect-test";
import { Effect } from "effect";

import {
	databaseRyotql,
	explainingMediaDatabaseLayer,
	insertEntities,
	insertEpisodicTitle,
	linkToLibrary,
	mediaDatabaseLayer,
	mediaPluginId,
	mediaReference,
	utcDay,
} from "../../tests/media-database";
import type {
	MediaMonitoringPage,
	MediaMonitoringTargetsActivityOutput,
} from "../contracts/workflows";
import { loadDueTargets, startSweep } from "./media-monitoring-ryotql";

const startedAt = utcDay(0);
const hoursBefore = (hours: number) => new Date(startedAt.getTime() - hours * 3_600_000);

const insertShow = (id: string, productionStatus: null | string, episodeDays: number) =>
	insertEpisodicTitle(
		id,
		"show",
		[{ id: `${id}-e1`, days: episodeDays }],
		productionStatus === null ? {} : { productionStatus },
	);

withLayer(mediaDatabaseLayer("media_monitoring_sweep")).effect(
	"pages due titles by their last check: finished shows weekly unless an episode is recent, the rest daily",
	() =>
		Effect.gen(function* () {
			const session = yield* DatabaseSession;
			yield* session.run((db) =>
				db
					.insert(tables.sandboxProvider)
					.values({
						id: "provider",
						slug: "provider",
						pluginId: mediaPluginId,
						rootEntitySchemaSlug: "show",
						information: { source: "fixture" },
						name: { namespace: "media", key: "test.provider" },
					}),
			);
			yield* insertShow("ended-old", "Ended", -400);
			yield* insertShow("ended-week-ago", "Ended", -400);
			yield* insertShow("cancelled-old", "CANCELLED", -400);
			yield* insertShow("ended-recent", "Ended", -3);
			yield* insertShow("ended-upcoming", "Canceled", 20);
			yield* insertShow("running-old", "Returning Series", -400);
			yield* insertShow("unknown-old", null, -400);
			yield* insertShow("running-upcoming", "Returning Series", 5);
			yield* insertEntities([
				{ slug: "movie", id: "movie-today" },
				{ slug: "movie", id: "movie-unmonitored" },
				{ slug: "movie", id: "movie-never-checked" },
				{ slug: "movie", id: "movie-released", properties: { productionStatus: "Ended" } },
			]);
			const checkedHoursAgo = {
				"ended-old": 155,
				"movie-today": 11,
				"unknown-old": 14,
				"running-old": 15,
				"ended-recent": 13,
				"cancelled-old": 24,
				"movie-released": 16,
				"ended-upcoming": 17,
				"ended-week-ago": 157,
				"movie-unmonitored": 500,
				"movie-never-checked": null,
			};
			const ids = Object.keys(checkedHoursAgo);
			yield* linkToLibrary(
				"owner",
				"media-monitoring",
				ids.filter((id) => id !== "movie-unmonitored"),
			);
			for (const [id, hours] of Object.entries(checkedHoursAgo)) {
				const checked = {
					externalId: id,
					providerId: "provider",
					populatedAt: hours === null ? null : hoursBefore(hours),
				};
				yield* session.run((db) =>
					db
						.insert(tables.entity)
						.values({ id, name: id, entitySchemaSlug: "movie" })
						.onConflictDoUpdate({ set: checked, target: tables.entity.id }),
				);
			}

			const pages: string[][] = [];
			const executeRyotql = yield* databaseRyotql;
			let page: null | typeof MediaMonitoringPage.Type = yield* startSweep(
				executeRyotql,
				mediaReference,
				startedAt.toISOString(),
			);
			expect(page.endedAiringShowIds).toEqual(["ended-recent", "ended-upcoming"]);
			while (page !== null) {
				const listed: typeof MediaMonitoringTargetsActivityOutput.Type = yield* loadDueTargets(
					executeRyotql,
					mediaReference,
					3,
					page,
				);
				pages.push(listed.items.map(({ entityId }) => entityId));
				page = listed.next;
				yield* insertShow(`announced-${pages.length}`, "Ended", 5);
			}

			expect(pages).toEqual([
				["movie-never-checked", "ended-week-ago", "ended-upcoming"],
				["movie-released", "running-old", "unknown-old"],
				["ended-recent"],
			]);
		}),
);

withLayer(() => explainingMediaDatabaseLayer("media_monitoring_reads")).effect(
	"finds the shows still airing from their recent episodes alone",
	() =>
		Effect.gen(function* () {
			const session = yield* DatabaseSession;
			const run = (statement: string) => session.run((db) => db.execute(statement));
			const seasons = "generate_series(1, 400) s";
			const episodes = `${seasons}, generate_series(1, 50) e`;
			yield* run(`insert into entity
					(id, name, entity_schema_slug, entity_schema_plugin_id, properties)
				select 'show-' || s, 'Show', 'show', '${mediaPluginId}', '{"productionStatus":"Ended"}'::jsonb
				from ${seasons}
				union all select 'season-' || s, 'Season', 'show-season', '${mediaPluginId}', '{"seasonNumber":1}'
				from ${seasons}
				union all select 'episode-' || s || '-' || e, 'Episode', 'show-episode', '${mediaPluginId}',
					'{"episodeNumber":1,"publishDate":"2000-01-01T00:00:00.000Z"}'
				from ${episodes}`);
			yield* run(`insert into relationship
					(id, source_entity_id, target_entity_id, relationship_schema_slug, relationship_schema_plugin_id)
				select 'show-season-' || s, 'show-' || s, 'season-' || s, 'show-to-show-season', '${mediaPluginId}'
				from ${seasons}
				union all select 'season-episode-' || s || '-' || e, 'season-' || s, 'episode-' || s || '-' || e,
					'show-season-to-show-episode', '${mediaPluginId}'
				from ${episodes}`);
			yield* insertShow("ended-upcoming", "Ended", 20);
			yield* run("analyze entity, relationship");

			yield* startSweep(yield* databaseRyotql, mediaReference, startedAt.toISOString());
			const statements = yield* ExecutedStatements;
			const scannedRows = (relation: string) =>
				statements.scannedRows((statement) => statement.includes('"aggregateGroups"'), relation);
			expect(yield* scannedRows("entity")).toBe(1);
			expect(yield* scannedRows("relationship")).toBe(2);
		}),
);
