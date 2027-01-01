import { recordMotion } from "@ryot-io/browser/record";
import { describeMotion } from "@ryot-io/browser/report";
import { Effect } from "effect";
import { Playwright, PlaywrightSpawner } from "effect-playwright";

import { expect, it } from "~/support/effect-test";

const screen = `
	<style>
		body { margin: 0 } section, form, [role=dialog] { width: 300px; height: 100px }
		@keyframes appear { from { opacity: 0 } }
	</style>
	<main>
		<div id="part"><section aria-label="Buttons">Update page</section></div>
		<p>Start workout</p>
		<div role="dialog" aria-label="Settings" hidden>Settings</div>
	</main>
	<script>
		const part = document.querySelector("#part");
		const form = (style = "") => '<form aria-label="Page number" style="' + style + '">200</form>';
		const actions = {
			s: () => { part.innerHTML = form(); },
			f: () => { part.innerHTML = form("animation: appear 200ms"); },
			d: () => {
				document.body.insertAdjacentHTML("beforeend", '<div role="dialog" aria-label="Log">Log</div>');
			},
			h: () => { document.querySelector("[aria-label=Settings]").toggleAttribute("hidden"); },
			c: () => {
				part.style.display = "grid";
				part.insertAdjacentHTML("beforeend", form("grid-area: 1/1; animation: appear 200ms linear"));
				const old = part.firstElementChild;
				old.style.gridArea = "1/1";
				old.animate([{ opacity: 1 }, { opacity: 0 }], 200).finished.then(() => old.remove());
			},
		};
		addEventListener("keydown", ({ key }) => actions[key]());
	</script>`;

it.live("tells sudden and muddled changes from ones that play", () =>
	Effect.gen(function* () {
		const browser = yield* Playwright.Browser;
		const page = yield* browser.newPage({ viewport: { width: 390, height: 844 } });
		const watch = (key: string) =>
			Effect.gen(function* () {
				yield* page.goto("about:blank");
				yield* page.setContent(screen);
				const { end, start, recordings } = yield* recordMotion(page, page.keyboard.press(key));
				return describeMotion({ end, start, recordings, frames: [] }).map(
					({ text, level }) => `${level}: ${text}`,
				);
			});
		expect(yield* watch("s")).toEqual([
			'check: section "Buttons" turns into form "Page number" in one frame',
		]);
		expect(yield* watch("f")).toEqual([]);
		expect(yield* watch("d")).toEqual([
			'problem: dialog "Log" pops in: its first frame is already its final one, so no entrance played',
		]);
		expect(yield* watch("h")).toEqual([
			'problem: dialog "Settings" pops in: its first frame is already its final one, so no entrance played',
		]);
		expect(yield* watch("c")).toEqual([
			'check: section "Buttons" is still fading out where form "Page number" fades in, so both show at once',
		]);
	}).pipe(PlaywrightSpawner.withBrowser),
);
