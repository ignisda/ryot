/** In CSS pixels from the top left corner of the recorded document. */
export type Box = {
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
};

/** Where a surface was and how opaque. Every `time` here is in milliseconds since the Unix epoch. */
export type SurfaceSample = Box & {
	readonly time: number;
	readonly opacity: number;
	/** When the animation that moves it would finish, or when it stopped if that came first. */
	readonly endsAt: null | number;
};

export type MotionRecording = {
	/** When the document began, which tells it apart from every other one. */
	readonly openedAt: number;
	/** When something last moved, loaded or was added. */
	readonly activeAt: number;
	readonly isLoading: boolean;
	/** Whether the address changed, so another page took this one's place. */
	readonly hasNavigated: boolean;
	readonly reducesMotion: boolean;
	readonly inputs: ReadonlyArray<number>;
	readonly stalls: ReadonlyArray<{ readonly time: number; readonly duration: number }>;
	readonly animations: ReadonlyArray<{ readonly time: number; readonly duration: number }>;
	readonly shifts: ReadonlyArray<{
		readonly time: number;
		readonly score: number;
		readonly moved: ReadonlyArray<string>;
	}>;
	/** Parts of the page that came or went in a single frame, with no movement or fade. */
	readonly swaps: ReadonlyArray<{
		readonly box: Box;
		readonly time: number;
		readonly added: null | string;
		readonly removed: null | string;
	}>;
	/** Times one thing faded out while another faded in at the same place. */
	readonly overlaps: ReadonlyArray<{
		readonly box: Box;
		readonly time: number;
		readonly added: string;
		readonly removed: string;
		/** How opaque the fainter of the two was when they competed most. */
		readonly visibility: number;
	}>;
	readonly surfaces: ReadonlyArray<{
		readonly name: string;
		/** Whether it was already on screen when the recording began. */
		readonly wasPresent: boolean;
		readonly removedAt: null | number;
		/** When each animation of its place or opacity began. */
		readonly animatedAt: ReadonlyArray<number>;
		readonly samples: ReadonlyArray<SurfaceSample>;
	}>;
};

type LayoutShift = PerformanceEntry & {
	readonly value: number;
	readonly sources: ReadonlyArray<{
		readonly node: null | Node;
		readonly currentRect: DOMRectReadOnly;
		readonly previousRect: DOMRectReadOnly;
	}>;
};

declare global {
	interface Window {
		ryotMotion?: {
			readonly stop: () => void;
			readonly read: () => MotionRecording;
			/** When this document first hid one of its iframes, which the iframe itself can't tell. */
			readonly hiddenAt: (iframe: Node) => null | number;
		};
	}
}

