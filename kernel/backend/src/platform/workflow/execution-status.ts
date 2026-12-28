import { Context, type Effect } from "effect";

import type { WorkflowIdentity } from "./identity";

/** How long an execution's row outlives its cleared contents. An older one may be missing though it ran. */
export const WORKFLOW_RECORD_DAYS = 30;

/** `settled` includes executions whose result was cleared, which the engine can no longer poll. */
export class WorkflowExecutionStatus extends Context.Service<
	WorkflowExecutionStatus,
	{ readonly find: (identity: WorkflowIdentity) => Effect.Effect<"active" | "missing" | "settled"> }
>()("@ryot-io/kernel-backend/platform/workflow/execution-status/WorkflowExecutionStatus") {}
