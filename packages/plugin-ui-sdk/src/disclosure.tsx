import { Collapsible } from "@base-ui/react/collapsible";
import type { Text } from "@ryot-io/i18n/text";
import clsx from "clsx";
import type { ReactNode } from "react";

import { AppIcon } from "./icon";

/** Its content stays in the page, so `useLayoutMotion` has nothing to see coming and going. */
const keptPanelClassName =
	"h-(--collapsible-panel-height) overflow-hidden transition-[height] duration-200 ease-out data-ending-style:h-0 data-starting-style:h-0";

export function DisclosurePanel(props: {
	readonly className?: string;
	readonly children: ReactNode;
	/** Keeps the closed panel in the page, where the browser's page search can open it. */
	readonly hiddenUntilFound?: boolean;
}) {
	return (
		<Collapsible.Panel
			hiddenUntilFound={props.hiddenUntilFound}
			className={clsx(
				"min-w-0",
				props.hiddenUntilFound === true && keptPanelClassName,
				props.className,
			)}
		>
			{props.children}
		</Collapsible.Panel>
	);
}

export function Disclosure(props: {
	readonly open?: boolean;
	readonly disabled?: boolean;
	readonly className?: string;
	readonly children: ReactNode;
	readonly defaultOpen?: boolean;
	readonly onOpenChange?: (open: boolean) => void;
}) {
	return (
		<Collapsible.Root
			open={props.open}
			disabled={props.disabled}
			className={props.className}
			defaultOpen={props.defaultOpen}
			onOpenChange={(open) => props.onOpenChange?.(open)}
		>
			{props.children}
		</Collapsible.Root>
	);
}

export function DisclosureTrigger(props: {
	readonly label?: Text;
	readonly className?: string;
	readonly children?: ReactNode;
	readonly variant: "row" | "inline";
}) {
	return (
		<Collapsible.Trigger
			aria-label={props.label}
			className={clsx(
				"group flex items-center gap-2 text-left disabled:cursor-default",
				props.variant === "row" && "w-full justify-between",
				props.className,
			)}
		>
			{props.children}
			<AppIcon
				size="sm"
				name="chevron-down"
				className="shrink-0 text-text-muted transition-transform duration-150 group-disabled:hidden group-data-panel-open:rotate-180 motion-reduce:transition-none"
			/>
		</Collapsible.Trigger>
	);
}
