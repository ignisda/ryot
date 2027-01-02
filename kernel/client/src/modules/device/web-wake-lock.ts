import { Duration, Effect, type Fiber } from "effect";

type ScreenLock = Pick<
	WakeLockSentinel,
	"release" | "released" | "addEventListener" | "removeEventListener"
>;

type Browser = {
	readonly events: EventTarget;
	readonly visible: () => boolean;
	readonly activated: () => boolean;
	readonly request: () => Promise<ScreenLock>;
};

const waitForRelease = (lock: ScreenLock) =>
	Effect.callback<void>((resume) => {
		if (lock.released) {
			resume(Effect.void);
			return Effect.void;
		}
		const released = () => resume(Effect.void);
		lock.addEventListener("release", released, { once: true });
		return Effect.sync(() => lock.removeEventListener("release", released));
	});

const waitForWakeEvent = (browser: Browser) =>
	Effect.callback<void>((resume) => {
		const controller = new AbortController();
		const wake = () => {
			controller.abort();
			resume(Effect.void);
		};
		for (const type of ["visibilitychange", "focus", "pageshow", "pointerup", "keydown"]) {
			browser.events.addEventListener(type, wake, { capture: true, signal: controller.signal });
		}
		return Effect.sync(() => controller.abort());
	});

const waitForInteraction = (browser: Browser) =>
	Effect.raceFirst(
		waitForWakeEvent(browser),
		// Gestures inside sandboxed frames activate the parent but do not bubble to it.
		Effect.gen(function* () {
			while (!browser.activated()) {
				yield* Effect.sleep("1 second");
			}
		}),
	);

const retryDelays = [1000, 2000, 4000];
const stableLock = Duration.seconds(10);

export const createWebWakeLock = Effect.fnUntraced(function* (browser: Browser) {
	const scope = yield* Effect.scope;
	let worker: undefined | Fiber.Fiber<void>;
	const hold = Effect.acquireUseRelease(
		Effect.tryPromise(browser.request),
		(lock) => Effect.timed(waitForRelease(lock)),
		(lock) =>
			lock.released ? Effect.void : Effect.tryPromise(() => lock.release()).pipe(Effect.ignore),
	).pipe(Effect.match({ onFailure: () => Duration.zero, onSuccess: ([duration]) => duration }));
	const maintain = Effect.gen(function* () {
		let attempt = 0;
		for (;;) {
			if (!browser.visible()) {
				yield* waitForWakeEvent(browser);
				attempt = 0;
				continue;
			}
			const held = yield* hold;
			if (Duration.isGreaterThanOrEqualTo(held, stableLock)) {
				attempt = 0;
			}
			const delay = retryDelays.at(attempt++);
			if (delay === undefined) {
				yield* waitForInteraction(browser);
				attempt = 0;
			} else {
				yield* Effect.sleep(delay);
			}
		}
	});
	return Effect.fnUntraced(function* (enabled: boolean) {
		if (enabled) {
			worker ??= yield* Effect.forkIn(maintain, scope, { startImmediately: true });
		} else {
			worker?.interruptUnsafe();
			worker = undefined;
		}
	});
});
