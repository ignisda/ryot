import { recordMotion } from "@ryot-io/browser/record";
import { describeMotion } from "@ryot-io/browser/report";
import { Effect } from "effect";
import { Playwright, PlaywrightSpawner } from "effect-playwright";

import { createAuthenticatedClient } from "~/fixtures/kernel";
import { createBuiltinMediaLifecycleFixture } from "~/fixtures/plugins/media";
import { mediaPluginFrame } from "~/fixtures/plugins/media/frame";
import { signInThroughHostedOAuth } from "~/support/browser";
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
		<div role="dialog" aria-label="Filters" style="position: fixed; top: 400px">Filters</div>
		<div id="page">
			<iframe srcdoc='<div role="dialog" aria-label="Review">Review</div>'></iframe>
		</div>
	</main>
	<script>
		const part = document.querySelector("#part");
		const form = (style = "") => '<form aria-label="Page number" style="' + style + '">200</form>';
		const afterFrames = (count, next) =>
			requestAnimationFrame(() => (count > 1 ? afterFrames(count - 1, next) : next()));
		const actions = {
			s: () => { part.innerHTML = form(); },
			f: () => { part.innerHTML = form("animation: appear 200ms"); },
			d: () => {
				document.body.insertAdjacentHTML("beforeend", '<div role="dialog" aria-label="Log">Log</div>');
			},
			h: () => { document.querySelector("[aria-label=Settings]").toggleAttribute("hidden"); },
			z: () => {
				part.animate([{ opacity: 1 }, { opacity: 0.5 }], 400);
				requestAnimationFrame(() => {
					const until = performance.now() + 200;
					while (performance.now() < until);
				});
			},
			o: () => {
				const filters = document.querySelector("[aria-label=Filters]");
				filters.animate([{ opacity: 1 }, { opacity: 0 }], 600);
				setTimeout(() => filters.remove(), 200);
			},
			r: () => {
				const filters = document.querySelector("[aria-label=Filters]");
				const exit = filters.animate([{ opacity: 0 }, { opacity: 1 }], 300);
				exit.reverse();
				exit.finished.then(() => filters.remove());
			},
			e: () => {
				const filters = document.querySelector("[aria-label=Filters]");
				const fade = [{ opacity: 1 }, { opacity: 0, offset: 0.3 }, { opacity: 0 }];
				const exit = filters.animate(fade, { duration: 1000, fill: "forwards" });
				const finish = () => {
					exit.finish();
					afterFrames(2, () => filters.remove());
				};
				const wait = () => afterFrames(2, exit.currentTime < 300 ? wait : finish);
				wait();
			},
			q: () => {
				const filters = document.querySelector("[aria-label=Filters]");
				const exit = filters.animate([{ opacity: 1 }, { opacity: 0 }], 600);
				setTimeout(() => {
					exit.pause();
					afterFrames(3, () => filters.remove());
				}, 200);
			},
			j: () => {
				const filters = document.querySelector("[aria-label=Filters]");
				filters.animate([{ color: "red" }, { color: "blue" }], 600);
				filters.style.transform = "translateY(100px)";
			},
			p: () => {
				const review = document.querySelector("iframe").contentDocument.querySelector("div");
				review.animate([{ opacity: 1 }, { opacity: 0 }], 600).finished.then(() => review.remove());
				setTimeout(() => { document.querySelector("#page").style.visibility = "hidden"; }, 200);
			},
			b: () => {
				const backdrop = document.createElement("section");
				backdrop.style = "position: fixed; inset: 0; animation: appear 200ms";
				document.body.append(backdrop);
				part.animate([{ opacity: 1 }, { opacity: 0 }], 200);
			},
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
		const record = (key: string) =>
			Effect.gen(function* () {
				yield* page.goto("about:blank");
				yield* page.setContent(screen);
				const motion = yield* recordMotion(page, page.keyboard.press(key));
				return describeMotion({ ...motion, frames: [] });
			});
		const freeze = /^movement freezes for (\d+) ms$/;
		// A busy machine adds freezes of its own.
		const watch = (key: string) =>
			record(key).pipe(
				Effect.map((findings) =>
					findings
						.filter(({ text }) => !freeze.test(text))
						.map(({ text, level }) => `${level}: ${text.replace(/, \d+ ms before .*/, "")}`),
				),
			);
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
		const freezes = (yield* record("z")).map(({ text }) => Number(freeze.exec(text)?.[1] ?? 0));
		expect(Math.max(...freezes)).toBeGreaterThanOrEqual(200);
		expect(yield* watch("o")).toEqual([
			'problem: dialog "Filters" is cut off while it animates out',
		]);
		expect((yield* watch("r")).map((text) => text.replace(/ over .*/, ""))).toEqual([
			'ok: dialog "Filters" animates out',
		]);
		expect((yield* watch("e")).map((text) => text.replace(/ over .*/, ""))).toEqual([
			'ok: dialog "Filters" animates out',
		]);
		expect(yield* watch("q")).toEqual([
			'problem: dialog "Filters" is cut off while it animates out',
		]);
		expect(yield* watch("j")).toEqual([
			'check: dialog "Filters" jumps in one frame while open (y 400→500)',
		]);
		expect(yield* watch("p")).toEqual([
			'problem: dialog "Review" is cut off while it animates out',
		]);
		expect(yield* watch("b")).toEqual([]);
		expect(yield* watch("c")).toEqual([
			'check: section "Buttons" is still fading out where form "Page number" fades in, so both show at once',
		]);
	}).pipe(PlaywrightSpawner.withBrowser),
);

