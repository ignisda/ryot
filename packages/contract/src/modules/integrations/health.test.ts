import { expect, it } from "bun:test";

import { DateTime, Duration } from "effect";

import { scheduledRetryAt } from "./health";

const latest = "2026-12-31T00:00:00.000Z";
const run = (status: "failed" | "completed") => ({ status, createdAt: latest });

const waitAfter = (failures: number) => {
	const retryAt = scheduledRetryAt([
		...Array.from({ length: failures }, () => run("failed")),
		run("completed"),
		run("failed"),
	]);
	return retryAt === null
		? null
		: Duration.toMinutes(DateTime.distance(DateTime.makeUnsafe(latest), retryAt));
};

it("waits twice as long after each failure in a row, up to twelve hours", () => {
	expect([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 40].map(waitAfter)).toEqual([
		null,
		null,
		10,
		20,
		40,
		80,
		160,
		320,
		640,
		720,
		720,
	]);
});
