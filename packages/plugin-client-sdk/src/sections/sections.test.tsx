import { expect } from "bun:test";

import { kernelMessage } from "@ryot-io/kernel-messages/message";
import { PluginId } from "@ryot-io/plugin-kit/schema";
import { it } from "@ryot-io/testing/effect-test";
import { screen } from "@testing-library/dom";
import { Effect } from "effect";
import { act } from "react";

import { RyotProvider } from "../queries/provider";
import { setupReactTests } from "../react.test-support";
import { TestI18nProvider } from "../testing";
import { ClientSection, type ClientSectionRegistration } from "./sections";

const { makeRoot, makeClock } = setupReactTests();

it.live("loads a failed section again when its reset key changes", () =>
	Effect.gen(function* () {
		let loads = 0;
		const registration: ClientSectionRegistration<object> = {
			icon: "list",
			slug: "shelf",
			ownerPluginId: PluginId.make("plugin"),
			name: kernelMessage("common.action.close"),
			load: () => {
				loads += 1;
				return loads === 1
					? Promise.reject(new Error("offline"))
					: Promise.resolve(() => <p>Shelf items</p>);
			},
		};
		const { runtime } = makeClock();
		const { root } = makeRoot();
		const render = (resetKey: string) =>
			act(() =>
				root.render(
					<RyotProvider runtime={runtime}>
						<TestI18nProvider>
							<ClientSection props={{}} resetKey={resetKey} registration={registration} />
						</TestI18nProvider>
					</RyotProvider>,
				),
			);
		render("first");
		yield* Effect.promise(() => screen.findByRole("button", { name: "Try again" }));
		render("second");
		yield* Effect.promise(() => screen.findByText("Shelf items"));
		render("third");
		expect(loads).toBe(2);
	}),
);
