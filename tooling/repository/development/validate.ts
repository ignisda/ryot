import { command } from "../ci/github/actions";
import { affectedFilters, selectWorkspaces } from "../ci/validation/affected";

const findBase = () => {
	const result = Bun.spawnSync(["git", "merge-base", "HEAD", "origin/main"]);
	return result.success ? result.stdout.toString().trim() : undefined;
};

const changedPaths = (base: string) => {
	const tracked = command("git", "diff", "--name-only", "--no-renames", "-z", base);
	const untracked = command("git", "ls-files", "--others", "--exclude-standard", "-z");
	return `${tracked}${untracked}`.split("\0").filter((path) => path !== "");
};

const run = (...args: ReadonlyArray<string>) =>
	Bun.spawnSync([process.execPath, ...args], { stdio: ["inherit", "inherit", "inherit"] }).success;

const base = findBase();
const filters = base === undefined ? ["*"] : affectedFilters(base, changedPaths(base));
const affected = selectWorkspaces(filters);
console.log(
	base === undefined
		? "No common commit with origin/main, so every workspace is validated."
		: `Workspaces affected since ${base.slice(0, 10)}, counting uncommitted files: ${affected.length}`,
);

const repositoryPassed = run("run", "check:repo");
const workspacesPassed = run(
	"turbo",
	"run",
	"check",
	"test",
	"--continue",
	...filters.map((filter) => `--filter=${filter}`),
);

const integration = affected.filter((workspace) => workspace.integration).map(({ name }) => name);
if (integration.length > 0) {
	console.log(
		`Not run: e2e tests, and the integration tests of ${integration.join(", ")}. Run the ones your change affects.`,
	);
}
if (!repositoryPassed || !workspacesPassed) {
	console.error("Validation failed.");
	process.exit(1);
}
