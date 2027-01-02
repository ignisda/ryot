import type { RyotQLDocument } from "@ryot-io/contract/modules/ryotql/language";
import { Effect } from "@ryot-io/plugin-kit/effect";
import type { PluginExecutionRequest } from "@ryot-io/plugin-kit/ryotql";
import { bindTestRequest } from "@ryot-io/ryotql-recipes/test-utils";

type EpisodeRow = {
	readonly name?: string;
	readonly entityId: string;
	readonly seasonNumber?: number;
	readonly episodeNumber?: number;
};

const rowsResponse = (episodes: readonly EpisodeRow[]) => ({
	data: {
		episodes: {
			type: "rows" as const,
			pageInfo: { limit: 2, hasMore: false, nextCursor: null },
			items: episodes.map((episode) => ({
				name: "",
				airDate: null,
				externalId: null,
				seasonNumber: null,
				episodeNumber: null,
				...episode,
			})),
		},
	},
});

export const recordingEpisodeQueries = (responses: readonly (readonly EpisodeRow[])[]) => {
	const documents: RyotQLDocument[] = [];
	return {
		documents,
		executeRyotql: (document: PluginExecutionRequest) =>
			Effect.sync(() => {
				documents.push(bindTestRequest(document));
				return rowsResponse(responses[documents.length - 1] ?? []);
			}),
	};
};
