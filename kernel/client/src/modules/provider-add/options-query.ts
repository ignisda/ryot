import type { SandboxProviderId } from "@ryot-io/contract/schema/brands";
import { Effect } from "effect";

import { defineKernelQuery, type KernelOperationContext } from "#/host-services";
import { ProviderAddService } from "#/modules/provider-add/service";

export const providerSearchOptionsQuery = defineKernelQuery(
	({ input, hostServices }: KernelOperationContext<undefined | SandboxProviderId>) =>
		input === undefined
			? Effect.succeed({ schema: null })
			: hostServices.runtime
					.runSync(ProviderAddService)
					.loadSearchOptions(hostServices.scope, input),
	{ cancelOnUnmount: true },
);
