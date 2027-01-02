import { asRecord, pathValue, textValue } from "@ryot-io/plugin-backend-sdk/wire";
import { Effect, Schema } from "@ryot-io/plugin-kit/effect";

import { isNotFound } from "../../lib/host";
import { cachedEpisode, searchTmdbShow } from "../../lib/tmdb-episode";
import { getTmdbAccess } from "../../lib/vendors/tmdb";
import { tvdbGet } from "../../lib/vendors/tvdb";
import { nestedNumber } from "../shared";
import { episodeProviderId, type ShowLookupHost } from "./shared";

const seriesId = (payload: unknown, provider: string) =>
	textValue(pathValue(payload, [`SeriesProvider_${provider}`])) ??
	textValue(pathValue(payload, [`SeriesProvider${provider}`])) ??
	textValue(pathValue(payload, ["Series", "ProviderIds", provider]));

export const findJellyfinTvdbShow = Effect.fnUntraced(function* (
	payload: unknown,
	host: ShowLookupHost,
) {
	const showId = seriesId(payload, "tvdb");
	const episodeId = episodeProviderId(payload, "tvdb");
	if (showId || !episodeId) {
		return showId ? { showId } : null;
	}
	return yield* cachedEpisode(host, `tvdb-episode-show:${episodeId}`, true, () =>
		tvdbGet(host, `/episodes/${encodeURIComponent(episodeId)}`).pipe(
			Effect.catchIf(isNotFound, () => Effect.succeed(null)),
			Effect.map((response) => {
				const foundId = textValue(asRecord(response?.["data"])?.["seriesId"]);
				return foundId ? { showId: foundId } : null;
			}),
		),
	);
});

export const findJellyfinTmdbShow = Effect.fnUntraced(function* (
	payload: unknown,
	host: ShowLookupHost,
) {
	const showId = seriesId(payload, "tmdb");
	const tmdbId = episodeProviderId(payload, "tmdb");
	const ids = {
		imdb: episodeProviderId(payload, "imdb"),
		tvdb: episodeProviderId(payload, "tvdb"),
	};
	if (showId || (!tmdbId && !ids.imdb && !ids.tvdb)) {
		return showId ? { showId } : null;
	}
	const cacheKey = tmdbId
		? `tmdb-episode-show:${tmdbId}`
		: `tmdb-episode-show-external:${yield* Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))([ids.imdb ?? null, ids.tvdb ?? null])}`;
	return yield* cachedEpisode(host, cacheKey, tmdbId !== undefined, () =>
		getTmdbAccess(host).pipe(
			Effect.flatMap((access) =>
				searchTmdbShow(host, access, {
					ids,
					tmdbId,
					seriesName:
						textValue(pathValue(payload, ["SeriesName"])) ??
						textValue(pathValue(payload, ["Item", "SeriesName"])),
					seasonNumber: nestedNumber(payload, [
						"ParentIndexNumber",
						"SeasonNumber",
						"SeasonNumber00",
						"SeasonNumber000",
					]),
				}),
			),
		),
	);
});
