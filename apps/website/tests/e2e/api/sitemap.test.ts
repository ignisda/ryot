import { expect } from "bun:test";

import { webRequest } from "@ryot-io/testing/web-request";
import { Effect } from "effect";

import { startWebsite } from "../support/harness";
import { websiteTest } from "../support/test";

websiteTest((test) => {
	test.effect("sitemap links open directly for anonymous crawlers", () =>
		Effect.gen(function* () {
			const { origin } = yield* startWebsite();
			const get = (path: string) => webRequest(new URL(path, origin), { redirect: "manual" });
			const sitemap = yield* get("/sitemap.xml");
			expect(sitemap.status).toBe(200);
			expect(sitemap.headers.get("content-type")).toContain("application/xml");

			const xml = yield* Effect.promise(() => sitemap.text());
			const links = Array.from(xml.matchAll(/<loc>([^<]+)<\/loc>/g), (match) => new URL(match[1]));
			expect(links.length).toBeGreaterThan(0);
			for (const link of links) {
				expect(link.origin).toBe("https://ryot.io");
				const page = yield* get(link.pathname);
				expect(page.status, link.href).toBe(200);
				expect(page.headers.get("content-type"), link.href).toContain("text/html");
			}
		}),
	);
});
