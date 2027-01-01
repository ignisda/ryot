import GithubSlugger from "github-slugger";

type Pages = ReadonlyMap<string, string>;

const docsLinks = /https:\/\/docs\.ryot\.io(\/[^)\s#`]*)?(?:#([^)\s`]+))?/g;

const headingIds = (page: string) => {
	const slugger = new GithubSlugger();
	const prose = page.replaceAll(/^\s*(`{3,}|~{3,})[\s\S]*?^\s*\1/gm, "");
	return Array.from(prose.matchAll(/^#{1,6} (.+)$/gm), ([, heading = ""]) =>
		slugger.slug(heading.replaceAll(/<[^>]+>/g, "").replaceAll(/\[([^\]]*)\]\([^)]*\)/g, "$1")),
	);
};

const linkWorks = (pages: Pages, path: string, heading: string | undefined) => {
	const page = pages.get(path.replaceAll(/^\/|\/$|\.html$/g, ""));
	if (page === undefined || heading === undefined) {
		return page !== undefined;
	}
	// The reference generates its headings from the configuration when the docs build.
	return headingIds(page).includes(heading) || page.includes("<ConfigReference");
};

export const docsPages = (sources: ReadonlyArray<{ path: string; source: string }>): Pages =>
	new Map(
		sources.map(({ path, source }) => [
			path.slice("apps/docs/src/content/docs/".length).replace(/(^|\/)index\.mdx?$|\.mdx?$/, ""),
			source,
		]),
	);

export const brokenDocsLinks = (note: string, pages: Pages) =>
	Array.from(note.matchAll(docsLinks))
		.filter(([, path = "/", heading]) => !linkWorks(pages, path, heading))
		.map(([link]) => link);
