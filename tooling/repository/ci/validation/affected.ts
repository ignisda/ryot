import { Effect, Schema } from "effect";

import { workspaces } from "../../workspaces";
import { command } from "../github/actions";

const everyWorkspacePaths =
	/^(bunfig\.toml|tsconfig[^/]*\.json|turbo\.json|tooling\/workspace\/(check|run|ryot-plugin)\.ts)$/;
const agentDocsPaths = /^apps\/docs\/src\/content\/docs\/(agents|plugins\/(authoring|reference))\//;
const developmentPaths = /^tooling\/repository\/development\//;

const WorkspaceList = Schema.fromJsonString(
	Schema.Struct({
		packages: Schema.Struct({ items: Schema.Array(Schema.Struct({ name: Schema.String })) }),
	}),
);

export type AffectedWorkspace = { name: string; published: boolean; integration: boolean };

/** Turbo filters for the workspaces a change since `base` can affect, including uncommitted files. */
export const affectedFilters = (base: string, paths: ReadonlyArray<string>) => {
	const changed = (pattern: RegExp) => paths.some((path) => pattern.test(path));
	if (changed(everyWorkspacePaths)) {
		return ["*"];
	}
	return [
		`...[${base}]`,
		...(changed(agentDocsPaths) ? ["@ryot-io/kernel-backend"] : []),
		...(changed(developmentPaths)
			? ["...@ryot-io/server", "...@ryot-io/kernel-client", "...@ryot-io/browser-extension"]
			: []),
	];
};

export const selectWorkspaces = (filter: string): Array<AffectedWorkspace> =>
	Effect.runSync(
		Schema.decodeEffect(WorkspaceList)(
			command(process.execPath, "turbo", "ls", `--filter=${filter}`, "--output=json"),
		),
	).packages.items.map(({ name }) => {
		const manifest = workspaces.find((workspace) => workspace.manifest.name === name)?.manifest;
		return {
			name,
			published: manifest?.publishConfig !== undefined,
			integration: manifest?.scripts?.["test:integration"] !== undefined,
		};
	});

export const uniqueWorkspaces = (
	filters: ReadonlyArray<string>,
	select: (filter: string) => ReadonlyArray<AffectedWorkspace>,
) => [...new Map(filters.flatMap(select).map((workspace) => [workspace.name, workspace])).values()];
