import { sortBy } from "@ryot-io/ts-utils/lodash";

import type { Box, MotionRecording, SurfaceSample } from "./probe";

/** By the time each document began. */
export type Places = ReadonlyMap<number, Place>;

/** A frame Chrome drew, shrunk to a few thousand grey pixels. */
export type DrawnFrame = { readonly time: number; readonly pixels: Uint8Array };

/** Where a document is on the page, and when the page hid it. */
export type Place = {
	readonly hiddenAt: null | number;
	readonly corner: null | Pick<Box, "x" | "y">;
};

export type Finding = {
	readonly time: number;
	readonly text: string;
	/** Where on the page it happened, when that is known. */
	readonly box?: Box | undefined;
	readonly level: "ok" | "check" | "problem";
};

const FRAME_MS = 17;
/** Changes further apart than this belong to separate movements. */
const MOVEMENT_GAP_MS = 120;
const FLASH_MS = 400;
const LONGEST_EXIT_MS = 1000;
/** An animation that ends this much early has all but arrived. */
const CUT_OFF_MS = 50;
const LISTED_JUMPS = 3;
/** Later changes are data arriving, which the person didn't cause in that instant. */
const ANSWER_MS = 300;
/** At an even cross-fade, both sides pass through a half. */
const COMPETING_OPACITY = 0.35;
/** How many times more than the frames around it; a single dropped frame only doubles a step. */
const SUDDEN_STEP = 2.5;

type Surface = MotionRecording["surfaces"][number];

const changedShare = (a: Uint8Array, b: Uint8Array) =>
	a.reduce((count, value, index) => count + (Math.abs(value - (b[index] ?? 0)) > 10 ? 1 : 0), 0) /
	a.length;

/** The share of a frame that is not its most common shade: text, images and controls. */
const inkShare = (pixels: Uint8Array) => {
	const shades = new Uint32Array(32);
	for (const value of pixels) {
		shades[value >> 3] = (shades[value >> 3] ?? 0) + 1;
	}
	return 1 - Math.max(...shades) / pixels.length;
};

const isBetween = (time: number, start: number, end: number) => time >= start && time < end;

/** A dialog can stand in for another dialog; the menu that opened it just closes. */
const isDialog = ({ name }: Surface) => /^(alert)?dialog/.test(name);

const isSameMoment = (a: number, b: number) => Math.abs(a - b) <= 2 * FRAME_MS;

const splitMovements = ({ samples, wasPresent }: Surface) => {
	const movements: Array<[SurfaceSample, ...SurfaceSample[]]> = [];
	let previous: undefined | SurfaceSample;
	for (const [index, sample] of samples.entries()) {
		const current = movements.at(-1);
		const followsRest = wasPresent && index === 1;
		if (current && previous && !followsRest && sample.time - previous.time <= MOVEMENT_GAP_MS) {
			current.push(sample);
		} else {
			movements.push([sample]);
		}
		previous = sample;
	}
	return movements;
};

const describeChange = (from: SurfaceSample, to: SurfaceSample) =>
	(["x", "y", "width", "height", "opacity"] as const)
		.filter((property) => from[property] !== to[property])
		.map((property) => `${property} ${from[property]}→${to[property]}`)
		.join(", ");

/** Whether a movement sets off from where something else was, rather than from elsewhere. */
const continuesFrom = (old: SurfaceSample, first: SurfaceSample, last: SurfaceSample) =>
	(["x", "y", "opacity"] as const).every((property) => {
		const tolerance = property === "opacity" ? 0.02 : 2;
		const distance = Math.abs(last[property] - old[property]);
		return Math.abs(first[property] - old[property]) <= distance / 2 + tolerance;
	});

/** A slow machine draws few frames of an animation that did run, so its start counts as well. */
const hasAnimated = (
	surface: Surface,
	samples: ReadonlyArray<SurfaceSample>,
	from: number,
	to: number,
) => samples.length >= 3 || surface.animatedAt.some((time) => time >= from && time <= to);

