import type { Text } from "@ryot-io/i18n/text";
import { Modal, prefersReducedMotion } from "@ryot-io/plugin-ui-sdk";
import clsx from "clsx";
import {
	createContext,
	type ReactNode,
	type RefObject,
	use,
	useCallback,
	useEffect,
	useId,
	useLayoutEffect,
	useRef,
	useState,
} from "react";

const sheet = {
	containerClassName: "md:items-center md:justify-center md:p-6",
	className:
		"flex w-full flex-1 flex-col overflow-hidden bg-bg pt-[env(safe-area-inset-top)] md:flex-initial md:rounded-xl md:border md:border-border md:bg-surface md:shadow-raised md:pt-0",
};

const sizes = {
	lg: { ...sheet, className: clsx(sheet.className, "md:h-[85%] md:max-w-5xl") },
	full: { ...sheet, className: clsx(sheet.className, "md:h-full md:max-w-none") },
	tall: { ...sheet, className: clsx(sheet.className, "md:h-[85%] md:max-w-2xl") },
	md: { ...sheet, className: clsx(sheet.className, "md:max-h-[85%] md:max-w-2xl") },
	/** A floating panel near the top on every screen, for a search that leads elsewhere. */
	palette: {
		containerClassName: "items-start justify-center p-4 pt-[12vh]",
		className:
			"flex h-[min(30rem,76vh)] max-h-full w-full max-w-xl flex-col overflow-hidden rounded-xl border border-border bg-surface shadow-raised",
	},
} as const;

type Presentation = {
	readonly label: Text;
	readonly onClose: () => void;
	readonly size: keyof typeof sizes;
};

const OuterSheet = createContext<null | ((inner: undefined | Presentation) => void)>(null);

const boxOf = (element: HTMLElement) => {
	const { top, left, width, height } = element.getBoundingClientRect();
	return {
		flex: "none",
		margin: "0px",
		top: `${top}px`,
		maxWidth: "none",
		maxHeight: "none",
		left: `${left}px`,
		width: `${width}px`,
		height: `${height}px`,
		borderRadius: getComputedStyle(element).borderRadius,
	};
};

export function SheetFooter(props: { readonly children: ReactNode }) {
	return (
		<div className="flex items-center justify-end gap-3 border-t border-border px-4 pt-3 pb-[max(--spacing(3),env(safe-area-inset-bottom))]">
			{props.children}
		</div>
	);
}

/**
 * Full screen on phones and a centered dialog on wider screens. One rendered inside another takes
 * over that dialog instead of opening its own, so a flow of steps stays a single dialog.
 */
export function SheetModal(props: {
	readonly label: Text;
	readonly open?: boolean;
	readonly children: ReactNode;
	readonly onClose: () => void;
	readonly size?: keyof typeof sizes;
	readonly onClosed?: undefined | (() => void);
	readonly initialFocusRef?: RefObject<null | HTMLElement>;
}) {
	const claim = use(OuterSheet);
	const [inner, setInner] = useState<Presentation>();
	const latestClose = useRef(props.onClose);
	useLayoutEffect(() => {
		latestClose.current = props.onClose;
	});
	const [close] = useState(() => () => latestClose.current());
	const id = useId();
	const ownSize = props.size ?? "md";
	const { size, label, onClose } = inner ?? { size: ownSize, onClose: close, label: props.label };
	useLayoutEffect(() => claim?.({ size, label, onClose }), [claim, label, size, onClose]);
	useLayoutEffect(() => () => claim?.(undefined), [claim]);
	const focusTarget = props.initialFocusRef;
	useEffect(() => {
		if (claim !== null) {
			focusTarget?.current?.focus();
		}
	}, [claim, focusTarget]);
	const rememberBox = useResizeMotion(id, size);
	const present = useCallback(
		(next: undefined | Presentation) => {
			rememberBox(next?.size ?? ownSize);
			setInner(next);
		},
		[rememberBox, ownSize],
	);
	const content = <OuterSheet value={present}>{props.children}</OuterSheet>;
	if (claim !== null) {
		return content;
	}
	return (
		<Modal
			id={id}
			label={label}
			onClose={onClose}
			open={props.open ?? true}
			onClosed={props.onClosed}
			className={sizes[size].className}
			initialFocusRef={props.initialFocusRef}
			containerClassName={sizes[size].containerClassName}
		>
			{content}
		</Modal>
	);
}

/**
 * Moves a dialog that takes another size from its old box to its new one. Returns what remembers
 * the old box, to call before the size changes.
 */
function useResizeMotion(id: string, size: keyof typeof sizes) {
	const shown = useRef(size);
	const from = useRef<{ readonly classes: string; readonly box: ReturnType<typeof boxOf> }>(
		undefined,
	);
	const playing = useRef<Animation>(undefined);
	useLayoutEffect(() => {
		shown.current = size;
		const element = document.getElementById(id);
		const start = from.current;
		// jsdom has neither media queries nor animations.
		if (element === null || start === undefined || element.className === start.classes) {
			return;
		}
		from.current = undefined;
		if (!("animate" in element) || prefersReducedMotion()) {
			return;
		}
		const end = boxOf(element);
		// Both boxes are measured on screen, and an animation can't take an element out of the flow.
		element.style.position = "fixed";
		const motion = element.animate([start.box, end], { duration: 180, easing: "ease-out" });
		playing.current = motion;
		const release = () => {
			if (playing.current === motion) {
				element.style.removeProperty("position");
			}
		};
		motion.addEventListener("finish", release, { once: true });
		motion.addEventListener("cancel", release, { once: true });
	});
	return useCallback(
		(next: keyof typeof sizes) => {
			const element = next === shown.current ? null : document.getElementById(id);
			if (element !== null) {
				// Steps report again within the commit that resizes, so the first box is the old one.
				from.current ??= { box: boxOf(element), classes: element.className };
			}
		},
		[id],
	);
}
