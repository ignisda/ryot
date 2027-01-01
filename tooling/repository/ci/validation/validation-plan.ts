import { Schema } from "effect";

import { command, output, required } from "../github/actions";
import { affectedFilters, type AffectedWorkspace, selectWorkspaces } from "./affected";

const imagePaths =
	/^(Dockerfile|bun\.lock|bunfig\.toml|package\.json|tsconfig[^/]*\.json|turbo\.json)$|^(apps\/compiler|patches|infrastructure\/images|\.github\/actions)\/|^tooling\/repository\/ci\/((validation|github)\/|benchmarks\/image)|^\.github\/workflows\/(main|pr-ci|validate|image-validation|operational|image-candidate)\.yml$/;
const kubernetesPaths = /^infrastructure\/helm\/|^\.github\/workflows\/helm-(ci|release)\.yml$/;
const previewPaths = /^\.github\/workflows\/preview\.yml$/;
const packagePaths =
	/^tooling\/repository\/(?!(ci|development)\/)|^apps\/docs\/src\/content\/docs\/plugins\/authoring\/(quick-start\.mdx|backend\.mdx|screens\.md|testing\.md)$/;

export function planValidation({
	ref,
	payload,
	affected,
	eventName,
	changedPaths,
	fullValidation,
}: {
	ref: string;
	eventName: string;
	fullValidation: boolean;
	changedPaths: (base: string) => string[];
	payload: { before?: string; forced?: boolean };
	affected: (filters: ReadonlyArray<string>) => AffectedWorkspace[];
}) {
	let filters = ["*"];
	let paths: null | string[] = null;
	let warning;
	const dispatch = eventName === "workflow_dispatch";
	const full = fullValidation || ref.startsWith("refs/tags/");
	if (!full && !dispatch) {
		try {
			const pullRequest = eventName === "pull_request";
			const before = pullRequest ? "HEAD^1" : (payload.before ?? "");
			if (
				!pullRequest &&
				(!/^[a-f0-9]{40}$/.test(before) || /^0+$/.test(before) || payload.forced)
			) {
				throw new Error("Push has no reliable comparison base");
			}
			paths = changedPaths(before);
			filters = affectedFilters(before, paths);
		} catch (error) {
			warning = `Running full validation: ${error instanceof Error ? error.message : String(error)}`;
		}
	}
	const changed = (pattern: RegExp) => paths === null || paths.some((path) => pattern.test(path));
	const affectedWorkspaces = affected(filters);
	const workspaces = new Set(affectedWorkspaces.map(({ name }) => name));
	const imageChanged = changed(imagePaths);
	const dispatchOnly = dispatch && !full;
	const integration = dispatchOnly
		? []
		: (imageChanged && !filters.includes("*") ? affected(["*"]) : affectedWorkspaces)
				// The website's tests run in its own job, because its changes never reach the image.
				.filter((workspace) => workspace.integration && workspace.name !== "@ryot-io/website")
				.map(({ name }) => `--filter=${name}`);
	const runIntegration = integration.length > 0;
	const runE2e = !dispatchOnly && (imageChanged || workspaces.has("@ryot-io/e2e"));
	const runCloudE2e = !dispatchOnly && (imageChanged || workspaces.has("@ryot-io/cloud-e2e"));
	const runKubernetes = !dispatchOnly && (imageChanged || changed(kubernetesPaths));
	const runPackages =
		!dispatchOnly &&
		(imageChanged ||
			changed(packagePaths) ||
			affectedWorkspaces.some((workspace) => workspace.published));
	return {
		warning,
		outputs: {
			"run-e2e": runE2e,
			"run-packages": runPackages,
			"run-cloud-e2e": runCloudE2e,
			"run-kubernetes": runKubernetes,
			"integration-filters": integration.join(" "),
			"run-docs": !dispatchOnly && workspaces.has("@ryot-io/docs"),
			"affected-filters": filters.map((value) => `--filter=${value}`).join(" "),
			"run-website": !dispatchOnly && (imageChanged || workspaces.has("@ryot-io/website")),
			relevant:
				runIntegration ||
				runE2e ||
				runKubernetes ||
				workspaces.has("@ryot-io/kernel-client") ||
				changed(previewPaths),
		},
	};
}

if (import.meta.main) {
	const payload: unknown = await Bun.file(required("GITHUB_EVENT_PATH")).json();
	if (
		!Schema.is(
			Schema.Struct({
				before: Schema.optional(Schema.String),
				forced: Schema.optional(Schema.Boolean),
			}),
		)(payload)
	) {
		throw new Error("Invalid event payload");
	}
	const ref = required("GITHUB_REF");
	const plan = planValidation({
		ref,
		payload,
		affected: selectWorkspaces,
		eventName: required("GITHUB_EVENT_NAME"),
		fullValidation: process.env.FULL_VALIDATION === "true",
		changedPaths: (base) =>
			command("git", "diff", "--name-only", "--no-renames", "-z", base, "HEAD").split("\0"),
	});
	if (plan.warning) {
		console.error(plan.warning);
	}
	output(plan.outputs);
	if (plan.outputs.relevant || plan.outputs["run-cloud-e2e"]) {
		const version = ref.startsWith("refs/tags/")
			? command("git", "describe", "--tags", "--exact-match", "--match", "v[0-9]*").trim()
			: /^version=(.+)$/m.exec(
					command(process.execPath, "tooling/repository/publishing/version.ts", "develop"),
				)?.[1];
		if (!version) {
			throw new Error("Missing build version");
		}
		output({ "build-version": version });
	}
}
