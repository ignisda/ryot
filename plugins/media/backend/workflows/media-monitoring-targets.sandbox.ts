import { defineOperation } from "@ryot-io/plugin-backend-sdk/operation";
import { DateTime, Effect } from "@ryot-io/plugin-kit/effect";

import {
	MediaMonitoringTargetsActivityInput,
	MediaMonitoringTargetsActivityOutput,
} from "../contracts/workflows";
import { loadDueTargets, startSweep } from "../lib/media-monitoring-ryotql";

export default defineOperation({
	slug: "media-monitoring-targets",
	name: "List media monitoring targets",
	input: MediaMonitoringTargetsActivityInput,
	output: MediaMonitoringTargetsActivityOutput,
	run: (input, host) =>
		Effect.gen(function* () {
			const page =
				input.page ??
				(yield* startSweep(
					host.executeRyotql,
					{ kind: "self" },
					DateTime.formatIso(yield* DateTime.now),
				));
			return {
				output: yield* loadDueTargets(host.executeRyotql, { kind: "self" }, input.limit, page),
			};
		}),
});
