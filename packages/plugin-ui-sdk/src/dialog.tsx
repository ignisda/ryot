import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { Drawer } from "@base-ui/react/drawer";
import type { Text } from "@ryot-io/i18n/text";
import clsx from "clsx";
import {
	type ComponentProps,
	createContext,
	type ReactNode,
	type RefObject,
	use,
	useCallback,
	useLayoutEffect,
	useRef,
	useState,
} from "react";

import { Modal, ModalClose } from "./modal";
import { useViewport } from "./viewport";

const sizeClasses = { sm: "max-w-sm", md: "max-w-md", lg: "max-w-2xl" } as const;

const containerClasses = {
	side: "justify-end",
	sheet: "items-end [container:sheet/size]",
	center: "items-center justify-center p-4",
} as const;

const panelClasses = {
	side: "h-full max-w-md",
	center: "max-h-[min(90%,48rem)] rounded-xl",
	sheet: "max-h-[calc(100%-4rem)] rounded-t-xl",
} as const;

const fullHeightClasses = {
	side: "",
	center: "h-[min(90%,48rem)]",
	sheet: "h-[calc(100%-4rem)]",
} as const;

type Step = {
	readonly onClose: () => void;
	readonly fullHeight: boolean;
	readonly dismissible: boolean;
	readonly size: keyof typeof sizeClasses;
};

const DialogFlowContext = createContext<null | ((step: Step) => void)>(null);

type FrameProps = Step &
	Pick<ComponentProps<typeof Modal>, "open" | "onClosed" | "triggerRef" | "initialFocusRef"> & {
		readonly children: ReactNode;
		readonly kind: "alert" | "dialog";
		readonly placement: keyof typeof containerClasses;
	};

/**
 * Keeps one dialog open while the steps of a flow replace each other: each `Dialog` rendered
 * directly inside shows its content there. Render it only while a step has a `Dialog` to show.
 * Alerts and dialogs nested in a step still open on top.
 */
export function DialogFlow({
	children,
	...focus
}: Pick<FrameProps, "children" | "triggerRef" | "initialFocusRef">) {
	const { compact } = useViewport();
	const [step, setStep] = useState<Step>({
		size: "md",
		fullHeight: false,
		dismissible: true,
		onClose: () => {},
	});
	return (
		<DialogFrame {...step} {...focus} open kind="dialog" placement={compact ? "sheet" : "center"}>
			<DialogFlowContext value={setStep}>{children}</DialogFlowContext>
		</DialogFrame>
	);
}

/** On a compact screen every dialog but an alert opens as a bottom sheet. */
export function Dialog(props: {
	readonly title: Text;
	readonly open?: boolean;
	readonly closeLabel: Text;
	readonly footer?: ReactNode;
	readonly onClose: () => void;
	readonly children?: ReactNode;
	/** Holds its tallest size, for a long list whose length changes while it is searched. */
	readonly fullHeight?: boolean;
	readonly closeButton?: boolean;
	readonly dismissible?: boolean;
	readonly description?: ReactNode;
	readonly kind?: "alert" | "dialog";
	readonly placement?: "side" | "center";
	readonly size?: keyof typeof sizeClasses;
	readonly onClosed?: undefined | (() => void);
	readonly initialFocusRef?: RefObject<null | HTMLElement>;
	readonly triggerRef?: undefined | RefObject<null | HTMLElement>;
}) {
	const { compact, safeAreaBottom } = useViewport();
	const flow = use(DialogFlowContext);
	const join = props.kind === "alert" ? null : flow;
	const size = props.size ?? "md";
	const fullHeight = props.fullHeight === true;
	const dismissible = props.dismissible ?? true;
	const latestClose = useRef(props.onClose);
	const close = useCallback(() => latestClose.current(), []);
	useLayoutEffect(() => {
		latestClose.current = props.onClose;
	});
	useLayoutEffect(() => {
		join?.({ size, fullHeight, dismissible, onClose: close });
	}, [join, size, fullHeight, dismissible, close]);
	const placement = compact && props.kind !== "alert" ? "sheet" : (props.placement ?? "center");
	const footed = props.footer !== undefined;
	const Content = placement === "sheet" ? Drawer.Content : "div";
	const step = (
		<DialogFlowContext value={null}>
			{placement === "sheet" && (
				<div
					aria-hidden="true"
					className="flex h-7 [@container_sheet_(height<32rem)]:h-4 shrink-0 touch-none items-center justify-center"
				>
					<div className="h-1.25 w-9 rounded-pill bg-border-emphasis" />
				</div>
			)}
			<header
				className={clsx(
					"flex items-start gap-3 px-5 pt-5",
					placement === "sheet" &&
						"touch-none select-none pt-2 [@container_sheet_(height<32rem)]:pt-0",
					props.children === undefined ? "pb-5" : "pb-1",
				)}
			>
				<div className="min-w-0 flex-1">
					<BaseDialog.Title className="text-heading font-semibold text-text">
						{props.title}
					</BaseDialog.Title>
					{props.description !== undefined && (
						<BaseDialog.Description render={<div />} className="mt-1 text-body text-text-muted">
							{props.description}
						</BaseDialog.Description>
					)}
				</div>
				{props.closeButton !== false && (
					<ModalClose
						className="-mt-1 -mr-2"
						label={props.closeLabel}
						disabled={props.dismissible === false}
					/>
				)}
			</header>
			{props.children !== undefined && (
				<Content
					className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-3 pb-5 text-body"
					style={
						placement === "sheet" && !footed
							? { paddingBottom: Math.max(20, safeAreaBottom + 12) }
							: undefined
					}
				>
					{props.children}
				</Content>
			)}
			{footed && (
				<footer
					className={clsx(
						"flex flex-wrap items-center justify-end gap-2 border-t border-border px-5 py-3.5",
						placement === "sheet" && "*:flex-auto",
					)}
					style={
						placement === "sheet"
							? {
									paddingBottom: `clamp(14px, 100cqh - 30rem, ${Math.max(14, safeAreaBottom + 12)}px)`,
								}
							: undefined
					}
				>
					{props.footer}
				</footer>
			)}
		</DialogFlowContext>
	);
	if (join !== null) {
		return step;
	}
	return (
		<DialogFrame
			size={size}
			placement={placement}
			fullHeight={fullHeight}
			onClose={props.onClose}
			onClosed={props.onClosed}
			open={props.open ?? true}
			dismissible={dismissible}
			kind={props.kind ?? "dialog"}
			triggerRef={props.triggerRef}
			initialFocusRef={props.initialFocusRef}
		>
			{step}
		</DialogFrame>
	);
}

function DialogFrame({ size, kind, children, placement, fullHeight, ...props }: FrameProps) {
	return (
		<Modal
			{...props}
			{...(placement === "sheet" ? { placement, kind: "drawer" } : { kind, placement })}
			containerClassName={containerClasses[placement]}
			className={clsx(
				"flex w-full flex-col bg-raised text-text shadow-overlay outline-none",
				placement === "center"
					? clsx(panelClasses.center, sizeClasses[size])
					: panelClasses[placement],
				fullHeight && fullHeightClasses[placement],
			)}
		>
			{children}
		</Modal>
	);
}
