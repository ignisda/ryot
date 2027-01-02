import { useT } from "@ryot-io/i18n/react";
import type { Text } from "@ryot-io/i18n/text";
import { kernelMessage } from "@ryot-io/kernel-messages/message";
import { Dialog, StatusMessage } from "@ryot-io/plugin-ui-sdk";

export function CollectionLoadDialog(props: {
	readonly title: Text;
	readonly closeLabel: Text;
	readonly onClose: () => void;
	readonly onRetry: () => void;
	readonly status: "failed" | "loading" | "missing";
}) {
	const t = useT();
	return (
		<Dialog title={props.title} onClose={props.onClose} closeLabel={props.closeLabel}>
			{props.status === "failed" ? (
				<StatusMessage
					tone="error"
					action={{ onClick: props.onRetry, label: t(kernelMessage("common.action.try-again")) }}
				>
					{t(kernelMessage("renderer.collection-detail.load-failed"))}
				</StatusMessage>
			) : (
				<p role="status" className="text-text-muted">
					{t(
						props.status === "missing"
							? kernelMessage("client.collections.load.missing")
							: kernelMessage("client.collections.load.loading"),
					)}
				</p>
			)}
		</Dialog>
	);
}

export const loadStatus = (query: { readonly isError: boolean; readonly isPending: boolean }) => {
	if (query.isError) {
		return "failed";
	}
	return query.isPending ? "loading" : "missing";
};