const describeEntrance = (
	surface: Surface,
	others: ReadonlyArray<Surface>,
	reducesMotion: boolean,
): Finding | undefined => {
	const [entry] = splitMovements(surface);
	if (!entry) {
		return undefined;
	}
	const [first] = entry;
	const last = entry.at(-1) ?? first;
	const { time } = first;
	const replaced = others.find(
		(other) =>
			isDialog(surface) &&
			isDialog(other) &&
			other.removedAt !== null &&
			isSameMoment(other.removedAt, time),
	);
	if (reducesMotion) {
		return entry.length >= 3
			? {
					time,
					level: "check",
					text: `${surface.name} still animates in under reduced motion (${describeChange(first, last)})`,
				}
			: { time, level: "ok", text: `${surface.name} appears at once, as reduced motion asks` };
	}
	const old = replaced?.samples.at(-1);
	if (hasAnimated(surface, entry, time, time + 2 * FRAME_MS)) {
		if (replaced && old && continuesFrom(old, first, last)) {
			return {
				time,
				level: "ok",
				text: `${surface.name} takes over from ${replaced.name} over ${Math.round(last.time - time)} ms (${describeChange(old, last)})`,
			};
		}
		return replaced
			? {
					time,
					level: "problem",
					text: `${surface.name} animates in again on top of ${replaced.name}, which was already open`,
				}
			: {
					time,
					level: "ok",
					text: `${surface.name} animates in over ${Math.round(last.time - time)} ms (${describeChange(first, last)})`,
				};
	}
	if (replaced && old) {
		const change = describeChange(old, first);
		return {
			time,
			level: change === "" ? "ok" : "check",
			text: `${surface.name} replaces ${replaced.name} in one frame (${change || "same place and size"})`,
		};
	}
	return {
		time,
		level: "problem",
		text: `${surface.name} pops in: its first frame is already its final one, so no entrance played`,
	};
};

const describeExit = (
	surface: Surface,
	others: ReadonlyArray<Surface>,
	reducesMotion: boolean,
	start: number,
	leavesAt: number,
): Finding | undefined => {
	if (reducesMotion) {
		return {
			level: "ok",
			time: leavesAt,
			text: `${surface.name} disappears at once, as reduced motion asks`,
		};
	}
	const isReplaced = others.some(
		(other) =>
			isDialog(surface) &&
			isDialog(other) &&
			!other.wasPresent &&
			isSameMoment(other.samples[0]?.time ?? 0, leavesAt),
	);
	const movements = splitMovements(surface);
	const isStillEntering = !surface.wasPresent && movements.length === 1;
	const from = Math.max(start, leavesAt - LONGEST_EXIT_MS);
	const exit = (movements.at(-1) ?? []).filter(({ time }) => time >= from);
	const [moved] = exit;
	const last = exit.at(-1);
	if (
		moved &&
		last &&
		!isStillEntering &&
		leavesAt - last.time <= MOVEMENT_GAP_MS &&
		hasAnimated(surface, exit, from, leavesAt)
	) {
		const resting = surface.samples.findLast(({ time }) => time < moved.time) ?? moved;
		const missing = (last.endsAt ?? leavesAt) - leavesAt;
		if (missing > CUT_OFF_MS && !isReplaced) {
			return {
				time: leavesAt,
				level: "problem",
				text: `${surface.name} is cut off while it animates out, ${Math.round(missing)} ms before the end (${describeChange(resting, last)})`,
			};
		}
		return {
			level: "ok",
			time: moved.time,
			text: `${surface.name} animates out over ${Math.round(leavesAt - moved.time)} ms (${describeChange(resting, last)})`,
		};
	}
	return isReplaced
		? undefined
		: {
				time: leavesAt,
				level: "problem",
				text: `${surface.name} pops out: it was removed in one frame, so no exit played`,
			};
};

const describeJumps = (surface: Surface, start: number, end: number): ReadonlyArray<Finding> => {
	const movements = splitMovements(surface);
	return movements.flatMap((movement, index) => {
		const from = movements[index - 1]?.at(-1);
		const [to] = movement;
		if (!from || to.endsAt !== null || movement.length > 2 || !isBetween(to.time, start, end)) {
			return [];
		}
		const distance = Math.max(
			...(["x", "y", "width", "height"] as const).map((side) => Math.abs(from[side] - to[side])),
		);
		return distance < 16
			? []
			: [
					{
						time: to.time,
						level: "check" as const,
						text: `${surface.name} jumps in one frame while open (${describeChange(from, to)})`,
					},
				];
	});
};

/** Nobody sees the rest of a movement once the page hides the document around it. */
const endWhenHidden = (surface: Surface, hiddenAt: null | number): Surface => {
	if (hiddenAt === null || (surface.removedAt !== null && surface.removedAt <= hiddenAt)) {
		return surface;
	}
	const samples = surface.samples.filter(({ time }) => time <= hiddenAt);
	const isMoving = (samples.at(-1)?.endsAt ?? 0) > hiddenAt + CUT_OFF_MS;
	return isMoving ? { ...surface, samples, removedAt: hiddenAt } : surface;
};

