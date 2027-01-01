import assert from "node:assert/strict";

import { parseFragments, parseReleases } from "@ryot-io/release-notes/release";
import { Result } from "effect";

import { brokenDocsLinks, docsPages } from "./docs-links.js";
import { introductionProblem, readTexts, sourceFiles, sourcePaths } from "./repository.js";

const changePaths = sourcePaths(".changes/*");
const changes = sourceFiles(changePaths, await readTexts(changePaths));
const fragments = parseFragments(changes);

const draftPaths = sourcePaths(".changes/introductions/*");
const drafts = sourceFiles(draftPaths, await readTexts(draftPaths));

const releasePaths = sourcePaths("releases/*/*");
const releaseFiles = sourceFiles(releasePaths, await readTexts(releasePaths));
const releases = parseReleases(releaseFiles);

const docsPaths = sourcePaths("apps/docs/src/content/docs/**/*.{md,mdx}");
const pages = docsPages(sourceFiles(docsPaths, await readTexts(docsPaths)));

const problems = [
	...(Result.isFailure(fragments) ? fragments.failure.map((problem) => `.changes/${problem}`) : []),
	...drafts.flatMap(({ path, source }) => {
		const problem = introductionProblem(path, source);
		return problem === undefined ? [] : [`${path}: ${problem}`];
	}),
	...(Result.isFailure(releases) ? releases.failure : []),
	...[...changes, ...drafts, ...releaseFiles].flatMap(({ path, source }) =>
		brokenDocsLinks(source, pages).map((link) => `${path}: ${link} leads nowhere in the docs.`),
	),
];

assert.deepEqual(problems, [], "Every fragment, introduction and release must be valid.");
