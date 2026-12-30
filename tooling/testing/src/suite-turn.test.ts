import { expect } from "bun:test";

import { BunFileSystem } from "@effect/platform-bun";
import { Effect, Exit, Fiber, FileSystem, Scope } from "effect";

import { withLayer } from "./effect-test.js";
import { waitForSuiteTurn } from "./suite-turn.js";

withLayer(BunFileSystem.layer).live(
	"suites share the turns, and one that takes all waits for each",
	() =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const directory = yield* fs.makeTempDirectoryScoped({ prefix: "ryot-suite-turn-" });
			const take = Effect.fn(function* (use: "one" | "all") {
				const scope = yield* Scope.make();
				yield* waitForSuiteTurn(use, directory, 2).pipe(Scope.provide(scope));
				return { end: Scope.close(scope, Exit.void) };
			});
			const start = (use: "one" | "all") => Effect.forkChild(take(use), { startImmediately: true });
			const first = yield* take("one");
			const second = yield* take("one");
			const all = yield* start("all");
			yield* first.end;
			yield* Effect.sleep("700 millis");
			expect(all.pollUnsafe()).toBeUndefined();
			yield* second.end;
			const everything = yield* Fiber.join(all);
			const next = yield* start("one");
			yield* Effect.sleep("700 millis");
			expect(next.pollUnsafe()).toBeUndefined();
			yield* everything.end;
			yield* (yield* Fiber.join(next)).end;
		}),
);
