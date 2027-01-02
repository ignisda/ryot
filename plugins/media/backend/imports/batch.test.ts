import { expect } from "bun:test";

import { genericImportChunkSchema } from "@ryot-io/plugin-backend-sdk/imports";
import { makeWorkflowReplayHost } from "@ryot-io/plugin-backend-sdk/testing";
import { defineWorkflow, Effect } from "@ryot-io/plugin-backend-sdk/workflow";
import type { WorkflowReplayJournalEntry } from "@ryot-io/plugin-backend-sdk/workflow/protocol";
import { Schema } from "@ryot-io/plugin-kit/effect";
import { assert } from "@ryot-io/testing/assert";
import { it } from "@ryot-io/testing/effect-test";

import { FindEpisodesInput, ResolveEpisodesInput } from "../../shared/integration-operations";
import { catalogMessage } from "../../shared/messages.generated";
import { MediaImportPopulationWorkflowInput } from "../contracts/workflows";
import { runMediaImportBatch } from "./batch";
import { createMediaImportChunk } from "./chunks";
import { importEntityRefIdentifier } from "./groups";
import { mediaCopyOperationId } from "./identity";
import { mediaImportTestCommand } from "./ingestion.test-support";
import { MediaImportAdapterBatch, MediaImportWriteChunkActivityInput } from "./schemas";

const makeWorkflow = (integrationId?: string) =>
	defineWorkflow({
		slug: "test.media-batch",
		name: "Media batch test",
		input: MediaImportAdapterBatch,
		output: Schema.Struct({ chunkHandles: Schema.Array(Schema.String) }),
		run: (batch, replay) =>
			Effect.gen(function* () {
				return {
					output: yield* runMediaImportBatch(replay, {
						batch,
						runId: "run",
						batchIndex: 0,
						...(integrationId === undefined ? {} : { integrationId }),
						command: mediaImportTestCommand(),
					}),
				};
			}),
	});

it.live.each([
	{ entityId: "episode-1", integrationId: "integration" },
	{ entityId: null, integrationId: "integration" },
	{ entityId: "episode-1", integrationId: undefined },
])(
	"applies podcast resolution and namespaces manual import identity: %s",
	({ entityId, integrationId }) =>
		Effect.gen(function* () {
			const workflow = makeWorkflow(integrationId);
			const journal: WorkflowReplayJournalEntry[] = [];
			const input: typeof MediaImportAdapterBatch.Type = {
				failures: [],
				totalItems: 1,
				shortVideos: [],
				recordedCopies: [],
				entityGroups: [
					{
						itemIndex: 7,
						collectionMemberships: [],
						entityRef: {
							kind: "resolved",
							externalId: "42",
							sourceLabel: "Podcast",
							entitySchemaSlug: "podcast",
							providerSlug: "podcast.itunes",
						},
						events: [
							{
								sourceItemIndex: 7,
								eventSchemaSlug: "progress",
								operationId: "source-episode",
								occurredAt: "2026-01-01T00:00:00.000Z",
								properties: { progressPercent: 42, consumedOn: ["audiobookshelf"] },
								unresolvedEpisode: { type: "podcast-title", episodeTitle: "Pilot" },
								attribution: {
									recordId: "episode",
									sourceLabel: "Podcast",
									sourceIdentifier: "podcast/episode",
								},
							},
						],
					},
				],
			};
			let resolved = false;
			let written = false;
			for (;;) {
				const envelope = yield* workflow.run(input, makeWorkflowReplayHost(journal), {
					metadata: {},
					sandboxScriptId: "batch-test",
				});
				if (envelope.state !== "pending") {
					expect(envelope.state).toBe("completed");
					break;
				}
				const request = envelope.requests[journal.length];
				assert(request);
				if (request.kind === "child") {
					expect(request.args.workflowSlug).toBe("media-import-population");
					journal.push({
						request,
						value: { results: [{ index: 0, status: "completed", entityId: "podcast-1" }] },
					});
					continue;
				}
				assert(request.kind === "activity");
				if (request.args.scriptSlug === "import.resolve-episodes") {
					expect(request.args.input).toEqual({
						refs: [
							{
								index: 0,
								kind: "podcast-title",
								episodeTitle: "Pilot",
								podcastEntityId: "podcast-1",
							},
						],
					});
					resolved = true;
					journal.push({
						request,
						value: { results: [{ index: 0, entityId, confirmed: entityId !== null }] },
					});
				} else {
					expect(request.args.scriptSlug).toBe("import.write-chunks");
					expect(request.args.input).toMatchObject(
						entityId
							? {
									failures: [],
									entityGroups: [
										{
											events: [
												{
													subjectEntityId: entityId,
													operationId: "source-episode",
													subjectEntitySchemaSlug: "podcast-episode",
													properties: {
														progressPercent: 42,
														consumedOn: ["audiobookshelf"],
														...(integrationId === undefined
															? { sourceRun: "run:source-episode" }
															: {}),
													},
												},
											],
										},
									],
								}
							: {
									entityGroups: [{ events: [] }],
									failures: [
										{
											stage: "provider_resolution",
											operationId: "source-episode",
											detail: catalogMessage("import-failure.unresolved-podcast-episode", {
												episode: "Pilot",
											}),
										},
									],
								},
					);
					written = true;
					journal.push({ request, value: { chunkHandles: ["chunk"] } });
				}
			}
			expect(resolved && written).toBe(true);
		}),
);

