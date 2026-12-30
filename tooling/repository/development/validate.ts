import { command } from "../ci/github/actions";
import { affectedFilters, selectWorkspaces, uniqueWorkspaces } from "../ci/validation/affected";

const lines = (...args: [string, ...string[]]) =>
	command(...args)
		.split("\0")
		.filter(Boolean);
const mergeBase = Bun.spawnSync(["git", "merge-base", "HEAD", "origin/main"]);
const base = mergeBase.success ? mergeBase.stdout.toString().trim() : undefined;
const filters =
	base === undefined
		? ["*"]
		: affectedFilters(base, [
				...lines("git", "diff", "--name-only", "--no-renames", "-z", base),
				...lines("git", "ls-files", "--others", "--exclude-standard", "-z"),
			]);
const affected = uniqueWorkspaces(filters, selectWorkspaces);
console.log(
	base === undefined
		? "No common commit with origin/main, so every workspace is validated."
		: `${affected.length} workspaces are affected since ${base.slice(0, 10)}, counting uncommitted files.`,
);

const steps: ReadonlyArray<ReadonlyArray<string>> = [
	["run", "check:repo"],
	["turbo", "run", "check", "test", "--continue", ...filters.map((filter) => `--filter=${filter}`)],
];
const failed = steps
	.filter(
		(step) =>
			!Bun.spawnSync([process.execPath, ...step], { stdio: ["inherit", "inherit", "inherit"] })
				.success,
	)
	.map((step) => step.slice(0, 4).join(" "));

const integration = affected.filter((workspace) => workspace.integration);
if (integration.length > 0) {
	console.log(
		`Not run: e2e tests, and the integration tests of ${integration.map(({ name }) => name).join(", ")}. Run the ones your change affects.`,
	);
}
if (failed.length > 0) {
	console.error(`Failed: ${failed.join(", ")}`);
	process.exit(1);
}
