import type { LifecycleCommand } from "@ryot-io/contract/modules/automations/lifecycle";
import {
	INGESTION_CAPTURE_MAX_BYTES,
	type IngestionPlan,
	type IngestionScope,
} from "@ryot-io/contract/modules/imports/ingestion";
import { KERNEL_PROCESS_IMPORT_CHUNKS_WORKFLOW } from "@ryot-io/contract/modules/plugins/execution";
import { ignoresDelivery } from "@ryot-io/contract/modules/plugins/ignored-deliveries";
import { AutomationExecutionId, type IntegrationId } from "@ryot-io/contract/schema/brands";
import {
	genericImportChunkSchema,
	preparedDeliverySchema,
	type receivedDeliverySchema,
} from "@ryot-io/plugin-backend-sdk/imports";
import { eq } from "drizzle-orm";
import { Context, Effect, Layer, Schema } from "effect";

import { principalLifecycleCommand } from "#modules/automations/lifecycle/command";
import { findRevisionScriptForSession } from "#modules/plugins/catalog/runtime-resolver";
import {
	ScriptExecutionPrincipal,
	type ScriptPluginRevision,
} from "#modules/scripts/authorization/principal";
import { ScriptCalls } from "#modules/scripts/executions/calls";
import { SandboxRepository } from "#modules/scripts/registry/repository";
import { DatabaseSession } from "#platform/db/session";
import { makeActivity } from "#platform/workflow/scope";
import * as schema from "#schema/tables/combined";

import { IngestionCaptures } from "./capture-service";
import { GenericImportChunks } from "./generic-import-workflow";
import { ImportsRepository } from "./repository";
import type { ImportSourceState } from "./runtime/source-state";
import { ImportSourceStateStore } from "./runtime/source-state-store";
import { ImportRunError, toWorkflowError } from "./runtime/workflow-errors";

const DELIVERY_BYTES = 1024 * 1024;
const CAPTURE_ID = "application-0";
const ORDINAL = 64;

const operationResultSchema = Schema.Struct({ output: preparedDeliverySchema });

const PreparedDelivery = Schema.Struct({
	principal: ScriptExecutionPrincipal,
	...preparedDeliverySchema.fields.prepared.members[0].fields,
});

const IgnoredDelivery = Schema.Struct({ ignored: Schema.Literal(true) });

const encodeChunk = Schema.encodeEffect(Schema.fromJsonString(genericImportChunkSchema));

type Delivery = Effect.Success<ReturnType<ImportSourceStateStore["Service"]["loadEnvelope"]>>;

type DeliveryRun = {
	readonly scope: IngestionScope;
	readonly integrationId: IntegrationId;
	readonly receivedAt: LifecycleCommand["occurredAt"];
};

type DeliveryInput = DeliveryRun & {
	readonly plan: IngestionPlan;
	readonly state: Pick<ImportSourceState, "source" | "pluginRevision" | "executionSettings">;
};

/**
 * Imports a delivery with one script call instead of its provider's workflow. The provider's `prepare` operation
 * answers what the delivery saves, or leaves it to the workflow when that needs more work.
 */
