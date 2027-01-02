import { usePluginNavigation } from "@ryot-io/plugin-client-sdk/react";
import { Effect } from "@ryot-io/plugin-kit/effect";
import { useBackGuard } from "@ryot-io/plugin-ui-sdk";
import { useEffect, useState } from "react";

import type { useEditorActions } from "./use-editor-actions";
import type { useEditorOverlays } from "./use-editor-overlays";
import type { useWorkoutEditor } from "./use-workout-editor";

/** Discards the draft and goes back, and asks first when Back would lose changes. */
export function useDiscardAndLeave(input: {
	/** Whether Back is held here rather than leaving the draft open behind it. */
	readonly guarded: boolean;
	/** Whether the draft is as it was opened, so Back may discard it without asking. */
	readonly untouched: boolean;
	/** Told before the draft is dropped, and again if it turns out it wasn't. */
	readonly onDiscarding: (discarding: boolean) => void;
	readonly overlays: ReturnType<typeof useEditorOverlays>;
	readonly run: ReturnType<typeof useEditorActions>["run"];
	readonly controller: ReturnType<typeof useWorkoutEditor>["controller"];
}) {
	const { run, overlays, controller, onDiscarding } = input;
	const navigation = usePluginNavigation();
	const [leaving, setLeaving] = useState(false);
	const discardAndLeave = () => {
		onDiscarding(true);
		run(
			controller.discard().pipe(
				Effect.tap((discarded) =>
					Effect.sync(() => {
						if (discarded) {
							overlays.closeMedia();
							overlays.close();
							setLeaving(true);
						} else {
							onDiscarding(false);
						}
					}),
				),
				Effect.tapError(() => Effect.sync(() => onDiscarding(false))),
			),
		);
	};
	// An open sheet or the guard would take this Back for itself, so it waits until both are gone.
	useEffect(() => {
		if (leaving) {
			navigation.back();
		}
	}, [leaving, navigation]);
	useBackGuard(
		input.guarded && !leaving,
		input.untouched ? discardAndLeave : () => overlays.open("leave"),
	);
	return discardAndLeave;
}
