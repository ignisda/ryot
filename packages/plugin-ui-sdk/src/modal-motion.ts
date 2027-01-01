import { useLayoutEffect, useState } from "react";

type Surface = "popup" | "backdrop";
type Pose = { readonly top: number; readonly opacity: string; readonly translate: string };
type LeavingModal = {
	isReplaced: boolean;
	readonly placement: string;
	readonly poses: Readonly<Record<Surface, Pose>>;
};

const startingStyle = "data-starting-style";
/** Modals removed by the commit in progress. */
const leaving = new Set<LeavingModal>();

/** The modal that the same commit removed, whose place one opening now takes. */
const takePlace = (placement: string) => {
	const replaced = [...leaving].filter((modal) => modal.placement === placement);
	for (const modal of replaced) {
		modal.isReplaced = true;
	}
	return replaced.at(-1);
};

const poseOf = (element: HTMLElement): Pose => {
	const { opacity, translate } = getComputedStyle(element);
	return { opacity, translate, top: element.getBoundingClientRect().top };
};

const holdPose = (element: HTMLElement, { opacity, translate }: Omit<Pose, "top">) => {
	element.style.opacity = opacity;
	element.style.translate = translate;
};

const releasePose = (element: HTMLElement) => {
	element.style.removeProperty("opacity");
	element.style.removeProperty("translate");
};

/** Starts from `previous`, the pose of the surface it replaces, or else from out of sight. */
const playEntrance = (element: HTMLElement, placement: string, previous: Pose | undefined) => {
	element.style.transitionProperty = "none";
	if (previous === undefined) {
		element.setAttribute(startingStyle, "");
	} else {
		// A sheet is as tall as its content, so a taller one rises from the height of the last.
		const rise = Math.max(0, previous.top - element.getBoundingClientRect().top);
		holdPose(element, {
			opacity: previous.opacity,
			translate: placement === "sheet" ? `0 ${rise}px` : previous.translate,
		});
	}
	element.getBoundingClientRect();
	element.removeAttribute(startingStyle);
	releasePose(element);
	element.style.removeProperty("transition-property");
};

const scrolledWithin = (root: HTMLElement) =>
	[root, ...root.querySelectorAll("*")]
		.filter(({ scrollTop, scrollLeft }) => scrollTop !== 0 || scrollLeft !== 0)
		.map((element) => ({ element, top: element.scrollTop, left: element.scrollLeft }));

/** Where the portal of a modal is, to put something in its place once it is gone. */
const placeOf = (portal: null | HTMLElement) => {
	const container = portal?.parentElement;
	const following = portal?.nextSibling ?? null;
	return (element: HTMLElement) => {
		if (container?.isConnected === true) {
			container.insertBefore(element, following?.parentNode === container ? following : null);
		} else {
			document.body.append(element);
		}
	};
};

/** Returning to the page restarts the content's own entrances, which already played. */
const finishRestarted = (layer: HTMLElement) => {
	for (const animation of layer.getAnimations({ subtree: true })) {
		if (Number.isFinite(animation.effect?.getComputedTiming().endTime)) {
			animation.finish();
		}
	}
};

const startExit = (element: HTMLElement) => {
	releasePose(element);
	element.removeAttribute("data-swiping");
	element.removeAttribute(startingStyle);
	element.setAttribute("data-ending-style", "");
};

// @effect-diagnostics-next-line asyncFunction:off -- Web Animations report their end as promises.
const removeOnceStill = async (
	layer: HTMLElement,
	moving: ReadonlyArray<HTMLElement>,
	onGone: () => void,
) => {
	const animations = moving.flatMap((element) => element.getAnimations());
	await Promise.allSettled(animations.map(({ finished }) => finished));
	layer.remove();
	onGone();
};

/**
 * Plays the exit of an open modal that React is about to remove. React detaches its elements whole,
 * so they return to the page, out of reach, until they have moved away.
 */
const playExit = (
	placement: string,
	{ popup, backdrop }: Readonly<Record<Surface, HTMLElement>>,
	onGone: () => void,
) => {
	const viewport = popup.parentElement;
	// jsdom has no animations to wait for.
	if (viewport === null || !("getAnimations" in popup)) {
		onGone();
		return;
	}
	const insert = placeOf(backdrop.parentElement);
	const scrolled = scrolledWithin(popup);
	// A modal can leave before it has finished arriving, or halfway through a swipe.
	const poses = { popup: poseOf(popup), backdrop: poseOf(backdrop) };
	const modal: LeavingModal = { poses, placement, isReplaced: false };
	leaving.add(modal);
	queueMicrotask(() => {
		leaving.delete(modal);
		if (modal.isReplaced || popup.isConnected) {
			onGone();
			return;
		}
		const layer = document.createElement("div");
		layer.inert = true;
		layer.ariaHidden = "true";
		layer.append(backdrop, viewport);
		insert(layer);
		holdPose(popup, poses.popup);
		holdPose(backdrop, poses.backdrop);
		for (const { top, left, element } of scrolled) {
			element.scrollTo({ top, left, behavior: "instant" });
		}
		finishRestarted(layer);
		// The exit starts from the poses only if they were the last styles in effect.
		popup.getBoundingClientRect();
		startExit(popup);
		startExit(backdrop);
		void removeOnceStill(layer, [popup, backdrop], onGone);
	});
};

type ModalMotionInput = {
	readonly placement: string;
	/** Marks the screen as covered from the entrance until the exit has played. */
	readonly cover: undefined | (() => () => void);
};

const createModalMotion = () => {
	let latest: ModalMotionInput = { placement: "", cover: undefined };
	let uncover: undefined | (() => void);
	const surfaces: Partial<Record<Surface, HTMLElement>> = {};
	const takeUncover = () => {
		const taken = uncover;
		uncover = undefined;
		return () => taken?.();
	};
	const attach = (name: Surface) => (element: null | HTMLElement) => {
		if (element === null) {
			delete surfaces[name];
			return;
		}
		surfaces[name] = element;
		// Base UI plays the entrance of a modal that opens after mounting, but not of one that mounts open.
		if (!element.hasAttribute(startingStyle)) {
			const { placement } = latest;
			playEntrance(element, placement, takePlace(placement)?.poses[name]);
		}
	};
	const attachPopup = attach("popup");
	return {
		attachBackdrop: attach("backdrop"),
		update: (input: ModalMotionInput) => {
			latest = input;
		},
		attachPopup: (element: null | HTMLElement) => {
			attachPopup(element);
			takeUncover()();
			if (element !== null) {
				uncover = latest.cover?.();
			}
		},
		leave: () => {
			const { popup, backdrop } = surfaces;
			if (popup !== undefined && backdrop !== undefined) {
				playExit(latest.placement, { popup, backdrop }, takeUncover());
			}
		},
	};
};

/** Animates a modal in when it mounts open, and out when its owner removes it while open. */
export function useModalMotion(placement: string, cover: ModalMotionInput["cover"]) {
	const [motion] = useState(createModalMotion);
	useLayoutEffect(() => motion.update({ cover, placement }), [cover, motion, placement]);
	useLayoutEffect(() => () => motion.leave(), [motion]);
	return motion;
}
