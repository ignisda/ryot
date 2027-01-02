import type { IngestionScope } from "@ryot-io/contract/modules/imports/ingestion";
import { ignoresDelivery } from "@ryot-io/contract/modules/plugins/ignored-deliveries";
import type { IntegrationId, SandboxScriptId } from "@ryot-io/contract/schema/brands";
import {
	supersededDeliveriesSchema,
	type waitingDeliveriesSchema,
} from "@ryot-io/plugin-backend-sdk/imports";
import { and, eq } from "drizzle-orm";
import { Array as Arr, Context, Effect, Layer, Schema } from "effect";

import { findRevisionScriptForSession } from "#modules/plugins/catalog/runtime-resolver";
import { ScriptCalls } from "#modules/scripts/executions/calls";
import { SandboxRepository } from "#modules/scripts/registry/repository";
import { DatabaseSession } from "#platform/db/session";
import * as schema from "#schema/tables/combined";

import { IngestionExecution } from "./execution-service";
import { ImportsRepository } from "./repository";
import { ImportSourceStateStore } from "./runtime/source-state-store";

const operationResultSchema = Schema.Struct({ output: supersededDeliveriesSchema });

const DELIVERY_BYTES = 64 * 1024;
const DELIVERIES_BYTES = 1024 * 1024;

/**
 * Drops waiting deliveries there is nothing to import from, so an integration whose source sends
 * faster than its deliveries are imported catches up: those the provider's `ignore` rules match, and
 * those its `supersede` operation says later ones replace.
 */
export class SupersededDeliveries extends Context.Service<SupersededDeliveries>()(
	"@ryot-io/kernel-backend/modules/imports/superseded-deliveries/SupersededDeliveries",
	{
		make: Effect.gen(function* () {
			const calls = yield* ScriptCalls;
			const database = yield* DatabaseSession;
			const scripts = yield* SandboxRepository;
			const execution = yield* IngestionExecution;
			const states = yield* ImportSourceStateStore;
			const repository = yield* ImportsRepository;
			const findRevisionScript = findRevisionScriptForSession(database);
			/** Reads the active revision, so an updated rule also applies to deliveries pinned before it. */
			const findProvider = Effect.fnUntraced(function* (
				userId: IngestionScope["userId"],
				integrationId: IntegrationId,
			) {
				const [active] = yield* database.run((db) =>
					db
						.select({
							revisionId: schema.pluginRevision.id,
							provider: schema.integration.provider,
							providers: schema.pluginRevision.integrationProviders,
						})
						.from(schema.integration)
						.innerJoin(
							schema.pluginInstallation,
							eq(schema.pluginInstallation.id, schema.integration.pluginInstallationId),
						)
						.innerJoin(schema.plugin, eq(schema.plugin.id, schema.pluginInstallation.pluginId))
						.innerJoin(
							schema.pluginRevision,
							eq(schema.pluginRevision.id, schema.plugin.activeRevisionId),
						)
						.where(
							and(eq(schema.integration.id, integrationId), eq(schema.integration.userId, userId)),
						),
				);
				const declared = active?.providers.find(({ slug }) => slug === active.provider);
				if (!active || declared?.lot !== "sink") {
					return null;
				}
				const { ignore, supersede } = declared;
				const operation =
					supersede === undefined ? null : yield* findRevisionScript(active.revisionId, supersede);
				return ignore || operation ? { ignore, operation } : null;
			});
			/**
			 * Reads the waiting deliveries that fit one call, up to the first that can't be shown: a rule that
			 * compares neighbours must not see two that aren't. An encrypted envelope is a third larger than the
			 * delivery in it, which covers the call's own fields.
			 */
			const readWaiting = Effect.fnUntraced(function* (input: {
				integrationId: IntegrationId;
				userId: IngestionScope["userId"];
			}) {
				const waiting = yield* repository.listWaitingDeliveries(input);
				let bytes = 0;
				const fitting = Arr.takeWhile(
					waiting,
					({ byteSize }) =>
						byteSize !== null &&
						byteSize <= DELIVERY_BYTES &&
						(bytes += byteSize) <= DELIVERIES_BYTES,
				);
				if (fitting.length === 0) {
					return [];
				}
				const runIds = fitting.map(({ runId }) => runId);
				const loaded = yield* states.loadWaiting({ runIds, userId: input.userId });
				const deliveries = runIds.map((id) => {
					const delivery = loaded.get(id);
					const integration = delivery?.state.executionSettings.integration;
					return delivery && integration
						? {
								settings: integration.providerSpecifics,
								delivery: {
									id,
									rawBody: delivery.envelope.rawBody,
									contentType: delivery.envelope.contentType,
									minimumProgress: integration.minimumProgress,
									maximumProgress: integration.maximumProgress,
								},
							}
						: null;
				});
				return Arr.takeWhile(deliveries, (delivery) => delivery !== null);
			});
			const findSuperseded = Effect.fnUntraced(function* (
				{ runId, userId }: IngestionScope,
				integrationId: IntegrationId,
				operationId: SandboxScriptId,
				deliveries: (typeof waitingDeliveriesSchema.Type)["deliveries"],
			) {
				if (deliveries.length < 2) {
					return [];
				}
				const principal = yield* scripts.pinnedPrincipal(operationId, {
					userId,
					type: "user",
					integrationId,
				});
				if (!principal) {
					return [];
				}
				const result = yield* calls.run(
					{
						principal,
						lane: "background",
						contextBytes: DELIVERIES_BYTES,
						executionId: `${runId}-supersede`,
						input: { deliveries } satisfies typeof waitingDeliveriesSchema.Type,
					},
					operationResultSchema,
				);
				if (result.error) {
					yield* Effect.logWarning("Superseded deliveries script failed", result.error);
					return [];
				}
				return result.output.output.superseded;
			});
			/** Drops the deliveries behind `scope`, whose turn it is, that have nothing left to import. */
			const drop = Effect.fn("SupersededDeliveries.drop")(function* (
				scope: IngestionScope,
				integrationId: IntegrationId,
			) {
				const { userId } = scope;
				const provider = yield* findProvider(userId, integrationId);
				if (!provider) {
					return 0;
				}
				const { ignore, operation } = provider;
				const waiting = yield* readWaiting({ userId, integrationId });
				const ignored = waiting.filter(
					({ delivery, settings }) => ignore && ignoresDelivery(ignore, delivery, settings),
				);
				const kept = waiting.filter((delivery) => !ignored.includes(delivery));
				const superseded = operation
					? yield* findSuperseded(
							scope,
							integrationId,
							operation.id,
							kept.map(({ delivery }) => delivery),
						)
					: [];
				const dropped = new Set<string>([
					...ignored.map(({ delivery }) => delivery.id),
					...superseded,
				]);
				const shown = waiting.map(({ delivery }) => delivery.id);
				const runIds = shown.filter((id) => dropped.has(id));
				return runIds.length === 0
					? 0
					: yield* execution.discardWaiting({ shown, runIds, userId, integrationId });
			});
			return { drop };
		}),
	},
) {
	static readonly layer = Layer.effect(this, this.make);
}
