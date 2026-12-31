import { describe, expect, it } from "bun:test";

import type { AppProfile } from "@ryot-io/contract/modules/applications/profiles";

import { appManifest, installAppManifest } from "#/modules/shell/app-manifest";

const app = (id: string, name: string, isDefault = false): AppProfile => ({
	id,
	name,
	isDefault,
	revision: 1,
	start: "home",
	readOnly: false,
	theme: "inherit",
});

const personal = app("personal", "Personal", true);
const work = app("work club", "Work");

describe("app manifest", () => {
	it("replaces the signed-out manifest while an app is open and restores it on sign-out", () => {
		const head = document.createElement("head");
		const link = document.createElement("link");
		link.rel = "manifest";
		link.href = "https://ryot.example/manifest.json";
		head.append(link);
		const manifest = appManifest("https://ryot.example", work, [personal, work]);

		const restore = installAppManifest(head, manifest);
		expect(head.querySelectorAll('link[rel="manifest"]')).toHaveLength(1);
		expect(decodeURIComponent(link.href)).toContain(manifest.start_url);
		restore?.();
		expect(link.href).toBe("https://ryot.example/manifest.json");
	});

	it("launches the open app from the Home Screen and lists every app as a shortcut", () => {
		const manifest = appManifest("https://ryot.example", work, [personal, work]);

		expect(manifest.name).toBe("Work");
		expect(manifest.start_url).toBe("https://ryot.example/?app=work%20club");
		expect(manifest.shortcuts).toEqual([
			{ name: "Personal", url: "https://ryot.example/" },
			{ name: "Work", url: "https://ryot.example/?app=work%20club" },
		]);
	});

	it("names the default app after the product", () => {
		const manifest = appManifest("https://ryot.example", personal, [personal]);

		expect(manifest.name).toBe("Ryot");
		expect(manifest.short_name).toBe("Ryot");
	});
});
