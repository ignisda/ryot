import type { ReportingSelection } from "@ryot-io/contract/modules/analytics/reporting";
import type { TimeZone } from "@ryot-io/contract/schema/time-zone";
import { Skeleton, useValueChange } from "@ryot-io/plugin-ui-sdk";
import { useState } from "react";

import { useRyotViewport } from "../navigation/routing";
import {
	ClientSection,
	type ClientSectionRegistration,
	type LocalPluginReference,
	sectionReference,
	useClientSections,
} from "../sections/sections";

export type AnalyticsSectionProps = {
	readonly timeZone: TimeZone;
	readonly selection: ReportingSelection;
	readonly reference: LocalPluginReference;
};

export const useDrillRequest = <Request,>(scope: AnalyticsSectionProps) => {
	const [request, setRequest] = useState<null | Request>(null);
	useValueChange(JSON.stringify([scope.reference.pluginId, scope.timeZone, scope.selection]), () =>
		setRequest(null),
	);
	return [request, setRequest] as const;
};

export const useAnalyticsSections = () => useClientSections("analytics");

/** The usual shape of a section: its totals, then the first of its details. */
export const AnalyticsSectionSkeleton = () => {
	const { compact } = useRyotViewport();
	return (
		<div className={compact ? "grid gap-4" : "grid gap-6"}>
			<Skeleton className={compact ? "h-80 rounded-xl" : "h-36 rounded-xl"} />
			<Skeleton className={compact ? "h-128 rounded-xl" : "h-80 rounded-xl"} />
		</div>
	);
};

export const AnalyticsSection = ({
	timeZone,
	selection,
	registration,
}: {
	readonly timeZone: TimeZone;
	readonly selection: ReportingSelection;
	readonly registration: ClientSectionRegistration<AnalyticsSectionProps>;
}) => (
	<ClientSection
		registration={registration}
		placeholder={<AnalyticsSectionSkeleton />}
		resetKey={JSON.stringify([timeZone, selection])}
		props={{ timeZone, selection, reference: sectionReference(registration) }}
	/>
);
