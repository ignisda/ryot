import { Effect, Scope } from "effect";
import { isbot } from "isbot";
import { renderToReadableStream } from "react-dom/server";
import { type EntryContext, ServerRouter } from "react-router";

import { startDeletions } from "~/features/account/deletion.server";
import { closeCustomerLocks } from "~/features/billing/customer-lock.server";
import { startReconciliation } from "~/features/billing/reconcile.server";
import { receiveFeedback } from "~/features/feedback.server";
import { receiveReport, startReportCleanup } from "~/features/reports.server";
import { startTicketCleanup } from "~/features/support/tickets.server";
import { getDb } from "~/server/config.server";
import { runMigrations } from "~/server/database.server";
import { WebsiteFailure } from "~/server/effect.server";
import { disposeEffect, runPromise, websiteScope } from "~/server/runtime.server";

export const submitFeedback = (body: unknown) => receiveFeedback(getDb(), body);
export const submitReport = (body: unknown) => receiveReport(body);
export const runWebsite = (serve: Effect.Effect<void>) =>
	runPromise(
		Effect.gen(function* () {
			const db = getDb();
			yield* Effect.addFinalizer(() => Effect.promise(() => db.$client.end()));
			yield* Effect.addFinalizer(() => closeCustomerLocks);
			yield* runMigrations(db);
			yield* startReconciliation;
			yield* startDeletions;
			yield* startReportCleanup;
			yield* startTicketCleanup;
			yield* serve;
		}).pipe(Scope.provide(websiteScope), Effect.ensuring(disposeEffect)),
	);

if (import.meta.env.DEV) {
	await runPromise(runMigrations(getDb()));
}

const ABORT_DELAY = 5_000;

export default function handleRequest(
	request: Request,
	responseStatusCode: number,
	responseHeaders: Headers,
	reactRouterContext: EntryContext,
) {
	return runPromise(
		Effect.gen(function* () {
			if (request.method.toUpperCase() === "HEAD") {
				return new Response(null, { headers: responseHeaders, status: responseStatusCode });
			}

			const isBot = isbot(request.headers.get("user-agent") ?? "");

			const stream = yield* Effect.tryPromise({
				catch: (cause) => new WebsiteFailure({ cause }),
				try: (signal) =>
					renderToReadableStream(<ServerRouter url={request.url} context={reactRouterContext} />, {
						signal,
						onError(error: unknown) {
							// eslint-disable-next-line no-param-reassign
							responseStatusCode = 500;
							console.error(error);
						},
					}),
			}).pipe(Effect.timeout(ABORT_DELAY));

			if (isBot) {
				yield* Effect.promise(() => stream.allReady);
			}

			responseHeaders.set("Content-Type", "text/html");

			return new Response(stream, { headers: responseHeaders, status: responseStatusCode });
		}),
	);
}
