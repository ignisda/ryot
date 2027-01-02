import { useRyotQuery } from "@ryot-io/plugin-client-sdk/react";
import { Button, StatusMessage } from "@ryot-io/plugin-ui-sdk";
import type { ReactNode } from "react";

import { useFitnessMessages } from "./messages";
import { workoutEditorContextQuery } from "./workout-editor/context-query";
import type { WorkoutEditorContext } from "./workout-editor/controller-types";

export function DisplayPreferences(props: {
	/** Stands for what is being read while the preferences first load. */
	readonly fallback?: ReactNode;
	readonly children: (context: WorkoutEditorContext) => ReactNode;
}) {
	const text = useFitnessMessages();
	const context = useRyotQuery(workoutEditorContextQuery, undefined);
	if (context.data !== undefined) {
		return props.children(context.data);
	}
	if (context.isError) {
		return (
			<>
				<StatusMessage tone="error">{text("client.preferences.load-failed")}</StatusMessage>
				<Button onClick={context.refetch}>{text("common.action.try-again")}</Button>
			</>
		);
	}
	return (
		props.fallback ?? (
			<StatusMessage tone="pending">{text("client.preferences.loading")}</StatusMessage>
		)
	);
}