const episodeCopy = (sourceId: string, seasonNumber: number) => ({
	sourceId,
	details: {},
	source: "jellyfin",
	operationId: mediaCopyOperationId({ sourceId, source: "jellyfin" }),
	unresolvedEpisode: { seasonNumber, episodeNumber: 1, type: "show" as const },
});

it.live(
	"reports an unmatched episode copy beside a matched one without clashing write identities",
	() =>
		Effect.gen(function* () {
			const workflow = makeWorkflow("integration");
			const journal: WorkflowReplayJournalEntry[] = [];
			const input: typeof MediaImportAdapterBatch.Type = {
				failures: [],
				totalItems: 1,
				shortVideos: [],
				recordedCopies: [],
				entityGroups: [
					{
						events: [],
						itemIndex: 3,
						collectionMemberships: [],
						copies: [episodeCopy("unmatched", 9), episodeCopy("matched", 1)],
						entityRef: {
							kind: "resolved",
							externalId: "1399",
							entitySchemaSlug: "show",
							providerSlug: "show.tmdb",
							sourceLabel: "Synthetic Show",
						},
					},
				],
			};
			for (;;) {
				const envelope = yield* workflow.run(input, makeWorkflowReplayHost(journal), {
					metadata: {},
					sandboxScriptId: "batch-test",
				});
				if (envelope.state !== "pending") {
					expect(envelope.state).toBe("completed");
					break;
				}
				const request = envelope.requests[journal.length];
				assert(request);
				if (request.kind === "child") {
					journal.push({
						request,
						value: { results: [{ index: 0, entityId: "show-1", status: "completed" }] },
					});
					continue;
				}
				assert(request.kind === "activity");
				if (request.args.scriptSlug === "import.resolve-episodes") {
					journal.push({
						request,
						value: {
							results: [
								{ index: 0, entityId: null, confirmed: false },
								{ index: 1, confirmed: false, entityId: "episode-1-1" },
							],
						},
					});
					continue;
				}
				const chunk = yield* Schema.decodeEffect(genericImportChunkSchema)(
					createMediaImportChunk(
						yield* Schema.decodeUnknownEffect(MediaImportWriteChunkActivityInput)(
							request.args.input,
						),
						"source-key",
					),
				);
				expect(chunk.failures.map(({ operationId }) => operationId)).toEqual([
					mediaCopyOperationId({ source: "jellyfin", sourceId: "unmatched" }),
				]);
				expect(chunk.items[0]?.relationships.at(-1)).toMatchObject({
					targetAlias: "copy-target:0",
					operationId: mediaCopyOperationId({ source: "jellyfin", sourceId: "matched" }),
				});
				journal.push({ request, value: { chunkHandles: ["chunk"] } });
			}
		}),
);

const watchedEpisode = (
	operationId: string,
	tvdb: string,
	episodeNumber: number,
	ids: { tmdb?: string } = {},
) => ({
	operationId,
	properties: {},
	sourceItemIndex: 0,
	eventSchemaSlug: "progress",
	occurredAt: "2026-01-01T00:00:00.000Z",
	attribution: { sourceLabel: "Show", recordId: operationId, sourceIdentifier: "show" },
	unresolvedEpisode: {
		episodeNumber,
		seasonNumber: 1,
		type: "show" as const,
		identity: { ids: { ...ids, tvdb } },
	},
});
const watchedShow = (
	itemIndex: number,
	externalId: string,
	events: ReturnType<typeof watchedEpisode>[],
	providerSlug = "show.tmdb",
	collectionMemberships: { collectionName: string }[] = [],
) => ({
	events,
	itemIndex,
	collectionMemberships,
	entityRef: {
		externalId,
		providerSlug,
		sourceLabel: "Show",
		entitySchemaSlug: "show",
		kind: "resolved" as const,
	},
});

