import type { ApplicationArrangement } from "@ryot-io/contract/modules/applications/schemas";
import type { Message } from "@ryot-io/i18n/message";
import { kernelMessage } from "@ryot-io/kernel-messages/message";
import { useRyotMutation, useRyotSchedule } from "@ryot-io/plugin-client-sdk/react";
import { createUuid } from "@ryot-io/ts-utils/uuid";
import { Effect } from "effect";
import { useRef, useState } from "react";

import { pinActionMutation } from "#/modules/applications/service";
import {
	editNavigationMutation,
	isNavigationConflict,
} from "#/modules/shell/navigation-editor/service";

export type DirectoryEdits = ReturnType<typeof useDirectoryEdits>;

type Submission = { readonly submittedAt: string; readonly idempotencyKey: string };

export function useDirectoryEdits(props: {
	readonly readOnly: boolean;
	readonly reload: () => void;
	readonly arrangement: typeof ApplicationArrangement.Type;
}) {
	const schedule = useRyotSchedule();
	const navigation = useRyotMutation(editNavigationMutation);
	const pin = useRyotMutation(pinActionMutation);
	const unconfirmed = useRef<null | { readonly key: string; readonly submission: Submission }>(
		null,
	);
	const [failure, setFailure] = useState<null | Message>(null);
	const [editing, setEditing] = useState<null | string>(null);
	const { arrangement } = props;
	const expectedRevision = arrangement.revision;

	const submission = (intent: unknown) => {
		const key = JSON.stringify([expectedRevision, intent]);
		if (unconfirmed.current?.key !== key) {
			unconfirmed.current = {
				key,
				submission: {
					idempotencyKey: createUuid(),
					submittedAt: new Date(schedule.now()).toISOString(),
				},
			};
		}
		setFailure(null);
		return unconfirmed.current.submission;
	};

	const settle = <A, E>(command: Effect.Effect<A, E>) =>
		void Effect.runPromise(
			command.pipe(
				Effect.match({
					onSuccess: () => {
						unconfirmed.current = null;
					},
					onFailure: (error) => {
						const changed = isNavigationConflict(error);
						if (changed) {
							unconfirmed.current = null;
							props.reload();
						}
						setFailure(
							kernelMessage(
								changed ? "client.trackers.failure.changed" : "client.trackers.directory.failed",
							),
						);
					},
				}),
			),
		);

	const select = (selection: readonly string[]) =>
		settle(
			navigation.mutateEffect({
				selection,
				expectedRevision,
				...submission(["select", selection]),
			}),
		);

	const saving = navigation.isPending || pin.isPending;
	// One edit at a time, without dimming the controls of every other row meanwhile.
	const edit = (key: string, save: () => void) => {
		if (!saving) {
			setEditing(key);
			save();
		}
	};

	return {
		failure,
		disabled: (key: string) => props.readOnly || (saving && editing === key),
		hide: (key: string) =>
			edit(key, () => select(arrangement.active.filter((candidate) => candidate !== key))),
		show: (key: string) =>
			edit(key, () =>
				select(
					arrangement.active.includes(key) ? arrangement.active : [...arrangement.active, key],
				),
			),
		pin: (key: string, pinned: boolean) =>
			edit(key, () =>
				settle(
					pin.mutateEffect({ key, pinned, expectedRevision, ...submission(["pin", key, pinned]) }),
				),
			),
	};
}
