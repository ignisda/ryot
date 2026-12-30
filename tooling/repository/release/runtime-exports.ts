import { tmpdir } from "node:os";

import { command } from "../ci/github/actions";
import { git, previousTag, root } from "./repository";

// Runs inside a checkout, so it reads that release's own registry. A function is listed with its
// parameter count, since a new required one breaks its callers.
const listExports = `
const { SANDBOX_RUNTIME_REGISTRY } = await import("@ryot-io/plugin-backend-sdk/runtime-registry");
for (const { aliases, sdkImport } of SANDBOX_RUNTIME_REGISTRY) {
	for (const specifier of [sdkImport, ...aliases]) {
		for (const [name, value] of Object.entries(await import(specifier))) {
			console.log(specifier, typeof value === "function" ? name + "/" + value.length : name);
		}
	}
}
`;

const runtimeExports = (checkout: string) => {
	const result = Bun.spawnSync(["bun", "-e", listExports], {
		stderr: "inherit",
		cwd: `${checkout}/packages/plugin-backend-sdk`,
	});
	if (!result.success) {
		throw new Error(`Could not read the runtime exports of ${checkout}`);
	}
	return new Set(result.stdout.toString().trim().split("\n"));
};

const releasedExports = (tag: string) => {
	const checkout = `${tmpdir()}/ryot-${tag}-${process.pid}`;
	git("worktree", "add", "--detach", checkout, tag);
	try {
		command("bun", "install", "--cwd", checkout, "--frozen-lockfile", "--ignore-scripts");
		return runtimeExports(checkout);
	} finally {
		git("worktree", "remove", "--force", checkout);
	}
};

const tag = previousTag("HEAD", { stable: true });
const broken = [...releasedExports(tag).difference(runtimeExports(root))];
console.log(`${broken.length} runtime exports of ${tag} are gone or take other parameters`);
for (const line of broken) {
	console.log(line);
}