it.live("moves dialogs in and out of the app and its plugins", () =>
	Effect.gen(function* () {
		const { email, client, password } = yield* createAuthenticatedClient();
		const { entityId } = yield* createBuiltinMediaLifecycleFixture(client);
		const browser = yield* Playwright.Browser;
		const page = yield* browser.newPage({ viewport: { width: 390, height: 844 } });
		yield* signInThroughHostedOAuth(page, email, password, { entryPath: "/home" });
		const watch = <E, R>(action: Effect.Effect<unknown, E, R>) =>
			recordMotion(page, action).pipe(
				Effect.map(({ end, start, recordings }) =>
					describeMotion({ end, start, recordings, frames: [] })
						.filter(({ text }) => text.startsWith("dialog"))
						.map(({ text }) => text.replace(/ over \d.*/, "")),
				),
			);
		const close = page.keyboard.press("Escape");
		const log = page.getByRole("button", { name: "Log", exact: true });
		yield* log.waitFor();
		expect(yield* watch(log.click())).toEqual(['dialog "Log" animates in']);
		expect(yield* watch(close)).toEqual(['dialog "Log" animates out']);

		yield* page.use((raw) => raw.emulateMedia({ reducedMotion: "reduce" }));
		expect(yield* watch(log.click())).toEqual([
			'dialog "Log" appears at once, as reduced motion asks',
		]);
		expect(yield* watch(close)).toEqual([
			'dialog "Log" disappears at once, as reduced motion asks',
		]);
		yield* page.use((raw) => raw.emulateMedia({ reducedMotion: "no-preference" }));

		yield* page.goto(new URL(`/e/${entityId}`, page.url()).toString());
		const media = mediaPluginFrame(page, { visible: true }).contentFrame();
		yield* media.getByRole("button", { exact: true, name: "More actions" }).click();
		const copies = media.getByRole("menuitem", { exact: true, name: "Owned copies" });
		expect(yield* watch(copies.click())).toEqual(['dialog "Owned copies" animates in']);
		const add = media.getByRole("button", { exact: true, name: "Add copy" });
		expect(yield* watch(add.click())).toEqual([
			'dialog "Add copy" takes over from dialog "Owned copies"',
		]);
		const bar = page.getByTestId("phone-bar");
		yield* close;
		yield* media.locator("[role=dialog][data-ending-style]").waitFor({ state: "attached" });
		expect(yield* bar.count).toBe(0);
		yield* media.locator("[role=dialog]").waitFor({ state: "detached" });
		yield* bar.waitFor();
	}).pipe(PlaywrightSpawner.withBrowser),
);

it.live("moves what is below a part that comes or goes", () =>
	Effect.gen(function* () {
		const { email, password } = yield* createAuthenticatedClient();
		const browser = yield* Playwright.Browser;
		const page = yield* browser.newPage({ viewport: { width: 390, height: 844 } });
		yield* signInThroughHostedOAuth(page, email, password, { entryPath: "/trackers/new" });
		const add = page.getByRole("button", { exact: true, name: "Add field" });
		/** How many frames show the button somewhere between where it was and where it ends up. */
		const framesBetween = <E, R>(action: Effect.Effect<unknown, E, R>) =>
			Effect.gen(function* () {
				const watching = yield* add.evaluateHandle((button) => {
					const tops: number[] = [];
					const watch = () => {
						tops.push(button.getBoundingClientRect().top);
						requestAnimationFrame(watch);
					};
					watch();
					return tops;
				});
				yield* action;
				yield* Effect.sleep("1 second");
				const tops = yield* page.use(() => watching.jsonValue());
				const ends = [tops.at(0) ?? 0, tops.at(-1) ?? 0];
				expect(Math.abs(Math.max(...ends) - Math.min(...ends))).toBeGreaterThan(50);
				return tops.filter((top) => top > Math.min(...ends) + 2 && top < Math.max(...ends) - 2)
					.length;
			});
		yield* add.waitFor();
		// What changes right as a page arrives is part of its arrival, and doesn't move.
		yield* Effect.sleep("500 millis");
		yield* add.click();
		const text = page.getByRole("menuitem", { exact: true, name: "Text" });
		expect(yield* framesBetween(text.click())).toBeGreaterThan(1);
		const remove = page.getByRole("button", { exact: true, name: "Remove field" });
		expect(yield* framesBetween(remove.click())).toBeGreaterThan(1);
	}).pipe(PlaywrightSpawner.withBrowser),
);
