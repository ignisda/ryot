#!/usr/bin/env bun
import { BunRuntime } from "@effect/platform-bun";
import { Effect } from "effect";

import { runSuiteProcess } from "./runner.js";
import { takeSuiteTurn, takeWorktreeTurn } from "./suite-turn.js";

BunRuntime.runMain(
	Effect.scoped(
		takeSuiteTurn("one").pipe(
			Effect.andThen(takeWorktreeTurn("run-turn")),
			Effect.andThen(runSuiteProcess({ env: process.env, command: process.argv.slice(2) })),
		),
	),
);
