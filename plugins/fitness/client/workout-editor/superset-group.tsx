import clsx from "clsx";
import type { ReactNode } from "react";

import type {
	WorkoutEditorDraft,
	WorkoutEditorOccurrence,
} from "../../shared/workout-editor-draft";
import { supersetName } from "../group-colors";
import { type FitnessText, useFitnessMessages } from "../messages";
import { SupersetHeading, SupersetLine } from "../superset-rail";
import { supersetOf } from "./draft-ops";

type Superset = WorkoutEditorDraft["supersets"][number];

type OccurrenceMember = {
	readonly occurrence: WorkoutEditorOccurrence;
	readonly group:
		| undefined
		| (Superset & {
				readonly name: string;
				readonly count: number;
				readonly last: boolean;
				readonly first: boolean;
		  });
};

export const supersetNames = (text: FitnessText, draft: WorkoutEditorDraft) => {
	const names = new Map<string, string>();
	for (const occurrence of draft.occurrences) {
		const group = supersetOf(draft, occurrence.clientId);
		if (group !== undefined && !names.has(group.clientId)) {
			names.set(group.clientId, supersetName(text, names.size));
		}
	}
	return names;
};

/** Every exercise in order, with its place in the run of superset neighbors it belongs to. */
export const occurrenceMembers = (
	text: FitnessText,
	draft: WorkoutEditorDraft,
): OccurrenceMember[] => {
	const names = supersetNames(text, draft);
	const groups = draft.occurrences.map(({ clientId }) => supersetOf(draft, clientId));
	return draft.occurrences.map((occurrence, index) => {
		const group = groups[index];
		if (group === undefined) {
			return { group, occurrence };
		}
		const joins = (at: number) => groups[at]?.clientId === group.clientId;
		let start = index;
		while (joins(start - 1)) {
			start--;
		}
		let end = index;
		while (joins(end + 1)) {
			end++;
		}
		return {
			occurrence,
			group: {
				...group,
				last: index === end,
				count: end - start + 1,
				first: index === start,
				name: names.get(group.clientId) ?? "",
			},
		};
	});
};

/** Wraps a card the same way in or out of a superset, so grouping never rebuilds it. */
export function SupersetMember(props: {
	readonly children: ReactNode;
	readonly group: OccurrenceMember["group"];
}) {
	const text = useFitnessMessages();
	const { group } = props;
	return (
		<div
			aria-label={group?.name}
			role={group === undefined ? undefined : "group"}
			className={clsx(
				"relative grid gap-2",
				group !== undefined && "pl-3.5",
				group?.first === false && "-mt-1",
			)}
		>
			{group === undefined ? null : (
				<SupersetLine
					color={group.color}
					className={clsx(
						group.first ? "top-8" : "-top-2 rounded-t-none",
						group.last ? "bottom-1.5" : "bottom-0 rounded-b-none",
					)}
				/>
			)}
			{group?.first ? (
				<SupersetHeading
					name={group.name}
					note={text("client.superset.group-note", { count: group.count })}
				/>
			) : null}
			{props.children}
		</div>
	);
}
