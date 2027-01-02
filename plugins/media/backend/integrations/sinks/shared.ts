import type { ScriptHost } from "@ryot-io/plugin-backend-sdk/core";
import { asRecord, firstPathText, pathValue } from "@ryot-io/plugin-backend-sdk/wire";
import { Effect, Schema } from "@ryot-io/plugin-kit/effect";

import { catalogMessage } from "../../../shared/messages.generated";
import type { ImportShowEpisodeRef } from "../../imports/schemas";
import type { FoundEpisode } from "../../lib/tmdb-episode";
import {
	failureResult,
	nestedNumber,
	nestedString,
	progressPercent,
	progressResult,
	showEpisodeRef,
	truthy,
} from "../shared";

export type ShowLookupHost = Pick<
	ScriptHost,
	"log" | "httpCall" | "getCachedValue" | "setCachedValue" | "getPluginConfig"
>;

const jellyfinCompletion = (payload: unknown) => {
	const event = (
		nestedString(payload, ["NotificationType"]) ?? nestedString(payload, ["Event"])
	)?.toLowerCase();
	return (
		event === "markplayed" ||
		truthy(pathValue(payload, ["PlayedToCompletion"])) ||
		truthy(pathValue(payload, ["Item", "PlayedToCompletion"]))
	);
};

/** How far someone got in the title that `title` identifies among an integration's deliveries. */
export type PlaybackPosition = { readonly percent: number; readonly title: readonly unknown[] };

type MediaServerProvider = "Emby" | "Jellyfin";

type MediaServer = {
	readonly database: "tmdb" | "tvdb";
	readonly provider: MediaServerProvider;
	readonly findShow: (
		payload: unknown,
	) => Effect.Effect<null | FoundEpisode, { readonly message: string }>;
};

/** The ID a payload gives its episode, never the one of the show. */
export const episodeProviderId = (payload: unknown, database: "imdb" | "tmdb" | "tvdb") =>
	firstPathText(payload, [
		["Item", "ProviderIds", database],
		["ProviderIds", database],
		[`Provider_${database}`],
		[database],
	]);

export const episodeTitle = (payload: unknown) =>
	firstPathText(payload, [
		["Item", "EpisodeTitle"],
		["Item", "Name"],
		["EpisodeTitle"],
		["Name"],
		["Title"],
	]);

const mediaServerUser = (payload: unknown) =>
	firstPathText(payload, [["NotificationUsername"], ["Username"], ["User", "Name"]]);

const movieId = (payload: unknown, database: MediaServer["database"]) =>
	nestedString(payload, [`Provider_${database}`, database]);

const mediaServerLabel = (payload: unknown, lot: "show" | "movie") =>
	nestedString(payload, lot === "show" ? ["SeriesName", "Name", "Title"] : ["Name", "Title"]);

/** The play a payload reports, or the failure of a payload that reports none. */
const readPlayback = (provider: MediaServerProvider, payload: unknown) => {
	const completed = provider === "Jellyfin" && jellyfinCompletion(payload);
	const itemType = (
		firstPathText(payload, [["ItemType"], ["Item", "Type"]]) ??
		(provider === "Emby" ? nestedString(payload, ["ItemType", "Type", "MediaType"]) : undefined)
	)?.toLowerCase();
	if (itemType !== "movie" && itemType !== "episode") {
		return failureResult(catalogMessage("integration.webhook.unsupported-media", { provider }));
	}
	const percent = completed
		? 100
		: progressPercent(
				nestedNumber(
					payload,
					provider === "Jellyfin" ? ["PlaybackPositionTicks", "PositionTicks"] : ["PositionTicks"],
				),
				nestedNumber(payload, ["RunTimeTicks"]),
			);
	if (percent === undefined) {
		return failureResult(catalogMessage("integration.webhook.missing-timing", { provider }));
	}
	if (itemType === "movie") {
		return { percent, lot: "movie" as const };
	}
	const episode = showEpisodeRef(
		nestedNumber(payload, [
			"ParentIndexNumber",
			"SeasonNumber",
			"SeasonNumber00",
			"SeasonNumber000",
		]),
		nestedNumber(payload, ["IndexNumber", "EpisodeNumber", "EpisodeNumber00", "EpisodeNumber000"]),
		{
			title: episodeTitle(payload),
			aired: firstPathText(payload, [["Item", "PremiereDate"], ["PremiereDate"]]),
			ids: {
				imdb: episodeProviderId(payload, "imdb"),
				tmdb: episodeProviderId(payload, "tmdb"),
				tvdb: episodeProviderId(payload, "tvdb"),
			},
		},
	);
	return episode
		? { percent, episode, lot: "show" as const }
		: failureResult(catalogMessage("integration.webhook.missing-episode", { provider }));
};