const surfaceFindings = (
	recordings: ReadonlyArray<MotionRecording>,
	start: number,
	end: number,
	places: Places,
): ReadonlyArray<Finding> => {
	const surfaces = recordings.flatMap((recording) =>
		recording.surfaces.map((surface) =>
			endWhenHidden(surface, places.get(recording.openedAt)?.hiddenAt ?? null),
		),
	);
	const reducesMotion = recordings.some((recording) => recording.reducesMotion);
	return surfaces.flatMap((surface) => {
		const others = surfaces.filter((other) => other !== surface);
		const enters = !surface.wasPresent && isBetween(surface.samples[0]?.time ?? 0, start, end);
		const leavesAt =
			surface.removedAt !== null && isBetween(surface.removedAt, start, end)
				? surface.removedAt
				: undefined;
		return [
			enters ? describeEntrance(surface, others, reducesMotion) : undefined,
			...(reducesMotion && leavesAt !== undefined ? [] : describeJumps(surface, start, end)),
			leavesAt === undefined
				? undefined
				: describeExit(surface, others, reducesMotion, start, leavesAt),
		].filter((finding) => finding !== undefined);
	});
};

/** Compares whole frames, so it also sees what happens between documents. */
const frameFindings = (frames: ReadonlyArray<DrawnFrame>): ReadonlyArray<Finding> => {
	const findings: Finding[] = [];
	const visible = frames
		.filter((frame, index) => {
			const previous = frames[index - 1];
			return previous === undefined || changedShare(previous.pixels, frame.pixels) > 0.01;
		})
		.map(({ time, pixels }) => ({ time, pixels, ink: inkShare(pixels) }));
	let calmAt = 0;
	for (const [index, frame] of visible.entries()) {
		const before = visible[index - 1];
		if (before === undefined || frame.time < calmAt) {
			continue;
		}
		const changed = changedShare(before.pixels, frame.pixels);
		const restored = visible
			.slice(index + 1)
			.find(
				({ time, pixels }) =>
					time - frame.time <= FLASH_MS && changedShare(before.pixels, pixels) < 0.03,
			);
		if (restored && changed > 0.08) {
			findings.push({
				time: frame.time,
				level: changed > 0.25 ? "problem" : "check",
				text: `the screen flashes: ${Math.round(changed * 100)}% of it changes, then goes back to how it was ${Math.round(restored.time - frame.time)} ms later`,
			});
			calmAt = restored.time;
		}
	}
	const full = Math.min(visible[0]?.ink ?? 0, visible.at(-1)?.ink ?? 0);
	const firstBlank = visible.find(({ ink }) => ink < full * 0.35);
	const lastBlank = visible.findLastIndex(({ ink }) => ink < full * 0.35);
	const filled = visible[lastBlank + 1];
	if (firstBlank && filled) {
		findings.push({
			level: "problem",
			time: firstBlank.time,
			text: `the screen is nearly empty for ${Math.round(filled.time - firstBlank.time)} ms between two full screens`,
		});
	}
	return findings;
};

const findWait = (frames: ReadonlyArray<DrawnFrame>, start: number): ReadonlyArray<Finding> => {
	const response = frames.find(
		({ time, pixels }, index) =>
			time > start && changedShare(frames[index - 1]?.pixels ?? pixels, pixels) > 0.01,
	);
	return response && response.time - start > 150
		? [
				{
					level: "check",
					time: response.time,
					text: `nothing on screen changes for the first ${Math.round(response.time - start)} ms`,
				},
			]
		: [];
};

type Shift = MotionRecording["shifts"][number];

const movement = (moved: string) => {
	const at = moved.lastIndexOf(" by x ");
	const [x = 0, y = 0] = (moved.slice(at).match(/-?\d+/g) ?? []).map(Number);
	return { x, y, name: moved.slice(0, at) };
};

/**
 * A resize that plays shifts the layout the same way in every frame. A shift that stands alone is a
 * jump, and so is one that snaps back.
 */
const standsAlone = (shift: Shift, _index: number, shifts: ReadonlyArray<Shift>) => {
	const own = shift.moved.map(movement);
	return !shifts.some(
		(other) =>
			other !== shift &&
			Math.abs(other.time - shift.time) <= 50 &&
			other.score >= shift.score / 4 &&
			other.moved
				.map(movement)
				.some(({ x, y, name }) =>
					own.some((part) => part.name === name && part.x * x >= 0 && part.y * y >= 0),
				),
	);
};

