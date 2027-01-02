import type { EntityId } from "@ryot-io/contract/schema/brands";
import { createRyotQuery } from "@ryot-io/plugin-client-sdk/react";
import {
	collectionHeaderRecipe,
	type CollectionHeaderResult,
} from "@ryot-io/ryotql-recipes/collections";
import { Effect } from "effect";

export const collectionHeaderQuery = createRyotQuery<EntityId | undefined, CollectionHeaderResult>(
	({ input, client }) =>
		input === undefined
			? Effect.succeed(null)
			: client.data.query(collectionHeaderRecipe, { collectionId: input }),
);
