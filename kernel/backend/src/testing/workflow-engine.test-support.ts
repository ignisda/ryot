import { Effect, Layer } from "effect";
import { Workflow } from "effect/workflow";
import { WorkflowEngine } from "effect/workflow/WorkflowEngine";

import { makeWorkflowEngine, type WorkflowEngineOverrides } from "./effect";

export const makeWorkflowEngineTestLayer = (overrides?: WorkflowEngineOverrides) =>
	Layer.succeed(WorkflowEngine, makeWorkflowEngine(overrides));

export const executeTestActivity: WorkflowEngine["Service"]["activityExecute"] = (activity) =>
	Effect.map(Effect.exit(activity.execute), (exit) => new Workflow.Complete({ exit }));
