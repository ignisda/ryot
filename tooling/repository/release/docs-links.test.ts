import { test } from "bun:test";
import assert from "node:assert/strict";

import { brokenDocsLinks, docsPages } from "./docs-links";

test("finds links to pages and headings the docs don't have", () => {
	const pages = docsPages([
		{ source: "## Start", path: "apps/docs/src/content/docs/index.mdx" },
		{
			source: "## Connect Claude <Badge text='Pro' />",
			path: "apps/docs/src/content/docs/agents/index.md",
		},
		{
			path: "apps/docs/src/content/docs/plugins/cli.md",
			source: "## `ryot build`\n\n```sh\n# not a heading\n```\n\n## Push\n\n## Push",
		},
	]);
	const site = "https://docs.ryot.io";
	const working = ["", "/#start", "/agents/#connect-claude-", "/plugins/cli.html#ryot-build"];
	const broken = ["/plugins/moved", "/plugins/cli#not-a-heading", "/plugins/cli#push-2"];
	const note = [...working, "/plugins/cli#push-1", ...broken]
		.map((path) => `[link](${site}${path})`)
		.join(" and ");
	assert.deepEqual(
		brokenDocsLinks(note, pages),
		broken.map((path) => `${site}${path}`),
	);
});
