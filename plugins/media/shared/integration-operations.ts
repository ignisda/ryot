import { Schema } from "@ryot-io/plugin-kit/effect";
import { defineQueryContract, parameters } from "@ryot-io/plugin-kit/ryotql";
import { CalendarDate } from "@ryot-io/plugin-kit/schema";

import { catalogMessage } from "./messages.generated";

const ShowEpisodeRef = Schema.Struct({
	index: Schema.Int,
	seasonNumber: Schema.Int,
	episodeNumber: Schema.Int,
	showEntityId: Schema.String,
	kind: Schema.Literal("show"),
	title: Schema.optional(Schema.String),
	airDate: Schema.optional(CalendarDate),
	/** The episode's ID at the provider its show comes from. */
	externalId: Schema.optional(Schema.String),
});

const ShowSeasonRef = Schema.Struct({
	index: Schema.Int,
	seasonNumber: Schema.Int,
	showEntityId: Schema.String,
	kind: Schema.Literal("show-season"),
});

const PodcastEpisodeRef = Schema.Struct({
	index: Schema.Int,
	episodeNumber: Schema.Int,
	podcastEntityId: Schema.String,
	kind: Schema.Literal("podcast"),
});

const PodcastEpisodeTitleRef = Schema.Struct({
	index: Schema.Int,
	podcastEntityId: Schema.String,
	episodeTitle: Schema.NonEmptyString,
	kind: Schema.Literal("podcast-title"),
});

const ResolveEpisodesRef = Schema.Union([
	ShowEpisodeRef,
	ShowSeasonRef,
	PodcastEpisodeRef,
	PodcastEpisodeTitleRef,
]);

export type ResolveEpisodesRef = Schema.Schema.Type<typeof ResolveEpisodesRef>;

export const ResolveEpisodesInput = Schema.Struct({ refs: Schema.Array(ResolveEpisodesRef) });

export const ResolveEpisodesOutput = Schema.Struct({
	results: Schema.Array(
		Schema.Struct({
			index: Schema.Int,
			/** False when the episode is missing, or only its numbers or its air date point to it. */
			confirmed: Schema.Boolean,
			entityId: Schema.NullOr(Schema.String),
		}),
	),
});

export const FindEpisodesInput = Schema.Struct({
	episodes: Schema.Array(
		Schema.Struct({
			index: Schema.Int,
			imdb: Schema.optional(Schema.String),
			tvdb: Schema.optional(Schema.String),
		}),
	),
});

export const FindEpisodesOutput = Schema.Struct({
	episodes: Schema.Array(
		Schema.Struct({ index: Schema.Int, showId: Schema.String, episodeId: Schema.String }),
	),
});

export const resolveEpisodeParameters = parameters({
	fields: {
		episodeNumber: {
			type: "integer",
			label: catalogMessage("query-parameter.episode"),
			description: "Episode number; required for show and podcast references",
		},
		seasonNumber: {
			type: "integer",
			label: catalogMessage("query-parameter.season"),
			description: "Show season number; required for show and show-season references",
		},
		episodeTitle: {
			type: "string",
			label: catalogMessage("query-parameter.episode-title"),
			description: "Exact podcast episode title; required for podcast-title references",
		},
		parentEntityId: {
			type: "string",
			validation: { required: true },
			label: catalogMessage("query-parameter.parent"),
			description: "Show or podcast that contains the requested item",
		},
		kind: {
			type: "enum",
			validation: { required: true },
			label: catalogMessage("query-parameter.reference"),
			description: "Kind of season or episode reference",
			choices: {
				kind: "static",
				values: [
					{ value: "show-season" },
					{ value: "show" },
					{ value: "podcast" },
					{ value: "podcast-title" },
				],
			},
		},
	},
});

export const resolveEpisodeQuery = defineQueryContract({
	parameters: resolveEpisodeParameters.schema,
	result: { items: Schema.Struct({ entityId: Schema.NullOr(Schema.String) }) },
});
