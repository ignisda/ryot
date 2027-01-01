import { test } from "bun:test";
import assert from "node:assert/strict";

import { brokenDocsLinks, docsPages } from "./docs-links";

const pages = docsPages([
	{ source: "## _Start_", path: "apps/docs/src/content/docs/index.mdx" },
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

test("finds links to pages and headings the docs don't have", () => {
	const broken = ["/plugins/moved", "/plugins/cli#not-a-heading", "/plugins/cli#push-2"];
	assert.deepEqual(
		brokenDocsLinks(broken.map((path) => `[link](${site}${path})`).join(" and "), pages),
		broken.map((path) => `${site}${path}`),
	);
});

test("accepts every way of writing a working link", () => {
	const note = [
		`[home](${site}) and [start](${site}/#start)`,
		`[build](${site}/plugins/cli.html#ryot-build) and [push](${site}/plugins/cli?from=app#push-1)`,
		`<${site}/plugins/cli> and ${site}/agents/#connect-claude-.`,
		`See ${site}/plugins/cli.`,
	].join("\n\n");
	assert.deepEqual(brokenDocsLinks(note, pages), []);
});