/** The episode, with its TMDB ID when finding the show also named it. */
export const foundEpisode = (
	episode: undefined | ImportShowEpisodeRef,
	{ episodeId }: FoundEpisode,
): undefined | ImportShowEpisodeRef =>
	episode && episodeId !== undefined
		? {
				...episode,
				identity: { ...episode.identity, ids: { ...episode.identity?.ids, tmdb: episodeId } },
			}
		: episode;

const decodePayload = Schema.decodeEffect(Schema.fromJsonString(Schema.Unknown));

/** Everything a payload may name its show by, or null when it names none. */
const showIdentity = (payload: unknown) => {
	const names = [
		mediaServerLabel(payload, "show"),
		firstPathText(payload, [["ItemId"], ["Item", "Id"]]),
		...[
			["ProviderIds"],
			["SeriesProviderIds"],
			["Item", "ProviderIds"],
			["Series", "ProviderIds"],
			["Item", "SeriesProviderIds"],
		].map((path) => asRecord(pathValue(payload, path)) ?? undefined),
		...["tmdb", "tvdb", "imdb"].flatMap((database) => [
			nestedString(payload, [`Provider_${database}`, database]),
			nestedString(payload, [`SeriesProvider_${database}`, `SeriesProvider${database}`]),
		]),
	];
	return names.some((name) => name !== undefined) ? names : null;
};

/** The position a delivery reports, or null when it names no title the sink could record. */
export const mediaServerPosition = (
	{ provider, database }: Pick<MediaServer, "database" | "provider">,
	rawBody: string,
) =>
	decodePayload(rawBody).pipe(
		Effect.map((payload): null | PlaybackPosition => {
			const playback = readPlayback(provider, payload);
			if (!("lot" in playback)) {
				return null;
			}
			const { lot, percent, episode } = playback;
			const identity =
				lot === "show" ? showIdentity(payload) : (movieId(payload, database) ?? null);
			return identity === null
				? null
				: { percent, title: [lot, identity, episode, mediaServerUser(payload)] };
		}),
	);

export const parseMediaServer = (
	{ database, findShow, provider }: MediaServer,
	rawBody: string,
	occurredAt: string,
) =>
	decodePayload(rawBody).pipe(
		Effect.flatMap((payload) =>
			Effect.gen(function* () {
				const playback = readPlayback(provider, payload);
				if (!("lot" in playback)) {
					return playback;
				}
				const { lot, percent, episode } = playback;
				const found =
					lot === "show"
						? yield* findShow(payload).pipe(
								Effect.orElseSucceed(() =>
									failureResult(
										catalogMessage("integration.webhook.lookup-failed", {
											provider,
											database: database.toUpperCase(),
										}),
										"provider_resolution",
									),
								),
							)
						: movieId(payload, database);
				if (found && typeof found === "object" && "failures" in found) {
					return found;
				}
				if (!found) {
					return failureResult(
						provider === "Emby" && lot === "show"
							? catalogMessage("integration.webhook.lookup-failed", { provider, database: "TMDB" })
							: catalogMessage("integration.webhook.missing-identifier", {
									provider,
									database: database.toUpperCase(),
								}),
						lot === "show" ? "provider_resolution" : "input_transformation",
					);
				}
				const id = typeof found === "string" ? found : found.showId;
				return progressResult({
					lot,
					database,
					occurredAt,
					externalId: id,
					consumedOn: provider,
					progressPercent: percent,
					label: mediaServerLabel(payload, lot) ?? id,
					episode: typeof found === "string" ? episode : foundEpisode(episode, found),
				});
			}),
		),
		Effect.orElseSucceed(() =>
			failureResult(catalogMessage("integration.webhook.invalid-payload", { provider })),
		),
	);
