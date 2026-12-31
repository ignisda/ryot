import { DateTime } from "effect";

import type { ImportRunFailureReason, ImportRunStatus } from "../imports/schemas";

export const integrationHealthExcludedFailureCodes = [
	"integration-disabled",
	"integration-not-found",
	"integrations-disabled",
	"entitlement-required",
	"queue-unavailable",
] satisfies ImportRunFailureReason["code"][];

export const isIntegrationSourceFailure = (run: {
	readonly status: ImportRunStatus;
	readonly failureReason: null | ImportRunFailureReason;
}) =>
	run.status === "failed" &&
	!integrationHealthExcludedFailureCodes.some((code) => code === run.failureReason?.code);

/** Failures in a row after which an integration pauses, or its owner hears that a scheduled one keeps failing. */
export const INTEGRATION_FAILURE_LIMIT = 5;

const RETRY_WAIT_MINUTES = { first: 5, longest: 12 * 60 };

/** The most recent runs that decide an integration's health: enough failures to reach the longest wait. */
export const INTEGRATION_HEALTH_RUNS = 9;

/** `runs` is newest first. */
export const consecutiveFailures = (runs: ReadonlyArray<{ readonly status: ImportRunStatus }>) => {
	const recovered = runs.findIndex(({ status }) => status !== "failed");
	return recovered === -1 ? runs.length : recovered;
};

/**
 * When a failing scheduled integration syncs again, from its health runs, newest first. The wait
 * doubles with each failure in a row; null means the next scheduled sync.
 */
export const scheduledRetryAt = (
	runs: ReadonlyArray<{ readonly createdAt: string; readonly status: ImportRunStatus }>,
) => {
	const failures = consecutiveFailures(runs);
	const latest = runs.at(0);
	if (latest === undefined || failures < 2) {
		return null;
	}
	return DateTime.add(DateTime.makeUnsafe(latest.createdAt), {
		minutes: Math.min(RETRY_WAIT_MINUTES.first * 2 ** (failures - 1), RETRY_WAIT_MINUTES.longest),
	});
};
