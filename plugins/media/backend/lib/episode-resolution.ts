import { executeRyotqlRecipe } from "@ryot-io/plugin-backend-sdk/core";
import type { SandboxHostError } from "@ryot-io/plugin-backend-sdk/wire";
import { Effect, Result, Schema } from "@ryot-io/plugin-kit/effect";
import {
	and,
	ascending,
	castNumber,
	column,
	defineRecipe,
	entitySchemaPredicate,
	eq,
	exists,
	inArray,
	join,
	jsonPath,
	MAX_PAGE_ROWS,
	or,
	parameters,
	type PluginExecutionRequest,
	propertyNumber,
	propertyText,
	type Recipe,
	relationshipSchemaPredicate,
	selectedField,
	selectedRows,
	table,
} from "@ryot-io/plugin-kit/ryotql";

import {
	resolveEpisodeParameters,
	type ResolveEpisodesRef,
} from "../../shared/integration-operations";
import { catalogMessage } from "../../shared/messages.generated";
import { datesAround, matchShowEpisode } from "./episode-match";

const reference = { kind: "self" } as const;
const { fields } = resolveEpisodeParameters.schema;

type ExecuteRyotql = (request: PluginExecutionRequest) => Effect.Effect<unknown, SandboxHostError>;

const showEpisodeParameters = parameters({
	fields: {
		parentEntityId: fields.parentEntityId,
		seasonNumber: { ...fields.seasonNumber, validation: { required: true } },
		episodeNumber: { ...fields.episodeNumber, validation: { required: true } },
		externalId: {
			type: "string",
			defaultValue: "",
			label: catalogMessage("query-parameter.id"),
			description: "ID of the episode at the provider of its show",
		},
		airDates: {
			type: "array",
			defaultValue: [],
			label: catalogMessage("query-parameter.episodes"),
			description: "Dates the episode may have aired on",
			items: {
				type: "string",
				description: "Calendar date",
				label: catalogMessage("query-parameter.id"),
			},
		},
	},
});

/** Every episode of a show that its ID, its numbers or its air date could mean. */
const showEpisodeCandidatesRecipe = (() => {
	const episode = table("entity", "episode");
	const season = table("entity", "season");
	const showSeason = table("relationship", "showSeason");
	const seasonEpisode = table("relationship", "seasonEpisode");
	return defineRecipe({
		parameters: showEpisodeParameters.schema,
		map: ({ episodes }) => Result.succeed(episodes.items),
		queries: {
			episodes: selectedRows(episode, {
				limit: MAX_PAGE_ROWS,
				orderBy: [ascending(column(episode, "id"))],
				joins: [
					join(
						"inner",
						seasonEpisode,
						eq(column(seasonEpisode, "targetEntityId"), column(episode, "id")),
					),
					join("inner", season, eq(column(seasonEpisode, "sourceEntityId"), column(season, "id"))),
					join("inner", showSeason, eq(column(showSeason, "targetEntityId"), column(season, "id"))),
				],
				selection: {
					name: selectedField(column(episode, "name"), Schema.String),
					entityId: selectedField(column(episode, "id"), Schema.String),
					externalId: selectedField(column(episode, "externalId"), Schema.NullOr(Schema.String)),
					airDate: selectedField(
						propertyText(episode, "publishDate"),
						Schema.NullOr(Schema.String),
					),
					seasonNumber: selectedField(
						propertyNumber(season, "seasonNumber"),
						Schema.NullOr(Schema.Finite),
					),
					episodeNumber: selectedField(
						propertyNumber(episode, "episodeNumber"),
						Schema.NullOr(Schema.Finite),
					),
				},
				where: and(
					entitySchemaPredicate(episode, "show-episode", reference),
					entitySchemaPredicate(season, "show-season", reference),
					relationshipSchemaPredicate(showSeason, "show-to-show-season", reference),
					relationshipSchemaPredicate(seasonEpisode, "show-season-to-show-episode", reference),
					eq(column(showSeason, "sourceEntityId"), showEpisodeParameters.value("parentEntityId")),
					or(
						eq(column(episode, "externalId"), showEpisodeParameters.value("externalId")),
						inArray(propertyText(episode, "publishDate"), showEpisodeParameters.list("airDates")),
						and(
							eq(
								propertyNumber(season, "seasonNumber"),
								showEpisodeParameters.value("seasonNumber"),
							),
							eq(
								propertyNumber(episode, "episodeNumber"),
								showEpisodeParameters.value("episodeNumber"),
							),
						),
					),
				),
			}),
		},
	});
})();

