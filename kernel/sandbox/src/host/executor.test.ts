import { expect, test } from "bun:test";

import { SandboxRunError, TimeoutError } from "@ryot-io/contract/errors";

import { timeBudgetFailure } from "./executor";

test("only a script that was kept from the processor may run again", () => {
	expect(timeBudgetFailure({ cpuMs: 600 })).toBeInstanceOf(TimeoutError);
	expect(timeBudgetFailure({ cpuMs: 29_000 })).toBeInstanceOf(SandboxRunError);
});