it.live("files plays under the show their episode IDs belong to, and keeps the rest", () =>
	Effect.gen(function* () {
		const workflow = makeWorkflow("integration");
		const journal: WorkflowReplayJournalEntry[] = [];
		const many = Array.from({ length: 21 }, (_, index) =>
			watchedEpisode(`many-${index}`, `unlinked-${index}`, index + 1),
		);
		const input: typeof MediaImportAdapterBatch.Type = {
			failures: [],
			totalItems: 5,
			shortVideos: [],
			recordedCopies: [],
			entityGroups: [
				watchedShow(0, "1", [watchedEpisode("moved", "700", 1, { tmdb: "stale" })]),
				watchedShow(1, "1", [
					watchedEpisode("moved-too", "700", 1),
					watchedEpisode("stays", "unlinked", 2),
					watchedEpisode("missing", "800", 3),
				]),
				watchedShow(2, "3", many),
				watchedShow(3, "4", [watchedEpisode("on-tvdb", "700", 5)], "show.tvdb"),
				watchedShow(4, "1", [watchedEpisode("collected", "700", 1)], "show.tmdb", [
					{ collectionName: "Favorites" },
				]),
			],
		};
		const lookups: number[] = [];
		const populated: unknown[] = [];
		let written: null | typeof MediaImportWriteChunkActivityInput.Type = null;
		for (;;) {
			const envelope = yield* workflow.run(input, makeWorkflowReplayHost(journal), {
				metadata: {},
				sandboxScriptId: "batch-test",
			});
			if (envelope.state !== "pending") {
				expect(envelope.state).toBe("completed");
				break;
			}
			const request = envelope.requests[journal.length];
			assert(request);
			if (request.kind === "child") {
				const { items } = yield* Schema.decodeUnknownEffect(MediaImportPopulationWorkflowInput)(
					request.args.input,
				);
				populated.push(items.map(({ externalId }) => externalId));
				journal.push({
					request,
					value: {
						results: items.map(({ index, externalId }) => ({
							index,
							status: "completed",
							entityId: `show-${externalId}`,
						})),
					},
				});
				continue;
			}
			assert(request.kind === "activity");
			if (request.args.scriptSlug === "import.resolve-episodes") {
				const { refs } = yield* Schema.decodeUnknownEffect(ResolveEpisodesInput)(
					request.args.input,
				);
				journal.push({
					request,
					value: {
						results: refs.map((ref) => {
							assert(ref.kind === "show");
							if (ref.externalId === "700") {
								return { index: ref.index, confirmed: false, entityId: "tvdb-episode" };
							}
							const known = ref.externalId === "7000";
							return {
								index: ref.index,
								confirmed: known,
								entityId: known ? "found" : `${ref.showEntityId}-${ref.episodeNumber}`,
							};
						}),
					},
				});
			} else if (request.args.scriptSlug === "import.find-episodes") {
				const { episodes } = yield* Schema.decodeUnknownEffect(FindEpisodesInput)(
					request.args.input,
				);
				lookups.push(episodes.length);
				journal.push({
					request,
					value: {
						episodes: episodes.flatMap(({ tvdb, index }) =>
							tvdb === "700" || tvdb === "800"
								? [{ index, showId: "2", episodeId: `${tvdb}0` }]
								: [],
						),
					},
				});
			} else {
				written = yield* Schema.decodeUnknownEffect(MediaImportWriteChunkActivityInput)(
					request.args.input,
				);
				journal.push({ request, value: { chunkHandles: ["chunk"] } });
			}
		}
		expect(lookups).toEqual([20, 6]);
		expect(populated).toEqual([["1", "1", "3", "4", "1"], ["2"]]);
		assert(written);
		expect(written.failures.map(({ operationId }) => operationId)).toEqual(["missing"]);
		expect(written.populationResults).toMatchObject([
			{ entityId: "show-2" },
			{ entityId: "show-1" },
			{ entityId: "show-3" },
			{ entityId: "show-4" },
			{ entityId: "show-1" },
		]);
		expect(
			written.entityGroups.map(({ entityRef }) => importEntityRefIdentifier(entityRef)),
		).toEqual(["2", "1", "3", "4", "1"]);
		expect(
			written.entityGroups
				.slice(0, 2)
				.flatMap(({ events }) => events.map((event) => event.subjectEntityId)),
		).toEqual(["found", "found", "show-1-2"]);
		expect(written.entityGroups[2]?.events).toHaveLength(21);
		expect(written.entityGroups[3]?.events[0]?.subjectEntityId).toBe("tvdb-episode");
		expect(written.entityGroups[4]?.events[0]?.subjectEntityId).toBe("found");
	}),
);

