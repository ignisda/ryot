import { expect } from "bun:test";

import {
	defineFold,
	FoldInput,
	type FoldRun,
	readFoldRows,
} from "@ryot-io/plugin-backend-sdk/folds";
import { defineSandboxTestHost } from "@ryot-io/plugin-backend-sdk/testing";
import { Effect, Schema } from "@ryot-io/plugin-kit/effect";
import { it } from "@ryot-io/testing/effect-test";

const Value = Schema.Struct({ folds: Schema.Int });

const loads: Array<FoldRun<typeof Value.Type>> = [];

const definition = defineFold({
	slug: "fold",
	name: "Fold",
	value: Value,
	events: [{ owner: { kind: "self" }, eventSchemaSlug: "progress" }],
	subjects: [{ entityProperties: [], owner: { kind: "self" }, entitySchemaSlug: "bed" }],
	load: (run) =>
		Effect.sync(() => {
			loads.push(run);
			return run.subjectEntityIds.length * 1000;
		}),
	update: ({ value, changes }, _host, loaded) =>
		Effect.succeed({
			events: [],
			changes: [],
			relationships: [],
			value: { folds: loaded + value.folds + 100 + changes.length },
		}),
	replay: ({ value, absorbed }, _host, loaded) =>
		Effect.succeed({
			events: [],
			changes: [],
			relationships: [],
			value: {
				folds:
					loaded +
					(value?.folds ?? 0) +
					absorbed.reduce((sum, absorbedValue) => sum + absorbedValue.value.folds, 0),
			},
		}),
});

const run = (subjects: ReadonlyArray<(typeof FoldInput.Encoded)["subjects"][number]>) =>
	Schema.decodeEffect(FoldInput)({ subjects }).pipe(
		Effect.flatMap((input) =>
			definition.run(input, defineSandboxTestHost(definition.manifest, {})),
		),
	);

it.effect(
	"loads once for the run, then replays a subject without a value or changes and updates one with both, answering in order",
	() =>
		Effect.gen(function* () {
			loads.length = 0;
			const output = yield* run([
				{ value: null, changes: [], absorbed: [], subjectEntityId: "first" },
				{
					changes: null,
					value: { folds: 1 },
					subjectEntityId: "second",
					absorbed: [{ ids: {}, value: { folds: 2 } }],
				},
				{ changes: [], absorbed: [], value: { folds: 1 }, subjectEntityId: "third" },
			]);
			expect(
				output.subjects.map(({ value, subjectEntityId }) => ({ value, subjectEntityId })),
			).toEqual<unknown>([
				{ value: { folds: 3000 }, subjectEntityId: "first" },
				{ value: { folds: 3003 }, subjectEntityId: "second" },
				{ value: { folds: 3101 }, subjectEntityId: "third" },
			]);
			expect(loads).toEqual<unknown>([
				{
					subjectEntityIds: ["first", "second", "third"],
					replaying: [
						{ value: null, changes: [], absorbed: [], subjectEntityId: "first" },
						{
							changes: null,
							value: { folds: 1 },
							subjectEntityId: "second",
							absorbed: [{ ids: {}, value: { folds: 2 } }],
						},
					],
				},
			]);
		}),
);

it.effect("fails a run whose stored or absorbed value does not decode", () =>
	Effect.gen(function* () {
		const stored = yield* Effect.exit(
			run([{ changes: [], absorbed: [], value: { folds: "one" }, subjectEntityId: "first" }]),
		);
		const absorbed = yield* Effect.exit(
			run([
				{
					value: null,
					changes: null,
					subjectEntityId: "first",
					absorbed: [{ ids: {}, value: { other: true } }],
				},
			]),
		);
		expect(stored._tag).toBe("Failure");
		expect(absorbed._tag).toBe("Failure");
	}),
);

const page = <Row>(items: ReadonlyArray<Row>, nextCursor: null | string) => ({
	items,
	pageInfo: { nextCursor, hasMore: nextCursor !== null },
});

it.effect("lists rows by ID and loads each of them once, a page at a time", () =>
	Effect.gen(function* () {
		const ids = ["a", "b", "c", "d", "e", "f", "g"].map((id) => ({ id }));
		const loaded: Array<undefined | ReadonlyArray<string>> = [];
		const rows = yield* readFoldRows({
			pageSize: 3,
			subjectEntityIds: ["subject"],
			loadIds: (_subjects, after) =>
				Effect.succeed(
					after === undefined ? page(ids.slice(0, 4), "more") : page(ids.slice(4), null),
				),
			loadPage: (_subjects, wanted = []) =>
				Effect.sync(() => {
					loaded.push(wanted);
					return page(
						wanted.map((id) => ({ id, foldSessionSubject: null, foldEntitySubject: "subject" })),
						null,
					);
				}),
		});
		expect(rows.get("subject")?.map(({ id }) => id)).toEqual(ids.map(({ id }) => id));
		expect(loaded).toEqual([["a", "b", "c"], ["d", "e", "f"], ["g"]]);
	}),
);
