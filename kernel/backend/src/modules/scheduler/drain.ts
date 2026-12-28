import { Clock, Duration, Effect } from "effect";

/** One cleanup's share of a tick. The frequent tasks run one after another and must fit between two ticks. */
const DRAIN_BUDGET = Duration.seconds(12);

/** Repeats a bounded batch until it reports nothing left or the cleanup has used its share of the tick. */
export const drainBatches = Effect.fnUntraced(function* <E, R>(
	batch: Effect.Effect<{ readonly more: boolean }, E, R>,
) {
	const deadline = (yield* Clock.currentTimeMillis) + Duration.toMillis(DRAIN_BUDGET);
	let more = true;
	while (more) {
		more = (yield* batch).more && (yield* Clock.currentTimeMillis) < deadline;
	}
});
