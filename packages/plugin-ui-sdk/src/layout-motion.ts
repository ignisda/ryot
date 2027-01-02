import { useEffect } from "react";

import { prefersReducedMotion } from "./reduced-motion";
import {
	copyOf,
	isStyled,
	refill,
	rewindChildren,
	type Rewound,
	type StyledElement,
} from "./rewind-children";
import { scrollParent } from "./scroll-parent";

const LEAVE_MS = 70;
const ENTER_MS = 120;
const MOVE_MS = 180;
/** Content that fills in this soon after its screen arrived is still part of that screen. */
const ARRIVAL_MS = 120;
const MAX_COPIED_ELEMENTS = 1500;
const ease = "cubic-bezier(0.2, 0.7, 0.2, 1)";

const popups = "[role=dialog], [role=alertdialog]";
/** Controls answer a press at once, and a copied frame or player would load again. */
const controls = "button, a, svg, select, [role=option], [data-still]";
/** Pages replace each other at once. */
const pages = "main, [data-scroll-root]";
/** Placeholders hold nothing to read, so what they stand for can fade in over them. */
const placeholder = "[data-skeleton], [role=status]:has([data-skeleton])";
const uncopyable = "iframe, video, audio, canvas, object";

type Leaving = { readonly original: Node; readonly copy: StyledElement };
type Layout = { readonly frame: Box; readonly children: ReadonlyMap<Node, Box> };
type Box = {
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
};
type Play = {
	readonly below: number;
	readonly moves: ReadonlyArray<Animation>;
	readonly releaseScrollbar: undefined | (() => void);
};
type Change = {
	readonly parent: HTMLElement;
	/** How far the scroller around it moved back since it was last painted, such as to show a new step. */
	readonly scrolledBack: number;
	/** How much taller the scroller around it became, such as a sheet on its way to its full height. */
	readonly scrollerGrowth: number;
	/** What is on screen while an earlier change of the same parent still plays. */
	readonly live: Layout | undefined;
	readonly rewound: Rewound | undefined;
	/** Copies of the children that left, but for those fixed to the window. */
	readonly leaving: ReadonlyArray<Leaving>;
};

const boxOf = (element: Element): Box => {
	const { top, left, width, height } = element.getBoundingClientRect();
	return { width, height, y: top, x: left };
};
const isInView = ({ x, y, width, height }: Box) =>
	width > 0 && height > 0 && y < innerHeight && y + height > 0 && x < innerWidth && x + width > 0;

const layoutOf = (parent: HTMLElement): Layout => ({
	frame: boxOf(parent),
	children: new Map([...parent.children].map((child) => [child, boxOf(child)])),
});

const marginBelow = (element: HTMLElement) =>
	Number.parseFloat(getComputedStyle(element).marginBottom) || 0;

const canMove = (parent: HTMLElement) => {
	if (parent === document.body || parent.parentElement === document.body) {
		return false;
	}
	if (parent.closest(controls) !== null || parent.closest("[inert]") !== null) {
		return false;
	}
	if (parent.closest("[data-base-ui-portal]") !== null && parent.closest(popups) === null) {
		return false;
	}
	const { display, visibility } = getComputedStyle(parent);
	return visibility === "visible" && /^(block|flow-root|flex|grid|list-item)$/.test(display);
};

const holdsPage = (node: Node) =>
	isStyled(node) && (node.matches(pages) || node.querySelector(pages) !== null);

const isCopyable = (node: Node) =>
	!isStyled(node) ||
	(!node.matches(uncopyable) &&
		node.querySelector(uncopyable) === null &&
		node.getElementsByTagName("*").length < MAX_COPIED_ELEMENTS);

const leavingCopies = (parent: HTMLElement, { copies }: Rewound) =>
	[...copies].flatMap(([original, copy]) =>
		isStyled(copy) && original.parentNode !== parent && isOnPage(copy) ? [{ copy, original }] : [],
	);

/** Out of its grid, a card that shares the grid's rows would spread its content over their height. */
const keepRows = (placed: StyledElement, copy: StyledElement) => {
	if (getComputedStyle(placed).gridTemplateRows.startsWith("subgrid")) {
		copy.style.alignContent = "start";
	}
};

const isOnPage = (element: StyledElement) => getComputedStyle(element).position !== "fixed";

