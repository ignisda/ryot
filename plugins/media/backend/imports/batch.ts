import type {
	ingestionArtifactsSchema,
	LifecycleCommand,
} from "@ryot-io/plugin-backend-sdk/imports";
import {
	defineOperationReference,
	defineWorkflowReference,
	Effect,
	type WorkflowStep,
} from "@ryot-io/plugin-backend-sdk/workflow";
import { Result, Schema } from "@ryot-io/plugin-kit/effect";

import {
	FindEpisodesInput,
	FindEpisodesOutput,
	ResolveEpisodesInput,
	ResolveEpisodesOutput,
} from "../../shared/integration-operations";
import {
	MediaImportPopulationWorkflowInput,
	MediaImportPopulationWorkflowOutput,
	MediaImportResolutionWorkflowInput,
	MediaImportResolutionWorkflowOutput,
} from "../contracts/workflows";
import { resolveGroupEpisodes } from "./episodes";
import { finalizeMediaGroups } from "./finalize";
import { onePlayPerSpan } from "./groups";
import type { MediaImportAdapterBatch } from "./schemas";
import { MediaImportWriteChunkActivityInput } from "./schemas";
import {
	countShortVideos,
	finishedPlays,
	isSourceTitle,
	resolveSourceTitles,
} from "./title-lookups";

export class MediaWorkflowError extends Schema.TaggedError<
	MediaWorkflowError,
	{ readonly brand: unique symbol }
>()("MediaWorkflowError", { message: Schema.String }) {}

const mediaImportResolutionActivitySlugByProvider = {
	"show.tmdb": "media-import-resolve.show.tmdb",
	"movie.tmdb": "media-import-resolve.movie.tmdb",
	"book.hardcover": "media-import-resolve.book.hardcover",
	"book.openlibrary": "media-import-resolve.book.openlibrary",
	"book.google-books": "media-import-resolve.book.google-books",
} as const;

const resolution = defineWorkflowReference({
	workflowSlug: "media-import-resolution",
	input: MediaImportResolutionWorkflowInput,
	output: MediaImportResolutionWorkflowOutput,
});

const population = defineWorkflowReference({
	workflowSlug: "media-import-population",
	input: MediaImportPopulationWorkflowInput,
	output: MediaImportPopulationWorkflowOutput,
});

const episodes = defineOperationReference({
	input: ResolveEpisodesInput,
	output: ResolveEpisodesOutput,
	operationSlug: "import.resolve-episodes",
});

const episodeFinder = defineOperationReference({
	input: FindEpisodesInput,
	output: FindEpisodesOutput,
	operationSlug: "import.find-episodes",
});

const chunkWriter = defineOperationReference({
	operationSlug: "import.write-chunks",
	input: MediaImportWriteChunkActivityInput,
	output: Schema.Struct({ chunkHandles: Schema.Array(Schema.String) }),
});

const resolutionCandidates = (entitySchemaSlug: string) =>
	Object.entries(mediaImportResolutionActivitySlugByProvider).flatMap(
		([providerSlug, operationSlug]) =>
			providerSlug.startsWith(`${entitySchemaSlug}.`) ? [{ providerSlug, operationSlug }] : [],
	);

type BatchStep =
	ReturnType<WorkflowStep["child"]> | ReturnType<typeof Effect.fail<MediaWorkflowError>>;

