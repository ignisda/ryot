import { PgClient } from "@effect/sql-pg";
import { assert } from "@ryot-io/testing/assert";
import { derivedFake } from "@ryot-io/testing/fakes";
import { isObjectRecord, isUnknownArray } from "@ryot-io/ts-utils/predicates";
import { Context, Effect, Layer } from "effect";

import { DatabaseSession } from "#platform/db/session";

type Matches = (statement: string) => boolean;

/** Rows a plan read from `relation`, kept or not, summed over the loops of every node that scanned it. */
const scannedRows = (node: unknown, relation: string): number => {
	if (!isObjectRecord(node)) {
		return 0;
	}
	const read =
		Number(node["Actual Rows"]) +
		Number(node["Rows Removed by Filter"] ?? 0) +
		Number(node["Rows Removed by Index Recheck"] ?? 0);
	const own = node["Relation Name"] === relation ? read * Number(node["Actual Loops"]) : 0;
	const children = isUnknownArray(node["Plans"]) ? node["Plans"] : [];
	return own + children.reduce<number>((sum, child) => sum + scannedRows(child, relation), 0);
};

export class ExecutedStatements extends Context.Service<
	ExecutedStatements,
	{
		readonly count: (matching: Matches) => Effect.Effect<number>;
		readonly plan: (matching: Matches) => Effect.Effect<string, unknown>;
		readonly scannedRows: (matching: Matches, relation: string) => Effect.Effect<number, unknown>;
	}
>()("@ryot-io/kernel-backend/testing/query-plan.test-support/ExecutedStatements") {}

export const explainingDatabaseLayer = Layer.unwrap(
	Effect.gen(function* () {
		const client = yield* PgClient.PgClient;
		const statements: Array<{ statement: string; params: undefined | ReadonlyArray<unknown> }> = [];
		const unsafe = (statement: string, params?: ReadonlyArray<unknown>) => {
			statements.push({ params, statement });
			return client.unsafe(statement, params);
		};
		const session = yield* DatabaseSession.make.pipe(
			Effect.provideService(PgClient.PgClient, derivedFake(client, { unsafe })),
		);
		const explain = (matching: Matches, options: string) => {
			const executed = statements.findLast(({ statement }) => matching(statement));
			assert(executed);
			return client.unsafe<{ readonly "QUERY PLAN": unknown }>(
				`explain ${options} ${executed.statement}`,
				executed.params,
			);
		};
		return Layer.merge(
			Layer.succeed(DatabaseSession, session),
			Layer.succeed(ExecutedStatements, {
				count: (matching) =>
					Effect.sync(() => statements.filter(({ statement }) => matching(statement)).length),
				plan: (matching) =>
					Effect.map(explain(matching, "(format text)"), (rows) =>
						rows.map((row) => row["QUERY PLAN"]).join("\n"),
					),
				scannedRows: (matching, relation) =>
					Effect.map(explain(matching, "(analyze, format json)"), ([row]) => {
						const plan = row?.["QUERY PLAN"];
						assert(isUnknownArray(plan) && isObjectRecord(plan[0]));
						return scannedRows(plan[0]["Plan"], relation);
					}),
			}),
		);
	}),
);
