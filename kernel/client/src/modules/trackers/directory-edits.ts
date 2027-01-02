import type { ApplicationArrangement } from "@ryot-io/contract/modules/applications/schemas";
import type { Message } from "@ryot-io/i18n/message";
import { kernelMessage } from "@ryot-io/kernel-messages/message";
import { useRyotMutation, useRyotSchedule } from "@ryot-io/plugin-client-sdk/react";
import { createUuid } from "@ryot-io/ts-utils/uuid";
import { Effect } from "effect";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { pinActionMutation } from "#/modules/applications/service";
import {
	editNavigationMutation,
	isNavigationConflict,
} from "#/modules/shell/navigation-editor/service";

export type DirectoryEdits = ReturnType<typeof useDirectoryEdits>;

type Submission = { readonly submittedAt: string; readonly idempotencyKey: string };

type Edit =
	| { readonly key: string; readonly kind: "hide" | "show" }
	| { readonly key: string; readonly kind: "pin"; readonly pinned: boolean };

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
	/** The first is being saved; the others wait, since each builds on what the one before it saved. */
	const [edits, setEdits] = useState<readonly Edit[]>([]);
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
		return unconfirmed.current.submission;
	};

	const settle = <A, E>(command: Effect.Effect<A, E>) =>
		void Effect.runPromise(
			command.pipe(
				Effect.match({
					onSuccess: () => {
						unconfirmed.current = null;
						setEdits((current) => current.slice(1));
					},
					onFailure: (error) => {
						const changed = isNavigationConflict(error);
						if (changed) {
							unconfirmed.current = null;
							props.reload();
						}
						setEdits([]);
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

	const save = useEffectEvent((edit: Edit) => {
		const { key } = edit;
		const { active } = arrangement;
		if (edit.kind === "pin") {
			const { pinned } = edit;
			settle(
				pin.mutateEffect({ key, pinned, expectedRevision, ...submission(["pin", key, pinned]) }),
			);
		} else if (edit.kind === "hide") {
			select(active.filter((candidate) => candidate !== key));
		} else {
			select(active.includes(key) ? active : [...active, key]);
		}
	});
	const saving = edits.at(0);
	useEffect(() => {
		if (saving !== undefined) {
			save(saving);
		}
	}, [saving]);
	const edit = (next: Edit) => {
		setFailure(null);
		setEdits((current) => [...current, next]);
	};

	return {
		failure,
		hide: (key: string) => edit({ key, kind: "hide" }),
		show: (key: string) => edit({ key, kind: "show" }),
		pin: (key: string, pinned: boolean) => edit({ key, pinned, kind: "pin" }),
		disabled: (key: string) => props.readOnly || edits.some((candidate) => candidate.key === key),
	};
}