/** Runs inside each recorded document, so it can use nothing from this module. */
export function installMotionProbe() {
	window.ryotMotion?.stop();
	const overlays =
		"[role=dialog],[role=alertdialog],[role=menu],[role=listbox],[role=tooltip],[data-motion-surface]";
	const inert = "[inert], [inert] *";
	const epoch = Date.now() - performance.now();
	const at = (time: number) => Math.round((time + epoch) * 10) / 10;
	type Surface = {
		name: string;
		wasPresent: boolean;
		animatedAt: number[];
		removedAt: null | number;
		samples: SurfaceSample[];
	};
	const surfaces = new Map<Element, Surface>();
	/** Those that were hidden but stay in the page, where they can open again. */
	const hidden: Surface[] = [];
	const seen = new WeakSet<Animation>();
	const inputs: number[] = [];
	const stalls: Array<{ time: number; duration: number }> = [];
	const animations: Array<{ time: number; duration: number }> = [];
	const shifts: Array<{ time: number; score: number; moved: string[] }> = [];
	const media = "img,svg,canvas,video,input";
	const moving =
		/^(opacity|transform|translate|scale|rotate|top|left|right|bottom|(max|min)?(width|height))$|^(inset|margin)/i;
	const shiftType = "layout-shift";
	const longestName = 40;
	const longestList = 3;
	const smallestPart = 400;
	const smallestSwap = 4000;
	const framesToStartMoving = 4;
	const firstPath = location.pathname;
	let running = true;
	let isLoading = false;
	let activeAt = at(performance.now());

	/** Like `textContent`, but with a space between the texts of neighbouring elements. */
	const textOf = (element: Element) => {
		const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
		let text = "";
		while (text.length < longestName && walker.nextNode()) {
			text += ` ${walker.currentNode.textContent}`;
		}
		return text;
	};
	const nameOf = (element: Element) => {
		const labelledBy = element.getAttribute("aria-labelledby");
		const label =
			element.getAttribute("aria-label") ??
			(labelledBy ? document.getElementById(labelledBy)?.textContent : undefined) ??
			element.querySelector("h1,h2,h3")?.textContent ??
			textOf(element);
		const text = label.trim().replaceAll(/\s+/g, " ").slice(0, longestName);
		return `${element.getAttribute("role") ?? element.tagName.toLowerCase()}${text ? ` "${text}"` : ""}`;
	};
	const follow = (element: Element, wasPresent: boolean) => {
		surfaces.set(element, { name: "", wasPresent, samples: [], animatedAt: [], removedAt: null });
	};
	const watch = (wasPresent: boolean) => {
		for (const element of document.querySelectorAll(overlays)) {
			if (surfaces.has(element)) {
				continue;
			}
			// A surface whose owner left can only fade as a copy of itself.
			const [original, surface] =
				[...surfaces].find(
					([other, { removedAt }]) =>
						element.matches(inert) &&
						!other.isConnected &&
						removedAt === null &&
						other.textContent === element.textContent,
				) ?? [];
			if (original !== undefined && surface !== undefined) {
				surfaces.delete(original);
				surfaces.set(element, surface);
			} else {
				follow(element, wasPresent);
			}
		}
	};

	const geometry = {
		opacityOf(element: Element) {
			let opacity = 1;
			for (let node: null | Element = element; node; node = node.parentElement) {
				opacity *= Number(getComputedStyle(node).opacity);
			}
			return Math.round(opacity * 100) / 100;
		},
		/** The part of an element that its scrolling and clipping ancestors let through. */
		visibleBox(element: Element): Box {
			const box = element.getBoundingClientRect();
			let { top, left, right, bottom } = box;
			for (let node = element.parentElement; node; node = node.parentElement) {
				if (getComputedStyle(node).overflow !== "visible") {
					const clip = node.getBoundingClientRect();
					top = Math.max(top, clip.top);
					left = Math.max(left, clip.left);
					right = Math.min(right, clip.right);
					bottom = Math.min(bottom, clip.bottom);
				}
			}
			top = Math.max(top, 0);
			left = Math.max(left, 0);
			right = Math.min(right, innerWidth);
			bottom = Math.min(bottom, innerHeight);
			return {
				y: Math.round(top),
				x: Math.round(left),
				width: Math.max(0, Math.round(right - left)),
				height: Math.max(0, Math.round(bottom - top)),
			};
		},
	};
	const areaOf = ({ width, height }: Box) => width * height;
	const around = (boxes: ReadonlyArray<Box>): Box => {
		const x = Math.min(...boxes.map((box) => box.x));
		const y = Math.min(...boxes.map((box) => box.y));
		return {
			x,
			y,
			width: Math.max(...boxes.map((box) => box.x + box.width)) - x,
			height: Math.max(...boxes.map((box) => box.y + box.height)) - y,
		};
	};
	/** Wrappers and backdrops have nothing to read or look at. */
	const isEmpty = (element: Element) =>
		textOf(element).trim() === "" &&
		!element.matches(media) &&
		element.querySelector(media) === null;
	const isOverlay = (element: Element) =>
		element.matches(overlays) || element.querySelector(overlays) !== null;

	/** An element that is gone can't be measured any more, so places are noted while it is there. */
	const places = new WeakMap<Element, { readonly box: Box; readonly name: string }>();
	const notePlace = (element: Element) => {
		const box = geometry.visibleBox(element);
		if (areaOf(box) >= smallestPart) {
			places.set(element, { box, name: nameOf(element) });
		}
		return box;
	};
	for (const element of [...document.querySelectorAll("body *")].slice(0, 4000)) {
		notePlace(element);
	}

	type Arrival = { readonly box: Box; readonly element: Element };
	type Swap = {
		time: number;
		frames: number;
		moves: boolean;
		arrivals: ReadonlyArray<Arrival>;
		departures: ReadonlyArray<{ readonly box: Box; readonly name: string }>;
	};
	const faded = new WeakSet<Element>();
	const swaps: Swap[] = [];
	let changes: MutationRecord[] = [];
	const findSwaps = (time: number) => {
		const parents = new Map<Node, { added: Set<Element>; removed: Set<Element> }>();
		for (const { target, addedNodes, removedNodes } of changes) {
			const parent = parents.get(target) ?? { added: new Set(), removed: new Set() };
			parents.set(target, parent);
			for (const node of addedNodes) {
				if (node instanceof Element && node.isConnected && !places.has(node)) {
					parent.added.add(node);
				}
			}
			for (const node of removedNodes) {
				if (node instanceof Element && !node.isConnected) {
					parent.removed.add(node);
				}
			}
		}
		changes = [];
		for (const [parent, { added, removed }] of parents) {
			if (!parent.isConnected) {
				continue;
			}
			const arrivals = [...added]
				.filter((element) => !isOverlay(element) && !isEmpty(element) && element.checkVisibility())
				.map((element) => ({ element, box: notePlace(element) }))
				.filter(({ box }) => areaOf(box) > 0);
			for (const { element } of arrivals) {
				for (const child of [...element.querySelectorAll("*")].slice(0, 500)) {
					notePlace(child);
				}
			}
			const departures = [...removed]
				.filter((element) => !isOverlay(element) && !isEmpty(element) && !faded.has(element))
				.flatMap((element) => places.get(element) ?? []);
			if (arrivals.length + departures.length > 0) {
				swaps.push({
					arrivals,
					frames: 0,
					departures,
					time: at(time),
					moves: arrivals.some(({ element }) => geometry.opacityOf(element) < 0.95),
				});
			}
		}
	};
	const followSwaps = () => {
		for (const swap of swaps) {
			if (swap.moves || swap.frames >= framesToStartMoving) {
				continue;
			}
			swap.frames += 1;
			swap.moves = swap.arrivals.some(({ box, element }) => {
				const now = geometry.visibleBox(element);
				return (
					element.isConnected &&
					(geometry.opacityOf(element) < 0.95 ||
						Math.abs(now.x - box.x) +
							Math.abs(now.y - box.y) +
							Math.abs(now.width - box.width) +
							Math.abs(now.height - box.height) >
							2)
				);
			});
		}
	};
	const readSwaps = (): MotionRecording["swaps"] =>
		swaps.flatMap(({ time, moves, arrivals, departures }) => {
			const box = around([...arrivals, ...departures].map((part) => part.box));
			// A whole page that makes way for another is navigation, not a part that changes.
			const screen = innerWidth * Math.min(innerHeight, innerWidth * 2);
			if (moves || areaOf(box) < smallestSwap || areaOf(box) > screen / 2) {
				return [];
			}
			return [
				{
					box,
					time,
					removed:
						departures
							.map(({ name }) => name)
							.slice(0, longestList)
							.join(", ") || null,
					added:
						arrivals
							.map(({ element }) => nameOf(element))
							.slice(0, longestList)
							.join(", ") || null,
				},
			];
		});

	type Fade = { readonly box: Box; readonly opacity: number; readonly isEntering: boolean };
	const opacities = new WeakMap<Element, number>();
	const overlapping = new Map<string, MotionRecording["overlaps"][number]>();
	const share = (a: Box, b: Box) => {
		const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
		const gap = Math.max(a.y, b.y) - Math.min(a.y + a.height, b.y + b.height);
		return width > Math.min(a.width, b.width) * 0.3 && gap < 12;
	};
	const findOverlaps = (time: number, targets: ReadonlySet<Element>) => {
		const fades = new Map<Element, Fade>();
		for (const element of targets) {
			const before = opacities.get(element);
			const opacity = geometry.opacityOf(element);
			opacities.set(element, opacity);
			const box = geometry.visibleBox(element);
			if (before !== undefined && before !== opacity && areaOf(box) >= smallestPart) {
				fades.set(element, { box, opacity, isEntering: opacity > before });
			}
		}
		for (const [leaving, old] of fades) {
			for (const [entering, next] of fades) {
				if (
					old.isEntering ||
					!next.isEntering ||
					!share(old.box, next.box) ||
					leaving.contains(entering) ||
					entering.contains(leaving)
				) {
					continue;
				}
				const added = nameOf(entering);
				const removed = nameOf(leaving);
				const key = `${removed} ${added}`;
				const seenBefore = overlapping.get(key);
				const box = around([old.box, next.box, ...(seenBefore ? [seenBefore.box] : [])]);
				const visibility = Math.min(old.opacity, next.opacity);
				overlapping.set(
					key,
					seenBefore && seenBefore.visibility >= visibility
						? { ...seenBefore, box }
						: { box, added, removed, visibility, time: at(time) },
				);
			}
		}
	};

	const mutations = new MutationObserver((records) => {
		if (records.some(({ addedNodes, removedNodes }) => addedNodes.length + removedNodes.length)) {
			activeAt = at(performance.now());
			changes.push(...records);
			watch(false);
		}
	});
	mutations.observe(document, { subtree: true, childList: true });
	watch(true);

	const isLayoutShift = (entry: PerformanceEntry): entry is LayoutShift =>
		entry.entryType === shiftType;
	const layout = new PerformanceObserver((list) => {
		for (const shift of list.getEntries().filter(isLayoutShift)) {
			const moved = shift.sources.flatMap(({ node, currentRect, previousRect }) =>
				node instanceof Element &&
				(node.textContent.trim() !== "" || node.querySelector("img,svg,canvas,video"))
					? [
							`${nameOf(node)} by x ${Math.round(currentRect.x - previousRect.x)}, y ${Math.round(currentRect.y - previousRect.y)} px`,
						]
					: [],
			);
			if (moved.length === 0) {
				continue;
			}
			activeAt = at(shift.startTime);
			shifts.push({
				moved,
				time: at(shift.startTime),
				score: Math.round(shift.value * 1000) / 1000,
			});
		}
	});
	layout.observe({ type: shiftType });

	const onInput = (event: Event) => inputs.push(at(event.timeStamp));
	for (const type of ["pointerdown", "keydown"]) {
		document.addEventListener(type, onInput, true);
	}

	const measure = (time: number, endings: ReadonlyMap<Element, number>) => {
		for (const [element, surface] of surfaces) {
			if (!element.isConnected) {
				surface.removedAt ??= at(time);
				continue;
			}
			const { x, y, width, height } = element.getBoundingClientRect();
			if (width * height === 0) {
				if (surface.samples.length > 0) {
					hidden.push({ ...surface, removedAt: at(time) });
				}
				follow(element, false);
				continue;
			}
			if (surface.name === "" || !element.matches(inert)) {
				surface.name = nameOf(element);
			}
			const last = surface.samples.at(-1);
			const next = {
				time: at(time),
				x: Math.round(x),
				y: Math.round(y),
				width: Math.round(width),
				height: Math.round(height),
				opacity: geometry.opacityOf(element),
				endsAt: endings.get(element) ?? null,
			};
			const isSame =
				last?.x === next.x &&
				last.y === next.y &&
				last.width === next.width &&
				last.height === next.height &&
				last.opacity === next.opacity;
			if (!isSame) {
				activeAt = at(time);
				surface.samples.push(next);
			} else if (last.endsAt !== null) {
				const endsAt = next.endsAt ?? Math.min(last.endsAt, next.time);
				surface.samples[surface.samples.length - 1] = { ...last, endsAt };
			}
		}
	};
	const iframes = new Map<Node, null | number>();
	const watchIframes = (time: number) => {
		for (const iframe of document.querySelectorAll("iframe")) {
			const isVisible = iframe.checkVisibility({ visibilityProperty: true });
			if (isVisible && !iframes.has(iframe)) {
				iframes.set(iframe, null);
			} else if (!isVisible && iframes.get(iframe) === null) {
				iframes.set(iframe, at(time));
			}
		}
	};
	watchIframes(performance.now());
	// What is already open must be known before the action, which may close it within a frame.
	measure(performance.now(), new Map());

	let previous = performance.now();
	const tick = () => {
		if (!running) {
			return;
		}
		// Not the time a frame is given, which can be earlier than the input it already shows.
		const now = performance.now();
		if (now - previous > 50) {
			stalls.push({ time: at(previous), duration: Math.round(now - previous) });
		}
		previous = now;
		isLoading = false;
		const fading = new Set<Element>();
		const endings = new Map<Element, number>();
		for (const animation of document.getAnimations()) {
			const { effect, playState } = animation;
			const target = effect instanceof KeyframeEffect ? effect.target : null;
			const isPaused = playState === "paused";
			if (!target || (playState !== "running" && !isPaused)) {
				continue;
			}
			const duration = Number(effect?.getComputedTiming().endTime);
			if (!Number.isFinite(duration)) {
				isLoading ||=
					!isPaused && target.checkVisibility() && target.getBoundingClientRect().height > 0;
				continue;
			}
			const property = animation instanceof CSSTransition ? animation.transitionProperty : "";
			if (/color|shadow|outline|fill|stroke/.test(property)) {
				continue;
			}
			const properties =
				effect instanceof KeyframeEffect ? effect.getKeyframes().flatMap(Object.keys) : [];
			if (properties.some((name) => moving.test(name))) {
				const played = Number(animation.currentTime);
				const left = animation.playbackRate < 0 ? played : duration - played;
				const endsAt = at(now + left / Math.abs(animation.playbackRate));
				endings.set(target, Math.max(endings.get(target) ?? 0, endsAt));
			}
			if (isPaused) {
				continue;
			}
			// An animation in a page that isn't drawn, such as one kept for going back, never starts.
			if (animation.startTime !== null) {
				activeAt = at(now);
			}
			faded.add(target);
			if (!isOverlay(target) && !isEmpty(target) && properties.includes("opacity")) {
				fading.add(target);
			}
			if (!seen.has(animation)) {
				seen.add(animation);
				surfaces.get(target)?.animatedAt.push(at(now));
				animations.push({ time: at(now), duration: Math.round(duration) });
			}
		}
		followSwaps();
		findSwaps(now);
		findOverlaps(now, fading);
		measure(now, endings);
		watchIframes(now);
		requestAnimationFrame(tick);
	};
	requestAnimationFrame(tick);

	window.ryotMotion = {
		hiddenAt: (iframe) => iframes.get(iframe) ?? null,
		stop: () => {
			running = false;
			delete window.ryotMotion;
			mutations.disconnect();
			layout.disconnect();
			for (const type of ["pointerdown", "keydown"]) {
				document.removeEventListener(type, onInput, true);
			}
		},
		read: () => ({
			inputs,
			stalls,
			shifts,
			activeAt,
			isLoading,
			animations,
			swaps: readSwaps(),
			openedAt: performance.timeOrigin,
			overlaps: [...overlapping.values()],
			hasNavigated: location.pathname !== firstPath,
			reducesMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
			surfaces: [...hidden, ...surfaces.values()].filter(({ samples }) => samples.length > 0),
		}),
	};
}
