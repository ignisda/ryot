import { expect } from "bun:test";

import { withLayer } from "@ryot-io/testing/effect-test";
import { Effect } from "effect";

import { compilerPlatformLayer } from "../../vite/platform";
import { compilePluginSandboxSourceEntries } from "../plugins";

withLayer(compilerPlatformLayer).effect(
	"imports the shared library at runtime, except in folds, which bundle it",
	() =>
		Effect.gen(function* () {
			const compiled = yield* compilePluginSandboxSourceEntries(
				{
					"csv.sandbox.ts": `
import { defineOperation } from "@ryot-io/plugin-backend-sdk/operation";
import { Effect, Schema } from "@ryot-io/plugin-kit/effect";
import { parseCsvText } from "@ryot-io/plugin-backend-sdk/csv";
export default defineOperation({ slug: "csv", name: "CSV", input: Schema.String, output: Schema.Int, run: (input) => Effect.succeed({ output: parseCsvText(input).rows.length }) });
`,
					"rich.sandbox.ts": `
import { defineOperation } from "@ryot-io/plugin-backend-sdk/operation";
import { Effect, Schema } from "@ryot-io/plugin-kit/effect";
import { normalizeMarkdown } from "@ryot-io/plugin-backend-sdk/markdown";
export default defineOperation({ slug: "rich", name: "Rich", input: Schema.String, output: Schema.String, run: (input) => Effect.succeed({ output: normalizeMarkdown(input) }) });
`,
					"plain.sandbox.ts": `
import { defineOperation } from "@ryot-io/plugin-backend-sdk/operation";
import { Effect, Schema } from "@ryot-io/plugin-kit/effect";
import { escapeMarkdownText } from "@ryot-io/plugin-backend-sdk/markdown-text";
export default defineOperation({ slug: "plain", name: "Plain", input: Schema.String, output: Schema.String, run: (input) => Effect.succeed({ output: escapeMarkdownText(input) }) });
`,
					"fold.sandbox.ts": `
import { defineFold } from "@ryot-io/plugin-backend-sdk/folds";
import { Effect, Schema } from "@ryot-io/plugin-kit/effect";
export default defineFold({
	slug: "fold",
	name: "Fold",
	load: () => Effect.void,
	update: () => Effect.die("unused"),
	replay: () => Effect.die("unused"),
	value: Schema.Struct({ count: Schema.Int }),
	events: [{ owner: { kind: "self" }, eventSchemaSlug: "progress" }],
	subjects: [{ entityProperties: [], owner: { kind: "self" }, entitySchemaSlug: "bed" }],
});
`,
					"recipe.sandbox.ts": `
import { executeRyotqlRecipe } from "@ryot-io/plugin-backend-sdk/core";
import { defineOperation } from "@ryot-io/plugin-backend-sdk/operation";
import { Effect, Schema } from "@ryot-io/plugin-kit/effect";
import { entityReadRecipe } from "@ryot-io/plugin-kit/ryotql";
export default defineOperation({ slug: "recipe", name: "Recipe", input: Schema.String, output: Schema.Unknown, run: (entityId, host) => executeRyotqlRecipe(host.executeRyotql, entityReadRecipe, { entityIds: [entityId] }).pipe(Effect.map((output) => ({ output }))) });
`,
				},
				[
					{ kind: "operation", entry: "csv.sandbox.ts" },
					{ kind: "fold", entry: "fold.sandbox.ts" },
					{ kind: "operation", entry: "plain.sandbox.ts" },
					{ kind: "operation", entry: "recipe.sandbox.ts" },
					{ kind: "operation", entry: "rich.sandbox.ts" },
				],
			);
			expect(
				compiled.map(({ entry, compiled: module }) => [entry, module.manifest.runtimeImports]),
			).toEqual([
				[
					"csv.sandbox.ts",
					[
						"@ryot-io/plugin-backend-sdk/operation",
						"@ryot-io/plugin-backend-sdk/papaparse",
						"@ryot-io/plugin-kit/effect",
					],
				],
				["fold.sandbox.ts", ["@ryot-io/plugin-kit/effect", "effect"]],
				[
					"plain.sandbox.ts",
					[
						"@ryot-io/plugin-backend-sdk/markdown-text",
						"@ryot-io/plugin-backend-sdk/operation",
						"@ryot-io/plugin-kit/effect",
					],
				],
				[
					"recipe.sandbox.ts",
					[
						"@ryot-io/plugin-backend-sdk/core",
						"@ryot-io/plugin-backend-sdk/operation",
						"@ryot-io/plugin-kit/effect",
						"@ryot-io/plugin-kit/ryotql",
					],
				],
				[
					"rich.sandbox.ts",
					[
						"@ryot-io/plugin-backend-sdk/markdown",
						"@ryot-io/plugin-backend-sdk/operation",
						"@ryot-io/plugin-kit/effect",
					],
				],
			]);
			expect(
				compiled.map(({ entry, compiled: module }) => [entry, module.manifest.capabilities]),
			).toEqual([
				["csv.sandbox.ts", []],
				["fold.sandbox.ts", []],
				["plain.sandbox.ts", []],
				["recipe.sandbox.ts", ["executeRyotql"]],
				["rich.sandbox.ts", []],
			]);
		}),
);
