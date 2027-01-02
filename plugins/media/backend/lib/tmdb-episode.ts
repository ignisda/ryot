import type { ScriptHost } from "@ryot-io/plugin-backend-sdk/core";
import { asRecord, numberValue, stringValue } from "@ryot-io/plugin-backend-sdk/wire";
import { Effect, Schema } from "@ryot-io/plugin-kit/effect";

import type { FindEpisodesInput } from "../../shared/integration-operations";
import { isNotFound } from "./host";
import { recordsValue } from "./records";
import { getOptionalTmdbAccess, type TmdbAccess, tmdbGet, type TmdbHost } from "./vendors/tmdb";
import { findTvdbSeriesId, type TvdbHost } from "./vendors/tvdb";

/** The TMDB show an episode belongs to, with the episode when the lookup also named it. */
export type FoundEpisode = { readonly showId: string; readonly episodeId?: string | undefined };

type EpisodeExternalIds = {
	readonly imdb?: string | undefined;
	readonly tvdb?: string | undefined;
};

type WantedEpisode = {
	readonly ids: EpisodeExternalIds;
	readonly tmdbId: string | undefined;
	readonly seriesName: string | undefined;
	readonly seasonNumber: number | undefined;
};

const tmdbId = (value: unknown) => {
	const id = numberValue(value);
	return id === null ? undefined : String(Math.trunc(id));
};

/** Looks an episode up once a day, remembering that there is none only when `rememberMiss` is set. */
export const cachedEpisode = Effect.fnUntraced(function* <Failure, Requirements>(
	host: Pick<ScriptHost, "getCachedValue" | "setCachedValue">,
	cacheKey: string,
	rememberMiss: boolean,
	lookup: () => Effect.Effect<null | FoundEpisode, Failure, Requirements>,
) {
	const cached = asRecord(
		yield* host.getCachedValue(cacheKey).pipe(Effect.orElseSucceed(() => null)),
	);
	const showId = stringValue(cached?.["showId"]);
	if (showId) {
		return { showId, episodeId: stringValue(cached?.["episodeId"]) ?? undefined };
	}
	if (cached && rememberMiss) {
		return null;
	}
	const found = yield* lookup();
	if (rememberMiss || found) {
		yield* host
			.setCachedValue(
				cacheKey,
				{ showId: found?.showId ?? null, episodeId: found?.episodeId ?? null },
				24 * 60 * 60,
			)
			.pipe(Effect.ignore);
	}
	return found;
});

const findByExternalId = (host: TmdbHost, access: TmdbAccess, id: string, source: string) =>
	tmdbGet(host, `/find/${encodeURIComponent(id)}`, { external_source: source }, access);

/** The TMDB episode that carries one of these IDs, in whatever show TMDB files it. */
const findTmdbEpisode = Effect.fnUntraced(function* (
	host: TmdbHost,
	access: TmdbAccess,
	{ imdb, tvdb }: EpisodeExternalIds,
) {
	for (const [id, source] of [
		[imdb, "imdb_id"],
		[tvdb, "tvdb_id"],
	] as const) {
		if (!id) {
			continue;
		}
		const found = yield* findByExternalId(host, access, id, source);
		const episode = recordsValue(found["tv_episode_results"])[0];
		const showId = tmdbId(episode?.["show_id"]);
		if (showId) {
			return { showId, episodeId: tmdbId(episode?.["id"]) };
		}
	}
	return null;
});

export const findTmdbShowByTvdbEpisode = Effect.fnUntraced(function* (
	host: TvdbHost,
	access: TmdbAccess,
	tvdbId: string | undefined,
) {
	if (!tvdbId) {
		return null;
	}
	const seriesId = yield* findTvdbSeriesId(host, tvdbId);
	if (seriesId === null) {
		return null;
	}
	const found = yield* findByExternalId(host, access, seriesId, "tvdb_id");
	const showId = tmdbId(recordsValue(found["tv_results"])[0]?.["id"]);
	return showId ? { showId } : null;
});

/** Finds an episode using TMDB alone: by its other IDs, or by its TMDB ID in the series' seasons. */
export const searchTmdbEpisode = Effect.fnUntraced(function* (
	host: TmdbHost,
	access: TmdbAccess,
	episode: WantedEpisode,
) {
	const found: null | FoundEpisode = yield* findTmdbEpisode(host, access, episode.ids);
	if (found) {
		return found;
	}
	if (episode.seriesName && episode.tmdbId && episode.seasonNumber !== undefined) {
		const search = yield* tmdbGet(host, "/search/tv", { query: episode.seriesName }, access);
		for (const show of recordsValue(search["results"]).slice(0, 5)) {
			const showId = tmdbId(show["id"]);
			if (!showId) {
				continue;
			}
			const season = yield* Effect.catchIf(
				tmdbGet(host, `/tv/${showId}/season/${episode.seasonNumber}`, {}, access),
				isNotFound,
				() => Effect.succeed(null),
			);
			if (
				recordsValue(season?.["episodes"]).some(
					(candidate) => tmdbId(candidate["id"]) === episode.tmdbId,
				)
			) {
				return { showId, episodeId: episode.tmdbId };
			}
		}
	}
	return null;
});

export const searchTmdbShow = Effect.fnUntraced(function* (
	host: TvdbHost,
	access: TmdbAccess,
	episode: WantedEpisode,
) {
	const found: null | FoundEpisode = yield* searchTmdbEpisode(host, access, episode);
	return found ?? (yield* findTmdbShowByTvdbEpisode(host, access, episode.ids.tvdb));
});

const encodeKey = Schema.encodeEffect(Schema.fromJsonString(Schema.Array(Schema.Unknown)));

/** Finds episodes on TMDB by the IDs other providers gave them, leaving out the ones it can't find. */
export const findEpisodes = Effect.fnUntraced(function* (
	episodes: (typeof FindEpisodesInput.Type)["episodes"],
	host: TvdbHost,
) {
	const found = yield* Effect.forEach(
		episodes,
		Effect.fnUntraced(
			function* ({ index, ...ids }) {
				const key = yield* encodeKey([ids.imdb ?? null, ids.tvdb ?? null]);
				const episode = yield* cachedEpisode(host, `tmdb-episode:${key}`, false, () =>
					getOptionalTmdbAccess(host).pipe(
						Effect.flatMap((access) => findTmdbEpisode(host, access, ids)),
					),
				);
				return episode?.episodeId === undefined
					? []
					: [{ index, showId: episode.showId, episodeId: episode.episodeId }];
			},
			Effect.catch((error) =>
				host
					.log([
						{
							level: "warning",
							message: "Episode lookup failed",
							attributes: { reason: error.message },
						},
					])
					.pipe(Effect.ignore, Effect.as([])),
			),
		),
		{ concurrency: 4 },
	);
	return found.flat();
});
