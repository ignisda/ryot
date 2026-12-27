import { createFileRoute, redirect } from "@tanstack/react-router";
import { Effect } from "effect";

import { runHostGroup } from "#/host-services";
import { HOME_HREF, startPage } from "#/modules/shell/destinations";

export const Route = createFileRoute("/_authenticated/")({
	beforeLoad: ({ context, location, abortController }) =>
		context.runtime.runPromise(
			runHostGroup(context.hostServices, "applications", (group) => group.arrangement()).pipe(
				Effect.match({ onSuccess: startPage, onFailure: () => HOME_HREF }),
				Effect.map((page) => {
					throw redirect({ replace: true, href: page + location.searchStr });
				}),
			),
			{ signal: abortController.signal },
		),
});
