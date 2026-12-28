import { DateTime, Effect, Schema } from "effect";
import { Workflow } from "effect/workflow";
import { WorkflowEngine } from "effect/workflow/WorkflowEngine";

import { awaitWorkflowSettled } from "./execution-notifications";
import { WORKFLOW_RECORD_DAYS, WorkflowExecutionStatus } from "./execution-status";
import type { WorkflowIdentity } from "./identity";

// An execution known only by name, whose workflow may not be registered in this process.
const namedWorkflow = (identity: WorkflowIdentity) =>
	Workflow.make(identity.workflowName, {
		error: Schema.Unknown,
		success: Schema.Unknown,
		payload: Schema.Struct({}),
		idempotencyKey: () => identity.executionId,
	});

/**
 * Whether nothing will run the execution any more. A missing one may not have been admitted yet, unless
 * its owner is older than the records kept of past executions.
 */
export const isExecutionSettled = Effect.fn("workflow.isSettled")(function* (
	identity: WorkflowIdentity,
	ownerCreatedAt: Date,
) {
	const status = yield* (yield* WorkflowExecutionStatus).find(identity);
	if (status !== "missing") {
		return status === "settled";
	}
	const forgotten = DateTime.subtract(yield* DateTime.now, { days: WORKFLOW_RECORD_DAYS });
	return DateTime.isLessThan(DateTime.makeUnsafe(ownerCreatedAt), forgotten);
});

export const interruptWorkflowAndWait = Effect.fn("workflow.interruptAndWait")(function* (
	workflow: Workflow.Any,
	executionId: string,
	options: { readonly requireReply?: boolean } = {},
) {
	const engine = yield* WorkflowEngine;
	const identity = { executionId, workflowName: workflow._tag };
	yield* engine.interrupt(workflow, executionId);
	yield* awaitWorkflowSettled({
		backstop: "1 second",
		identities: [identity],
		read: (yield* WorkflowExecutionStatus).find(identity),
		isSettled: (status) =>
			status === "settled" || (status === "missing" && options.requireReply !== true),
	});
});

export const interruptExecutionAndWait = (identity: WorkflowIdentity) =>
	interruptWorkflowAndWait(namedWorkflow(identity), identity.executionId);

export const interruptExecution = (identity: WorkflowIdentity) =>
	Effect.flatMap(WorkflowEngine, (engine) =>
		engine.interrupt(namedWorkflow(identity), identity.executionId),
	);
