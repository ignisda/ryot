import { expect } from "bun:test";

import { it } from "@ryot-io/testing/effect-test";
import { screen, waitFor } from "@testing-library/react";
import { Effect } from "effect";

import { createBackInterceptors } from "#/modules/navigation/back-interceptors";
import { createVisitHistory } from "#/modules/navigation/visit-history";
import { makeOAuthRouteStubs, mountRoute } from "#/routes/-route-fixtures";

it.live("keeps starting the impersonation after removing the ticket from the address", () =>
	Effect.gen(function* () {
		window.history.replaceState(null, "", "/oauth/impersonate#ticket=ticket-1");
		const redeemed: string[] = [];
		const { router } = mountRoute("/oauth/impersonate", {
			history: createVisitHistory(createBackInterceptors()),
			oauth: makeOAuthRouteStubs(
				{},
				{
					redeemImpersonation: (ticket) =>
						Effect.sync(() => redeemed.push(ticket)).pipe(Effect.andThen(Effect.never)),
				},
			),
		});
		yield* Effect.promise(() => waitFor(() => expect(redeemed).toEqual(["ticket-1"])));
		yield* Effect.promise(() => waitFor(() => expect(router.state.location.hash).toBe("")));
		yield* Effect.promise(() => waitFor(() => expect(router.state.status).toBe("idle")));
		expect(window.location.hash).toBe("");
		expect(screen.getByRole("heading").textContent).toBe("Starting impersonation");
	}),
);
