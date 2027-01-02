import { palette } from "@ryot-io/brand";
import { buildVersion } from "@ryot-io/contract/modules/system/version";
import tailwindcss from "@tailwindcss/vite";
import { devtools } from "@tanstack/devtools-vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";

import { THEME_PREFERENCE_KEY } from "./src/modules/theme/preference";

const background = (theme: "dark" | "light") =>
	`{color-scheme:${theme};background:${palette[theme].bg}}`;
/** What shows until the app's styles and code have loaded. */
const firstPaint = [
	`:root${background("light")}`,
	`@media (prefers-color-scheme:dark){:root${background("dark")}}`,
	`:root[data-theme=light]${background("light")}`,
	`:root[data-theme=dark]${background("dark")}`,
].join("");
const storedTheme = `try{const t=localStorage.getItem(${JSON.stringify(THEME_PREFERENCE_KEY)});if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch{}`;

const config = defineConfig((_conf) => {
	return {
		tsconfig: "tsconfig.json",
		define: {
			"import.meta.env.RYOT_VERSION": JSON.stringify(buildVersion(process.env["RYOT_VERSION"])),
		},
		resolve: {
			tsconfigPaths: true,
			alias: [
				{
					find: /^@formatjs\/icu-messageformat-parser$/,
					replacement: "@formatjs/icu-messageformat-parser/no-parser.js",
				},
			],
		},
		server: {
			cors: true,
			strictPort: true,
			allowedHosts: true,
			headers: { "Cache-Control": "no-store" },
			port: Number(process.env["RYOT_DEV_CLIENT_PORT"] ?? 3005),
			proxy: {
				"^/(?:api|\\.well-known)(?:/|$)": {
					ws: true,
					changeOrigin: true,
					target: `http://localhost:${process.env["PORT"] ?? 3000}`,
				},
			},
		},
		plugins: [
			devtools(),
			tailwindcss(),
			tanstackRouter({ target: "react", autoCodeSplitting: true }),
			viteReact(),
			{
				name: "ryot-theme-color",
				transformIndexHtml: () => [
					...(["light", "dark"] as const).map((theme) => ({
						tag: "meta",
						injectTo: "head" as const,
						attrs: {
							name: "theme-color",
							content: palette[theme].bg,
							media: `(prefers-color-scheme: ${theme})`,
						},
					})),
					{ tag: "script", children: storedTheme, injectTo: "head" as const },
					{ tag: "style", children: firstPaint, injectTo: "head" as const },
				],
			},
		],
	};
});

export default config;