export function* runMediaImportBatch(
	step: WorkflowStep,
	input: {
		runId: string;
		batchIndex: number;
		integrationId?: string;
		command: LifecycleCommand;
		batch: typeof MediaImportAdapterBatch.Type;
		ingestionArtifacts?: typeof ingestionArtifactsSchema.Type;
	},
): Generator<BatchStep, { readonly chunkHandles: readonly string[] }, unknown> {
	const { batch, batchIndex, integrationId } = input;
	const plays = yield* finishedPlays(step, batchIndex, batch.entityGroups);
	const titles = yield* resolveSourceTitles(step, batchIndex, onePlayPerSpan(plays.groups));
	const resolutionItems = titles.groups.flatMap((group, index) =>
		group.entityRef.kind === "unresolved" && !isSourceTitle(group.entityRef.identifierType)
			? [
					{
						index,
						value: group.entityRef.identifierValue,
						identifierType: group.entityRef.identifierType,
						candidates: resolutionCandidates(group.entityRef.entitySchemaSlug),
					},
				]
			: [],
	);
	const resolutionOutput =
		resolutionItems.length > 0
			? yield* step.child(`resolve-${batchIndex}`, resolution, { items: resolutionItems })
			: { results: [] };
	const resolutionByIndex = new Map(
		resolutionOutput.results.map((result) => [result.index, result]),
	);
	const resolvedGroups = titles.groups.map((group, index) => {
		if (group.entityRef.kind === "resolved") {
			return group;
		}
		const result = resolutionByIndex.get(index);
		return result?.status === "resolved"
			? {
					...group,
					entityRef: {
						kind: "resolved" as const,
						externalId: result.externalId,
						providerSlug: result.providerSlug,
						sourceLabel: group.entityRef.sourceLabel,
						entitySchemaSlug: group.entityRef.entitySchemaSlug,
					},
				}
			: group;
	});
	const itemCommand = (purpose: string, item: string | number) => ({
		...input.command,
		itemIdentity: JSON.stringify([input.command.itemIdentity, purpose, item]),
	});
	const populationItems = resolvedGroups.flatMap((group, index) =>
		group.entityRef.kind === "resolved"
			? [
					{
						index,
						externalId: group.entityRef.externalId,
						providerSlug: group.entityRef.providerSlug,
						entitySchemaSlug: group.entityRef.entitySchemaSlug,
						command: itemCommand("population", group.itemIndex),
					},
				]
			: [],
	);
	const populationOutput =
		populationItems.length > 0
			? yield* step.child(`populate-${batchIndex}`, population, { items: populationItems })
			: { results: [] };
	const resolvedEpisodes = yield* resolveGroupEpisodes(
		resolvedGroups,
		new Map(
			populationOutput.results.flatMap((result) =>
				result.status === "completed" ? [[result.index, result.entityId] as const] : [],
			),
		),
		{
			find: (episodeInput, part) =>
				step.activity(`find-episodes-${batchIndex}-${part}`, episodeFinder, episodeInput),
			resolve: (episodeInput, round) =>
				step.activity(
					round === "named" ? `episodes-${batchIndex}` : `found-episodes-${batchIndex}`,
					episodes,
					episodeInput,
				),
			*populate(shows) {
				const { results } = yield* step.child(`populate-found-${batchIndex}`, population, {
					items: shows.map((show, index) => ({
						index,
						externalId: show.externalId,
						providerSlug: show.providerSlug,
						entitySchemaSlug: show.entitySchemaSlug,
						command: itemCommand("found-population", show.externalId),
					})),
				});
				return results.map((result) => (result.status === "completed" ? result.entityId : null));
			},
		},
	);
	const finalized = finalizeMediaGroups({
		integrationId,
		runId: input.runId,
		episodes: resolvedEpisodes,
	});
	if (Result.isFailure(finalized)) {
		return yield* Effect.fail(new MediaWorkflowError({ message: finalized.failure }));
	}
	const shortVideos = yield* countShortVideos(step, batchIndex, batch.shortVideos);
	const chunk = yield* step.activity(`chunks-${batchIndex}`, chunkWriter, {
		...(input.ingestionArtifacts ? { ingestionArtifacts: input.ingestionArtifacts } : {}),
		...(integrationId === undefined
			? {}
			: { integration: { integrationId, importRunId: input.runId } }),
		shortVideos,
		recordedCopies: batch.recordedCopies,
		entityGroups: finalized.success.groups,
		failures: [
			...batch.failures,
			...plays.failures,
			...titles.failures,
			...finalized.success.failures,
		],
		populationResults: populationOutput.results.map((result) =>
			result.status === "completed"
				? {
						index: result.index,
						status: result.status,
						entityId: resolvedEpisodes.entityIds.get(result.index) ?? result.entityId,
					}
				: result,
		),
	});
	return chunk;
}
