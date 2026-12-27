import { expect } from "bun:test";

import { UTC } from "@ryot-io/contract/schema/time-zone";
import { isolatedDatabaseLayer } from "@ryot-io/kernel-backend/testing/isolated-database";
import { withLayer } from "@ryot-io/testing/effect-test";
import { Effect } from "effect";

import { withReservedConnection } from "./shared";
import { buildLegacyUserAuthMigrationSql } from "./user-auth-mapping";

withLayer(() => isolatedDatabaseLayer("legacy_user_auth")).effect(
	"reports only disabled accounts missing both sign-in methods and skips their dependent rows once",
	() =>
		withReservedConnection((db) =>
			Effect.gen(function* () {
				yield* db.executeRaw(
					`DO $$ BEGIN
					CREATE TABLE "old_user" (
						id text PRIMARY KEY, name text NOT NULL, is_disabled boolean NOT NULL,
						password text, oidc_issuer_id text, preferences jsonb DEFAULT '{}',
						created_on timestamptz DEFAULT now(), last_login_on timestamptz
					);
					CREATE TABLE "collection" (user_id text REFERENCES "old_user"(id) ON DELETE CASCADE);
					INSERT INTO "old_user" (id,name,is_disabled,password,oidc_issuer_id) VALUES
						('active-id','reader',false,NULL,NULL),
						('pending','reader',true,NULL,' '),
						('password','password',true,'hash',NULL),
						('oidc','user@example.test',true,NULL,'subject');
					INSERT INTO "collection" SELECT id FROM "old_user";
					END $$`,
					[],
				);
				const migrate = withReservedConnection((migration) =>
					migration.executeRaw(buildLegacyUserAuthMigrationSql(UTC), []),
				);
				const failure = yield* Effect.flip(migrate);
				expect(failure.code).toBe("P0001");
				expect(failure.message).toContain("active-id");
				yield* db.executeRaw(`UPDATE "old_user" SET password='hash' WHERE id='active-id'`, []);
				yield* migrate;
				yield* migrate;
				expect(
					yield* db.execute(
						`SELECT u.id,u.disabled_at IS NOT NULL AS disabled,a.provider_id
					FROM "user" u LEFT JOIN "account" a ON a.user_id=u.id ORDER BY u.id`,
						[],
						undefined,
					),
				).toEqual([
					{ id: "active-id", disabled: false, provider_id: null },
					{ id: "oidc", disabled: true, provider_id: "oidc" },
					{ id: "password", disabled: true, provider_id: null },
				]);
				expect(
					yield* db.execute(`SELECT user_id FROM "collection" ORDER BY user_id`, [], undefined),
				).toEqual([{ user_id: "active-id" }, { user_id: "oidc" }, { user_id: "password" }]);
				expect(
					yield* db.execute(
						`SELECT r.count,d.detail->>'key' AS id FROM migration_report r
					JOIN migration_report_detail d ON d.report_seq=r.seq WHERE r.code='disabled-user-without-login'`,
						[],
						undefined,
					),
				).toEqual([{ count: 1, id: "pending" }]);
			}),
		),
);
