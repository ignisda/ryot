import { executeRyotqlRecipe, type ScriptHost } from "@ryot-io/plugin-backend-sdk/core";
import { Effect, Result, Schema } from "@ryot-io/plugin-kit/effect";
import {
	and,
	ascending,
	castDate,
	coalesce,
	column,
	countAll,
	dateAdd,
	defineRecipe,
	entitySchemaPredicate,
	eq,
	exists,
	groupAscending,
	gt,
	inArray,
	isNotNull,
	isNull,
	join,
	kebabCase,
	literal,
	lt,
	neq,
	not,
	or,
	parameters,
	propertyText,
	readAllPages,
	relationshipSchemaPredicate,
	schemaOwnerPredicate,
	selectedAggregate,
	selectedField,
	selectedInclude,
	selectedRows,
	table,
} from "@ryot-io/plugin-kit/ryotql";
import type { PluginIdentityReference } from "@ryot-io/plugin-kit/schema";

import {
	endedProductionStatuses,
	occursAt,
	showEpisodicKindConfig,
} from "../../shared/lifecycle-expressions";
import { mediaMonitoringParameters } from "../../shared/media-monitoring-operations";
import { mediaMonitorableEntitySchemaSlugs } from "../../shared/media-schema-slugs";
import { catalogMessage } from "../../shared/messages.generated";
import type { MediaMonitoringPage } from "../contracts/workflows";

const providerBackedFilter = (entity: ReturnType<typeof table>) =>
	and(
		eq(column(entity, "ownership"), literal("global")),
		isNotNull(column(entity, "externalId")),
		isNotNull(column(entity, "providerId")),
		inArray(
			column(entity, "entitySchemaSlug"),
			mediaMonitorableEntitySchemaSlugs.map((slug) => literal(slug)),
		),
	);

const targetSelection = (entity: ReturnType<typeof table>) => ({
	entityId: selectedField(column(entity, "id"), Schema.String),
	externalId: selectedField(column(entity, "externalId"), Schema.String),
	providerId: selectedField(column(entity, "providerId"), Schema.String),
	entitySchemaSlug: selectedField(column(entity, "entitySchemaSlug"), Schema.String),
});

const monitoringRelationshipFilter = (
	entity: ReturnType<typeof table>,
	relationship: ReturnType<typeof table>,
) =>
	and(
		eq(column(relationship, "sourceEntityId"), column(entity, "id")),
		eq(column(relationship, "relationshipSchemaPluginId"), column(entity, "entitySchemaPluginId")),
		neq(column(relationship, "ownership"), literal("global")),
		eq(column(relationship, "relationshipSchemaSlug"), literal("media-monitoring")),
	);

export const mediaMonitoringTargetsRecipe = (reference: PluginIdentityReference) => {
	const entity = table("entity", "entity");
	const relationship = table("relationship", "monitoringRelationship");
	return defineRecipe({
		parameters: mediaMonitoringParameters.schema,
		map: ({ targets }) =>
			Result.succeed(
				targets.items.map((target) => ({
					entityId: target.entityId,
					externalId: target.externalId,
					providerId: target.providerId,
					entitySchemaSlug: target.entitySchemaSlug,
					monitoringLibraryId: target.monitoringLibraries.items[0]?.libraryEntityId ?? null,
				})),
			),
		queries: {
			targets: selectedRows(entity, {
				limit: 100,
				selection: targetSelection(entity),
				orderBy: [ascending(column(entity, "id"))],
				where: and(
					schemaOwnerPredicate(entity, "entitySchemaPluginId", reference),
					providerBackedFilter(entity),
					inArray(column(entity, "id"), mediaMonitoringParameters.list("entityIds")),
				),
				include: {
					monitoringLibraries: selectedInclude(relationship, {
						limit: 1,
						where: monitoringRelationshipFilter(entity, relationship),
						orderBy: [ascending(column(relationship, "targetEntityId"))],
						selection: {
							libraryEntityId: selectedField(column(relationship, "targetEntityId"), Schema.String),
						},
					}),
				},
			}),
		},
	});
};

// Shorter than a day and a week, so a title checked late in one sweep is due again in the sweep a day or
// a week after it.
const DAILY_CHECK_HOURS = 12;
const WEEKLY_CHECK_HOURS = 156;
// Longer than the days a release notification can still arrive late.
const RECENT_RELEASE_DAYS = 4;

const startedAtField = {
	type: "datetime",
	validation: { required: true },
	label: catalogMessage("query-parameter.from"),
	description: "When the sweep started; every page measures due titles from it",
} as const;

const hasEnded = (show: ReturnType<typeof table>) =>
	inArray(
		kebabCase(propertyText(show, "productionStatus")),
		endedProductionStatuses.map((status) => literal(status)),
	);

/**
 * Shows with a recent or coming episode, followed over the links alone. PostgreSQL misjudges how many links a set
 * of shows or seasons has, so loading those here would make it read every show's episodes instead of the recent ones.
 */
