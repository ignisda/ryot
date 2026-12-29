import { expect } from "bun:test";

import { SANDBOX_LIBRARY_IMPORTS } from "@ryot-io/plugin-backend-sdk/runtime-registry";
import { it } from "@ryot-io/testing/effect-test";
import { Effect } from "effect";

const exportsOf = (specifier: string) =>
	Effect.promise((): Promise<unknown> => import(specifier)).pipe(
		Effect.map((module) => new Map<string, unknown>(Object.entries(module ?? {}))),
	);

it.effect("the shared library serves every export of the entry points that resolve to it", () =>
	Effect.gen(function* () {
		const library = yield* exportsOf("@ryot-io/plugin-backend-sdk/library");
		const missing = yield* Effect.forEach(SANDBOX_LIBRARY_IMPORTS, (specifier) =>
			exportsOf(specifier).pipe(
				Effect.map((exports) =>
					[...exports]
						.filter(([name, value]) => library.get(name) !== value)
						.map(([name]) => `${specifier} ${name}`),
				),
			),
		);
		expect(missing.flat()).toEqual([]);
	}),
);
