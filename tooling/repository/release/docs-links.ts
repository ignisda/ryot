import GithubSlugger from "github-slugger";

type Pages = ReadonlyMap<string, string>;

const headingIds = (page: string) => {
	const slugger = new GithubSlugger();
	const ids: Array<string> = [];
	Bun.markdown.render(page, {
		heading: (children) => {
			const [text = ""] = children.split("<");
			ids.push(slugger.slug(text));
			return null;
		},
	});
	return ids;
};

const linkWorks = (pages: Pages, { hash, pathname }: URL) => {
	const page = pages.get(pathname.replaceAll(/^\/|\/$|\.html$/g, ""));
	if (page === undefined || hash === "") {
		return page !== undefined;
	}
	// The reference generates its headings from the configuration when the docs build.
	return headingIds(page).includes(hash.slice(1)) || page.includes("<ConfigReference");
};

export const docsPages = (sources: ReadonlyArray<{ path: string; source: string }>): Pages =>
	new Map(
		sources.map(({ path, source }) => [
			path.slice("apps/docs/src/content/docs/".length).replace(/(^|\/)index\.mdx?$|\.mdx?$/, ""),
			source,
		]),
	);

export const brokenDocsLinks = (note: string, pages: Pages) => {
	const broken: Array<string> = [];
	Bun.markdown.render(
		note,
		{
			link: (children, { href }) => {
				const url = URL.parse(href);
				if (url?.host === "docs.ryot.io" && !linkWorks(pages, url)) {
					broken.push(href);
				}
				return children;
			},
		},
		{ autolinks: true },
	);
	return broken;
};
