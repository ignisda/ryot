import { expect } from "bun:test";

import { it } from "@ryot-io/testing/effect-test";
import { Effect } from "effect";
import { TestClock } from "effect/testing";

import { createWebWakeLock } from "./web-wake-lock";

class ScreenLock extends EventTarget {
	released = false;
	release() {
		this.released = true;
		this.dispatchEvent(new Event("release"));
		return Promise.resolve();
	}
}

const harness = Effect.fnUntraced(function* () {
	const events = new EventTarget();
	const locks: ScreenLock[] = [];
	const state = { denied: 0, attempts: 0, visible: true, activated: false };
	const awake = yield* createWebWakeLock({
		events,
		visible: () => state.visible,
		activated: () => state.activated,
		request: () => {
			state.attempts++;
			if (state.attempts <= state.denied) {
				return Promise.reject(new Error("Not allowed"));
			}
			const lock = new ScreenLock();
			locks.push(lock);
			return Promise.resolve(lock);
		},
	});
	return { state, awake, locks, events };
});

it.effect("replaces a released lock, then lets the screen sleep when demand ends", () =>
	Effect.gen(function* () {
		const { awake, locks } = yield* harness();
		yield* awake(true);
		yield* TestClock.adjust("1 minute");
		expect(locks).toHaveLength(1);
		yield* Effect.promise(() => locks[0].release());
		yield* TestClock.adjust("1 second");
		expect(locks).toHaveLength(2);
		expect(locks[1].released).toBe(false);
		yield* awake(false);
		yield* TestClock.adjust("1 minute");
		expect(locks[1].released).toBe(true);
		expect(locks).toHaveLength(2);
	}),
);

it.effect("restores the retry budget after a temporarily denied lock stays active", () =>
	Effect.gen(function* () {
		const { awake, locks, state } = yield* harness();
		state.denied = 3;
		yield* awake(true);
		yield* TestClock.adjust("1 minute");
		expect(locks).toHaveLength(1);
		expect(locks[0].released).toBe(false);
		yield* Effect.promise(() => locks[0].release());
		yield* TestClock.adjust("1 second");
		expect(locks).toHaveLength(2);
	}),
);

it.effect("does not spin when the browser immediately releases every grant", () =>
	Effect.gen(function* () {
		let attempts = 0;
		const awake = yield* createWebWakeLock({
			visible: () => true,
			activated: () => false,
			events: new EventTarget(),
			request: () => {
				attempts++;
				const lock = new ScreenLock();
				lock.released = true;
				return Promise.resolve(lock);
			},
		});
		yield* awake(true);
		yield* TestClock.adjust("30 seconds");
		expect(attempts).toBe(4);
	}),
);

for (const signal of ["focus", "frame activation"]) {
	it.effect(`bounds retries until the next ${signal}`, () =>
		Effect.gen(function* () {
			const { awake, locks, state, events } = yield* harness();
			state.denied = 4;
			yield* awake(true);
			yield* TestClock.adjust("20 seconds");
			expect(state.attempts).toBe(4);
			if (signal === "focus") {
				events.dispatchEvent(new Event("focus"));
			} else {
				state.activated = true;
			}
			yield* TestClock.adjust("1 second");
			expect(locks).toHaveLength(1);
			yield* awake(false);
			events.dispatchEvent(new Event("focus"));
			yield* TestClock.adjust("10 seconds");
			expect(state.attempts).toBe(5);
		}),
	);
}

it.effect("resumes a hidden retry even when the device service never toggles demand", () =>
	Effect.gen(function* () {
		const { awake, state, locks, events } = yield* harness();
		state.denied = 1;
		yield* awake(true);
		yield* TestClock.adjust("500 millis");
		state.visible = false;
		events.dispatchEvent(new Event("visibilitychange"));
		yield* TestClock.adjust("10 seconds");
		expect(state.attempts).toBe(1);
		state.visible = true;
		events.dispatchEvent(new Event("visibilitychange"));
		yield* TestClock.adjust("1 second");
		expect(locks).toHaveLength(1);
	}),
);

it.effect("releases a late grant after the requesting frame has gone away", () =>
	Effect.gen(function* () {
		const pending = Promise.withResolvers<ScreenLock>();
		const awake = yield* createWebWakeLock({
			visible: () => true,
			activated: () => false,
			events: new EventTarget(),
			request: () => pending.promise,
		});
		yield* awake(true);
		yield* awake(false);
		const late = new ScreenLock();
		pending.resolve(late);
		yield* TestClock.adjust("1 second");
		expect(late.released).toBe(true);
	}),
);
