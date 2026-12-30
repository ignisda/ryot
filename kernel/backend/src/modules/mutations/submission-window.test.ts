import { expect } from "bun:test";

import { SubmissionExpired } from "@ryot-io/contract/errors";
import { kernelMessage } from "@ryot-io/kernel-messages/message";
import { assertExitFails } from "@ryot-io/testing/effect-assertions";
import { it } from "@ryot-io/testing/effect-test";
import { Effect } from "effect";
import { TestClock } from "effect/testing";

import { correctDeviceTime, requireOpenSubmission } from "./submission-window";

const now = Date.parse("2026-10-28T00:00:00.000Z");
const days = (count: number) => new Date(now + count * 86_400_000).toISOString();
const expired = new SubmissionExpired({
	reason: kernelMessage("error.mutations.submission-expired"),
});

it.effect("accepts submissions within seven days of the server clock in either direction", () =>
	Effect.gen(function* () {
		yield* TestClock.setTime(now);
		for (const submittedAt of [days(-7), days(0), days(7)]) {
			expect(yield* requireOpenSubmission(submittedAt)).toBeUndefined();
		}
		for (const submittedAt of [days(-7.01), days(7.01)]) {
			assertExitFails(yield* Effect.exit(requireOpenSubmission(submittedAt)), expired);
		}
	}),
);

it.effect("corrects only the times a device ahead of the server had already reached", () =>
	Effect.gen(function* () {
		yield* TestClock.setTime(now);
		const ahead = yield* correctDeviceTime(days(2));
		expect([days(-1), days(1), days(2), days(3), "invalid"].map(ahead)).toEqual([
			days(-1),
			days(0),
			days(0),
			days(3),
			"invalid",
		]);
		const behind = yield* correctDeviceTime(days(-2));
		expect([days(-2), days(1)].map(behind)).toEqual([days(-2), days(1)]);
	}),
);
