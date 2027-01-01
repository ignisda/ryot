import { BunRuntime } from "@effect/platform-bun";
import setup from "@ryot-io/e2e/global-setup";
import { runTests } from "@ryot-io/testing/runner";
import { takeSuiteTurn, takeWorktreeTurn } from "@ryot-io/testing/suite-turn";
import { Effect } from "effect";

BunRuntime.runMain(
	Effect.gen(function* () {
		yield* takeWorktreeTurn("e2e");
		yield* takeSuiteTurn("one");
		const env = yield* setup([]);
		yield* runTests({ env, timeout: 180_000 });
	}).pipe(Effect.scoped),
);
