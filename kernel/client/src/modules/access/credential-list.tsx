import { useT } from "@ryot-io/i18n/react";
import type { Text } from "@ryot-io/i18n/text";
import { kernelMessage } from "@ryot-io/kernel-messages/message";
import { Button, DestructiveConfirmation, LoadMoreButton, RowGroup } from "@ryot-io/plugin-ui-sdk";
import { AppIcon } from "@ryot-io/plugin-ui-sdk/icon";
import { Effect } from "effect";
import { type ReactNode, useRef, useState } from "react";

import { LoadErrorState } from "#/modules/ui/load-error-state";
import { RowGroupSkeleton } from "#/modules/ui/row-group-skeleton";

type CredentialRow<Id extends string> = {
	readonly id: Id;
	readonly name: string;
	readonly icon: string;
	readonly detail: Text;
	readonly access: string;
	readonly badges?: ReactNode;
	readonly secondary?: ReactNode;
};

export function CredentialList<Id extends string>(props: {
	readonly label: Text;
	readonly empty: ReactNode;
	readonly isError: boolean;
	readonly isPending: boolean;
	readonly loadingLabel: Text;
	readonly onRetry: () => void;
	readonly loadFailedTitle: Text;
	readonly rows: readonly CredentialRow<Id>[];
	readonly loadMore: null | {
		readonly label: Text;
		readonly onClick: () => void;
		readonly isFetchingNextPage: boolean;
	};
	readonly revoke: {
		readonly detail: Text;
		readonly failed: boolean;
		readonly pending: boolean;
		readonly reset: () => void;
		readonly actionLabel: Text;
		readonly errorMessage: Text;
		readonly run: (id: Id) => Effect.Effect<unknown, unknown>;
	};
}) {
	const t = useT();
	const revokeTrigger = useRef<null | HTMLButtonElement>(null);
	const [revoking, setRevoking] = useState<null | CredentialRow<Id>>(null);
	const closeRevoking = () => {
		props.revoke.reset();
		setRevoking(null);
	};

	if (props.isPending) {
		return <RowGroupSkeleton leading rows={2} label={props.loadingLabel} />;
	}

	if (props.isError && props.rows.length === 0) {
		return (
			<LoadErrorState
				onRetry={props.onRetry}
				title={props.loadFailedTitle}
				detail={t(kernelMessage("client.access.credentials.load-failed-detail"))}
			/>
		);
	}

	if (props.rows.length === 0) {
		return props.empty;
	}

	return (
		<>
			<RowGroup role="list" aria-label={props.label}>
				{props.rows.map((row) => (
					<div key={row.id} role="listitem" className="flex items-center gap-3 px-4 py-3.5">
						<AppIcon size="lg" name={row.icon} className="shrink-0 text-text-muted" />
						<div className="grid min-w-0 flex-1 gap-0.5">
							<div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
								<span className="truncate text-body font-medium text-text">{row.name}</span>
								<span className="text-label text-text-muted">{row.access}</span>
								{row.badges}
							</div>
							{row.secondary}
							<p className="text-label text-text-muted">{row.detail}</p>
						</div>
						<Button
							size="sm"
							variant="dangerGhost"
							aria-label={t(
								kernelMessage("client.access.credentials.revoke-row", { name: row.name }),
							)}
							onClick={(event) => {
								revokeTrigger.current = event.currentTarget;
								setRevoking(row);
							}}
						>
							{t(kernelMessage("client.access.credentials.revoke"))}
						</Button>
					</div>
				))}
			</RowGroup>
			{props.loadMore === null ? null : (
				<LoadMoreButton
					label={props.loadMore.label}
					onClick={props.loadMore.onClick}
					disabled={props.loadMore.isFetchingNextPage}
					isFetchingNextPage={props.loadMore.isFetchingNextPage}
				/>
			)}
			{revoking === null ? null : (
				<DestructiveConfirmation
					onClose={closeRevoking}
					triggerRef={revokeTrigger}
					detail={props.revoke.detail}
					pending={props.revoke.pending}
					actionLabel={props.revoke.actionLabel}
					pendingLabel={t(kernelMessage("client.access.credentials.revoking"))}
					errorMessage={props.revoke.failed ? props.revoke.errorMessage : undefined}
					title={t(
						kernelMessage("client.access.credentials.revoke-title", { name: revoking.name }),
					)}
					onConfirm={() =>
						void Effect.runPromise(
							props.revoke
								.run(revoking.id)
								.pipe(Effect.match({ onSuccess: closeRevoking, onFailure: () => undefined })),
						)
					}
				/>
			)}
		</>
	);
}
