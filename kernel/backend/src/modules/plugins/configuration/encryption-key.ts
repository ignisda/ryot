import { DbError } from "@ryot-io/contract/errors";
import { getColumnTable, isNotNull, sql } from "drizzle-orm";
import { Context, Effect, Layer, Schema } from "effect";
import { SecureRandom } from "effect/crypto";

import { createPluginConfigEncryption } from "#platform/config/plugin-config-encryption";
import { DatabaseSession } from "#platform/db/session";
import { assistantProvider } from "#schema/tables/assistant";
import { pluginConfigEncryptionKey, pluginConfigRevision } from "#schema/tables/core";
import { importRun } from "#schema/tables/imports";
import { oauthConnection } from "#schema/tables/oauth-connections";
import { sharedLink } from "#schema/tables/publishing";

const keyReferences = [
	sharedLink.secretKeyId,
	oauthConnection.codeKeyId,
	importRun.preparedReleaseKeyId,
	assistantProvider.apiKeyKeyId,
	oauthConnection.accessTokenKeyId,
	oauthConnection.codeVerifierKeyId,
	oauthConnection.refreshTokenKeyId,
	pluginConfigRevision.encryptionKeyId,
];

class PluginConfigEncryptionKeyStateError extends Schema.TaggedError<
	PluginConfigEncryptionKeyStateError,
	{ readonly brand: unique symbol }
>()("PluginConfigEncryptionKeyStateError", { message: Schema.String }) {}

const open = (key: Parameters<typeof createPluginConfigEncryption>[0]) =>
	Effect.try({
		try: () => createPluginConfigEncryption(key),
		catch: () =>
			new PluginConfigEncryptionKeyStateError({
				message: "Invalid persisted plugin configuration encryption key",
			}),
	});

const makePluginConfigEncryptionKeyRepository = Effect.gen(function* () {
	const database = yield* DatabaseSession;
	return {
		lock: Effect.suspend(() =>
			database.run((db) =>
				db
					.execute(sql`lock table ${pluginConfigEncryptionKey} in exclusive mode`)
					.pipe(Effect.asVoid),
			),
		),
		load: Effect.suspend(() =>
			database.run((db) =>
				db
					.select()
					.from(pluginConfigEncryptionKey)
					.limit(1)
					.pipe(Effect.map(([key]) => key)),
			),
		),
		insert: (key: Pick<typeof pluginConfigEncryptionKey.$inferInsert, "id" | "key">) =>
			database.run((db) => db.insert(pluginConfigEncryptionKey).values(key).pipe(Effect.as(key))),
		retainedKeyIds: Effect.suspend(() =>
			Effect.forEach(keyReferences, (column) =>
				database.run((db) =>
					db.selectDistinct({ id: column }).from(getColumnTable(column)).where(isNotNull(column)),
				),
			).pipe(Effect.map((rows) => rows.flat().flatMap(({ id }) => id ?? []))),
		),
	};
});

export class PluginConfigEncryptionKey extends Context.Service<PluginConfigEncryptionKey>()(
	"@ryot-io/kernel-backend/modules/plugins/configuration/encryption-key/PluginConfigEncryptionKey",
	{
		make: Effect.gen(function* () {
			const random = yield* SecureRandom.SecureRandom;
			const repository = yield* makePluginConfigEncryptionKeyRepository;
			const database = yield* DatabaseSession;
			const generate = Effect.gen(function* () {
				yield* repository.lock;
				const winner = yield* repository.load;
				if (winner) {
					return winner;
				}
				// A restore can skip the foreign keys that keep a key while secrets need it.
				if ((yield* repository.retainedKeyIds).length > 0) {
					return yield* new PluginConfigEncryptionKeyStateError({
						message:
							"Persisted plugin configuration encryption key is missing; restore the key for retained payloads",
					});
				}
				return yield* repository.insert({
					id: yield* random.uuidV4(),
					key: Buffer.from(crypto.getRandomValues(new Uint8Array(32))),
				});
			});
			const current = Effect.gen(function* () {
				const key =
					(yield* repository.load) ??
					(yield* (yield* database.isTransactionActive)
						? generate
						: database.transaction(generate));
				return yield* open(key);
			});
			const toDbError = Effect.mapError((error: unknown) =>
				error instanceof PluginConfigEncryptionKeyStateError
					? new DbError({ message: error.message })
					: new DbError({ message: "Cannot load persisted plugin configuration encryption key" }),
			);
			const load = current.pipe(toDbError);
			/** Checks every stored secret, so it costs more as they accumulate; `load` relies on foreign keys instead. */
			const verify = Effect.gen(function* () {
				const encryption = yield* current;
				if ((yield* repository.retainedKeyIds).some((id) => !encryption.hasKey(id))) {
					return yield* new PluginConfigEncryptionKeyStateError({
						message: "Retained plugin configuration references an unavailable encryption key",
					});
				}
				return yield* Effect.void;
			}).pipe(toDbError);
			return { load, verify };
		}),
	},
) {
	static readonly layer = Layer.effect(this, this.make);
}
