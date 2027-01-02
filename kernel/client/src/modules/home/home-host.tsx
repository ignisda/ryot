import { useT } from "@ryot-io/i18n/react";
import { kernelMessage } from "@ryot-io/kernel-messages/message";
import { useRouteContext, useRouterState } from "@tanstack/react-router";
import { useState } from "react";

import { AuthService } from "#/modules/auth/service";
import { useIsDemoSession } from "#/modules/demo-protection";
import { HomeScreen } from "#/modules/home/home-screen";
import { HomeLogButton } from "#/modules/home/log-button";
import { isApplicationHomePath } from "#/modules/navigation/edge-intent";
import { historyEntry } from "#/modules/navigation/history-entry";
import { HomeSectionsFrame } from "#/modules/pages/runtime/home-sections-frame";
import { usePluginCatalog } from "#/modules/plugins/catalog/provider";
import { AppScreen } from "#/modules/shell/app-screen";
import { useEdge } from "#/modules/shell/authenticated-shell-context";

export function HomeHost() {
	const current = useRouterState({
		select: ({ matches, location, resolvedLocation }) => {
			if (matches.at(-1)?.routeId !== "/_authenticated/home") {
				return undefined;
			}
			return isApplicationHomePath(location.pathname) ? location : resolvedLocation;
		},
	});
	const [home, setHome] = useState(current);
	if (current && home !== current) {
		setHome(current);
	}
	if (!home) {
		return null;
	}
	const active = current !== undefined;
	return (
		<div
			inert={!active}
			className="absolute inset-0"
			aria-hidden={!active || undefined}
			style={{ visibility: active ? "visible" : "hidden" }}
		>
			<HomePage active={active} entry={historyEntry(home.state)} />
		</div>
	);
}

function HomePage({
	entry,
	active,
}: {
	readonly active: boolean;
	readonly entry: ReturnType<typeof historyEntry>;
}) {
	const t = useT();
	const edge = useEdge();
	const { catalog } = usePluginCatalog();
	const { server, runtime } = useRouteContext({ from: "/_authenticated" });
	const readOnly = useIsDemoSession(runtime.runSync(AuthService).session(server));
	const [addingShortcut, setAddingShortcut] = useState(false);
	if (!active && addingShortcut) {
		setAddingShortcut(false);
	}
	const log = active && (
		<HomeLogButton readOnly={readOnly} onAddShortcut={() => setAddingShortcut(true)} />
	);
	return (
		<AppScreen
			width="wide"
			active={active}
			actions={edge.compact ? undefined : log}
			barActions={edge.compact ? log : undefined}
			title={t(kernelMessage("client.shell.home"))}
		>
			<HomeScreen
				catalog={catalog}
				readOnly={readOnly}
				compact={edge.compact}
				addingShortcut={addingShortcut}
				onAddingShortcutChange={setAddingShortcut}
				sections={<HomeSectionsFrame entry={entry} active={active} compact={edge.compact} />}
			/>
		</AppScreen>
	);
}
