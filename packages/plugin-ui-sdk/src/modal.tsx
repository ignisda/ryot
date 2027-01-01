import { AlertDialog } from "@base-ui/react/alert-dialog";
import { Dialog } from "@base-ui/react/dialog";
import { Drawer } from "@base-ui/react/drawer";
import type { Text } from "@ryot-io/i18n/text";
import clsx from "clsx";
import type { ReactElement, ReactNode, RefObject } from "react";

import { IconButton } from "./button";
import { revealFocusedField } from "./focused-field";
import { AppIcon } from "./icon";
import { useModalMotion } from "./modal-motion";
import { returnFocusTo } from "./return-focus";
import {
	dismissTopOverlay,
	ShortcutScopeContext,
	useOverlayScope,
	useScreenCover,
} from "./shortcut";

type ModalPlacement =
	| {
			readonly kind: "drawer";
			readonly onSwipeOpen?: () => void;
			readonly swipeArea?: ReactElement;
			readonly placement: "left" | "sheet";
	  }
	| {
			readonly swipeArea?: never;
			readonly onSwipeOpen?: never;
			readonly kind?: "alert" | "dialog";
			readonly placement?: "side" | "center";
	  };

type ModalProps = ModalPlacement & {
	readonly id?: string;
	readonly label?: Text;
	readonly open?: boolean;
	readonly className?: string;
	readonly labelledBy?: string;
	readonly children: ReactNode;
	readonly onClose: () => void;
	readonly dismissible?: boolean;
	readonly backEnabled?: boolean;
	readonly containerClassName?: string;
	readonly onClosed?: undefined | (() => void);
	readonly triggerRef?: undefined | RefObject<null | HTMLElement>;
	readonly initialFocusRef?: undefined | RefObject<null | HTMLElement>;
};

const backdropClassName =
	"absolute inset-0 z-50 bg-overlay transition-opacity data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none";
const popupClassName =
	"relative pointer-events-auto outline-none transition-[opacity,transform,translate] motion-reduce:transition-none";
const dialogPace = "duration-150 ease-out";
/** A sheet crosses much of the screen, so it takes longer and slows down as it arrives. */
const drawerPace = "duration-250 ease-[cubic-bezier(0.32,0.72,0,1)] data-ending-style:duration-200";
const dialogOffset = {
	side: "data-ending-style:translate-x-6 data-starting-style:translate-x-6",
	center: "data-ending-style:translate-y-1.5 data-starting-style:translate-y-1.5",
};
const drawerOffset = {
	left: "[transform:translateX(var(--drawer-swipe-movement-x,0px))] data-ending-style:-translate-x-full data-starting-style:-translate-x-full",
	sheet:
		"[transform:translateY(var(--drawer-swipe-movement-y,0px))] data-ending-style:translate-y-full data-starting-style:translate-y-full",
};

export function ModalClose(props: {
	readonly label: Text;
	readonly disabled?: boolean;
	readonly className?: string;
	readonly children?: ReactNode;
}) {
	return (
		<Dialog.Close
			disabled={props.disabled ?? false}
			render={
				<IconButton size="sm" label={props.label} className={props.className}>
					{props.children ?? <AppIcon name="x" size="lg" />}
				</IconButton>
			}
		/>
	);
}

export function Modal({
	open = true,
	backEnabled = true,
	dismissible = true,
	...props
}: ModalProps) {
	const cover = useScreenCover();
	const { attachPopup, attachBackdrop } = useModalMotion(
		props.placement ?? "center",
		backEnabled ? cover : undefined,
	);
	const requestClose = () => {
		if (!dismissible) {
			return false;
		}
		props.onClose();
		return true;
	};
	const overlay = useOverlayScope(open, backEnabled ? requestClose : undefined);
	const onOpenChange = (
		next: boolean,
		details: Dialog.Root.ChangeEventDetails | Drawer.Root.ChangeEventDetails,
	) => {
		if (next) {
			if (details.reason === "swipe") {
				props.onSwipeOpen?.();
			}
			return;
		}
		if (details.reason === "close-watcher" && backEnabled && !overlay.isTop()) {
			details.cancel();
			dismissTopOverlay();
			return;
		}
		if (!overlay.isTop() || !requestClose()) {
			details.cancel();
		}
	};
	const root = {
		open,
		onOpenChange,
		onOpenChangeComplete: (opened: boolean) => {
			if (opened) {
				revealFocusedField();
			} else {
				props.onClosed?.();
			}
		},
	};
	const popup = {
		id: props.id,
		ref: attachPopup,
		"aria-label": props.label,
		...(props.labelledBy === undefined ? {} : { "aria-labelledby": props.labelledBy }),
		initialFocus: props.initialFocusRef,
		finalFocus: () => returnFocusTo(props.triggerRef),
	};
	const viewportClassName = clsx(
		"pointer-events-none fixed inset-x-0 top-0 bottom-[var(--keyboard-inset,0px)] z-50 flex",
		props.containerClassName,
	);
	const children = (
		<ShortcutScopeContext value={overlay.scope}>{props.children}</ShortcutScopeContext>
	);

	if (props.kind === "drawer") {
		const { placement } = props;
		return (
			<Drawer.Root {...root} swipeDirection={placement === "left" ? "left" : "down"}>
				{props.swipeArea !== undefined && <Drawer.SwipeArea render={props.swipeArea} />}
				<Drawer.Portal>
					<Drawer.Backdrop
						forceRender
						ref={attachBackdrop}
						className={clsx(
							backdropClassName,
							drawerPace,
							"opacity-[calc(1-var(--drawer-swipe-progress,0))] data-swiping:transition-none",
						)}
					/>
					<Drawer.Viewport className={viewportClassName}>
						<Drawer.Popup
							{...popup}
							className={clsx(
								popupClassName,
								drawerPace,
								drawerOffset[placement],
								"data-swiping:translate-none data-swiping:transition-none",
								props.className,
							)}
						>
							{children}
						</Drawer.Popup>
					</Drawer.Viewport>
				</Drawer.Portal>
			</Drawer.Root>
		);
	}

	const Surface = props.kind === "alert" ? AlertDialog : Dialog;
	return (
		<Surface.Root {...root}>
			<Surface.Portal>
				<Surface.Backdrop
					forceRender
					ref={attachBackdrop}
					className={clsx(backdropClassName, dialogPace)}
				/>
				<Surface.Viewport className={viewportClassName}>
					<Surface.Popup
						{...popup}
						className={clsx(
							popupClassName,
							dialogPace,
							dialogOffset[props.placement ?? "center"],
							"data-ending-style:opacity-0 data-starting-style:opacity-0",
							props.className,
						)}
					>
						{children}
					</Surface.Popup>
				</Surface.Viewport>
			</Surface.Portal>
		</Surface.Root>
	);
}
