import { sql } from "drizzle-orm";
import { Effect, Semaphore } from "effect";

import { DatabaseSession } from "./session";

const tables = ["entity", "relationship"];

const minimumGrowth = { rows: 1000, bytes: 1024 * 1024 };

/**
 * Refreshes the planner statistics of a table once a tenth of it changed since they were taken, as
 * autovacuum does up to a minute after a bulk write. Until then PostgreSQL can expect one row where
 * there are thousands, and a query over a title's episodes then compares every episode with every link.
 *
 * Statistics taken during a bulk write record its pages but not its uncommitted rows, so the size alone
 * can miss them. The count of changed rows can lag a short write by seconds, so it can't replace the size.
 */
export const makeStatisticsRefresh = Effect.map(
	Effect.all([DatabaseSession, Semaphore.make(1)]),
	([session, permit]) =>
		permit
			.withPermit(
				session.run((db) =>
					Effect.gen(function* () {
						const { rows: outdated } = yield* db.execute<{ name: string }>(
							sql`select relname as name from pg_class
								where oid = any(${sql.param(tables)}::text[]::regclass[])
									and (
										pg_relation_size(oid) > greatest(${minimumGrowth.bytes}, 1.1 * relpages * current_setting('block_size')::integer)
										or pg_stat_get_mod_since_analyze(oid) > greatest(${minimumGrowth.rows}, 0.1 * reltuples)
									)`,
						);
						yield* Effect.forEach(outdated, ({ name }) =>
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
