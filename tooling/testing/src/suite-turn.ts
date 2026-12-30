import { Database, SQLiteError } from "bun:sqlite";
import { availableParallelism, totalmem } from "node:os";

import { $ } from "bun";
import { Console, Effect, Schedule, Schema } from "effect";

const heldVariable = "RYOT_TEST_SUITE_TURN";

/** The environment of processes that run inside a turn their parent already took. */
export const suiteTurnHeld = { [heldVariable]: "held" };

class SuiteBusy extends Schema.TaggedError<SuiteBusy, { readonly brand: unique symbol }>()(
	"SuiteBusy",
	{},
) {}

const processors = availableParallelism();

/** How many test files a suite runs at once. */
export const suiteWorkers = Math.min(4, processors);

// Fewer than a suite's workers, because tests spend part of their time waiting.
const processorsPerSuite = 3;
const memoryBytesPerSuite = 4e9;
const suiteTurns = Math.max(
	1,
	Math.floor(Math.min(processors / processorsPerSuite, totalmem() / memoryBytesPerSuite)),
);

// SQLite's file lock ends with its process, so a killed suite never blocks the next one.
const takeLock = (file: string) =>
	Effect.suspend(() => {
		const database = new Database(file, { create: true });
		try {
			database.run("pragma busy_timeout = 0");
			database.run("begin exclusive");
			return Effect.succeed(database);
		} catch (cause) {
			database.close();
			return cause instanceof SQLiteError && cause.code?.startsWith("SQLITE_BUSY")
				? Effect.fail(new SuiteBusy())
				: Effect.die(cause);
		}
	});

const waitForLock = (take: Effect.Effect<Database, SuiteBusy>) =>
	Effect.acquireRelease(
		take.pipe(
			Effect.tapError(() => Console.error("Waiting for other Ryot test suites to finish.")),
			Effect.catch(() => take.pipe(Effect.retry(Schedule.spaced("500 millis")))),
		),
		(database) => Effect.sync(() => database.close()),
		{ interruptible: true },
	);

export const waitForSuiteTurn = (use: "one" | "all", directory: string, turns = suiteTurns) => {
	const locks = Array.from({ length: turns }, (_, turn) =>
		takeLock(`${directory}/ryot-test-turn-${turn}.sqlite`),
	);
	return use === "all"
		? Effect.forEach(locks, waitForLock, { discard: true })
		: waitForLock(Effect.firstSuccessOf(locks));
};

const gitDirectory = (option: "--git-dir" | "--git-common-dir") =>
	Effect.promise(() => $`git rev-parse --path-format=absolute ${option}`.text()).pipe(
		Effect.map((directory) => directory.trim()),
	);

/**
 * Waits until this suite can run without overloading the computer, counting every worktree. A suite
 * that measures time, or fills the computer by itself, takes `all` turns.
 */
export const takeSuiteTurn = Effect.fn(function* (use: "one" | "all") {
	if (Bun.env[heldVariable] === undefined) {
		yield* waitForSuiteTurn(use, yield* gitDirectory("--git-common-dir"));
	}
});

/** Waits for another run in this worktree that writes the same files. */
export const takeWorktreeTurn = Effect.fn(function* (name: string) {
	const directory = yield* gitDirectory("--git-dir");
	yield* waitForLock(takeLock(`${directory}/ryot-${name}.sqlite`));
});
