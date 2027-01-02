import { describe, expect } from "bun:test";

import { BunCrypto } from "@effect/platform-bun";
import { DbError } from "@ryot-io/contract/errors";
import { UserId } from "@ryot-io/contract/schema/brands";
import { assert } from "@ryot-io/testing/assert";
import { assertExitFails } from "@ryot-io/testing/effect-assertions";
import { withLayer } from "@ryot-io/testing/effect-test";
import { stableStringify } from "@ryot-io/ts-utils/json";
import { sql } from "drizzle-orm";
import { Context, Deferred, Effect, Layer, Redacted, Schema } from "effect";

import { ARCHIVE_CODECS } from "#modules/backups/archive/schemas";
import { DatabaseSession } from "#platform/db/session";
import * as tables from "#schema/tables/core";
import { applyBaselineMigration, baselineMigrationStatements } from "#testing/baseline-migration";
import { testDatabaseUrl } from "#testing/database";
import { makeAppConfigLayer } from "#testing/effect";
import { dropEncryptionKeyReferences, seedEncryptionKey } from "#testing/encryption-key";
import { isolatedDatabaseLayer } from "#testing/isolated-database";
import { ExecutedStatements, explainingDatabaseLayer } from "#testing/query-plan.test-support";

import { PluginInstallationRepository } from "../installations/repository";
import { PluginRepository } from "../packages/repository";
import {
	installRevisionPackage,
	revisionDatabaseLayer,
	revisionPackage,
} from "../packages/revision.test-support";
import { PluginConfigEncryptionKey } from "./encryption-key";
import { PluginConfigRevisions } from "./revisions";

class RollbackKeyTest extends Schema.TaggedError<
	RollbackKeyTest,
	{ readonly brand: unique symbol }
>()("RollbackKeyTest", {}) {}

class RestartedConfigRevisions extends Context.Service<
	RestartedConfigRevisions,
	PluginConfigRevisions["Service"]
>()(
	"@ryot-io/kernel-backend/modules/plugins/configuration/encryption-key.integration.test/RestartedConfigRevisions",
) {}

const restartedConfigRevisionsLayer = Layer.effect(
	RestartedConfigRevisions,
	PluginConfigRevisions.make,
).pipe(
	Layer.provide(Layer.fresh(PluginConfigEncryptionKey.layer)),
	Layer.provide(
		makeAppConfigLayer({ server: { adminAccessToken: Redacted.make("changed-admin-token") } }),
	),
);

const sharedDatabaseEncryptionKeyLayer = Layer.provideMerge(
	PluginConfigEncryptionKey.layer.pipe(
		Layer.provideMerge(
			Layer.unwrap(
				Effect.map(testDatabaseUrl, (url) =>
					DatabaseSession.layer.pipe(
						Layer.provide(makeAppConfigLayer({ database: { url: Redacted.make(url) } })),
					),
				),
			),
		),
	),
	BunCrypto.layerSecureRandom,
);

const harness = withLayer(revisionDatabaseLayer);

const secretWrites = (keyId: string) => {
	const secret = JSON.stringify({ keyId, nonce: "", ciphertext: "" });
	const release = JSON.stringify({ plan: null, state: { keyId, nonce: "", ciphertext: "" } });
	return [
		sql`update oauth_connection set code = ${secret}::jsonb`,
		sql`update oauth_connection set access_token = ${secret}::jsonb`,
		sql`update oauth_connection set code_verifier = ${secret}::jsonb`,
		sql`update oauth_connection set refresh_token = ${secret}::jsonb`,
		sql`update assistant_provider set encrypted_api_key = ${secret}::jsonb`,
		sql`update import_run set pins = '{}', prepared_release = ${release}::jsonb`,
		sql`insert into shared_link (id, page_id, link_hash, secret) values ('link', 'page', 'hash', ${secret}::jsonb)`,
		sql`insert into plugin_config_revision (id, nonce, encrypted_payload, encryption_key_id, payload_fingerprint, configured_keys, plugin_revision_id)
			select 'config', ${Buffer.alloc(12)}, ${Buffer.alloc(16)}, ${keyId}, 'config', '{}', id from plugin_revision limit 1`,
	];
};

