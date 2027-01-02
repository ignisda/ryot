import { defineOperation } from "@ryot-io/plugin-backend-sdk/operation";
import { Effect } from "@ryot-io/plugin-kit/effect";

import { FindEpisodesInput, FindEpisodesOutput } from "../../shared/integration-operations";
import { findEpisodes } from "../lib/tmdb-episode";

export default defineOperation({
	input: FindEpisodesInput,
	output: FindEpisodesOutput,
	slug: "import.find-episodes",
	name: "Find imported episodes",
	run: ({ episodes }, host) =>
		findEpisodes(episodes, host).pipe(Effect.map((found) => ({ output: { episodes: found } }))),
});