const airingShowsRecipe = (reference: PluginIdentityReference) => {
	const args = parameters({ fields: { startedAt: startedAtField } });
	const episode = table("entity", "episode");
	const showSeason = table("relationship", "showSeason");
	const seasonEpisode = table("relationship", "seasonEpisode");
	return defineRecipe({
		parameters: args.schema,
		map: ({ shows }) => Result.succeed(shows),
		queries: {
			shows: selectedAggregate(episode, {
				limit: 1000,
				orderBy: [groupAscending("id")],
				measures: { episodes: countAll },
				groupBy: { id: selectedField(column(showSeason, "sourceEntityId"), Schema.String) },
				joins: [
					join(
						"inner",
						seasonEpisode,
						eq(column(seasonEpisode, "targetEntityId"), column(episode, "id")),
					),
					join(
						"inner",
						showSeason,
						eq(column(showSeason, "targetEntityId"), column(seasonEpisode, "sourceEntityId")),
					),
				],
				where: and(
					entitySchemaPredicate(episode, showEpisodicKindConfig.episodeSchemaSlug, reference),
					relationshipSchemaPredicate(
						seasonEpisode,
						showEpisodicKindConfig.seasonEpisodeRelationshipSlug,
						reference,
					),
					relationshipSchemaPredicate(
						showSeason,
						showEpisodicKindConfig.parentSeasonRelationshipSlug,
						reference,
					),
					gt(occursAt(episode), dateAdd(args.value("startedAt"), -RECENT_RELEASE_DAYS, "day")),
				),
			}),
		},
	});
};

/** Pages the due titles, longest unchecked first: finished shows every week, the rest every day. */
const dueTargetsRecipe = (reference: PluginIdentityReference) => {
	const args = parameters({
		fields: {
			startedAt: startedAtField,
			airingShowIds: {
				type: "array",
				validation: { required: true },
				label: catalogMessage("query-parameter.titles"),
				description:
					"Shows with a recent or coming episode, checked every day even after they ended",
				items: {
					type: "string",
					description: "Media entity ID",
					label: catalogMessage("query-parameter.title"),
				},
			},
		},
	});
	const startedAt = args.value("startedAt");
	const entity = table("entity", "entity");
	const checkedAt = column(entity, "populatedAt");
	const relationship = table("relationship", "monitoringRelationship");
	return defineRecipe({
		parameters: args.schema,
		map: ({ targets }) =>
			Result.succeed({ items: targets.items, nextCursor: targets.pageInfo.nextCursor }),
		queries: {
			targets: selectedRows(entity, {
				limit: 100,
				selection: targetSelection(entity),
				orderBy: [
					ascending(coalesce(checkedAt, castDate(literal("1970-01-01T00:00:00.000Z")))),
					ascending(column(entity, "id")),
				],
				where: and(
					schemaOwnerPredicate(entity, "entitySchemaPluginId", reference),
					providerBackedFilter(entity),
					or(
						isNull(checkedAt),
						lt(checkedAt, dateAdd(startedAt, -WEEKLY_CHECK_HOURS, "hour")),
						and(
							lt(checkedAt, dateAdd(startedAt, -DAILY_CHECK_HOURS, "hour")),
							or(
								neq(
									column(entity, "entitySchemaSlug"),
									literal(showEpisodicKindConfig.parentSchemaSlug),
								),
								isNull(propertyText(entity, "productionStatus")),
								not(hasEnded(entity)),
								inArray(column(entity, "id"), args.list("airingShowIds")),
							),
						),
					),
					exists(relationship, { where: monitoringRelationshipFilter(entity, relationship) }),
				),
			}),
		},
	});
};

/** What every page of one sweep shares: a page's cursor only works with the arguments of the first page. */
export const startSweep = Effect.fn(function* (
	executeRyotql: ScriptHost["executeRyotql"],
	reference: PluginIdentityReference,
	startedAt: string,
) {
	const { items } = yield* readAllPages((shows) =>
		executeRyotqlRecipe(
			executeRyotql,
			airingShowsRecipe(reference),
			{ startedAt },
			{ pages: { shows: { after: shows } } },
		),
	);
	return { startedAt, airingShowIds: items.map(({ id }) => id) };
});

export const loadDueTargets = Effect.fn(function* (
	executeRyotql: ScriptHost["executeRyotql"],
	reference: PluginIdentityReference,
	limit: number,
	{ after, startedAt, airingShowIds }: typeof MediaMonitoringPage.Type,
) {
	const { items, nextCursor } = yield* executeRyotqlRecipe(
		executeRyotql,
		dueTargetsRecipe(reference),
		{ startedAt, airingShowIds },
		{ pages: { targets: { after, limit } } },
	);
	return {
		items,
		next: nextCursor === null ? null : { startedAt, airingShowIds, after: nextCursor },
	};
});