describe("persisted plugin configuration encryption key", () => {
	harness.effect("retries after missing schema and never caches a rolled-back key", () =>
		Effect.gen(function* () {
			const session = yield* DatabaseSession;
			const service = yield* PluginConfigEncryptionKey;
			yield* session
				.transaction(
					session.run((tx) =>
						Effect.gen(function* () {
							yield* tx.execute(sql`set local search_path to pg_catalog`);
							expect((yield* Effect.flip(service.load)).message).toBe(
								"Cannot load persisted plugin configuration encryption key",
							);
							return yield* new RollbackKeyTest();
						}),
					),
				)
				.pipe(Effect.catchTag("RollbackKeyTest", () => Effect.void));
			let rolledBackId = "";
			yield* session
				.transaction(
					Effect.gen(function* () {
						rolledBackId = (yield* service.load).activeKeyId;
						return yield* new RollbackKeyTest();
					}),
				)
				.pipe(Effect.catchTag("RollbackKeyTest", () => Effect.void));
			expect(
				yield* session.run((db) => db.select().from(tables.pluginConfigEncryptionKey)),
			).toEqual([]);
			expect((yield* service.load).activeKeyId).not.toBe(rolledBackId);
			expect(
				yield* session.run((db) => db.select().from(tables.pluginConfigEncryptionKey)),
			).toHaveLength(1);
		}),
	);
	withLayer(() =>
		PluginConfigEncryptionKey.layer.pipe(
			Layer.provideMerge(explainingDatabaseLayer),
			Layer.provideMerge(isolatedDatabaseLayer("encryption_key_loads")),
		),
	).effect("reads stored secrets to generate or verify the key but not to load it", () =>
		Effect.gen(function* () {
			const keys = yield* PluginConfigEncryptionKey;
			const session = yield* DatabaseSession;
			const importRunReads = (yield* ExecutedStatements).count((statement) =>
				statement.includes('"import_run"'),
			);
			const { activeKeyId } = yield* keys.load;
			expect(yield* importRunReads).toBe(1);
			expect((yield* keys.load).activeKeyId).toBe(activeKeyId);
			expect((yield* session.transaction(keys.load)).activeKeyId).toBe(activeKeyId);
			expect(yield* importRunReads).toBe(1);
			yield* keys.verify;
			expect(yield* importRunReads).toBe(2);
		}),
	);
	harness.effect("keeps every stored secret tied to a stored key", () =>
		Effect.gen(function* () {
			const session = yield* DatabaseSession;
			const keys = yield* PluginConfigEncryptionKey;
			const { installation } = yield* installRevisionPackage(
				revisionPackage("private"),
				UserId.make("owner"),
			);
			yield* session.run((db) =>
				db.update(tables.pluginInstallation).set({ activeConfigRevisionId: null }),
			);
			yield* session.run((db) => db.delete(tables.pluginConfigRevision));
			yield* session.run((db) => db.delete(tables.pluginConfigEncryptionKey));
			yield* seedEncryptionKey("stored");
			for (const parent of [
				sql`insert into import_run (id, user_id, source) values ('run', 'owner', 'fixture')`,
				sql`insert into shared_page (id, user_id, draft) values ('page', 'owner', '{}')`,
				sql`insert into assistant_provider (user_id, api, model, base_url) values ('owner', 'openai', 'model', 'https://model.example.test')`,
				sql`insert into oauth_connection (id, user_id, field, status, client, state_hash, token_url_origin, oauth_provider_slug, integration_provider_slug, plugin_installation_id)
					values ('connection', 'owner', 'account', 'pending', '{}', 'state', 'https://oauth.example.test', 'oauth', 'integration', ${installation.id})`,
			]) {
				yield* session.run((db) => db.execute(parent));
			}
			for (const write of secretWrites("missing")) {
				expect(yield* Effect.flip(session.run((db) => db.execute(write)))).toMatchObject({
					code: "23503",
					_tag: "DbError",
				});
			}
			yield* dropEncryptionKeyReferences;
			for (const write of secretWrites("missing")) {
				yield* session
					.transaction(
						Effect.gen(function* () {
							yield* session.run((db) => db.execute(write));
							assertExitFails(
								yield* Effect.exit(keys.verify),
								new DbError({
									message: "Retained plugin configuration references an unavailable encryption key",
								}),
							);
							return yield* new RollbackKeyTest();
						}),
					)
					.pipe(Effect.catchTag("RollbackKeyTest", () => Effect.void));
			}
			yield* keys.verify;
		}),
	);
	harness.effect(
		"excludes the shared key from account backup plugin inputs and archive sections",
		() =>
			Effect.gen(function* () {
				const session = yield* DatabaseSession;
				const configs = yield* PluginConfigRevisions;
				const plugins = yield* PluginRepository;
				const installations = yield* PluginInstallationRepository;
				yield* configs.validateKeys;
				yield* installRevisionPackage(revisionPackage("system"));
				yield* installRevisionPackage(revisionPackage("private"), UserId.make("owner"));
				const [key] = yield* session.run((db) =>
					db.select().from(tables.pluginConfigEncryptionKey),
				);
				assert(key);
				const system = yield* plugins.listActiveSystemPlugins();
				const privatePlugins = yield* plugins.listPrivateForUser(UserId.make("owner"));
				const installed = yield* installations.listForUser(UserId.make("owner"));
				expect(system).toHaveLength(1);
				expect(privatePlugins).toHaveLength(1);
				expect(installed).toHaveLength(2);
				const exported = stableStringify({ system, installed, privatePlugins });
				for (const secret of [
					key.id,
					key.key.toString("hex"),
					key.key.toString("base64"),
					stableStringify(key.key),
				]) {
					expect(exported).not.toContain(secret);
				}
				expect(Object.keys(ARCHIVE_CODECS).join("\n")).not.toMatch(
					/encryption|keyring|config[_-]revisions/i,
				);
			}),
	);
	withLayer(() =>
		restartedConfigRevisionsLayer.pipe(Layer.provideMerge(revisionDatabaseLayer)),
	).effect(
		"initializes lazily and decrypts retained configs across independent services and admin token changes",
		() =>
			Effect.gen(function* () {
				const session = yield* DatabaseSession;
				const configs = yield* PluginConfigRevisions;
				expect(
					yield* session.run((db) => db.select().from(tables.pluginConfigEncryptionKey)),
				).toEqual([]);
				yield* configs.validateKeys;
				const [key] = yield* session.run((db) =>
					db.select().from(tables.pluginConfigEncryptionKey),
				);
				assert(key);
				expect(key.key.length).toBe(32);
				expect(key.createdAt).toBeInstanceOf(Date);
				const installed = yield* installRevisionPackage(revisionPackage(), UserId.make("owner"));
				const id = yield* configs.create({
					ownerUserId: "owner",
					scope: "installation",
					pluginRevisionId: installed.revisionId,
					properties: { token: "retained-private-token" },
					pluginInstallationId: installed.installation.id,
				});
				const restarted = yield* RestartedConfigRevisions;
				expect(
					yield* restarted.read({
						id,
						ownerUserId: "owner",
						pluginRevisionId: installed.revisionId,
					}),
				).toEqual({ token: "retained-private-token" });
				yield* restarted.validateKeys;
				expect(
					yield* session.run((db) => db.select().from(tables.pluginConfigEncryptionKey)),
				).toEqual([key]);
			}),
	);

	harness.effect(
		"does not replace missing keys and sanitizes malformed keys and mismatched retained references",
		() =>
			Effect.gen(function* () {
				const session = yield* DatabaseSession;
				const configs = yield* PluginConfigRevisions;
				const installed = yield* installRevisionPackage(revisionPackage(), UserId.make("owner"));
				yield* configs.create({
					ownerUserId: "owner",
					scope: "installation",
					pluginRevisionId: installed.revisionId,
					properties: { token: "never-expose-token" },
					pluginInstallationId: installed.installation.id,
				});
				const [key] = yield* session.run((db) =>
					db.select().from(tables.pluginConfigEncryptionKey),
				);
				assert(key);
				yield* dropEncryptionKeyReferences;
				yield* session.run((db) => db.delete(tables.pluginConfigEncryptionKey));
				const missing = yield* Effect.flip(configs.validateKeys);
				expect(missing.message).toContain("key is missing");
				expect(
					yield* session.run((db) => db.select().from(tables.pluginConfigEncryptionKey)),
				).toEqual([]);
				yield* session.run((db) =>
					db
						.insert(tables.pluginConfigEncryptionKey)
						.values({ ...key, id: "private-mismatched-id" }),
				);
				expect((yield* Effect.flip(configs.validateKeys)).message).toBe(
					"Retained plugin configuration references an unavailable encryption key",
				);
				yield* session.run((db) =>
					db.update(tables.pluginConfigEncryptionKey).set({ id: "private-malformed-id!" }),
				);
				expect((yield* Effect.flip(configs.validateKeys)).message).toBe(
					"Invalid persisted plugin configuration encryption key",
				);
				yield* session.run((db) =>
					db.execute(
						sql`alter table ${tables.pluginConfigEncryptionKey} drop constraint plugin_config_encryption_key_length_check`,
					),
				);
				yield* session.run((db) =>
					db
						.update(tables.pluginConfigEncryptionKey)
						.set({ id: key.id, key: Buffer.from("private-short-key") }),
				);
				expect((yield* Effect.flip(configs.validateKeys)).message).toBe(
					"Invalid persisted plugin configuration encryption key",
				);
			}),
	);

	withLayer(sharedDatabaseEncryptionKeyLayer).effect(
		"uses one first-start winner across real concurrent PostgreSQL connections",
		() => {
			const name = `key_concurrency_${crypto.randomUUID().replaceAll("-", "")}`;
			return Effect.gen(function* () {
				const session = yield* DatabaseSession;
				const statements = yield* baselineMigrationStatements();
				yield* Effect.acquireUseRelease(
					session.transaction(
						session.run((tx) =>
							Effect.gen(function* () {
								yield* tx.execute(sql`create schema ${sql.identifier(name)}`);
								yield* tx.execute(sql`set local search_path to ${sql.identifier(name)}, public`);
								yield* applyBaselineMigration(statements, (statement) =>
									tx.execute(sql.raw(statement)),
								);
							}),
						),
					),
					() =>
						Effect.gen(function* () {
							const ready = yield* Deferred.make<void>();
							let arrivals = 0;
							const results = yield* Effect.all(
								Array.from({ length: 4 }, () =>
									session.transaction(
										session.run((tx) =>
											Effect.gen(function* () {
												yield* tx.execute(
													sql`set local search_path to ${sql.identifier(name)}, public`,
												);
												const [connection] = yield* tx
													.select({ pid: sql<number>`pid` })
													.from(sql`(select pg_backend_pid() as pid) as connection`);
												assert(connection);
												expect(yield* tx.select().from(tables.pluginConfigEncryptionKey)).toEqual(
													[],
												);
												arrivals += 1;
												if (arrivals === 4) {
													yield* Deferred.succeed(ready, undefined);
												}
												yield* Deferred.await(ready);
												const encryption = yield* PluginConfigEncryptionKey;
												const loaded = yield* encryption.load;
												return {
													pid: connection.pid,
													envelope: yield* loaded.encrypt({ token: "shared" }, { owner: "test" }),
												};
											}),
										),
									),
								),
								{ concurrency: "unbounded" },
							);
							expect(new Set(results.map((result) => result.pid)).size).toBe(4);
							expect(new Set(results.map((result) => result.envelope.encryptionKeyId)).size).toBe(
								1,
							);
							yield* session.transaction(
								session.run((tx) =>
									Effect.gen(function* () {
										yield* tx.execute(
											sql`set local search_path to ${sql.identifier(name)}, public`,
										);
										const encryption = yield* PluginConfigEncryptionKey;
										const loaded = yield* encryption.load;
										for (const result of results) {
											expect(yield* loaded.decrypt(result.envelope, { owner: "test" })).toEqual({
												token: "shared",
											});
										}
										expect(yield* tx.select().from(tables.pluginConfigEncryptionKey)).toHaveLength(
											1,
										);
									}),
								),
							);
						}),
					() =>
						session
							.run((db) => db.execute(sql`drop schema ${sql.identifier(name)} cascade`))
							.pipe(Effect.orDie),
				);
			});
		},
	);
});