const documentFindings = (
	recordings: ReadonlyArray<MotionRecording>,
	start: number,
	end: number,
): ReadonlyArray<Finding> =>
	recordings.flatMap(({ shifts, stalls, surfaces, animations }) => {
		const isMoving = (time: number) =>
			animations.some(
				(animation) => time >= animation.time && time < animation.time + animation.duration,
			) ||
			surfaces.some(({ samples }) => samples.some((sample) => Math.abs(sample.time - time) < 50));
		const jumps = sortBy(
			shifts
				.filter((shift) => isBetween(shift.time, start, end))
				.filter(standsAlone)
				.filter(({ score }) => score >= 0.02),
			({ score }) => -score,
		);
		const others = jumps.length - LISTED_JUMPS;
		return [
			...jumps
				.slice(0, LISTED_JUMPS)
				.map(({ time, moved, score }, index) => ({
					time,
					level: score >= 0.1 ? ("problem" as const) : ("check" as const),
					text: `content jumps (layout shift ${score}): ${moved.slice(0, 3).join("; ") || "unnamed content"}${index === 0 && others > 0 ? `. This is the largest; smaller ones not listed: ${others}` : ""}`,
				})),
			...stalls
				.filter((stall) => isBetween(stall.time, start, end) && isMoving(stall.time))
				.map(({ time, duration }) => ({
					time,
					level: "check" as const,
					text: `movement freezes for ${duration} ms`,
				})),
		];
	});

const partFindings = (
	{ swaps, overlaps, openedAt, reducesMotion }: MotionRecording,
	start: number,
	places: Places,
	hasNavigated: boolean,
): ReadonlyArray<Finding> => {
	const level = "check";
	const place = places.get(openedAt)?.corner;
	const onPage = (box: Box): Box | undefined =>
		place ? { ...box, x: box.x + place.x, y: box.y + place.y } : undefined;
	return [
		...swaps
			.filter(
				({ time }) =>
					!hasNavigated &&
					!reducesMotion &&
					openedAt <= start &&
					isBetween(time, start, start + ANSWER_MS),
			)
			.map(({ box, time, added, removed }) => {
				let text = `${added} appears in one frame`;
				if (added === null) {
					text = `${removed} disappears in one frame`;
				} else if (removed !== null) {
					text = `${removed} turns into ${added} in one frame`;
				}
				return { time, text, level, box: onPage(box) } as const;
			}),
		...overlaps
			.filter(({ time, visibility }) => time >= start && visibility >= COMPETING_OPACITY)
			.map(
				({ box, time, added, removed }) =>
					({
						time,
						level,
						box: onPage(box),
						text: `${removed} is still fading out where ${added} fades in, so both show at once`,
					}) as const,
			),
	];
};

/** When the person's first tap or key press reached a page. */
export const inputTime = (
	recordings: ReadonlyArray<MotionRecording>,
	start: number,
	end: number,
): number | undefined =>
	sortBy(
		recordings.flatMap(({ inputs }) => inputs.filter((time) => isBetween(time, start, end))),
		(time) => time,
	)[0];

export const describeMotion = (input: {
	readonly end: number;
	readonly start: number;
	readonly places?: Places;
	readonly frames: ReadonlyArray<DrawnFrame>;
	readonly recordings: ReadonlyArray<MotionRecording>;
}): ReadonlyArray<Finding> => {
	const places: Places = input.places ?? new Map();
	return sortBy(
		[
			...surfaceFindings(input.recordings, input.start, input.end, places),
			...documentFindings(input.recordings, input.start, input.end),
			...input.recordings.flatMap((recording) =>
				partFindings(
					recording,
					input.start,
					places,
					input.recordings.some((other) => other.hasNavigated),
				),
			),
			...findWait(input.frames, input.start),
			...frameFindings(input.frames),
		],
		({ time }) => time,
	);
};

type Step = { readonly time: number; readonly share: number };

const describeShare = (share: number) => `${Math.round(share * 100)}% of the screen`;

const isSudden = ({ share }: Step, index: number, steps: ReadonlyArray<Step>) =>
	share >= 0.08 &&
	share >= SUDDEN_STEP * Math.max(steps[index - 1]?.share ?? 0, steps[index + 1]?.share ?? 0);

const describeMovement = (steps: readonly [Step, ...Step[]]): ReadonlyArray<Finding> => {
	const [{ time, share }] = steps;
	const largest = Math.max(...steps.map((step) => step.share));
	if (largest < 0.02) {
		return [];
	}
	if (steps.length === 1) {
		return [{ time, level: "check", text: `${describeShare(share)} changes in one frame` }];
	}
	const duration = Math.round((steps.at(-1)?.time ?? time) - time);
	const sudden = steps
		.filter(isSudden)
		.map((step): Finding => ({
			level: "check",
			time: step.time,
			text: `${describeShare(step.share)} changes in one frame, far more than in the frames around it`,
		}));
	return [
		{
			time,
			level: "ok",
			text: `the screen moves for ${duration} ms, at most ${describeShare(largest)} from one frame to the next`,
		},
		...sudden,
	];
};

