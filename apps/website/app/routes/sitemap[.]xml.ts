import { $path } from "safe-routes";

import { blogSlugs } from "~/content/blog-registry";

export function loader() {
	const paths = [
		$path("/"),
		`${$path("/pricing-promise")}/`,
		$path("/privacy"),
		`${$path("/terms")}/`,
		...blogSlugs.map((slug) => $path("/blog/:slug", { slug: encodeURIComponent(slug) })),
	];
	const urls = paths.map((path) => `  <url><loc>https://ryot.io${path}</loc></url>`);
	return new Response(
		`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join("\n")}
</urlset>
`,
		{ headers: { "Content-Type": "application/xml; charset=utf-8" } },
	);
}
