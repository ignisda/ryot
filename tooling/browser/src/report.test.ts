import { describe, expect, it } from "bun:test";

import type { MotionRecording, SurfaceSample } from "./probe";
import { describeMotion, describeRecording } from "./report";

type Surface = MotionRecording["surfaces"][number];

const surface = (samples: ReadonlyArray<SurfaceSample>, rest: Partial<Surface> = {}): Surface => ({
	samples,
	animatedAt: [],
	removedAt: null,
	wasPresent: false,
	name: 'dialog "Log"',
	...rest,
});

const slide = (from: number, positions: ReadonlyArray<number>): ReadonlyArray<SurfaceSample> =>
	positions.map((y, index) => ({
		y,
		x: 0,
		width: 390,
		opacity: 1,
		height: 250,
		endsAt: null,
		time: from + index * 17,
	}));

const shift = (time: number, y: number) => ({
	time,
	score: Math.abs(y) / 1000,
	moved: [`section "Notes" by x 0, y ${y} px`],
});

const judge = (
	surfaces: ReadonlyArray<Surface>,
	reducesMotion = false,
	hiddenAt: null | number = null,
	shifts: MotionRecording["shifts"] = [],
) =>
	describeMotion({
		end: 2000,
		frames: [],
		start: 1000,
		places: new Map([[0, { hiddenAt, corner: null }]]),
		recordings: [
			{
				shifts,
				surfaces,
				swaps: [],
				stalls: [],
				inputs: [],
				openedAt: 0,
				activeAt: 0,
				overlaps: [],
				reducesMotion,
				animations: [],
				isLoading: false,
				hasNavigated: false,
			},
		],
	}).map(({ text, level }) => `${level}: ${text}`);

describe("dialogs", () => {
	it("tells an entrance that played from one that was skipped", () => {
		expect(judge([surface(slide(1010, [844, 700, 594]))])).toEqual([
			'ok: dialog "Log" animates in over 34 ms (y 844→594)',
		]);
		expect(judge([surface(slide(1010, [594]))])).toEqual([
			'problem: dialog "Log" pops in: its first frame is already its final one, so no entrance played',
		]);
		expect(judge([surface(slide(1010, [594]))], true)).toEqual([
			'ok: dialog "Log" appears at once, as reduced motion asks',
		]);
	});

	it("doesn't blame the page for frames a slow machine never drew", () => {
		expect(judge([surface(slide(1010, [844, 594]), { animatedAt: [1010] })])).toEqual([
			'ok: dialog "Log" animates in over 17 ms (y 844→594)',
		]);
	});

	it("tells an exit that played from one that was skipped", () => {
		const open = slide(500, [594]);
		const leaving = surface([...open, ...slide(1020, [650, 750, 840])], {
			removedAt: 1075,
			wasPresent: true,
		});
		expect(judge([leaving])).toEqual(['ok: dialog "Log" animates out over 55 ms (y 594→840)']);
		const samples = leaving.samples.map((sample) => ({ ...sample, endsAt: 1220 }));
		for (const hiddenAt of [null, 1100]) {
			expect(judge([{ ...leaving, samples }], false, hiddenAt)).toEqual([
				'problem: dialog "Log" is cut off while it animates out, 145 ms before the end (y 594→840)',
			]);
		}
		expect(judge([surface(open, { removedAt: 1020, wasPresent: true })])).toEqual([
			'problem: dialog "Log" pops out: it was removed in one frame, so no exit played',
		]);
	});

	it("sees an open dialog jump right after the action", () => {
		const samples = [...slide(990, [100]), ...slide(1010, [200])];
		expect(judge([surface(samples, { wasPresent: true })])).toEqual([
			'check: dialog "Log" jumps in one frame while open (y 100→200)',
		]);
	});

	it("tells content that jumps from content that moves over several frames", () => {
		const played = [shift(1020, 60), shift(1037, 45), shift(1053, 20), shift(1070, 5)];
		expect(judge([], false, null, played)).toEqual([]);
		expect(judge([], false, null, [...played, shift(1400, 60)])).toEqual([
			'check: content jumps (layout shift 0.06): section "Notes" by x 0, y 60 px',
		]);
		expect(judge([], false, null, [shift(1020, 60), shift(1037, -60)])).toHaveLength(2);
	});

	it("doesn't take the menu that opened a dialog for one it replaces", () => {
		const menu = surface(slide(500, [100]), { name: "menu", removedAt: 1017, wasPresent: true });
		expect(judge([menu, surface(slide(1010, [844, 700, 594]))])).toEqual([
			'ok: dialog "Log" animates in over 34 ms (y 844→594)',
			"problem: menu pops out: it was removed in one frame, so no exit played",
		]);
	});

	it("accepts a taller dialog that rises from the one it replaces", () => {
		const loading = surface(slide(500, [700]), {
			removedAt: 1100,
			wasPresent: true,
			name: 'dialog "Loading"',
		});
		expect(judge([loading, surface(slide(1100, [690, 640, 594]))])).toEqual([
			'ok: dialog "Log" takes over from dialog "Loading" over 34 ms (y 700→594)',
		]);
	});

	it("notices a dialog that enters again over the one it replaces", () => {
		const loading = surface(slide(500, [594]), {
			removedAt: 1100,
			wasPresent: true,
			name: 'dialog "Loading"',
		});
		expect(judge([loading, surface(slide(1100, [844, 700, 594]))])).toEqual([
			'problem: dialog "Log" animates in again on top of dialog "Loading", which was already open',
		]);
		expect(judge([loading, surface(slide(1100, [594]))])).toEqual([
			'ok: dialog "Log" replaces dialog "Loading" in one frame (same place and size)',
		]);
	});
});

