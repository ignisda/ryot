import { BunRuntime, BunServices } from "@effect/platform-bun";
import { sortBy } from "@ryot-io/ts-utils/lodash";
import { $ } from "bun";
import { Cause, Console, DateTime, Effect, FileSystem, Layer, Path, Schema } from "effect";
import { Playwright } from "effect-playwright";

import { recordMotion } from "./record";
import {
	chooseFrames,
	chooseRegion,
	describeMotion,
	describeRecording,
	type DrawnFrame,
	findChangedRegion,
	type Finding,
} from "./report";
import { drawStrip, PIXELS_WIDE, readPixels, readRecording, type Screenshot } from "./strip";

const FRAMES_IN_STRIP = 12;

/** Commands a person's own action would match. The rest only look at the page or set it up. */
const actions = new Set([
	"tap",
	"back",
	"drag",
	"find",
	"check",
	"click",
	"press",
	"select",
	"forward",
	"uncheck",
	"dblclick",
]);

const isAction = ([command = "", ...rest]: ReadonlyArray<string>) =>
	actions.has(command) &&
	!(command === "find" && rest.some((word) => word === "fill" || word === "type"));

const levels = { ok: "ok     ", check: "CHECK  ", problem: "PROBLEM" } as const;

const session = Effect.promise(() =>
	$`agent-browser session id --scope worktree --prefix ryot`.text(),
).pipe(Effect.map((name) => name.trim()));

const pass = (name: string, args: ReadonlyArray<string>) =>
	Effect.promise(
		() =>
			Bun.spawn(["agent-browser", "--session", name, ...args], {
				stdin: "inherit",
				stdout: "inherit",
				stderr: "inherit",
			}).exited,
	);

const ask = (name: string, ...args: ReadonlyArray<string>) =>
	Effect.promise(() => $`agent-browser --session ${name} ${args}`.quiet().nothrow().text()).pipe(
		Effect.map((text) => text.trim()),
	);

const connect = Effect.fn(function* (name: string) {
	const playwright = yield* Playwright.Playwright;
	return yield* playwright.connectCDPScoped(yield* ask(name, "get", "cdp-url"), {
		noDefaults: true,
	});
});

const openStudio = (browser: Playwright.Browser) =>
	browser.newContext().pipe(Effect.flatMap((context) => context.newPage));

const report = Effect.fn(function* (
	studio: Playwright.Page,
	input: {
		readonly start: number;
		readonly title: string;
		readonly heading: string;
		readonly nothingFound: string;
		readonly print: typeof Console.log;
		readonly findings: ReadonlyArray<Finding>;
		readonly screenshots: ReadonlyArray<Screenshot>;
		readonly frames: ReadonlyArray<Screenshot & DrawnFrame>;
		readonly screen: { readonly width: number; readonly height: number };
	},
) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const { start, frames, screen, findings } = input;
	const region = chooseRegion(findings, screen) ?? findChangedRegion(frames, PIXELS_WIDE);
	const chosen = chooseFrames(
		region ? yield* readPixels(studio, input.screenshots, region) : frames,
		findings,
		FRAMES_IN_STRIP,
	);
	const flagged = findings.filter(({ level }) => level !== "ok");
	const directory = path.resolve("tmp/browser/motion");
	yield* fs.makeDirectory(directory, { recursive: true });
	const slug = input.title.replaceAll(/[^\w]+/g, "-").slice(-50);
	const clock = DateTime.formatIso(yield* DateTime.now)
		.slice(11, 23)
		.replaceAll(/[:.]/g, "");
	const file = path.join(directory, `${clock}-${slug}.png`);
	yield* drawStrip(studio, {
		region,
		screen,
		path: file,
		title: input.title,
		frames: chosen.map(({ time, image }, position) => {
			const previous = chosen[position - 1]?.time ?? Infinity;
			return {
				image,
				label: time < start ? "before" : `${Math.round(time - start)} ms`,
				isFlagged: flagged.some((finding) => finding.time > previous && finding.time <= time),
			};
		}),
	});
	yield* input.print(
		[
			input.heading,
			...findings.map(
				({ time, text, level }) =>
					`  ${levels[level]} ${String(Math.round(time - start)).padStart(5)}  ${text}`,
			),
			...(findings.length === 0 ? [`  ${input.nothingFound}`] : []),
			`  Frames: ${file}`,
		].join("\n"),
	);
});

const Tabs = Schema.fromJsonString(
	Schema.Struct({
		data: Schema.Struct({
			tabs: Schema.Array(Schema.Struct({ active: Schema.Boolean, targetId: Schema.String })),
		}),
	}),
);

const findActivePage = Effect.fn(function* (name: string, browser: Playwright.Browser) {
	const { data } = yield* Schema.decodeEffect(Tabs)(yield* ask(name, "tab", "list", "--json"));
	const activeId = data.tabs.find(({ active }) => active)?.targetId;
	const pages = yield* Effect.forEach(
		browser.contexts().flatMap((context) => context.pages()),
		(page) =>
			Effect.gen(function* () {
				const chrome = yield* page.use((raw) => raw.context().newCDPSession(raw));
				const { targetInfo } = yield* Effect.promise(() => chrome.send("Target.getTargetInfo"));
				return targetInfo.targetId === activeId ? [{ page, chrome }] : [];
			}).pipe(Effect.catchCause(() => Effect.succeed([]))),
	);
	return pages.flat()[0];
});

