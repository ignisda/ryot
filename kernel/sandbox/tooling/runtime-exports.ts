#!/usr/bin/env bun

import { BunRuntime, BunServices } from "@effect/platform-bun";
import { SANDBOX_RUNTIME_REGISTRY } from "@ryot-io/plugin-backend-sdk/runtime-registry";
import { compareCodeUnits } from "@ryot-io/ts-utils/order";
import { Effect, FileSystem, Path, Schema } from "effect";

const RuntimeExports = Schema.Record(Schema.String, Schema.Array(Schema.String));
type RuntimeExports = typeof RuntimeExports.Type;

class RuntimeExportsError extends Schema.TaggedError<
	RuntimeExportsError,
	{ readonly brand: unique symbol }
>()("RuntimeExportsError", { message: Schema.String }) {}

/** A function is listed with its parameter count, since a new required one breaks its callers. */
const describeExports = (module: unknown) =>
	Object.entries(module ?? {})
		.map(([name, value]: [string, unknown]) =>
			typeof value === "function" ? `${name}/${value.length}` : name,
		)
		.sort(compareCodeUnits);

const currentExports = Effect.forEach(SANDBOX_RUNTIME_REGISTRY, ({ sdkImport }) =>
	Effect.tryPromise({
		try: (): Promise<unknown> => import(sdkImport),
		catch: (cause) =>
			new RuntimeExportsError({ message: `Could not load ${sdkImport}: ${String(cause)}` }),
	}).pipe(Effect.map((module) => [sdkImport, describeExports(module)] as const)),
).pipe(Effect.map((modules): RuntimeExports => Object.fromEntries(modules)));

const serialize = (exports: RuntimeExports) => `${JSON.stringify(exports, null, "\t")}\n`;

const listed = (exports: RuntimeExports) =>
	new Set(
		Object.entries(exports).flatMap(([module, names]) => names.map((name) => `${module} ${name}`)),
	);

const program = Effect.gen(function* () {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const file = path.resolve(import.meta.dir, "../runtime-exports.json");
	const current = yield* currentExports;
	if (!process.argv.includes("--check")) {
		return yield* fs.writeFileString(file, serialize(current));
	}
	const recorded = listed(
		yield* Schema.decodeEffect(Schema.fromJsonString(RuntimeExports))(
			yield* fs.readFileString(file),
		),
	);
	const available = listed(current);
	const broken = [...recorded.difference(available)];
	if (broken.length > 0) {
		return yield* new RuntimeExportsError({
			message: `Plugins built with an earlier Ryot may still import these runtime exports, which are gone or take other parameters:\n${broken.join("\n")}\nKeep them, or accept the break with "bun run runtime:exports" and a release note.`,
		});
	}
	return available.size === recorded.size
		? undefined
		: yield* new RuntimeExportsError({
				message: 'New runtime exports are not recorded; run "bun run runtime:exports"',
			});
}).pipe(Effect.tapError((error) => Effect.logError(error.message)));

BunRuntime.runMain(program.pipe(Effect.provide(BunServices.layer)));
