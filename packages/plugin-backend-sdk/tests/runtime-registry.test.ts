import { expect } from "bun:test";

import { SANDBOX_RUNTIME_REGISTRY } from "@ryot-io/plugin-backend-sdk/runtime-registry";
import { it } from "@ryot-io/testing/effect-test";
import { Effect } from "effect";

it.effect("entry points merged into one runtime module never export one name for two values", () =>
	Effect.gen(function* () {
		const conflicts: Array<string> = [];
		for (const entry of SANDBOX_RUNTIME_REGISTRY) {
			if (!("mergesAliases" in entry)) {
				continue;
			}
			const merged = new Map<string, unknown>();
			for (const specifier of [entry.sdkImport, ...entry.aliases]) {
				const module = yield* Effect.promise((): Promise<unknown> => import(specifier));
				for (const [name, value] of Object.entries(module ?? {})) {
					if (merged.has(name) && merged.get(name) !== value) {
						conflicts.push(`${specifier} ${name}`);
					}
					merged.set(name, value);
				}
			}
			expect(merged.size).toBeGreaterThan(0);
		}
		expect(conflicts).toEqual([]);
	}),
);
