import { useT } from "@ryot-io/i18n/react";
import { kernelMessage } from "@ryot-io/kernel-messages/message";
import type { ReactNode } from "react";

import { StatusMessage } from "./status-message";

type QueryStatusProps<Data> = {
	readonly onRetry: () => void;
	/** Stands where the content will, during the first load, in place of the loading line. */
	readonly placeholder?: ReactNode;
	readonly children?: undefined | ((data: Data) => ReactNode);
	readonly query: {
		readonly isError: boolean;
		readonly data: Data | undefined;
		readonly isPrevious?: boolean | undefined;
	};
};

export function QueryStatus<Data>({
	query,
	onRetry,
	children,
	placeholder,
}: QueryStatusProps<Data>) {
	const t = useT();
	const retry = { onClick: onRetry, label: t(kernelMessage("common.action.try-again")) };
	if (query.data === undefined) {
		if (!query.isError && placeholder !== undefined) {
			return (
				<div role="status">
					<span className="sr-only">{t(kernelMessage("common.status.loading"))}</span>
					{placeholder}
				</div>
			);
		}
		return query.isError ? (
			<StatusMessage tone="error" action={retry}>
				{t(kernelMessage("ui.query-status.load-failed"))}
			</StatusMessage>
		) : (
			<StatusMessage tone="pending">{t(kernelMessage("common.status.loading"))}</StatusMessage>
		);
	}
	return (
		<>
			{query.isError && (
				<StatusMessage tone="error" action={retry}>
					{t(kernelMessage("ui.query-status.refresh-failed"))}
				</StatusMessage>
			)}
			{query.isPrevious && (
				<StatusMessage tone="pending" className="sr-only">
					{t(kernelMessage("common.status.loading"))}
				</StatusMessage>
			)}
			{children?.(query.data)}
		</>
	);
}
