import {
	collectManagedAssetLocators,
	ManagedAssetProvider,
} from "@ryot-io/plugin-client-sdk/react";

import { useFitnessMessages } from "../messages";
import { ExerciseCard } from "./exercise-card";
import { occurrenceMembers, SupersetMember } from "./superset-group";
import type { LoadedEditorProps } from "./use-editor-model";

export function ExerciseCards(props: LoadedEditorProps) {
	const text = useFitnessMessages();
	const { draft, editor } = props;
	return (
		<fieldset disabled={editor.status.locked} className="grid min-w-0 gap-3 border-0 p-0">
			<ManagedAssetProvider
				assets={collectManagedAssetLocators(
					draft.occurrences.map(
						({ exerciseId }) =>
							(editor.exercises.find(exerciseId) ?? editor.exercises.findPicked(exerciseId))
								?.images?.[0],
					),
				)}
			>
				<div className="grid gap-3">
					{occurrenceMembers(text, draft).map(({ group, occurrence }) => (
						<SupersetMember group={group} key={occurrence.clientId}>
							<ExerciseCard {...props} occurrence={occurrence} grouped={group !== undefined} />
						</SupersetMember>
					))}
				</div>
			</ManagedAssetProvider>
		</fieldset>
	);
}
