import { Schema } from "@ryot-io/plugin-kit/effect";
import type { LocalMessage } from "@ryot-io/plugin-kit/messages";
import { CalendarDate } from "@ryot-io/plugin-kit/schema";

import type {
	EpisodeIdentity,
	ImportEntityRef,
	ImportShowEpisodeRef,
	MediaImportAdapterFailure,
} from "./schemas";

type ProviderIds = {
	readonly imdb?: null | string | undefined;
	readonly tmdb?: null | string | undefined;
	readonly tvdb?: null | string | undefined;
};

const isCalendarDate = Schema.is(CalendarDate);

export type EpisodeDetails = {
	readonly ids?: ProviderIds;
	readonly title?: null | string | undefined;
	/** When it aired, as a date or a moment. */
	readonly aired?: null | string | undefined;
};

/** An episode by its numbers, with what else its source says to tell it apart. */
export const showEpisode = (
	seasonNumber: number,
	episodeNumber: number,
	source: EpisodeDetails,
): ImportShowEpisodeRef => {
	const title = source.title?.trim();
	const airDate = source.aired?.slice(0, "YYYY-MM-DD".length);
	const ids: EpisodeIdentity["ids"] = Object.fromEntries(
		Object.entries(source.ids ?? {}).flatMap(([database, value]) => {
			const id = value?.trim();
			return id ? [[database, id]] : [];
		}),
	);
	const numbers = { seasonNumber, episodeNumber, type: "show" as const };
	if (isCalendarDate(airDate)) {
		return { ...numbers, identity: { ids, airDate, ...(title ? { title } : {}) } };
	}
	return Object.keys(ids).length > 0 ? { ...numbers, identity: { ids } } : numbers;
};

export const resolvedMediaRef = (
	entitySchemaSlug: "show" | "movie",
	provider: "tmdb" | "tvdb",
	externalId: string,
	sourceLabel: string,
): ImportEntityRef => ({
	externalId,
	sourceLabel,
	kind: "resolved",
	entitySchemaSlug,
	providerSlug: `${entitySchemaSlug}.${provider}`,
});

export const movieOrShowImportRef = (input: {
	sourceLabel: string;
	providerIds: ProviderIds;
	entitySchemaSlug: "show" | "movie";
}): null | ImportEntityRef => {
	const tmdb = input.providerIds.tmdb?.trim();
	if (tmdb) {
		return resolvedMediaRef(input.entitySchemaSlug, "tmdb", tmdb, input.sourceLabel);
	}
	const imdb = input.providerIds.imdb?.trim();
	if (imdb) {
		return {
			kind: "unresolved",
			identifierValue: imdb,
			identifierType: "imdb",
			sourceLabel: input.sourceLabel,
			entitySchemaSlug: input.entitySchemaSlug,
		};
	}
	const tvdb = input.providerIds.tvdb?.trim();
	return tvdb ? resolvedMediaRef(input.entitySchemaSlug, "tvdb", tvdb, input.sourceLabel) : null;
};

export const sourceFetchFailure = (input: {
	itemIndex: number;
	detail: LocalMessage;
	host?: string | undefined;
	sourceLabel?: string | undefined;
	sourceIdentifier?: string | undefined;
}): MediaImportAdapterFailure => ({
	detail: input.detail,
	stage: "source_fetch",
	itemIndex: input.itemIndex,
	...(input.host === undefined ? {} : { context: { host: input.host } }),
	...(input.sourceLabel === undefined ? {} : { sourceLabel: input.sourceLabel }),
	...(input.sourceIdentifier === undefined ? {} : { sourceIdentifier: input.sourceIdentifier }),
});
