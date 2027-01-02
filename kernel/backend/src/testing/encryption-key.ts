import { sql } from "drizzle-orm";
import { Effect } from "effect";

import { DatabaseSession } from "#platform/db/session";
import { pluginConfigEncryptionKey } from "#schema/tables/core";

/** Stores the key that fixture ciphertexts name without encrypting anything. */
export const seedEncryptionKey = (id: string) =>
	Effect.flatMap(DatabaseSession, (session) =>
		session.run((db) => db.insert(pluginConfigEncryptionKey).values({ id, key: Buffer.alloc(32) })),
	);

/** Leaves the database as a restore that skipped foreign keys would. */
export const dropEncryptionKeyReferences = Effect.flatMap(DatabaseSession, (session) =>
	session.run((db) =>
		db.execute(
			sql`alter table ${pluginConfigEncryptionKey} drop constraint plugin_config_encryption_key_id_key cascade`,
		),
	),
);
