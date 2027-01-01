import { BunCrypto, BunServices } from "@effect/platform-bun";
import { Layer, ManagedRuntime } from "effect";
import { FetchHttpClient } from "effect/http";

import { Turnstile } from "./turnstile.server";

const serverLayer = Layer.mergeAll(
	BunCrypto.layerSecureRandom,
	BunServices.layer,
	Turnstile.layer.pipe(Layer.provideMerge(FetchHttpClient.layer)),
);

export const { runPromise, disposeEffect, scope: websiteScope } = ManagedRuntime.make(serverLayer);
