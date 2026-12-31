import {
	consecutiveFailures,
	INTEGRATION_FAILURE_LIMIT,
	isIntegrationSourceFailure,
} from "@ryot-io/contract/modules/integrations/health";
import type { ImportRunId } from "@ryot-io/contract/schema/brands";
import { DateTime, Effect, Schema } from "effect";

import { IntegrationIngestion } from "#modules/imports/integration-ingestion";

import { type IntegrationRecord, IntegrationsRepository } from "./repository";
import { IntegrationsService } from "./service";

/** What a failed run changed for its integration that the owner should hear about. */
export const IntegrationHealthChange = Schema.Literals(["paused", "failing"]);

/** A scheduled integration retries less often on its own, so only the others pause. */
export const finalizeIntegrationRun = Effect.fn("integrationsWorker.finalizeIntegrationRun")(
	function* (integration: IntegrationRecord, runId: ImportRunId) {
		const ingestion = yield* IntegrationIngestion;
		const integrationsService = yield* IntegrationsService;
		const integrations = yield* IntegrationsRepository;

		const run = yield* ingestion.findRun({ runId, userId: integration.userId });
		if (run?.status === "completed" && run.finishedAt !== null) {
			yield* integrationsService.recordRunFinished({
				userId: integration.userId,
				integrationId: integration.id,
				finishedAt: DateTime.toDateUtc(DateTime.makeUnsafe(run.finishedAt)),
			});
		}

		const retries = integration.lot === "yank";
		if (
			!run ||
			!isIntegrationSourceFailure(run) ||
			!(retries || integration.extraSettings.disableOnContinuousErrors)
		) {
			return null;
		}

		const failures = consecutiveFailures(
			yield* integrations.listHealthRuns({
				userId: integration.userId,
				integrationId: integration.id,
			}),
		);
		if (retries) {
			return failures === INTEGRATION_FAILURE_LIMIT ? ("failing" as const) : null;
		}
		return failures >= INTEGRATION_FAILURE_LIMIT &&
			(yield* integrationsService.disableIfEnabled(integration.userId, integration.id, runId))
			? ("paused" as const)
			: null;
	},
);
