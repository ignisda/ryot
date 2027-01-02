import { useDisplayText } from "@ryot-io/plugin-client-sdk/react";

import type { WorkoutEditorDraft } from "../../shared/workout-editor-draft";
import { useFitnessMessageBuilder } from "../messages";
import { isTemplateDraft } from "./draft-ops";

const draftHeading = (draft: WorkoutEditorDraft) => ({
	name: draft.name.trim(),
	template: isTemplateDraft(draft),
});

export function useEditorHeading(draft: undefined | WorkoutEditorDraft) {
	const displayText = useDisplayText();
	const stamped = useFitnessMessageBuilder();
	const heading = draft === undefined ? undefined : draftHeading(draft);
	const screenTitle =
		heading === undefined || heading.name === ""
			? stamped("client.editor.screen-title")
			: heading.name;
	return { screenTitle, title: displayText(screenTitle), template: heading?.template === true };
}