export const resolveShowEpisode = (
	ref: Omit<Extract<ResolveEpisodesRef, { kind: "show" }>, "kind" | "index">,
	executeRyotql: ExecuteRyotql,
) =>
	executeRyotqlRecipe(executeRyotql, showEpisodeCandidatesRecipe, {
		seasonNumber: ref.seasonNumber,
		episodeNumber: ref.episodeNumber,
		parentEntityId: ref.showEntityId,
		...(ref.externalId === undefined ? {} : { externalId: ref.externalId }),
		...(ref.airDate === undefined ? {} : { airDates: datesAround(ref.airDate) }),
	}).pipe(Effect.map((candidates) => matchShowEpisode(ref, candidates)));

const memberParameters = parameters({
	fields: {
		parentEntityId: fields.parentEntityId,
		seasonNumber: { ...fields.seasonNumber, defaultValue: 0 },
		episodeTitle: { ...fields.episodeTitle, defaultValue: "" },
		episodeNumber: { ...fields.episodeNumber, defaultValue: 0 },
		kind: {
			...fields.kind,
			choices: {
				kind: "static",
				values: [{ value: "show-season" }, { value: "podcast" }, { value: "podcast-title" }],
			},
		},
	},
});

const memberRecipe = (() => {
	const subject = table("entity", "episode");
	const show = table("entity", "show"),
		podcast = table("entity", "podcast");
	const showSeason = table("relationship", "showSeason"),
		podcastEpisode = table("relationship", "podcastEpisode");
	const number = (key: string) => castNumber(jsonPath(column(subject, "properties"), key));
	const seasonMatch = and(
		entitySchemaPredicate(subject, "show-season", reference),
		eq(number("seasonNumber"), memberParameters.value("seasonNumber")),
		exists(show, {
			joins: [
				join("inner", showSeason, eq(column(showSeason, "sourceEntityId"), column(show, "id"))),
			],
			where: and(
				entitySchemaPredicate(show, "show", reference),
				relationshipSchemaPredicate(showSeason, "show-to-show-season", reference),
				eq(column(showSeason, "targetEntityId"), column(subject, "id")),
				eq(column(show, "id"), memberParameters.value("parentEntityId")),
			),
		}),
	);
	const podcastMatch = and(
		entitySchemaPredicate(subject, "podcast-episode", reference),
		exists(podcast, {
			joins: [
				join(
					"inner",
					podcastEpisode,
					eq(column(podcastEpisode, "sourceEntityId"), column(podcast, "id")),
				),
			],
			where: and(
				entitySchemaPredicate(podcast, "podcast", reference),
				relationshipSchemaPredicate(podcastEpisode, "podcast-to-podcast-episode", reference),
				eq(column(podcastEpisode, "targetEntityId"), column(subject, "id")),
				eq(column(podcast, "id"), memberParameters.value("parentEntityId")),
			),
		}),
	);
	return defineRecipe({
		parameters: memberParameters.schema,
		map: ({ episodes }) =>
			Result.succeed(episodes.items.length === 1 ? (episodes.items[0]?.entityId ?? null) : null),
		queries: {
			episodes: selectedRows(subject, {
				limit: 2,
				orderBy: [ascending(column(subject, "id"))],
				selection: { entityId: selectedField(column(subject, "id"), Schema.String) },
				where: memberParameters.choice("kind", {
					"show-season": seasonMatch,
					podcast: and(
						podcastMatch,
						eq(number("episodeNumber"), memberParameters.value("episodeNumber")),
					),
					"podcast-title": and(
						podcastMatch,
						eq(column(subject, "name"), memberParameters.value("episodeTitle")),
					),
				}),
			}),
		},
	});
})();

export const resolveMember = (
	member: Recipe.Arguments<typeof memberRecipe>,
	executeRyotql: ExecuteRyotql,
) => executeRyotqlRecipe(executeRyotql, memberRecipe, member);

const memberArguments = (
	ref: Exclude<ResolveEpisodesRef, { kind: "show" }>,
): Recipe.Arguments<typeof memberRecipe> => {
	if (ref.kind === "show-season") {
		return { kind: ref.kind, seasonNumber: ref.seasonNumber, parentEntityId: ref.showEntityId };
	}
	const parentEntityId = ref.podcastEntityId;
	return ref.kind === "podcast"
		? { parentEntityId, kind: ref.kind, episodeNumber: ref.episodeNumber }
		: { parentEntityId, kind: ref.kind, episodeTitle: ref.episodeTitle };
};

export const resolveEpisodes = (
	refs: ReadonlyArray<ResolveEpisodesRef>,
	executeRyotql: ExecuteRyotql,
) =>
	Effect.forEach(
		refs,
		Effect.fnUntraced(function* (ref) {
			if (ref.kind === "show") {
				const { entityId, confirmed } = yield* resolveShowEpisode(ref, executeRyotql);
				return { entityId, confirmed, index: ref.index };
			}
			const entityId = yield* resolveMember(memberArguments(ref), executeRyotql);
			return { entityId, index: ref.index, confirmed: entityId !== null };
		}),
	);
