import { readWebhookDelivery } from "@ryot-io/plugin-backend-sdk/imports";
import { defineOperation } from "@ryot-io/plugin-backend-sdk/operation";
import { asRecord } from "@ryot-io/plugin-backend-sdk/wire";
import { Effect } from "@ryot-io/plugin-kit/effect";

import { catalogMessage } from "../../../shared/messages.generated";
import { getTmdbAccess } from "../../lib/vendors/tmdb";
import { captureSinkRecords } from "../artifacts";
import { IntegrationArtifactOutput } from "../schemas";
import { emptyResult, failureResult, progressResult, SinkInput } from "../shared";
import { plexUser, readPlexPayload, readPlexPlayback } from "./plex-playback";
import { cachedShow } from "./shared";
import { searchTmdbShow } from "./tmdb-episode";

const definitionSlug = "integration.plex-sink";

export default defineOperation({
	input: SinkInput,
	name: "Plex sink",
	slug: definitionSlug,
	output: IntegrationArtifactOutput,
	run: (input, host) =>
		captureSinkRecords(definitionSlug, input, (occurredAt) =>
			Effect.gen(function* () {
				const delivery = yield* readWebhookDelivery;
				const integration = yield* host.getCurrentIntegration();
				const payload = yield* readPlexPayload(delivery).pipe(Effect.result);
				if (payload._tag === "Failure") {
					return payload.failure;
				}
				const settings = asRecord(integration.providerSpecifics);
				const username =
					typeof settings?.["username"] === "string" ? settings["username"].trim() : "";
				if (username && plexUser(payload.success) !== username) {
					return emptyResult();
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
				return yield* cachedShow(host, `tmdb-episode-show:${episode.episodeId}`, true, () =>
					getTmdbAccess(host).pipe(
						Effect.flatMap((access) => searchTmdbShow(host, access, episode)),
					),
				).pipe(
					Effect.map((showId) =>
						showId
							? progressResult({
									label,
									occurredAt,
									lot: "show",
									episode: locator,
									externalId: showId,
									consumedOn: "Plex",
									progressPercent: percent,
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
							catalogMessage("integration.webhook.lookup-failed", {
								provider: "Plex",
								database: "TMDB",
							}),
							"provider_resolution",
						),
					),
				);
			}),
		),
});
