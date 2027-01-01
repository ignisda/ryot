import { Effect, FileSystem } from "effect";
import type { Playwright } from "effect-playwright";

import type { Box } from "./probe";

export const PIXELS_WIDE = 72;
const WHOLE_SCREEN: Box = { x: 0, y: 0, width: 1, height: 1 };

export type Screenshot = { readonly time: number; readonly image: string };

/** Chrome decodes its own screenshots, so reading pixels needs no image library. */
export const readPixels = Effect.fn(function* (
	page: Playwright.Page,
	screenshots: ReadonlyArray<Screenshot>,
	region: Box = WHOLE_SCREEN,
) {
	return yield* Effect.forEach(
		screenshots,
		(screenshot) =>
			page
				.evaluate(
					// @effect-diagnostics-next-line asyncFunction:off -- The browser runs this callback.
					async ([image, width, part]) => {
						const picture = new Image();
						picture.src = `data:image/jpeg;base64,${image}`;
						await picture.decode();
						const from = { x: picture.width * part.x, y: picture.height * part.y };
						const size = {
							width: picture.width * part.width,
							height: picture.height * part.height,
						};
						const height = Math.max(1, Math.round((size.height / size.width) * width));
						const context = new OffscreenCanvas(width, height).getContext("2d");
						context?.drawImage(
							picture,
							from.x,
							from.y,
							size.width,
							size.height,
							0,
							0,
							width,
							height,
						);
						const { data = new Uint8ClampedArray() } =
							context?.getImageData(0, 0, width, height) ?? {};
						return Array.from({ length: width * height }, (_, index) => data[index * 4 + 1] ?? 0);
					},
					[screenshot.image, PIXELS_WIDE, region] as const,
				)
				.pipe(Effect.map((pixels) => ({ ...screenshot, pixels: Uint8Array.from(pixels) }))),
		{ concurrency: 8 },
	);
});

const FRAMES_A_SECOND = 60;

/** The frames of a screen recording, in milliseconds since it began. */
export const readRecording = Effect.fn(function* (
	page: Playwright.Page,
	recording: { readonly to: number; readonly path: string; readonly from: number },
) {
	const fs = yield* FileSystem.FileSystem;
	const bytes = Buffer.from(yield* fs.readFile(recording.path)).toString("base64");
	yield* page.setContent("<video muted></video><canvas></canvas>");
	const video = yield* page.evaluate(
		(source) => {
			const loaded = Promise.withResolvers<
				undefined | { width: number; height: number; duration: number }
			>();
			const player = document.querySelector("video");
			const canvas = document.querySelector("canvas");
			if (!player || !canvas) {
				return undefined;
			}
			player.addEventListener("error", () => loaded.resolve(undefined));
			player.addEventListener("loadeddata", () => {
				const { duration, videoWidth, videoHeight } = player;
				const scale = Math.min(1, 800 / Math.min(videoWidth, videoHeight));
				canvas.width = Math.round(videoWidth * scale);
				canvas.height = Math.round(videoHeight * scale);
				loaded.resolve({ duration, width: canvas.width, height: canvas.height });
			});
			player.src = source;
			return loaded.promise;
		},
		// Chrome works out the real format by itself, but refuses a .mov that is labelled as one.
		`data:video/mp4;base64,${bytes}`,
	);
	if (!video) {
		return undefined;
	}
	const count = Math.ceil(
		(Math.min(recording.to, video.duration) - recording.from) * FRAMES_A_SECOND,
	);
	const all = yield* Effect.forEach(
		Array.from(
			{ length: Math.max(0, count) },
			(_, index) => recording.from + index / FRAMES_A_SECOND,
		),
		(time) =>
			page
				.evaluate(
					(at) => {
						const drawn = Promise.withResolvers<string>();
						const player = document.querySelector("video");
						const canvas = document.querySelector("canvas");
						if (!player || !canvas) {
							return "";
						}
						player.addEventListener(
							"seeked",
							() => {
								canvas.getContext("2d")?.drawImage(player, 0, 0, canvas.width, canvas.height);
								drawn.resolve(canvas.toDataURL("image/jpeg", 0.8).split(",")[1] ?? "");
							},
							{ once: true },
						);
						player.currentTime = at;
						return drawn.promise;
					},
					// The middle of a frame, because its edge can round to the one before.
					time + 0.5 / FRAMES_A_SECOND,
				)
				.pipe(Effect.map((image): Screenshot => ({ image, time: time * 1000 }))),
	);
	return { ...video, frames: all.filter(({ image }, index) => image !== all[index - 1]?.image) };
});

type StripFrame = { readonly label: string; readonly image: string; readonly isFlagged: boolean };

const percent = (share: number) => `${share * 100}%`;
const source = ({ image }: Pick<StripFrame, "image">) => `data:image/jpeg;base64,${image}`;

export const drawStrip = Effect.fn(function* (
	page: Playwright.Page,
	strip: {
		readonly path: string;
		readonly title: string;
		readonly region: Box | undefined;
		readonly frames: ReadonlyArray<StripFrame>;
		readonly screen: { readonly width: number; readonly height: number };
	},
) {
	const { region, screen, frames } = strip;
	const isLandscape = screen.width > screen.height;
	const isWide = isLandscape && (region?.width ?? 1) > 0.5;
	let [columns, width] = region ? [4, 385] : [6, 250];
	if (isWide) {
		[columns, width] = [3, 520];
	}
	const part = region ?? WHOLE_SCREEN;
	const ratio = (part.width * screen.width) / (part.height * screen.height);
	const [first] = frames;
	yield* page.setViewportSize({ height: 600, width: columns * (width + 8) + 8 });
	yield* page.setContent(
		`<style>
			body { margin: 0; padding: 8px 0 0 8px; font: 600 15px ui-monospace, monospace; background: #fff; color: #111 }
			h2 { margin: 4px 0 8px; font-size: 17px }
			div { display: grid; grid-template-columns: repeat(${columns}, ${width}px); gap: 8px; margin-bottom: 16px }
			figure { margin: 0 } section { position: relative; outline: 1px solid #bbb; overflow: hidden }
			img { position: absolute }
			aside { position: relative; width: ${isLandscape ? 520 : 200}px; margin-bottom: 16px } aside img { position: static; display: block; width: 100% }
			b { position: absolute; outline: 4px solid #c00 }
			.flagged { background: #c00; color: #fff } .flagged section { outline: 4px solid #c00 }
		</style><h2>${Bun.escapeHTML(strip.title)}</h2>${
			region && first
				? `<aside><img src="${source(first)}"><b style="left:${percent(region.x)};top:${percent(region.y)};width:${percent(region.width)};height:${percent(region.height)}"></b></aside>`
				: ""
		}<div>${frames
			.map(
				(frame) =>
					`<figure${frame.isFlagged ? ' class="flagged"' : ""}>${frame.label}<section style="aspect-ratio:${ratio}"><img src="${source(frame)}" style="width:${percent(1 / part.width)};left:${percent(-part.x / part.width)};top:${percent(-part.y / part.height)}"></section></figure>`,
			)
			.join("")}</div>`,
	);
	yield* page.screenshot({ fullPage: true, path: strip.path });
});
