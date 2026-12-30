#!/usr/bin/env bun
import { BunRuntime } from "@effect/platform-bun";
import { Effect } from "effect";

import { runSuiteProcess } from "./runner.js";
import { takeSuiteTurn, takeWorktreeTurn } from "./suite-turn.js";

BunRuntime.runMain(
	Effect.scoped(
		takeWorktreeTurn("run-turn").pipe(
			Effect.andThen(takeSuiteTurn("one")),
			Effect.andThen(runSuiteProcess({ env: process.env, command: process.argv.slice(2) })),
		),
	),
);
