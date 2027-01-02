import { defineQuery } from "@ryot-io/plugin-backend-sdk/query";
import { Effect } from "@ryot-io/plugin-kit/effect";

import { resolveEpisodeQuery } from "../../shared/integration-operations";
import { resolveMember, resolveShowEpisode } from "../lib/episode-resolution";
import { MediaSandboxError } from "../lib/failures";

const requiredFields = {
	podcast: ["episodeNumber"],
	"show-season": ["seasonNumber"],
	"podcast-title": ["episodeTitle"],
	show: ["seasonNumber", "episodeNumber"],
} as const;

export default defineQuery({
	name: "Resolve episodes",
	slug: "resolve-episodes",
	title: "Resolve an episode",
	contract: resolveEpisodeQuery,
	description:
		"Look up an existing show season, show episode or podcast episode by its parent and number or exact title. Returns its entity ID, or null when no single visible match exists, without importing or changing entities.",
	run: (input, host) =>
		Effect.gen(function* () {
			const missing = requiredFields[input.kind].find((field) => input[field] === undefined);
			if (missing !== undefined) {
				return yield* new MediaSandboxError({
					message: `A ${input.kind} reference requires ${missing}`,
				});
			}
			const { kind, parentEntityId } = input;
			const entityId =
				kind === "show"
					? (yield* resolveShowEpisode(
							{
								showEntityId: parentEntityId,
								seasonNumber: input.seasonNumber ?? 0,
								episodeNumber: input.episodeNumber ?? 0,
							},
							host.executeRyotql,
						)).entityId
					: yield* resolveMember({ ...input, kind }, host.executeRyotql);
			return { items: [{ entityId }] };
		}),
});
