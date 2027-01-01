import { agentDocsPaths } from "../agent-docs-paths";

const fragmentPath = /^\.changes\/(?!README\.md$)[^/]+\.md$/;
export const releasePath = /^releases\/[^/]+\/_release\.md$/;
const shippedPaths =
	/^(kernel|plugins|packages)\/|^apps\/(server|browser-extension|kodi)\/|^infrastructure\/helm\/|^Dockerfile$/;
const unshippedPaths =
	/^(tooling|cloud-e2e|\.github|\.agents)\/|^apps\/(website|docs)\/|^packages\/product-facts\/|^plugins\/fixture\/|(^|\/)(e2e|fixtures|test-fixtures|test-support|testing|tests)\/|(\.(type-)?test(-\w+)?|\/test-support)\.tsx?$|\.md$/;

type Changes = ReturnType<typeof parseNameStatus>;

export function parseNameStatus(output: string) {
	return output
		.split("\n")
		.filter((line) => line.length > 0)
		.map((line) => {
			const [status = "", path = ""] = line.split("\t");
			return { path, status };
		});
}

const list = (paths: ReadonlyArray<string>) =>
	paths.slice(0, 5).join(", ") + (paths.length > 5 ? ", …" : "");

function needlessNoteProblem(changes: Changes) {
	const notes = changes
		.filter(({ path, status }) => status === "A" && fragmentPath.test(path))
		.map(({ path }) => path);
	const others = changes.filter(({ path }) => !path.startsWith(".changes/"));
	if (
		notes.length === 0 ||
		others.length === 0 ||
		others.some(({ path }) => !unshippedPaths.test(path) || agentDocsPaths.test(path))
	) {
		return undefined;
	}
	return `This pull request adds a release-note fragment (${list(notes)}) but changes nothing that a release ships. Remove it: .changes/README.md lists what release notes cover.`;
}

function missingNoteProblem(changes: Changes) {
	const hasNote = changes.some(
		({ path, status }) =>
			(status !== "D" && fragmentPath.test(path)) || (status === "A" && releasePath.test(path)),
	);
	const shipped = changes
		.map(({ path }) => path)
		.filter((path) => shippedPaths.test(path) && !unshippedPaths.test(path));
	if (hasNote || shipped.length === 0) {
		return undefined;
	}
	return `This pull request changes shipped code (${list(shipped)}) without a release-note fragment. Add one to .changes/ as described in .changes/README.md, or add the no-release-note label if users, administrators and developers would not notice the change.`;
}

export const releaseNoteProblem = (changes: Changes, { labeled }: { readonly labeled: boolean }) =>
	(labeled ? undefined : missingNoteProblem(changes)) ?? needlessNoteProblem(changes);

export const git = (...args: string[]) => {
	const result = Bun.spawnSync(["git", ...args]);
	if (!result.success) {
		throw new Error(result.stderr.toString());
	}
	return result.stdout.toString();
};
function changedFiles(base?: string) {
	if (base === undefined) {
		return parseNameStatus(git("diff", "--name-status", "--no-renames", "HEAD^1", "HEAD"));
	}
	const untracked = git("ls-files", "--others", "--exclude-standard")
		.split("\n")
		.filter((path) => path.length > 0)
		.map((path) => ({ path, status: "A" }));
	const mergeBase = git("merge-base", base, "HEAD").trim();
	return [
		...parseNameStatus(git("diff", "--name-status", "--no-renames", mergeBase)),
		...untracked,
	];
}

if (import.meta.main) {
	const problem = releaseNoteProblem(changedFiles(process.argv[2]), {
		labeled: process.env.NO_RELEASE_NOTE === "true",
	});
	if (problem !== undefined) {
		console.error(problem);
		process.exit(1);
	}
}