const full = Uint8Array.from({ length: 1000 }, (_, index) => (index * 37) % 256);
const other = Uint8Array.from({ length: 1000 }, (_, index) => (index * 91 + 40) % 256);
const empty = new Uint8Array(1000);
const judgeFrames = (frames: ReadonlyArray<readonly [number, Uint8Array]>) =>
	describeMotion({
		end: 2000,
		start: 1000,
		recordings: [],
		frames: frames.map(([time, pixels]) => ({ time, pixels })),
	}).map(({ time, text }) => `${time} ${text.replace(/\d+%/, "some")}`);

describe("whole screens", () => {
	it("sees content that is swapped out and comes straight back", () => {
		expect(
			judgeFrames([
				[1000, empty],
				[1100, full],
				[1117, other],
				[1200, full],
			]),
		).toEqual([
			"1117 the screen flashes: some of it changes, then goes back to how it was 83 ms later",
		]);
	});

	it("tells a sudden change in a recording from one that plays", () => {
		const shades = (share: number) =>
			full.map((value, index) => (index < share * 1000 ? 0 : value));
		const played = [1000, 1017, 1034, 1051].map((time, index) => ({
			time,
			pixels: shades(0.3 + index * 0.05),
		}));
		expect(
			describeRecording([
				{ time: 0, pixels: full },
				{ time: 500, pixels: shades(0.3) },
				...played,
			]).map(({ time, level }) => [time, level]),
		).toEqual([
			[500, "check"],
			[1017, "ok"],
		]);
		const hidden = [0, 0.03, 0.06, 0.36, 0.39].map((share, index) => ({
			pixels: shades(share),
			time: 1000 + index * 17,
		}));
		expect(describeRecording(hidden).map(({ time, level }) => [time, level])).toEqual([
			[1017, "ok"],
			[1051, "check"],
		]);
	});

	it("sees the gap between one page going and the next one appearing", () => {
		expect(
			judgeFrames([
				[990, full],
				[1050, empty],
				[1250, other],
			]),
		).toEqual(["1050 the screen is nearly empty for 200 ms between two full screens"]);
	});
});
