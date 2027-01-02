import { useNavigate, useRouterState } from "@tanstack/react-router";

import { historyEntry } from "#/modules/navigation/history-entry";
import { useIsDesktop } from "#/modules/shell/breakpoint";
import type { NavigationEditorSection } from "#/modules/shell/navigation-editor/editor-panel";

export const NAVIGATION_EDITOR_HREF = "/navigation";

/** On desktop the editor takes over the sidebar, so it opens over the page rather than leaving it. */
export const useOpenNavigationEditor = () => {
	const navigate = useNavigate();
	const isDesktop = useIsDesktop();
	const isOpen = useRouterState({
		select: (router) => router.location.state.ryotNavigationEditor !== undefined,
	});
	return (section: NavigationEditorSection) => {
		if (!isDesktop) {
			void navigate({ to: "/navigation", search: { section } });
			return;
		}
		void navigate({
			to: ".",
			search: true,
			replace: isOpen,
			state: (current) => ({
				...current,
				ryotNavigationEditor: section,
				ryotEntryKey: historyEntry(current).key,
			}),
		});
	};
};
