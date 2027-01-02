import { createUuid } from "@ryot-io/plugin-client-sdk/plugin";
import { useRyotSchedule } from "@ryot-io/plugin-client-sdk/react";
import { Button, EmptyState, Skeleton } from "@ryot-io/plugin-ui-sdk";
import { AppIcon } from "@ryot-io/plugin-ui-sdk/icon";

import { type FitnessText, useFitnessMessages } from "../messages";
import { defaultWorkoutName, emptyWorkoutDraft } from "./actions";
import { toIso } from "./clock";
import type { EditorModel } from "./use-editor-model";

export const editorLoadingLabel = (text: FitnessText, editor: EditorModel) => {
	const { context, request, session } = editor;
	if (session.snapshot.status === "loading") {
		return text("client.editor.recovering");
	}
	if (request.preparing) {
		return text("client.editor.preparing");
	}
	return context === undefined && session.snapshot.contextError === undefined
		? text("client.editor.loading-settings")
		: undefined;
};

export function EditorStates(props: { readonly editor: EditorModel }) {
	const text = useFitnessMessages();
	const schedule = useRyotSchedule();
	const { actions, context, request } = props.editor;
	const { saved, snapshot, controller } = props.editor.session;
	const start = (template: boolean) => {
		if (context !== undefined) {
			const now = toIso(schedule.now());
			actions.run(
				controller.start(
					emptyWorkoutDraft({
						now,
						template,
						id: createUuid(),
						settings: context.settings,
						name: defaultWorkoutName(text, { now, template, timeZone: context.timeZone }),
					}),
				),
			);
		}
	};
	const loadingLabel = editorLoadingLabel(text, props.editor);
	return (
		<>
			{loadingLabel === undefined ? null : <EditorSkeleton label={loadingLabel} />}
			{snapshot.status === "empty" && saved === undefined && !request.requested ? (
				<EmptyState
					title={text("client.editor.empty-title")}
					icon={<AppIcon size="lg" name="dumbbell" />}
					action={
						<div className="grid w-72 max-w-full gap-2">
							<Button size="lg" onClick={() => start(false)} disabled={context === undefined}>
								{text("client.home.start-empty")}
							</Button>
							<Button variant="secondary" disabled={!context?.pro} onClick={() => start(true)}>
								<AppIcon name="layers-3" />
								{text("client.home.setup.template-action")}
							</Button>
							{context !== undefined && !context.pro ? (
								<p className="text-label text-text-muted">{text("client.editor.templates-pro")}</p>
							) : null}
						</div>
					}
				/>
			) : null}
		</>
	);
}

/** The head of a workout, which every draft has however many exercises it holds. */
function EditorSkeleton(props: { readonly label: string }) {
	return (
		<div role="status" className="grid gap-4" aria-label={props.label}>
			<div className="grid gap-3">
				<Skeleton className="h-7 w-3/5" />
				<Skeleton className="h-28" />
			</div>
			<Skeleton className="h-9 pointer-coarse:h-11" />
		</div>
	);
}
