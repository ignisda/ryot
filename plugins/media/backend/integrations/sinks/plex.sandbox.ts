import { defineOperation } from "@ryot-io/plugin-backend-sdk/operation";
import { Effect } from "@ryot-io/plugin-kit/effect";

import { catalogMessage } from "../../../shared/messages.generated";
import { cachedEpisode, searchTmdbShow } from "../../lib/tmdb-episode";
import { getTmdbAccess } from "../../lib/vendors/tmdb";
import { captureSinkRecords } from "../artifacts";
import { IntegrationArtifactOutput } from "../schemas";
import { failureResult, progressResult, SinkInput, type WebhookDelivery } from "../shared";
import { readPlexPayload, readPlexPlayback } from "./plex-playback";
import { foundEpisode, type ShowLookupHost } from "./shared";

const definitionSlug = "integration.plex-sink";

export const collectPlex = Effect.fnUntraced(function* (
	delivery: WebhookDelivery,
	occurredAt: string,
	host: ShowLookupHost,
) {
	const payload = yield* readPlexPayload(delivery).pipe(Effect.result);
	if (payload._tag === "Failure") {
		return payload.failure;
	}
	const parsed = readPlexPlayback(payload.success);
	if (!("lot" in parsed)) {
		return parsed;
	}
	if (parsed.lot === "movie") {
		return progressResult({
			occurredAt,
			lot: "movie",
			consumedOn: "Plex",
			label: parsed.label,
			externalId: parsed.id,
			progressPercent: parsed.percent,
		});
	}
	const { label, episode, locator, percent } = parsed;
	return yield* cachedEpisode(host, `tmdb-episode-show:${episode.tmdbId}`, true, () =>
		getTmdbAccess(host).pipe(Effect.flatMap((access) => searchTmdbShow(host, access, episode))),
	).pipe(
		Effect.map((found) =>
			found
				? progressResult({
						label,
						occurredAt,
						lot: "show",
						consumedOn: "Plex",
						externalId: found.showId,
						progressPercent: percent,
						episode: foundEpisode(locator, found),
					})
				: failureResult(
						catalogMessage("integration.webhook.lookup-failed", {
							provider: "Plex",
							database: "TMDB",
						}),
						"provider_resolution",
					),
		),
		Effect.orElseSucceed(() =>
			failureResult(
				catalogMessage("integration.webhook.lookup-failed", { provider: "Plex", database: "TMDB" }),
				"provider_resolution",
			),
		),
	);
});

export default defineOperation({
	input: SinkInput,
	name: "Plex sink",
	slug: definitionSlug,
	output: IntegrationArtifactOutput,
	run: (input, host) =>
		captureSinkRecords(definitionSlug, input, (delivery, receivedAt) =>
			collectPlex(delivery, receivedAt, host),
		),
});
