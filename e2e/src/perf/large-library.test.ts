import type { Predicate } from "@ryot-io/contract/modules/ryotql/authored";
import { EntityId, EventSchemaSlug } from "@ryot-io/contract/schema/brands";
import { UTC } from "@ryot-io/contract/schema/time-zone";
import { mediaPlugin } from "@ryot-io/media-plugin";
import { aggregate, and, column, document, eq, literal, measure, table } from "@ryot-io/ryotql";
import { randomUuid } from "@ryot-io/testing/random";
import { Clock, Duration, Effect, Schema } from "effect";

import {
	createAuthenticatedClient,
	getEntity,
	getImportRun,
	shippedPluginTestProviders,
	uploadImportFile,
	waitForEventProjections,
} from "~/fixtures/kernel";
import type { Client } from "~/fixtures/kernel/auth";
import { markEntityPopulated, setEntityPopulatedAt } from "~/fixtures/kernel/entities";
import { manifestText } from "~/fixtures/kernel/manifest-text";
import { pollUntil } from "~/fixtures/kernel/polling";
import { executeRyotQL, requireRyotQLValue } from "~/fixtures/kernel/ryotql";
import {
	findMediaEntitySchema,
	mediaReferenceForEntity,
	seedMediaEntity,
	waitForLibrarySummary,
} from "~/fixtures/plugins/media";
import {
	requireMediaConsumptionGroup,
	waitForMediaConsumptionReport,
} from "~/fixtures/plugins/media/consumption";
import { assertCompleted, requirePresent } from "~/support/assertions";
import { beforeAll, describe, expect, it, runPromise } from "~/support/effect-test";
import { appendReport } from "~/support/perf";
import { sourceLiteral } from "~/support/source-literal";

const OUT = String(process.env.IMPORT_PERF_OUT);
const BUDGET_MS = 600_000;
const EPISODES = 10_000;
const FINISHES = 5_000;
const PLAYS = 100;
/** With the plays, more than the 1,200 records after which an import first saves its progress. */
const UNREADABLE = 1_150;

/** One season whose episodes carry descriptions as long as a real provider's. */
const longShow = (episodes: number) => `{
  name: "Large title",
  properties: { productionStatus: "Ended" },
  childEntities: [{
    name: "Season 1",
    externalId: "season-1",
    entitySchemaSlug: "show-season",
    properties: { seasonNumber: 1 },
    childEntities: Array.from({ length: ${episodes} }, (_, index) => ({
      name: "Episode " + (index + 1),
      externalId: "episode-" + (index + 1),
      entitySchemaSlug: "show-episode",
      properties: {
        seasonNumber: 1,
        episodeNumber: index + 1,
        publishDate: "2000-01-01",
        description: "A long description. ".repeat(20),
      },
    })),
  }],
}`;

const day = (index: number) => new Date(Date.UTC(2000, 0, 1) + index * 86_400_000).toISOString();

const countRows = (
	client: Client,
	name: "event" | "entity",
	where: (rows: ReturnType<typeof table>) => Predicate,
) =>
	Effect.gen(function* () {
		const rows = table(name, "counted");
		const result = yield* executeRyotQL(client, {
			source: {
				kind: "inline",
				document: document({
					total: aggregate(rows, {
						where: where(rows),
						measures: [measure("count", { function: "count" })],
					}),
				}),
			},
		});
		const { total } = result.data;
		if (total?.type !== "aggregate") {
			throw new Error("Expected the 'total' aggregate");
		}
		const [row] = total.items;
		return row ? requireRyotQLValue(row, "count") : 0;
	});

/** Runs `work`, then reports how long it took beside the nightly import timings. */
const timed = <A, E, R>(label: string, records: number, work: Effect.Effect<A, E, R>) =>
	work.pipe(
		Effect.timed,
		Effect.flatMap(([duration, value]) =>
			appendReport(OUT, { label, records, p50Ms: Math.round(Duration.toMillis(duration)) }).pipe(
				Effect.as(value),
			),
		),
	);

const seedTitle = (providerId: string, entitySchemaSlug: string) =>
	Effect.flatMap(randomUuid, (suffix) =>
		seedMediaEntity({
			providerId,
			properties: {},
			entitySchemaSlug,
			name: "Large title",
			externalId: `large-title-${suffix}`,
		}),
	);

const populate = (client: Client, entityId: string) =>
	client
		.call((c) =>
			c.entities.populate({ payload: { entityIds: [entityId], interest: "foreground" } }),
		)
		.pipe(
			Effect.andThen(
				pollUntil(
					"the title's details",
					getEntity(client, entityId).pipe(Effect.map(({ populatedAt }) => populatedAt)),
					BUDGET_MS,
				),
			),
		);

