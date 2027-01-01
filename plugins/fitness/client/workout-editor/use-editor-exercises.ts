import { useRyotQuery } from "@ryot-io/plugin-client-sdk/react";
import { useEffect, useState } from "react";

import type { WorkoutEditorDraft } from "../../shared/workout-editor-draft";
import type { PickerExercise } from "./picker-model";
import { editorExercisesQuery } from "./queries";
import type { useWorkoutEditor } from "./use-workout-editor";

/** The exercises the draft refers to, with what the picker knew of new ones until they load. */
export function useEditorExercises(
	draft: undefined | WorkoutEditorDraft,
	controller: ReturnType<typeof useWorkoutEditor>["controller"],
) {
	const exerciseIds = [
		...new Set(draft?.occurrences.map(({ exerciseId }) => exerciseId) ?? []),
	].sort();
	const query = useRyotQuery(editorExercisesQuery, { exerciseIds });
	const [previous, setPrevious] = useState(query.data);
	if (query.data !== undefined && query.data !== previous) {
		setPrevious(query.data);
	}
	const data = query.data ?? previous?.filter(({ id }) => exerciseIds.includes(id));
	const [picked, setPicked] = useState<readonly PickerExercise[]>([]);
	useEffect(() => {
		if (query.data !== undefined) {
			controller.setExerciseNames(query.data);
		}
	}, [controller, query.data]);
	const byId = new Map<string, NonNullable<typeof data>[number]>(
		data?.map((exercise) => [exercise.id, exercise]),
	);
	const names = new Map([...picked, ...(data ?? [])].map(({ id, name }) => [id, name]));
	return {
		data,
		names,
		isError: query.isError,
		refetch: query.refetch,
		find: (exerciseId: string) => byId.get(exerciseId),
		findPicked: (exerciseId: string) => picked.find(({ id }) => id === exerciseId),
		isUnavailable: (exerciseId: string) => query.data !== undefined && !byId.has(exerciseId),
		addPicked: (chosen: readonly PickerExercise[]) =>
			setPicked((current) => [...current, ...chosen]),
		complete:
			!query.isPending && !query.isError && exerciseIds.every((exerciseId) => byId.has(exerciseId)),
	};
}
