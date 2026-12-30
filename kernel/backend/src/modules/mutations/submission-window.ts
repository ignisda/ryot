import { SubmissionExpired } from "@ryot-io/contract/errors";
import { kernelMessage } from "@ryot-io/kernel-messages/message";
import { DateTime, Duration, Effect } from "effect";

const submissionWindow = Duration.days(7);

// An accepted submission may be replayed until one window after a client clock that is itself up to
// one window ahead, so idempotency keys are retained for two windows.
export const IDEMPOTENCY_KEY_RETENTION = Duration.sum(submissionWindow, submissionWindow);

export const requireOpenSubmission = Effect.fnUntraced(function* (submittedAt: string) {
	const now = yield* DateTime.nowAsDate;
	if (Math.abs(now.getTime() - Date.parse(submittedAt)) > Duration.toMillis(submissionWindow)) {
		return yield* new SubmissionExpired({
			reason: kernelMessage("error.mutations.submission-expired"),
		});
	}
	return undefined;
});

/**
 * Dates what a submission says already happened no later than the server's time, so a device whose
 * clock is ahead can't hide it until then. A time after `submittedAt` was chosen, and stays.
 */
export const correctDeviceTime = Effect.fnUntraced(function* (submittedAt: string) {
	const now = yield* DateTime.nowAsDate;
	const submitted = Date.parse(submittedAt);
	return (time: string) => {
		const at = Date.parse(time);
		return at > now.getTime() && at <= submitted ? now.toISOString() : time;
	};
});
