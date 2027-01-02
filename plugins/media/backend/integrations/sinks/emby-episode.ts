import { firstPathText, textValue } from "@ryot-io/plugin-backend-sdk/wire";
import { Effect, Schema } from "@ryot-io/plugin-kit/effect";

import { isNotFound } from "../../lib/host";
import { recordsValue } from "../../lib/records";
import {
	cachedEpisode,
	findTmdbShowByTvdbEpisode,
	type FoundEpisode,
	searchTmdbEpisode,
} from "../../lib/tmdb-episode";
import { getTmdbAccess, type TmdbAccess, tmdbGet, type TmdbHost } from "../../lib/vendors/tmdb";
import { nestedNumber } from "../shared";
import { episodeProviderId, episodeTitle, type ShowLookupHost } from "./shared";

const normalizedTitle = (value: unknown) => textValue(value)?.toLowerCase().replaceAll(/\s+/g, " ");

type NamedEpisode = {
	readonly seriesName: string;
	readonly episodeName: string;
	readonly seasonNumber: number;
	readonly episodeNumber: number;
};

/** The only TMDB episode with this series name, title and numbers. */
const findEpisodeByName = Effect.fnUntraced(function* (
	host: TmdbHost,
	access: TmdbAccess,
	{ seriesName, episodeName, seasonNumber, episodeNumber }: NamedEpisode,
) {
	const search = yield* tmdbGet(host, "/search/tv", { query: seriesName }, access);
	if (typeof search["total_pages"] === "number" && search["total_pages"] > 1) {
		return null;
	}
	const matches: FoundEpisode[] = [];
	for (const show of recordsValue(search["results"])) {
		const id = textValue(show["id"]);
		if (
			!id ||
			![show["name"], show["original_name"]].some(
				(name) => normalizedTitle(name) === normalizedTitle(seriesName),
			)
		) {
			continue;
		}
		const season = yield* tmdbGet(
			host,
			`/tv/${encodeURIComponent(id)}/season/${seasonNumber}`,
			{},
			access,
		).pipe(Effect.catchIf(isNotFound, () => Effect.succeed(null)));
		const match = recordsValue(season?.["episodes"]).find(
			(candidate) =>
				candidate["episode_number"] === episodeNumber &&
				normalizedTitle(candidate["name"]) === normalizedTitle(episodeName),
		);
		if (match) {
			matches.push({ showId: id, episodeId: textValue(match["id"]) });
		}
	}
	return matches.length === 1 ? (matches[0] ?? null) : null;
});

export const findEmbyShow = Effect.fnUntraced(function* (payload: unknown, host: ShowLookupHost) {
	const seriesId = firstPathText(payload, [
		["Series", "ProviderIds", "tmdb"],
		["Item", "SeriesProviderIds", "tmdb"],
		["SeriesProviderIds", "tmdb"],
		["Item", "SeriesProvider_tmdb"],
		["Item", "SeriesProvidertmdb"],
		["SeriesProvider_tmdb"],
		["SeriesProvidertmdb"],
	]);
	if (seriesId) {
		return { showId: seriesId };
	}
	const tmdbId = episodeProviderId(payload, "tmdb");
	const ids = {
		imdb: episodeProviderId(payload, "imdb"),
		tvdb: episodeProviderId(payload, "tvdb"),
	};
	const seriesName = firstPathText(payload, [
		["Item", "SeriesName"],
		["SeriesName"],
		["Series", "Name"],
	]);
	const episodeName = episodeTitle(payload);
	const seasonNumber = nestedNumber(payload, ["ParentIndexNumber", "SeasonNumber"]);
	const episodeNumber = nestedNumber(payload, ["IndexNumber", "EpisodeNumber"]);
	if (!tmdbId && !ids.imdb && !ids.tvdb && !(seriesName && episodeName)) {
		return null;
	}
	const cacheKey = `emby-tmdb-episode-show:${yield* Schema.encodeEffect(
		Schema.fromJsonString(Schema.Unknown),
	)([
		tmdbId ?? null,
		ids.imdb ?? null,
		ids.tvdb ?? null,
		seriesName ?? null,
		episodeName ?? null,
		seasonNumber ?? null,
		episodeNumber ?? null,
	])}`;
	return yield* cachedEpisode(
		host,
		cacheKey,
		false,
		Effect.fnUntraced(function* () {
			const access = yield* getTmdbAccess(host);
			const found: null | FoundEpisode = yield* searchTmdbEpisode(host, access, {
				ids,
				tmdbId,
				seriesName,
				seasonNumber,
			});
			if (found) {
				return found;
			}
			const named: null | FoundEpisode =
				!tmdbId &&
				seriesName &&
				episodeName &&
				seasonNumber !== undefined &&
				episodeNumber !== undefined
					? yield* findEpisodeByName(host, access, {
							seriesName,
							episodeName,
							seasonNumber,
							episodeNumber,
						})
					: null;
			return named ?? (yield* findTmdbShowByTvdbEpisode(host, access, ids.tvdb));
		}),
	);
});
