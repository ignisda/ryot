import type { PluginUserPreferences } from "@ryot-io/plugin-client-contract";
import { QueryStatus } from "@ryot-io/plugin-ui-sdk";
import type { ReactNode } from "react";

import { useUserPreferences } from "./account";

export function PreferencesGate(props: {
	/** Stands for the whole screen while they first load, in place of the loading message. */
	readonly fallback?: ReactNode;
	readonly children: (preferences: PluginUserPreferences) => ReactNode;
}) {
	const preferences = useUserPreferences();
	if (props.fallback !== undefined && preferences.data === undefined && !preferences.isError) {
		return props.fallback;
	}
	return (
		<QueryStatus query={preferences} onRetry={preferences.refetch}>
			{props.children}
		</QueryStatus>
	);
}
