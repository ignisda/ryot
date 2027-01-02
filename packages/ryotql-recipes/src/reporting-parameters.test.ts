import { expect, it } from "bun:test";

import { reportingExecution } from "@ryot-io/contract/modules/analytics/reporting";
import { argumentEntitlements, bindArguments } from "@ryot-io/contract/modules/ryotql/parameters";
import { TimeZone } from "@ryot-io/contract/schema/time-zone";
import { Result } from "effect";

import { reportingArguments, reportingParameters } from "./reporting-parameters";

const bind = (input: Readonly<Record<string, unknown>>) =>
	Result.getOrThrow(bindArguments(reportingParameters.schema, input));

it("binds each range preset to the offsets it implies, ignoring supplied offsets", () => {
	expect(
		bind({
			...reportingArguments({
				grouping: "auto",
				comparison: "previous-period",
				range: { days: 90, kind: "rolling" },
			}),
			startOffsetDays: -364,
		}),
	).toMatchObject({
		endOffsetDays: 1,
		range: "rolling-90",
		rangeKind: "rolling",
		startOffsetDays: -89,
		previousEndOffsetDays: -89,
		previousStartOffsetDays: -179,
	});
	expect(bind({ rangeKind: "year", range: "previous-month" })).toMatchObject({
		rangeKind: "month",
		calendarEndOffset: 0,
		calendarStartOffset: -1,
		previousCalendarEndOffset: -1,
		previousCalendarStartOffset: -2,
	});
	expect(bind({ range: "recent", earliestOffsetDays: -400 })).toMatchObject({
		rangeKind: "custom",
		earliestOffsetDays: -30,
	});
	expect(bind({})).toMatchObject({ range: "rolling-30", startOffsetDays: -29 });
});

const neededForDetails = (days: 30 | 90) => {
	const { selection } = reportingExecution(
		{ grouping: "day", comparison: "none", range: { days, kind: "rolling" } },
		{ weekStart: 1, timeZone: TimeZone.make("UTC"), now: Date.parse("2026-11-01T18:00:00Z") },
	);
	return argumentEntitlements(reportingParameters.schema, reportingArguments(selection));
};

it("needs no more for a report's details than for the report itself", () => {
	expect(neededForDetails(30)).toEqual([]);
	expect(neededForDetails(90)).toEqual(["pro"]);
});