const startWatching = Effect.fn(function* (name: string) {
	const browser = yield* connect(name);
	const active = yield* findActivePage(name, browser);
	if (!active) {
		return undefined;
	}
	const { page, chrome } = active;
	const screenshots: Screenshot[] = [];
	chrome.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
		screenshots.push({ image: data, time: (metadata.timestamp ?? 0) * 1000 });
		void chrome.send("Page.screencastFrameAck", { sessionId }).catch(() => undefined);
	});
	const screen = yield* page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
	yield* Effect.promise(() =>
		chrome.send("Page.startScreencast", {
			quality: 75,
			format: "jpeg",
			maxHeight: 2000,
			maxWidth: screen.width > 700 ? 1040 : 800,
		}),
	);
	yield* Effect.sleep("150 millis");
	return { page, screen, browser, screenshots };
});

const record = Effect.fn(function* (name: string, args: ReadonlyArray<string>) {
	const print = args.includes("--json") ? Console.error : Console.log;
	const watched = yield* startWatching(name).pipe(
		Effect.timeout("5 seconds"),
		Effect.catchCause(() => Effect.undefined),
	);
	if (!watched) {
		yield* Console.error("The page can't be watched, so this action has no motion report.");
		return yield* pass(name, args);
	}
	const { page, screen, browser, screenshots } = watched;
	const motion = yield* recordMotion(page, pass(name, args));
	const { end, start, places, recordings, isUnfinished, result: exitCode } = motion;
	if (exitCode !== 0) {
		return exitCode;
	}

	const describe = Effect.gen(function* () {
		const studio = yield* openStudio(browser);
		const ordered = sortBy(screenshots, ({ time }) => time);
		const atRest = ordered.findLastIndex(({ time }) => time <= start);
		const shown = ordered.slice(Math.max(0, atRest));
		const frames = yield* readPixels(studio, shown);
		const findings = describeMotion({ end, start, frames, places, recordings });
		if (findings.length === 0 && chooseFrames(frames, findings, 2).length < 2) {
			yield* print("Motion: nothing on screen changed.");
			return;
		}
		yield* report(studio, {
			print,
			start,
			screen,
			frames,
			findings,
			screenshots: shown,
			title: args.join(" "),
			nothingFound:
				"No menu, dialog or sheet was seen opening or closing, and nothing jumped. The frames show what changed.",
			heading: `Motion, in ms after the action (${frames.length} frames until ${Math.round(end - start)} ms${isUnfinished ? ", and something was still loading" : ""}):`,
		});
	});
	// The action is done, so a failure here must not look like one that is worth repeating.
	yield* describe.pipe(
		Effect.catchCause((cause) =>
			Console.error(`The action worked, but its motion can't be shown: ${Cause.pretty(cause)}`),
		),
	);
	return exitCode;
});

const LONGEST_PART_S = 10;

const describeFile = Effect.fn(function* (name: string, args: ReadonlyArray<string>) {
	const path = yield* Path.Path;
	const [file, first = "0", last] = args;
	const from = Number(first);
	const to = Math.min(Number(last ?? Infinity), from + LONGEST_PART_S);
	if (file === undefined || !(to > from)) {
		yield* Console.error("Usage: bun browser frames <recording> [from second] [to second]");
		return 1;
	}
	const fs = yield* FileSystem.FileSystem;
	if (!(yield* fs.exists(file))) {
		yield* Console.error(`There is no file at ${file}.`);
		return 1;
	}
	const studio = yield* openStudio(yield* connect(name));
	const recording = yield* readRecording(studio, { to, from, path: file });
	if (!recording) {
		yield* Console.error(`Chrome can't play ${file}. Convert it to an H.264 MP4 first.`);
		return 1;
	}
	const { duration } = recording;
	if (recording.frames.length === 0) {
		yield* Console.error(`${file} ends after ${duration.toFixed(1)} s, before ${from} s.`);
		return 1;
	}
	const frames = yield* readPixels(studio, recording.frames);
	yield* report(studio, {
		frames,
		start: 0,
		screen: recording,
		print: Console.log,
		screenshots: recording.frames,
		nothingFound: "Nothing moved.",
		findings: describeRecording(frames),
		title: ["frames", path.basename(file), ...args.slice(1)].join(" "),
		heading: `Recording, in ms from its start (${from} to ${Math.min(to, duration).toFixed(1)} of ${duration.toFixed(1)} s):`,
	});
	return 0;
});

const program = Effect.gen(function* () {
	const args = process.argv.slice(2);
	const [command, ...rest] = args;
	const name = yield* session;
	const isOpen = (yield* ask(name, "session", "list")).includes(name);
	if (command === "frames") {
		if (!isOpen) {
			yield* pass(name, ["open", "about:blank"]);
		}
		process.exitCode = yield* describeFile(name, rest);
		return;
	}
	process.exitCode = yield* isOpen && isAction(args) ? record(name, args) : pass(name, args);
});

BunRuntime.runMain(
	Effect.scoped(program).pipe(Effect.provide(Layer.mergeAll(BunServices.layer, Playwright.layer))),
);