const entersItself = (element: StyledElement) =>
	element.getAnimations().length > 0 || element.hasAttribute("data-starting-style");

type Placed = { readonly box: Box | undefined; readonly element: StyledElement };

/** Whether an element only replaces one that read the same, where fading would make it blink. */
const looksSame = (before: Placed, after: Placed) =>
	before.box !== undefined &&
	after.box !== undefined &&
	before.element.textContent !== "" &&
	before.element.textContent === after.element.textContent &&
	Math.abs(before.box.width - after.box.width) < 1 &&
	Math.abs(before.box.height - after.box.height) < 1;

const nodesOf = ({ addedNodes, removedNodes }: MutationRecord) =>
	Array.from(addedNodes).concat(Array.from(removedNodes));

const treeOf = (root: Node) => (isStyled(root) ? [root, ...root.querySelectorAll("*")] : []);

const whenOver = (animation: Animation, run: () => void) => {
	animation.addEventListener("finish", run, { once: true });
	animation.addEventListener("cancel", run, { once: true });
};

const fadeIn = (element: StyledElement, delay: number) =>
	element.animate([{ offset: 0, opacity: 0 }], { delay, fill: "backwards", duration: ENTER_MS });

/**
 * Keeps a scrollbar from showing while everything still fits. Chrome leaves a scroller hidden when
 * an animation starts on it in the step that shows its page again, so this sets a style instead.
 */
const holdScrollbar = (parent: HTMLElement) => {
	const scroller = scrollParent(parent);
	if (scroller === null || scroller.scrollHeight > scroller.clientHeight) {
		return undefined;
	}
	const { overflowY } = scroller.style;
	scroller.style.overflowY = "hidden";
	return () => {
		scroller.style.overflowY = overflowY;
	};
};

const playResize = (parent: HTMLElement, growth: number, scrollerGrowth: number) => {
	const moves: Animation[] = [];
	const timing = { easing: ease, duration: MOVE_MS };
	if (growth > 0) {
		// The space below changes instead of the height, which would squeeze what is inside. The
		// clip hides what hasn't made room yet, but not focus rings.
		const below = marginBelow(parent);
		const keyframe = (missing: number) => ({
			marginBottom: `${below - missing}px`,
			clipPath: `inset(-24px -24px ${missing}px -24px)`,
		});
		// Past the scroller's full height the rest is out of sight, and waiting for it would rush
		// what can be seen.
		const unseen = scrollerGrowth > 1 ? Math.max(0, growth - scrollerGrowth) : 0;
		moves.push(parent.animate([keyframe(growth), keyframe(unseen)], timing));
	} else {
		const { paddingBottom } = getComputedStyle(parent);
		const padding = (Number.parseFloat(paddingBottom) || 0) - growth;
		moves.push(parent.animate([{ paddingBottom: `${padding}px` }, { paddingBottom }], timing));
	}
	return moves;
};

