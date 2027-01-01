import { Clock, Effect, Schedule } from "effect";
import type { Playwright } from "effect-playwright";

import { installMotionProbe, type MotionRecording } from "./probe";
import { inputTime, type Place, type Places } from "./report";

const SETTLED_MS = 500;
const LONGEST_RECORDING_MS = 10_000;

const findPlaces = (page: Playwright.Page) =>
	page
		.use((raw) =>
			Promise.all(
				raw.frames().map(
					// @effect-diagnostics-next-line asyncFunction:off -- Playwright's own objects take promises.
					async (frame): Promise<readonly [number, Place]> => {
						const origin = await frame.evaluate(() => performance.timeOrigin);
						if (frame === raw.mainFrame()) {
							return [origin, { hiddenAt: null, corner: { x: 0, y: 0 } }];
						}
						const element = await frame.frameElement();
						const hiddenAt = await element.evaluate(
							(iframe) => window.ryotMotion?.hiddenAt(iframe) ?? null,
						);
						return [origin, { hiddenAt, corner: await element.boundingBox() }];
					},
				),
			),
		)
		.pipe(
			Effect.timeout("1 second"),
			Effect.map((places): Places => new Map(places)),
			Effect.orElseSucceed(() => new Map()),
		);

/** Runs an action and watches every frame of the page until nothing moves, loads or changes. */
export const recordMotion = <A, E, R>(page: Playwright.Page, action: Effect.Effect<A, E, R>) =>
	Effect.gen(function* () {
		const recordings = new Map<number, MotionRecording>();
		let current: ReadonlyArray<number> = [];
		const readFrame = (frame: Playwright.Frame) =>
			frame
				.evaluate(() => [performance.timeOrigin, window.ryotMotion?.read()] as const)
				.pipe(
					Effect.map(([origin, recording]) => {
						if (recording) {
							recordings.set(origin, recording);
						}
						return origin;
					}),
					Effect.timeout("500 millis"),
					Effect.orElseSucceed(() => 0),
				);
		const read = page.frames.pipe(
			Effect.flatMap(Effect.forEach(readFrame, { concurrency: "unbounded" })),
			Effect.map((origins) => {
				current = origins;
			}),
		);
		const isUnfinished = page
			.evaluate(() => document.body.innerText.trim() === "")
			.pipe(
				Effect.timeout("500 millis"),
				Effect.orElseSucceed(() => true),
				Effect.map(
					(isEmpty) =>
						isEmpty || current.some((origin) => recordings.get(origin)?.isLoading === true),
				),
			);

		yield* Effect.addFinalizer(() =>
			page.frames.pipe(
				Effect.flatMap(
					Effect.forEach((frame) => frame.evaluate(() => window.ryotMotion?.stop()), {
						discard: true,
						concurrency: "unbounded",
					}),
				),
				Effect.timeout("500 millis"),
				Effect.ignore,
			),
		);
		// The action still has to run when a frame is gone or doesn't answer.
		yield* Effect.ignore(page.addInitScript(installMotionProbe));
		yield* page.frames.pipe(
			Effect.flatMap(
				Effect.forEach(
					(frame) =>
						frame.evaluate(installMotionProbe).pipe(Effect.timeout("1 second"), Effect.ignore),
					{ discard: true, concurrency: "unbounded" },
				),
			),
		);
		// A page that goes away takes its measurements with it, so they are read while the action runs.
		yield* read.pipe(Effect.repeat(Schedule.spaced("60 millis")), Effect.forkScoped);
		// The page works out its clock from whole milliseconds, so it can run almost one behind.
		const calledAt = (yield* Clock.currentTimeMillis) - 1;
		const result = yield* action;
		const actedAt = yield* Clock.currentTimeMillis;
		yield* Effect.all({ unfinished: isUnfinished, now: Clock.currentTimeMillis }).pipe(
			Effect.repeat({
				schedule: Schedule.spaced("60 millis"),
				until: ({ now, unfinished }) => {
					const activeAt = Math.max(
						actedAt,
						...[...recordings.values()].map((recording) => recording.activeAt),
					);
					return (
						(!unfinished && now - activeAt > SETTLED_MS) || now - actedAt > LONGEST_RECORDING_MS
					);
				},
			}),
		);
		yield* read;
		const end = yield* Clock.currentTimeMillis;
		const places = yield* findPlaces(page);
		const all = [...recordings.values()];
		return {
			end,
			result,
			places,
			recordings: all,
			isUnfinished: yield* isUnfinished,
			start: inputTime(all, calledAt, end) ?? calledAt,
		};
	}).pipe(Effect.scoped);