/** A recording shows no names or reasons, only how much of the screen changed and how quickly. */
export const describeRecording = (frames: ReadonlyArray<DrawnFrame>): ReadonlyArray<Finding> => {
	const movements: Array<[Step, ...Step[]]> = [];
	for (const [index, { time, pixels }] of frames.entries()) {
		const before = frames[index - 1];
		const share = before ? changedShare(before.pixels, pixels) : 0;
		if (share < 0.004) {
			continue;
		}
		const current = movements.at(-1);
		if (current && time - (current.at(-1)?.time ?? 0) <= 4 * FRAME_MS) {
			current.push({ time, share });
		} else {
			movements.push([{ time, share }]);
		}
	}
	return sortBy(
		[...frameFindings(frames), ...movements.flatMap(describeMovement)],
		({ time }) => time,
	);
};

const MARGIN = 16;
const LARGEST_REGION = 0.6;

/** The part of the screen worth a closer look, as shares of its width and height. */
export const chooseRegion = (
	findings: ReadonlyArray<Finding>,
	screen: { readonly width: number; readonly height: number },
): Box | undefined => {
	const boxes = findings.flatMap(({ box }) => box ?? []);
	if (boxes.length === 0) {
		return undefined;
	}
	const edge = (side: "x" | "y", size: "width" | "height") => {
		const from = Math.max(0, Math.min(...boxes.map((box) => box[side])) - MARGIN);
		const to = Math.min(
			screen[size],
			Math.max(...boxes.map((box) => box[side] + box[size])) + MARGIN,
		);
		return { from: from / screen[size], share: (to - from) / screen[size] };
	};
	const across = edge("x", "width");
	const down = edge("y", "height");
	return across.share <= 0 || down.share <= 0 || across.share * down.share > LARGEST_REGION
		? undefined
		: { y: down.from, x: across.from, height: down.share, width: across.share };
};

const spanOf = (cells: ReadonlyArray<number>, all: number) => {
	const from = Math.max(0, cells.reduce((a, b) => Math.min(a, b)) - 2);
	const to = Math.min(all, cells.reduce((a, b) => Math.max(a, b)) + 3);
	return { from: from / all, share: (to - from) / all };
};

/** Like `chooseRegion`, for a change that no finding can name: where the frames differ. */
export const findChangedRegion = (
	frames: ReadonlyArray<DrawnFrame>,
	pixelsWide: number,
): Box | undefined => {
	const columns: number[] = [];
	const rows: number[] = [];
	for (const [index, { pixels }] of frames.entries()) {
		const before = frames[index - 1]?.pixels ?? pixels;
		for (const [position, value] of pixels.entries()) {
			if (Math.abs(value - (before[position] ?? 0)) > 10) {
				columns.push(position % pixelsWide);
				rows.push(Math.floor(position / pixelsWide));
			}
		}
	}
	if (rows.length === 0) {
		return undefined;
	}
	const across = spanOf(columns, pixelsWide);
	const down = spanOf(rows, (frames[0]?.pixels.length ?? 0) / pixelsWide);
	return across.share * down.share > LARGEST_REGION
		? undefined
		: { y: down.from, x: across.from, height: down.share, width: across.share };
};

/** The first and last frame, the first after each problem, then each check, then the largest changes. */
export const chooseFrames = <Frame extends DrawnFrame>(
	frames: ReadonlyArray<Frame>,
	findings: ReadonlyArray<Finding>,
	limit: number,
): ReadonlyArray<Frame> => {
	const distinct: Array<{ readonly frame: Frame; readonly change: number }> = [];
	for (const frame of frames) {
		const last = distinct.at(-1);
		const change = last ? changedShare(last.frame.pixels, frame.pixels) : 1;
		if (change > 0.004) {
			distinct.push({ frame, change });
		}
	}
	const flagged = sortBy(
		findings.filter(({ level }) => level !== "ok"),
		({ level }) => (level === "problem" ? 0 : 1),
	);
	const wanted = new Set([
		distinct[0],
		distinct.at(-1),
		...flagged.map(({ time }) => distinct.find(({ frame }) => frame.time >= time)),
	]);
	const important = new Set([...wanted].slice(0, limit));
	const rest = new Set(
		sortBy(
			distinct.filter((entry) => !important.has(entry)),
			({ change }) => -change,
		).slice(0, Math.max(0, limit - important.size)),
	);
	return distinct
		.filter((entry) => important.has(entry) || rest.has(entry))
		.map(({ frame }) => frame);
};