const createLayoutMotion = () => {
	const copies = new WeakSet<Node>();
	const playing = new Map<HTMLElement, Play>();
	const arrivals = new WeakMap<Node, number>();
	/** Scroll events come right before a paint, so what moved a scroller since then isn't in here. */
	const paintedScrolls = new WeakMap<EventTarget, number>();
	const followScroll = ({ target }: Event) => {
		if (target instanceof Element) {
			paintedScrolls.set(target, target.scrollTop);
		}
	};

	/** Gives a parent's leaving copies something to be placed against, until the last is gone. */
	const positioned = new WeakMap<HTMLElement, number>();
	const holdPosition = (parent: HTMLElement) => {
		const holders = positioned.get(parent) ?? 0;
		if (holders === 0 && getComputedStyle(parent).position !== "static") {
			return () => undefined;
		}
		parent.style.position = "relative";
		positioned.set(parent, holders + 1);
		return () => {
			const left = (positioned.get(parent) ?? 1) - 1;
			positioned.set(parent, left);
			if (left === 0) {
				parent.style.removeProperty("position");
			}
		};
	};

	const ageOf = (element: Node) => {
		for (let node: null | Node = element; node !== null; node = node.parentNode) {
			const arrival = arrivals.get(node);
			if (arrival !== undefined) {
				return performance.now() - arrival;
			}
		}
		return Infinity;
	};

	/** A copy starts its entrances over, which the original had already played in part or whole. */
	const resumeAnimations = (original: Node, copy: StyledElement) => {
		const originals = treeOf(original);
		const copied = treeOf(copy);
		for (const animation of copy.getAnimations({ subtree: true })) {
			const { effect } = animation;
			const end = effect?.getComputedTiming().endTime;
			const target = effect instanceof KeyframeEffect ? effect.target : null;
			const source = target === null ? undefined : originals[copied.indexOf(target)];
			if (source !== undefined && typeof end === "number" && Number.isFinite(end)) {
				animation.currentTime = Math.min(end, ageOf(source));
			}
		}
	};

	const isArriving = (parent: HTMLElement, now: number) => {
		if (parent.closest(popups) !== null) {
			return false;
		}
		for (let node: null | HTMLElement = parent; node !== null; node = node.parentElement) {
			if (now - (arrivals.get(node) ?? -Infinity) < ARRIVAL_MS) {
				return true;
			}
		}
		return false;
	};

	const fadeOut = (
		parent: HTMLElement,
		{ copy, original }: Leaving,
		{ box, frame }: { readonly box: Box; readonly frame: Box },
		duration: number,
	) => {
		const { borderTopWidth, borderLeftWidth } = getComputedStyle(parent);
		Object.assign(copy.style, {
			margin: "0",
			inset: "auto",
			minHeight: "0",
			maxWidth: "none",
			gridArea: "auto",
			transform: "none",
			translate: "none",
			transition: "none",
			position: "absolute",
			pointerEvents: "none",
			boxSizing: "border-box",
			width: `${box.width}px`,
			height: `${box.height}px`,
			top: `${box.y - frame.y - Number.parseFloat(borderTopWidth) + parent.scrollTop}px`,
			left: `${box.x - frame.x - Number.parseFloat(borderLeftWidth) + parent.scrollLeft}px`,
		});
		const release = holdPosition(parent);
		// Dividers and spacing go by the last child, so copies stay out of its place.
		parent.prepend(copy);
		resumeAnimations(original, copy);
		whenOver(copy.animate([{ offset: 1, opacity: 0 }], { duration, fill: "forwards" }), () => {
			copy.remove();
			release();
		});
	};

	/** A menu whose own row leaves with it gets no time to close. */
	const fadeOutMenu = (node: Node) => {
		if (!isStyled(node) || node.querySelector("[role=menu]") === null) {
			return;
		}
		const copy = copyOf(node);
		if (!isStyled(copy)) {
			return;
		}
		copies.add(copy);
		document.body.append(copy);
		whenOver(
			copy.animate([{ offset: 1, opacity: 0 }], { fill: "forwards", duration: LEAVE_MS }),
			() => copy.remove(),
		);
	};

	/** Fades out what left and then fades in what is new. */
	const playFades = (
		{ parent, leaving, rewound }: Change,
		entering: ReadonlyArray<StyledElement>,
		{ next, previous }: { readonly next: Layout; readonly previous: Layout },
		paintedBox: (copy: Node) => Box,
	) => {
		const remade = new Set<Node>();
		for (const element of entering) {
			const same = leaving.find(({ copy }) =>
				looksSame(
					{ element: copy, box: previous.children.get(copy) },
					{ element, box: next.children.get(element) },
				),
			);
			if (same !== undefined) {
				remade.add(element).add(same.copy);
			}
		}
		const left = leaving.filter(({ copy }) => !remade.has(copy));
		const isOverlapping = left.every(({ copy }) => copy.matches(placeholder));
		for (const { copy, original } of left) {
			const box = paintedBox(copy);
			if (isInView(box)) {
				fadeOut(
					parent,
					{ copy, original },
					{ box, frame: previous.frame },
					isOverlapping ? ENTER_MS : LEAVE_MS,
				);
			}
		}
		for (const element of entering) {
			const isMoved = rewound?.copies.has(element) === true;
			if (!remade.has(element) && !isMoved && !(isOverlapping && entersItself(element))) {
				fadeIn(element, isOverlapping ? 0 : LEAVE_MS);
			}
		}
	};

	/** Cards that wrap to another row would fly across the others, so they fade over instead. */
	const fadeAcross = (parent: HTMLElement, child: StyledElement, from: Box, frame: Box) => {
		const copy = copyOf(child);
		if (isInView(from) && isStyled(copy)) {
			copies.add(copy);
			keepRows(child, copy);
			fadeOut(parent, { copy, original: child }, { frame, box: from }, LEAVE_MS);
		}
		fadeIn(child, LEAVE_MS);
	};

	const playSlides = (
		{ live, parent, rewound }: Change,
		{ next, previous }: { readonly next: Layout; readonly previous: Layout },
	) => {
		const { frame } = live ?? previous;
		const moves: Animation[] = [];
		for (const [child, box] of next.children) {
			const earlier = rewound?.copies.get(child);
			const isNew = rewound?.added.has(child) === true && earlier === undefined;
			const from = live?.children.get(child) ?? previous.children.get(earlier ?? child);
			if (!isStyled(child) || from === undefined || isNew || copies.has(child)) {
				continue;
			}
			const x = from.x - frame.x - (box.x - next.frame.x);
			const y = from.y - frame.y - (box.y - next.frame.y);
			if (Math.abs(x) > box.width / 2 && Math.abs(y) > box.height / 2 && isCopyable(child)) {
				fadeAcross(parent, child, from, frame);
			} else if (Math.abs(x) > 1 || Math.abs(y) > 1) {
				moves.push(
					child.animate(
						[{ transform: `translate(${x}px, ${y}px)` }, { transform: "translate(0, 0)" }],
						{ easing: ease, composite: "add", duration: MOVE_MS },
					),
				);
			}
		}
		return moves;
	};

	const play = (change: Change, previous: Layout, next: Layout) => {
		const { live, parent, leaving, rewound, scrolledBack, scrollerGrowth } = change;
		const entering = [...(rewound?.added ?? [])].filter(isStyled).filter(isOnPage);
		const paintedBox = (copy: Node) => {
			const box = previous.children.get(copy) ?? previous.frame;
			return { ...box, y: box.y - scrolledBack };
		};
		const isSeen =
			rewound === undefined ||
			leaving.some(({ copy }) => isInView(paintedBox(copy))) ||
			entering.some((element) => isInView(next.children.get(element) ?? next.frame));
		if (!isSeen) {
			return;
		}
		playFades(change, entering, { next, previous }, paintedBox);
		const below = marginBelow(parent);
		const growth = next.frame.height - (live ?? previous).frame.height;
		const isResized = Math.abs(growth) > 1;
		const resizes = isResized ? playResize(parent, growth, scrollerGrowth) : [];
		const releaseScrollbar = isResized ? holdScrollbar(parent) : undefined;
		const moves = [...resizes, ...playSlides(change, { next, previous })];
		const [first] = moves;
		if (first === undefined) {
			return;
		}
		playing.set(parent, { below, moves, releaseScrollbar });
		whenOver(first, () => {
			if (playing.get(parent)?.moves === moves) {
				playing.delete(parent);
				releaseScrollbar?.();
			}
		});
	};

	const stop = (parent: HTMLElement) => {
		const current = playing.get(parent);
		for (const animation of current?.moves ?? []) {
			animation.cancel();
		}
		current?.releaseScrollbar?.();
		playing.delete(parent);
	};

	const move = (records: ReadonlyMap<HTMLElement, ReadonlyArray<MutationRecord>>) => {
		const parents = new Set(records.keys());
		// A parent around the change was already growing towards a height that is now out of date.
		for (const parent of records.keys()) {
			for (const around of playing.keys()) {
				if (around.contains(parent)) {
					parents.add(around);
				}
			}
		}
		const lives = new Map(
			[...parents].flatMap((parent) => {
				const current = playing.get(parent);
				if (current === undefined) {
					return [];
				}
				const { frame, children } = layoutOf(parent);
				const height = frame.height + marginBelow(parent) - current.below;
				return [[parent, { children, frame: { ...frame, height } }] as const];
			}),
		);
		for (const parent of lives.keys()) {
			stop(parent);
		}
		// Layout is read only once the earlier children are back, or a scroller would already have
		// moved up to fit the shorter content.
		const holdsChange = (parent: HTMLElement) =>
			[...parents].some((other) => other !== parent && parent.contains(other));
		const innermostFirst = [...parents].sort((one, other) =>
			one.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING ? 1 : -1,
		);
		const rewinds = innermostFirst.map((parent) => {
			const own = records.get(parent);
			const rewound = own && rewindChildren(parent, own);
			for (const copy of rewound?.copies.values() ?? []) {
				copies.add(copy);
			}
			return { parent, rewound, live: lives.get(parent) };
		});
		const scrollers = new Map(
			[...parents].flatMap((parent) => {
				const scroller = scrollParent(parent);
				return scroller === null
					? []
					: [[scroller, { top: scroller.scrollTop, height: scroller.clientHeight }] as const];
			}),
		);
		const before = rewinds.map(({ parent }) => layoutOf(parent));
		const leavers = rewinds.map(({ parent, rewound }) =>
			rewound ? leavingCopies(parent, rewound) : [],
		);
		for (const { copy } of leavers.flat()) {
			keepRows(copy, copy);
		}
		for (const { rewound } of rewinds) {
			rewound?.restore();
		}
		const changes = rewinds.map(({ live, parent, rewound }, index): Change => {
			const scroller = scrollParent(parent);
			const earlier = scroller === null ? undefined : scrollers.get(scroller);
			return {
				live,
				parent,
				rewound,
				leaving: leavers[index] ?? [],
				scrollerGrowth:
					scroller === null || earlier === undefined ? 0 : scroller.clientHeight - earlier.height,
				scrolledBack:
					scroller === null || earlier === undefined
						? 0
						: (paintedScrolls.get(scroller) ?? earlier.top) - earlier.top,
			};
		});
		const next = changes.map(({ parent }) => layoutOf(parent));
		for (const [index, change] of changes.entries()) {
			const from = before[index];
			// What changed inside it has started small, and makes room for its own growth.
			const to = holdsChange(change.parent) ? layoutOf(change.parent) : next[index];
			if (from !== undefined && to !== undefined) {
				play(change, from, to);
			}
		}
		for (const [scroller, { top }] of scrollers) {
			if (scroller.scrollTop !== top) {
				scroller.scrollTop = top;
			}
		}
	};

	const observer = new MutationObserver((all) => {
		const now = performance.now();
		const records = all.filter((record) => !nodesOf(record).every((node) => copies.has(node)));
		const added = new Set(records.flatMap(({ addedNodes }) => [...addedNodes]));
		const isInside = (node: null | Node): boolean =>
			node !== null && (added.has(node) || isInside(node.parentNode));
		const isStill = prefersReducedMotion() || document.visibilityState === "hidden";
		for (const { target, removedNodes } of isStill ? [] : records) {
			if (target instanceof Element && target.matches("[data-base-ui-portal]")) {
				removedNodes.forEach(fadeOutMenu);
			}
		}
		const byParent = new Map<HTMLElement, MutationRecord[]>();
		for (const record of records) {
			const { target } = record;
			if (target instanceof HTMLElement && target.isConnected && !isInside(target)) {
				const own = byParent.get(target);
				if (own === undefined) {
					byParent.set(target, [record]);
				} else {
					own.push(record);
				}
			}
		}
		for (const [parent, own] of byParent) {
			const nodes = own.flatMap(nodesOf);
			if (
				isStill ||
				!nodes.some(isStyled) ||
				nodes.some(holdsPage) ||
				!canMove(parent) ||
				isArriving(parent, now)
			) {
				byParent.delete(parent);
			}
		}
		for (const node of added) {
			arrivals.set(node, now);
		}
		if (byParent.size > 0) {
			const empty = refill(records);
			for (const [parent, own] of byParent) {
				if (!own.flatMap(nodesOf).every(isCopyable)) {
					byParent.delete(parent);
				}
			}
			move(byParent);
			empty();
			// Only this observer's own work can have been recorded since it was called.
			observer.takeRecords();
		}
	});
	observer.observe(document.body, { subtree: true, childList: true });
	document.addEventListener("scroll", followScroll, { capture: true, passive: true });
	return () => {
		observer.disconnect();
		document.removeEventListener("scroll", followScroll, { capture: true });
		for (const parent of playing.keys()) {
			stop(parent);
		}
	};
};

let users = 0;
let dispose: undefined | (() => void);

/**
 * Moves what people are looking at whenever a commit adds, removes or replaces elements. Runs once
 * per document, shared by mounted callers.
 */
export function useLayoutMotion() {
	useEffect(() => {
		// jsdom has no layout or animations.
		if (users++ === 0 && "animate" in document.body) {
			dispose = createLayoutMotion();
		}
		return () => {
			if (--users === 0) {
				dispose?.();
				dispose = undefined;
			}
		};
	}, []);
}
