import { fileURLToPath } from "node:url";

import { BunRuntime } from "@effect/platform-bun";
import { Effect } from "effect";

const repositoryRoot = fileURLToPath(new URL("..", import.meta.url));

export const buildE2eArtifacts = Effect.sync(() =>
	Bun.spawnSync(
		[
			"bun",
			"turbo",
			"build",
			"@ryot-io/browser-extension#build:e2e",
			"--filter=@ryot-io/media-plugin",
			"--filter=@ryot-io/kernel-client",
			"--filter=@ryot-io/fitness-plugin",
			"--filter=@ryot-io/fixture-plugin",
			"--filter=@ryot-io/sandbox",
		],
		{ stdin: "inherit", stdout: "inherit", stderr: "inherit", cwd: repositoryRoot },
	),
).pipe(
	Effect.flatMap(({ exitCode }) =>
		exitCode === 0
			? Effect.void
			: Effect.die(new Error(`E2E build failed with exit code ${exitCode}`)),
	),
);

if (import.meta.main) {
	BunRuntime.runMain(buildE2eArtifacts);
}