const play = (operationId: string, openFor: null | number) => ({
	openFor,
	operationId,
	properties: {},
	sourceItemIndex: 0,
	eventSchemaSlug: "complete",
	occurredAt: "2026-01-01T00:00:00.000Z",
	attribution: { sourceLabel: "Video", recordId: operationId, sourceIdentifier: "video" },
	unlessPlayedIn: { endsAt: Date.parse("2026-01-02"), startsAt: Date.parse("2026-01-01") },
});
const watched = (externalId: string, ...durations: (null | number)[]) => ({
	itemIndex: 0,
	collectionMemberships: [],
	events: durations.map((duration, index) => play(`${externalId}-${index + 1}`, duration)),
	entityRef: {
		externalId,
		sourceLabel: externalId,
		kind: "resolved" as const,
		entitySchemaSlug: "video",
		providerSlug: "video.youtube",
	},
});
const saved = (identifierValue: string) => ({
	events: [],
	itemIndex: 0,
	collectionMemberships: [{ collectionName: "Saved" }],
	entityRef: {
		identifierValue,
		kind: "unresolved" as const,
		sourceLabel: identifierValue,
		identifierType: "youtube-item",
		entitySchemaSlug: "video-or-music",
	},
});

it.live(
	"looks up only the titles that stay after unfinished plays and unwanted ones are left out",
	() =>
		Effect.gen(function* () {
			const workflow = makeWorkflow();
			const journal: WorkflowReplayJournalEntry[] = [];
			const input: typeof MediaImportAdapterBatch.Type = {
				failures: [],
				totalItems: 8,
				shortVideos: [],
				recordedCopies: [],
				entityGroups: [
					watched("skipped", 60, null),
					watched("live", 9000),
					watched("unknown", 9000),
					watched("removed", 9000, null),
					watched("rewatched", 59, 60, null),
					saved("song"),
					saved("unwanted"),
					saved("gone"),
				],
			};
			let chunk: null | typeof genericImportChunkSchema.Type = null;
			for (;;) {
				const envelope = yield* workflow.run(input, makeWorkflowReplayHost(journal), {
					metadata: {},
					sandboxScriptId: "batch-test",
				});
				if (envelope.state !== "pending") {
					expect(envelope.state).toBe("completed");
					break;
				}
				const request = envelope.requests[journal.length];
				assert(request);
				if (request.kind === "child") {
					expect(request.args.input).toMatchObject({
						items: [{ externalId: "rewatched" }, { externalId: "song-id" }],
					});
					journal.push({
						request,
						value: {
							results: [
								{ index: 0, entityId: "video-1", status: "completed" },
								{ index: 1, entityId: "song-1", status: "completed" },
							],
						},
					});
					continue;
				}
				assert(request.kind === "activity");
				if (request.args.scriptSlug === "import.youtube-formats") {
					journal.push({
						request,
						value: {
							formats: [
								["removed", null],
								["live", { duration: null, isShort: false }],
								["skipped", { duration: 30, isShort: true }],
								["rewatched", { duration: 60, isShort: false }],
							],
						},
					});
				} else if (request.args.scriptSlug === "import.youtube-resolution") {
					journal.push({
						request,
						value: {
							results: [
								{
									index: 1,
									entityRef: {
										kind: "resolved",
										sourceLabel: "Song",
										externalId: "song-id",
										entitySchemaSlug: "music",
										providerSlug: "music.youtube-music",
									},
								},
								{ index: 2, leftOut: true, entityRef: null },
								{ index: 3, entityRef: null },
							],
						},
					});
				} else {
					chunk = createMediaImportChunk(
						yield* Schema.decodeUnknownEffect(MediaImportWriteChunkActivityInput)(
							request.args.input,
						),
					);
					journal.push({ request, value: { chunkHandles: ["chunk"] } });
				}
			}
			assert(chunk);
			expect(chunk.items.map(({ events }) => events.map(({ operationId }) => operationId))).toEqual(
				[["rewatched-2"], []],
			);
			expect(
				chunk.failures.map(({ stage, operationId, sourceIdentifier }) => ({
					stage,
					operationId,
					sourceIdentifier,
				})),
			).toEqual([
				{ stage: "source_fetch", operationId: "unknown-1", sourceIdentifier: "video" },
				{ operationId: "removed-1", sourceIdentifier: "video", stage: "provider_resolution" },
				{ operationId: "removed-2", sourceIdentifier: "video", stage: "provider_resolution" },
				{
					sourceIdentifier: "gone",
					stage: "provider_resolution",
					operationId: '["media",0,"entity"]',
				},
			]);
		}),
);
