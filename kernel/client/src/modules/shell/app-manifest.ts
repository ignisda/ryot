import type { AppProfile } from "@ryot-io/contract/modules/applications/profiles";

import defaultManifest from "#/manifest.json";
import { launchHref } from "#/modules/applications/profiles";

export const appManifest = (origin: string, active: AppProfile, apps: readonly AppProfile[]) => ({
	...defaultManifest,
	...(active.isDefault ? {} : { name: active.name, short_name: active.name }),
	scope: new URL(defaultManifest.scope, origin).href,
	start_url: new URL(launchHref(active), origin).href,
	shortcuts: apps.map((app) => ({ name: app.name, url: new URL(launchHref(app), origin).href })),
	icons: defaultManifest.icons.map(({ src, type, sizes, purpose }) => ({
		type,
		sizes,
		purpose,
		src: new URL(src, origin).href,
	})),
});

export function installAppManifest(head: HTMLElement, manifest: ReturnType<typeof appManifest>) {
	const link = head.querySelector<HTMLLinkElement>('link[rel="manifest"]');
	if (!link) {
		return undefined;
	}
	const defaultHref = link.href;
	link.href = `data:application/manifest+json,${encodeURIComponent(JSON.stringify(manifest))}`;
	return () => {
		link.href = defaultHref;
	};
}
