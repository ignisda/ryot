import { expect } from "bun:test";

import { SandboxRunError } from "@ryot-io/contract/errors";
import { ImportRunId, IntegrationId } from "@ryot-io/contract/schema/brands";
import { it } from "@ryot-io/testing/effect-test";
import { Context, Effect, Layer } from "effect";

import { makeUserPrincipal } from "#modules/scripts/authorization/principal.test-support";
import type { ScriptCall } from "#modules/scripts/executions/calls";
import { scriptCallResult, scriptCallsLayer } from "#modules/scripts/executions/calls.test-support";
import {
	sandboxExecutionFailure,
	type SandboxExecutionResult,
} from "#modules/scripts/executions/result";
import { SandboxRepository } from "#modules/scripts/registry/repository";
import { pluginRevision } from "#schema/tables/combined";
import { fakeDatabaseSession } from "#testing/effect";

import { IngestionExecution } from "./execution-service";
import { ingestionTestRun, ingestionTestScope } from "./ingestion.test-support";
import { makeImportsRepositoryTestLayer } from "./repository.test-support";
import { ImportSourceStateStore } from "./runtime/source-state-store";
import { ImportRunError } from "./runtime/workflow-errors";
import { SupersededDeliveries } from "./superseded-deliveries";

const integrationId = IntegrationId.make("integration-1");
const KIB = 1024;

const dropCase = (options: {
	supersede?: string;
	result?: SandboxExecutionResult;
	waiting: ReadonlyArray<readonly [runId: string, byteSize: number]>;
}) =>
	Effect.gen(function* () {
		const calls: ScriptCall[] = [];
		const discarded: string[] = [];
		const providers = [{ lot: "sink", slug: "fixture", supersede: options.supersede }];
		const dependencies = Layer.mergeAll(
			fakeDatabaseSession({
				select: () => ({
					from: (table: unknown) => ({
						where: () =>
							table === pluginRevision
								? Effect.succeed([{ providers }])
								: { limit: () => Effect.succeed([{ id: "operation-script" }]) },
					}),
				}),
			}),
			Layer.mock(SandboxRepository)({ pinnedPrincipal: () => Effect.succeed(makeUserPrincipal()) }),
			scriptCallsLayer((call) =>
				Effect.sync(() => {
					calls.push(call);
					return (
						options.result ?? scriptCallResult({ output: { superseded: ["second", "unknown"] } })
					);
				}),
			),
			Layer.mock(IngestionExecution)({
				discardWaiting: ({ runIds }) =>
					Effect.sync(() => {
						discarded.push(...runIds);
						return runIds.length;
					}),
			}),
			Layer.mock(ImportSourceStateStore)({
				loadEnvelope: ({ runId }) =>
					runId === "unreadable"
						? Effect.fail(new ImportRunError({ message: "Envelope is unavailable" }))
						: Effect.succeed({ rawBody: runId, contentType: "text/plain" }),
			}),
			makeImportsRepositoryTestLayer({
				getIngestionRunControl: () => Effect.succeed(ingestionTestRun({ integrationId })),
				listWaitingDeliveries: () =>
					Effect.succeed(
						options.waiting.map(([runId, byteSize]) => ({
							byteSize,
							runId: ImportRunId.make(runId),
						})),
					),
			}),
		);
		const deliveries = yield* Layer.build(
			SupersededDeliveries.layer.pipe(Layer.provide(dependencies)),
		).pipe(Effect.map(Context.get(SupersededDeliveries)));
		const dropped = yield* deliveries.drop(ingestionTestScope, integrationId);
		return { calls, dropped, discarded };
	});

it.effect("drops only the waiting deliveries the provider's operation names", () =>
	Effect.gen(function* () {
		const { calls, dropped, discarded } = yield* dropCase({
			supersede: "supersede",
			waiting: [
				["first", 10],
				["second", 10],
				["unreadable", 10],
				["third", 10],
			],
		});
		expect(calls.map(({ input }) => input)).toEqual([
			{
				deliveries: ["first", "second", "third"].map((id) => ({
					id,
					rawBody: id,
					contentType: "text/plain",
				})),
			},
		]);
		expect(discarded).toEqual(["second"]);
		expect(dropped).toBe(1);
	}),
);

it.effect("shows the operation no more than fits one call", () =>
	Effect.gen(function* () {
		const { calls } = yield* dropCase({
			supersede: "supersede",
			waiting: [
				["large", 65 * KIB],
				...Array.from({ length: 20 }, (_, index) => [`run-${index}`, 64 * KIB] as const),
			],
		});
		expect(calls[0]?.input).toEqual({
			deliveries: Array.from({ length: 16 }, (_, index) => ({
				id: `run-${index}`,
				rawBody: `run-${index}`,
				contentType: "text/plain",
			})),
		});
	}),
);

it.effect("keeps every delivery when there is nothing to ask or no answer", () =>
	Effect.gen(function* () {
		const waiting = [
			["first", 10],
			["second", 10],
		] as const;
		const undeclared = yield* dropCase({ waiting });
		expect(undeclared).toEqual({ calls: [], dropped: 0, discarded: [] });
		const single = yield* dropCase({ supersede: "supersede", waiting: [["second", 10]] });
		expect(single).toEqual({ calls: [], dropped: 0, discarded: [] });
		const failed = yield* dropCase({
			waiting,
			supersede: "supersede",
			result: sandboxExecutionFailure(
				new SandboxRunError({ kind: "script-failure", message: "unavailable" }),
			),
		});
		expect(failed.calls).toHaveLength(1);
		expect(failed.discarded).toEqual([]);
	}),
);
