import { type Text, useRyotQuery, useUserPreferences } from "@ryot-io/plugin-client-sdk/react";
import type { TimeZone } from "@ryot-io/plugin-kit/schema";
import { Dialog, StatusMessage } from "@ryot-io/plugin-ui-sdk";
import type { ReactNode, RefObject } from "react";

import type { MediaActivityLogContext } from "../../../shared/activity-log-recipes";
import { useMediaMessages } from "../../messages";
import { activityLogContextQuery } from "./queries";

export function ActivityContextDialog(props: {
	readonly title: Text;
	readonly entityId: string;
	readonly closeLabel: Text;
	readonly unavailable: Text;
	readonly onClose: () => void;
	/** What holds the place of the loaded dialog, at about its size. */
	readonly placeholder?: ReactNode;
	readonly placeholderFooter?: ReactNode;
	readonly triggerRef: RefObject<null | HTMLButtonElement>;
	readonly children: (loaded: {
		readonly timeZone: TimeZone;
		readonly context: MediaActivityLogContext;
	}) => ReactNode;
}) {
	const text = useMediaMessages();
	const context = useRyotQuery(activityLogContextQuery, { entityId: props.entityId });
	const preferences = useUserPreferences();
	if (context.data !== undefined && context.data !== null && preferences.data !== undefined) {
		return props.children({ context: context.data, timeZone: preferences.data.timeZone });
	}
	const failed = context.data !== null && (context.isError || preferences.isError);
	let message = failed ? text("log.load.failed") : text("common.status.loading");
	if (context.data === null) {
		message = props.unavailable;
	}
	const loading = !failed && context.data !== null;
	const shaped = loading && props.placeholder !== undefined;
	return (
		<Dialog
			title={props.title}
			onClose={props.onClose}
			closeLabel={props.closeLabel}
			triggerRef={props.triggerRef}
			footer={shaped ? props.placeholderFooter : undefined}
		>
			<StatusMessage
				tone={failed ? "error" : "pending"}
				className={shaped ? "sr-only" : undefined}
				action={
					failed
						? {
								label: text("common.action.try-again"),
								onClick: () => {
									context.refetch();
									preferences.refetch();
								},
							}
						: undefined
				}
			>
				{message}
			</StatusMessage>
			{shaped ? props.placeholder : null}
		</Dialog>
	);
}