export class PreparedDeliveries extends Context.Service<PreparedDeliveries>()(
	"@ryot-io/kernel-backend/modules/imports/prepared-deliveries/PreparedDeliveries",
	{
		make: Effect.gen(function* () {
			const calls = yield* ScriptCalls;
			const database = yield* DatabaseSession;
			const captures = yield* IngestionCaptures;
			const scripts = yield* SandboxRepository;
			const chunks = yield* GenericImportChunks;
			const states = yield* ImportSourceStateStore;
			const repository = yield* ImportsRepository;
			const findRevisionScript = findRevisionScriptForSession(database);
			const findProvider = Effect.fnUntraced(function* (revisionId: string, provider: string) {
				const [revision] = yield* database.run((db) =>
					db
						.select({ providers: schema.pluginRevision.integrationProviders })
						.from(schema.pluginRevision)
						.where(eq(schema.pluginRevision.id, revisionId)),
				);
				const declared = revision?.providers.find(({ slug }) => slug === provider);
				return declared?.lot === "sink" ? declared : null;
			});
			const callOperation = Effect.fnUntraced(function* (
				{ plan, scope, receivedAt, integrationId }: DeliveryInput,
				pluginRevision: ScriptPluginRevision,
				slug: string,
				{ rawBody, contentType }: Delivery,
			) {
				const operation = yield* findRevisionScript(pluginRevision.revisionId, slug);
				if (!operation) {
					return null;
				}
				const stored = yield* repository.getIntegrationInput(scope);
				if ((stored?.envelope?.payload?.byteSize ?? Infinity) > DELIVERY_BYTES) {
					return null;
				}
				const principal = yield* scripts.pinnedPrincipal(
					operation.id,
					{ type: "user", integrationId, userId: scope.userId, integrationRunId: scope.runId },
					{ expectedRevision: pluginRevision },
				);
				if (!principal) {
					return null;
				}
				const result = yield* calls.run(
					{
						principal,
						lane: "background",
						contextBytes: DELIVERY_BYTES,
						executionId: `${scope.runId}-prepare`,
						input: {
							plan,
							rawBody,
							receivedAt,
							contentType,
							runId: scope.runId,
						} satisfies typeof receivedDeliverySchema.Type,
					},
					operationResultSchema,
				);
				if (result.error) {
					yield* Effect.logWarning("Delivery was left to its workflow", result.error);
					return null;
				}
				const { prepared } = result.output.output;
				return prepared && { principal, ...prepared };
			});
			/**
			 * Checks the provider's `ignore` rules again, because a delivery may have been accepted before the
			 * plugin declared them. A failure to check fails the run: its workflow expects only what they let through.
			 */
			const prepare = Effect.fn("PreparedDeliveries.prepare")(function* (input: DeliveryInput) {
				const { scope, state } = input;
				const { pluginRevision } = state;
				const provider = pluginRevision
					? yield* findProvider(pluginRevision.revisionId, state.source)
					: null;
				if (!pluginRevision || (!provider?.ignore && provider?.prepare === undefined)) {
					return null;
				}
				const delivery = yield* states.loadEnvelope(scope);
				const settings = state.executionSettings.integration?.providerSpecifics ?? {};
				if (provider.ignore && ignoresDelivery(provider.ignore, delivery, settings)) {
					return { ignored: true as const };
				}
				return provider.prepare === undefined
					? null
					: yield* callOperation(input, pluginRevision, provider.prepare, delivery).pipe(
							Effect.catchCause((cause) =>
								Effect.logWarning("Delivery was left to its workflow", cause).pipe(Effect.as(null)),
							),
						);
			});
			const save = Effect.fnUntraced(function* (
				{ scope, receivedAt, integrationId }: DeliveryRun,
				artifactOwnerExecutionId: string,
				{ chunk, principal }: typeof PreparedDelivery.Type,
			) {
				const inputFingerprint = yield* makeActivity({
					error: ImportRunError,
					success: Schema.NonEmptyString,
					name: "capture-prepared-delivery",
					execute: Effect.gen(function* () {
						const { payload } = yield* captures.publish({
							scope,
							id: CAPTURE_ID,
							state: "sealed",
							ordinal: ORDINAL,
							phase: "application",
							checkpoint: { stage: "delivery" },
							maxBytes: INGESTION_CAPTURE_MAX_BYTES,
							bytes: new TextEncoder().encode(yield* encodeChunk(chunk)),
						});
						return payload
							? payload.checksum
							: yield* new ImportRunError({ message: "Prepared delivery was not captured" });
					}).pipe(Effect.mapError(toWorkflowError)),
				});
				yield* chunks.apply({
					integrationId,
					inputFingerprint,
					ordinal: ORDINAL,
					runId: scope.runId,
					userId: scope.userId,
					captureId: CAPTURE_ID,
					batchId: "delivery-0",
					artifactOwnerExecutionId,
					command: principalLifecycleCommand({
						principal,
						source: "import",
						lane: "background",
						occurredAt: receivedAt,
						importRunId: scope.runId,
						itemIdentity: KERNEL_PROCESS_IMPORT_CHUNKS_WORKFLOW,
						executionId: AutomationExecutionId.make(scope.runId),
					}),
				});
			});
			/** Imports the delivery in its run's workflow, and answers its issues, or null when the workflow has to. */
			const run = Effect.fn("PreparedDeliveries.run")(function* (
				input: DeliveryInput & { readonly artifactOwnerExecutionId: string },
			) {
				const prepared = yield* makeActivity({
					error: ImportRunError,
					name: "prepare-delivery",
					execute: prepare(input).pipe(Effect.mapError(toWorkflowError)),
					success: Schema.NullOr(Schema.Union([PreparedDelivery, IgnoredDelivery])),
				});
				if (prepared === null) {
					return null;
				}
				if (
					"chunk" in prepared &&
					(prepared.chunk.items.length > 0 || prepared.chunk.failures.length > 0)
				) {
					yield* save(input, input.artifactOwnerExecutionId, prepared);
				}
				yield* makeActivity({
					error: ImportRunError,
					name: "seal-prepared-delivery",
					execute: database
						.transaction(repository.sealCollection(input.scope))
						.pipe(Effect.mapError(toWorkflowError)),
				});
				return "issues" in prepared ? prepared.issues : [];
			});
			return { run };
		}),
	},
) {
	static readonly layer = Layer.effect(this, this.make);
}
