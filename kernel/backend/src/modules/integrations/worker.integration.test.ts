import { expect } from "bun:test";

import type {
	ImportRunFailureReason,
	ImportRunStatus,
} from "@ryot-io/contract/modules/imports/schemas";
import { ImportRunId } from "@ryot-io/contract/schema/brands";
import { withLayer } from "@ryot-io/testing/effect-test";
import { Context, Effect, Layer, Ref } from "effect";

import { IntegrationIngestion } from "#modules/imports/integration-ingestion";
import { databaseLayer } from "#testing/effect";

import { IntegrationsRepository } from "./repository";
import { IntegrationsService } from "./service";
import { makeIntegration, makeRun } from "./test-support";
import { finalizeIntegrationRun } from "./worker";

const mockIntegrationIngestion = Layer.mock(IntegrationIngestion);
const mockIntegrationsService = Layer.mock(IntegrationsService);

class FakeIntegrationUpdates extends Context.Service<
	FakeIntegrationUpdates,
	{ readonly updates: Effect.Effect<ReadonlyArray<Record<string, unknown>>> }
>()(
	"@ryot-io/kernel-backend/modules/integrations/worker.integration.test/FakeIntegrationUpdates",
) {}

const makeWorkerLayer = (input: {
	disableWins?: boolean;
	runStatus: ImportRunStatus;
	failureReason?: ImportRunFailureReason;
	recentStatuses?: ReadonlyArray<{ status: "failed" | "completed" }>;
}) =>
	Layer.mergeAll(
		databaseLayer,
		mockIntegrationIngestion({
			findRun: () =>
				Effect.succeed({
					...makeRun("completed"),
					status: input.runStatus,
					finishedAt: "2026-06-17T12:00:00.000Z",
					failureReason: input.failureReason ?? null,
				}),
		}),
		Layer.mock(IntegrationsRepository)({
			listHealthRuns: () =>
				Effect.succeed(
					(input.recentStatuses ?? []).map(({ status }) => ({
						status,
						createdAt: "2026-06-17T12:00:00.000Z",
					})),
				),
		}),
		Layer.unwrap(
			Effect.gen(function* () {
				const updates = yield* Ref.make<ReadonlyArray<Record<string, unknown>>>([]);
				const record = (update: Record<string, unknown>) =>
					Ref.update(updates, (all) => [...all, update]);
				return Layer.merge(
					Layer.succeed(FakeIntegrationUpdates, { updates: Ref.get(updates) }),
					mockIntegrationsService({
						recordRunFinished: ({ userId, finishedAt, integrationId }) =>
							record({ userId, integrationId, lastFinishedAt: finishedAt }),
						disableIfEnabled: (userId, integrationId, runId) =>
							input.disableWins
								? record({ runId, userId, integrationId, isDisabled: true }).pipe(Effect.as(true))
								: Effect.succeed(false),
					}),
				);
			}),
		),
	);

for (const runStatus of [
	"pending",
	"running",
	"blocked",
	"expired",
	"cancelling",
	"cancelled",
	"completed",
] as const) {
	withLayer(() =>
		makeWorkerLayer({
			runStatus,
			disableWins: true,
			recentStatuses: Array.from({ length: 5 }, () => ({ status: "failed" as const })),
		}),
	).effect(`does not auto-disable from a ${runStatus} run even after older source failures`, () =>
		Effect.gen(function* () {
			expect(
				yield* finalizeIntegrationRun(makeIntegration(), ImportRunId.make("run_1")),
			).toBeNull();
			expect(
				(yield* (yield* FakeIntegrationUpdates).updates).some((update) => update["isDisabled"]),
			).toBe(false);
		}),
	);
}

for (const failureReason of [
	{ code: "integration-disabled" },
	{ code: "integrations-disabled" },
	{ code: "integration-not-found" },
	{ entitlement: "pro", code: "entitlement-required" },
	{ code: "queue-unavailable", operation: "integration-webhook" },
] satisfies ImportRunFailureReason[]) {
	withLayer(() =>
		makeWorkerLayer({
			failureReason,
			disableWins: true,
			runStatus: "failed",
			recentStatuses: Array.from({ length: 5 }, () => ({ status: "failed" as const })),
		}),
	).effect(`does not count ${failureReason.code} as a source failure`, () =>
		Effect.gen(function* () {
			expect(
				yield* finalizeIntegrationRun(makeIntegration(), ImportRunId.make("run_1")),
			).toBeNull();
			expect(yield* (yield* FakeIntegrationUpdates).updates).toEqual([]);
		}),
	);
}

withLayer(() =>
	makeWorkerLayer({
		disableWins: true,
		runStatus: "failed",
		recentStatuses: [
			{ status: "failed" },
			{ status: "failed" },
			{ status: "failed" },
			{ status: "failed" },
			{ status: "completed" },
			{ status: "failed" },
		],
	}),
).effect("does not disable integrations when recent runs are not all failures", () =>
	Effect.gen(function* () {
		expect(yield* finalizeIntegrationRun(makeIntegration(), ImportRunId.make("run_1"))).toBeNull();
		expect(yield* (yield* FakeIntegrationUpdates).updates).toEqual([]);
	}),
);

for (const [failures, change] of [
	[4, null],
	[5, "failing"],
	[6, null],
] as const) {
	withLayer(() =>
		makeWorkerLayer({
			disableWins: true,
			runStatus: "failed",
			recentStatuses: Array.from({ length: failures }, () => ({ status: "failed" as const })),
		}),
	).effect(`reports a scheduled integration once without pausing it: ${failures} failures`, () =>
		Effect.gen(function* () {
			expect(
				yield* finalizeIntegrationRun(makeIntegration({ lot: "yank" }), ImportRunId.make("run_1")),
			).toBe(change);
			expect(yield* (yield* FakeIntegrationUpdates).updates).toEqual([]);
		}),
	);
}