describe("a large media library", () => {
	let media: Effect.Success<ReturnType<typeof shippedPluginTestProviders>>;

	beforeAll(() =>
		runPromise(
			shippedPluginTestProviders(mediaPlugin.metadata.packageId).pipe(
				Effect.tap((providers) =>
					Effect.sync(() => {
						media = providers;
					}),
				),
			),
		),
	);

	/** Attaches a provider whose script builds its answer, since a source file can't hold a large one. */
	const attachProvider = (rootEntitySchemaSlug: string, details: string) =>
		Effect.gen(function* () {
			const slug = `large-${yield* randomUuid}`;
			const entry = `backend/providers/${slug}/provider.sandbox.ts`;
			const { provider } = yield* media.attachDeclarations({
				provider: {
					provider: {
						slug,
						rootEntitySchemaSlug,
						name: manifestText(slug),
						information: { source: "e2e" },
					},
					scripts: [
						{
							slug,
							entry,
							name: slug,
							capabilities: [],
							kind: "provider",
							requiredPluginConfigKeys: [],
							providerOperations: ["details"],
						},
					],
					files: {
						[entry]: `
import { Effect } from "@ryot-io/plugin-kit/effect";
import { defineProvider } from "@ryot-io/plugin-backend-sdk/provider";

export default defineProvider({
  slug: ${sourceLiteral(slug)},
  information: { source: "e2e" },
  name: { key: "e2e.large-provider" },
  entitySchema: ${sourceLiteral(rootEntitySchemaSlug)},
  operations: { details: () => Effect.succeed(${details}) },
});
`,
					},
				},
			});
			return provider;
		});

	it.live(
		"adds a show with thousands of episodes",
		() =>
			Effect.gen(function* () {
				const { client } = yield* createAuthenticatedClient();
				const { providerId } = yield* attachProvider("show", longShow(EPISODES));
				const show = yield* seedTitle(providerId, "show");
				yield* timed("long-show", EPISODES, populate(client, show.id));
				expect(
					yield* countRows(client, "entity", (entity) =>
						and(
							eq(column(entity, "providerId"), literal(providerId)),
							eq(column(entity, "entitySchemaSlug"), literal("show-episode")),
						),
					),
				).toBe(EPISODES);
			}),
		BUDGET_MS,
	);

	it.live(
		"imports a long history when most records are unreadable",
		() =>
			Effect.gen(function* () {
				const { client } = yield* createAuthenticatedClient();
				const { pluginId } = yield* findMediaEntitySchema(client, "show");
				const { providerId, providerSlug } = yield* attachProvider("show", longShow(PLAYS + 1));
				const show = yield* seedTitle(providerId, "show");
				const history = yield* Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))([
					{
						providerSlug,
						title: show.name,
						entitySchemaSlug: "show",
						externalId: show.externalId,
						events: Array.from({ length: PLAYS }, (_, index) => ({
							properties: {},
							occurredAt: day(index),
							eventSchemaSlug: "complete",
							episode: { type: "show", seasonNumber: 1, episodeNumber: index + 1 },
						})),
					},
					...Array.from({ length: UNREADABLE }, (_, index) => ({ title: `Unreadable ${index}` })),
				]);
				const uploadToken = yield* uploadImportFile(
					client,
					history,
					"media-history.json",
					"application/json",
				);
				const { id } = yield* client.call((c) =>
					c.imports.createRun({
						payload: {
							uploadToken,
							source: { slug: "media-history", owner: { pluginId, kind: "plugin" } },
						},
					}),
				);
				const run = yield* timed(
					"unreadable-history",
					PLAYS + UNREADABLE,
					pollUntil(
						"the import to end",
						getImportRun(client, id, undefined, 1).pipe(
							Effect.map((detail) => {
								const current = requirePresent(detail.run, "The import run is missing");
								return ["failed", "completed", "cancelled"].includes(current.status)
									? current
									: null;
							}),
						),
						BUDGET_MS,
					),
				);
				assertCompleted(run, "Media history import");
				const total = (kind: "created" | "unsuccessful") =>
					run.summary.reduce((sum, { counts }) => sum + counts[kind], 0);
				expect(total("unsuccessful")).toBe(UNREADABLE);
				expect(
					yield* countRows(client, "event", (event) =>
						eq(column(event, "eventSchemaSlug"), literal("complete")),
					),
				).toBe(PLAYS);
			}),
		BUDGET_MS,
	);

	it.live(
		"recalculates a title finished thousands of times",
		() =>
			Effect.gen(function* () {
				const { client } = yield* createAuthenticatedClient();
				const { providerId } = yield* attachProvider(
					"movie",
					`{ name: "Large title", properties: { publishDate: "1999-01-01" } }`,
				);
				const movie = yield* seedTitle(providerId, "movie");
				yield* markEntityPopulated(movie.id);
				const finish = Effect.fn(function* (from: number, count: number) {
					const { failure } = yield* client.call((c) =>
						c.events.create({
							payload: Array.from({ length: count }, (_, index) => ({
								properties: {},
								occurredAt: day(from + index),
								entityId: EntityId.make(movie.id),
								eventSchemaSlug: EventSchemaSlug.make("complete"),
							})),
						}),
					);
					expect(failure).toBeNull();
				});
				const reference = yield* mediaReferenceForEntity(client, movie.id);
				const finished = Effect.gen(function* () {
					const report = yield* waitForMediaConsumptionReport(client, {
						reference,
						timeZone: UTC,
						entityId: movie.id,
						now: yield* Clock.currentTimeMillis,
						selection: { grouping: "year", comparison: "none", range: { kind: "all-time" } },
					});
					return requireMediaConsumptionGroup(report, "movie").titleCompletions;
				});
				for (let from = 0; from < FINISHES; from += 100) {
					yield* finish(from, 100);
				}
				yield* waitForEventProjections(client);
				yield* setEntityPopulatedAt(movie.id, null);
				// The release date feeds the totals, so its arrival recalculates the whole history.
				yield* timed(
					"long-history",
					FINISHES,
					populate(client, movie.id).pipe(Effect.andThen(waitForEventProjections(client))),
				);
				const recalculated = yield* waitForLibrarySummary(client, movie.id);
				expect(recalculated.releaseDate).toStartWith("1999-01-01");
				expect(recalculated.lastActivityAt).toBe(day(FINISHES - 1));
				expect(yield* finished).toBe(FINISHES);
				yield* finish(FINISHES, 1);
				yield* waitForEventProjections(client);
				expect((yield* waitForLibrarySummary(client, movie.id)).lastActivityAt).toBe(day(FINISHES));
				expect(yield* finished).toBe(FINISHES + 1);
			}),
		BUDGET_MS,
	);
});
