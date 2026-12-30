import { sql } from "drizzle-orm";
import { Effect, Semaphore } from "effect";

import { DatabaseSession } from "./session";

const tables = ["entity", "relationship"];

const smallTableBytes = 1024 * 1024;

/**
 * Refreshes the planner statistics of a table that has at least doubled since they were taken.
 * Autovacuum does so up to a minute after a bulk write; until then PostgreSQL can expect one row where
 * there are thousands, and a query over a title's episodes then compares every episode with every link.
 */
export const makeStatisticsRefresh = Effect.map(
	Effect.all([DatabaseSession, Semaphore.make(1)]),
	([session, permit]) =>
		permit
			.withPermit(
				session.run((db) =>
					Effect.gen(function* () {
						const { rows: outgrown } = yield* db.execute<{ name: string }>(
							sql`select relname as name from pg_class
								where oid = any(${sql.param(tables)}::text[]::regclass[])
									and pg_relation_size(oid) > greatest(${smallTableBytes}, 2 * relpages::bigint * current_setting('block_size')::bigint)`,
						);
						yield* Effect.forEach(outgrown, ({ name }) =>
							db.execute(sql`analyze ${sql.identifier(name)}`),
						);
					}),
				),
			)
			.pipe(
				Effect.catch((error) =>
					Effect.logWarning("Planner statistics could not be refreshed", error),
				),
			),
);
