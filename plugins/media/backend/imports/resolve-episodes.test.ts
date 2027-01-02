import { describe, expect } from "bun:test";

import { defineSandboxTestHost, runSandboxTestScript } from "@ryot-io/plugin-backend-sdk/testing";
import { Effect } from "@ryot-io/plugin-kit/effect";
import { it } from "@ryot-io/testing/effect-test";

import { execution } from "../../tests/backend/automations/automation-test-utils";
import { recordingEpisodeQueries } from "../../tests/backend/episode-queries";
import importStep from "./resolve-episodes.sandbox";

describe("resolve imported episodes step", () => {
	it.live("resolves each reference on its own and echoes each caller index with its result", () =>
		Effect.gen(function* () {
			const { documents, executeRyotql } = recordingEpisodeQueries([
				[{ seasonNumber: 2, episodeNumber: 3, entityId: "episode-1" }],
				[],
				[{ entityId: "episode-2" }, { entityId: "episode-3" }],
				[{ entityId: "episode-4" }],
				[{ entityId: "episode-5" }],
			]);
			const host = defineSandboxTestHost(importStep.manifest, { executeRyotql });

			expect(
				yield* runSandboxTestScript(
					importStep,
					{
						refs: [
							{ index: 7, kind: "show", seasonNumber: 2, episodeNumber: 3, showEntityId: "show-1" },
							{
								index: 4,
								kind: "show",
								seasonNumber: 2,
								episodeNumber: 99,
								showEntityId: "show-1",
							},
							{ index: 2, kind: "podcast", episodeNumber: 1, podcastEntityId: "podcast-1" },
							{ index: 9, kind: "podcast", episodeNumber: 7, podcastEntityId: "podcast-1" },
							{
								index: 11,
								kind: "podcast-title",
								episodeTitle: "Pilot",
								podcastEntityId: "podcast-1",
							},
						],
					},
					host,
					execution,
				),
			).toEqual({
				output: {
					results: [
						{ index: 7, confirmed: false, entityId: "episode-1" },
						{ index: 4, entityId: null, confirmed: false },
						{ index: 2, entityId: null, confirmed: false },
						{ index: 9, confirmed: true, entityId: "episode-4" },
						{ index: 11, confirmed: true, entityId: "episode-5" },
					],
				},
			});
			expect(documents).toHaveLength(5);
		}),
	);
});
