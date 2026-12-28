import { describe, expect, test } from "bun:test";

import { SANDBOX_RESULT_MAX_BYTES } from "@ryot-io/contract/modules/scripts/wire";
import {
	decodeOffsetContinuation,
	defineProvider,
	offsetCoverage,
	type ProviderDetailsChildEntity,
	type ProviderDetailsInput,
	providerDetailsResultSchema,
	providerRelatedInputSchema,
	providerRelatedResultSchema,
} from "@ryot-io/plugin-backend-sdk/provider";
import { defineSandboxTestHost } from "@ryot-io/plugin-backend-sdk/testing";
import { Effect, Option, Schema } from "@ryot-io/plugin-kit/effect";
import { it } from "@ryot-io/testing/effect-test";
import { jsonByteLength } from "@ryot-io/ts-utils/json";

describe("provider related pages", () => {
	const group = {
		entities: [],
		direction: "outgoing" as const,
		coverage: { status: "complete" },
		synchronization: "authoritative" as const,
		relationshipSchemaSlug: "company-to-record",
	};
	const details = (continuation: unknown) => ({
		properties: {},
		name: "Company",
		relatedEntityGroups: [{ ...group, coverage: { continuation, status: "more" as const } }],
	});

	it.effect("accepts a group continuation up to 4 KiB encoded and rejects larger ones", () =>
		Effect.gen(function* () {
			const fits = { cursor: "a".repeat(4 * 1024 - '{"cursor":""}'.length) };
			expect(
				yield* Schema.decodeUnknownEffect(providerDetailsResultSchema)(details(fits)),
			).toMatchObject({
				relatedEntityGroups: [{ coverage: { status: "more", continuation: fits } }],
			});
			expect(
				(yield* Effect.flip(
					Schema.decodeUnknownEffect(providerDetailsResultSchema)(
						details({ cursor: "a".repeat(4 * 1024) }),
					),
				)).message,
			).toContain("at most 4096 bytes");
			expect(
				(yield* Effect.flip(
					Schema.decodeEffect(providerRelatedResultSchema)({
						entities: [],
						coverage: { status: "more", continuation: { cursor: "a".repeat(4 * 1024) } },
					}),
				)).message,
			).toContain("at most 4096 bytes");
			expect(
				(yield* Effect.flip(
					Schema.decodeEffect(providerRelatedInputSchema)({
						properties: {},
						direction: "outgoing",
						externalId: "company-1",
						entitySchemaSlug: "company",
						relationshipSchemaSlug: "company-to-record",
						continuation: { cursor: "a".repeat(4 * 1024) },
					}),
				)).message,
			).toContain("at most 4096 bytes");
		}),
	);
});

describe("provider paging", () => {
	test("round-trips offset coverage and rejects offsets past the total", () => {
		const coverage = offsetCoverage({ total: 40, nextOffset: 20 });
		expect(offsetCoverage({ total: 40, nextOffset: null })).toEqual({ status: "complete" });
		expect(coverage.status === "more" && decodeOffsetContinuation(coverage.continuation)).toEqual(
			Option.some({ total: 40, offset: 20 }),
		);
		expect(decodeOffsetContinuation({ offset: 5, total: null })).toEqual(
			Option.some({ offset: 5, total: null }),
		);
		expect(Option.isNone(decodeOffsetContinuation({ total: 4, offset: 5 }))).toBe(true);
	});
});

const detailsOf = (childEntities: () => ProviderDetailsChildEntity[]) => {
	const { manifest, operations } = defineProvider({
		slug: "show.test",
		entitySchema: "show",
		name: { key: "name" },
		information: { source: "test" },
		operations: {
			details: () =>
				Effect.succeed({ name: "Show", properties: {}, childEntities: childEntities() }),
		},
	});
	return (continuation?: ProviderDetailsInput["continuation"]) =>
		operations.details(
			{ externalId: "1", ...(continuation === undefined ? {} : { continuation }) },
			defineSandboxTestHost(manifest, {}),
			{ metadata: {}, sandboxScriptId: "script_test" },
		);
};

describe("provider details in parts", () => {
	const description = "é".repeat(100_000);
	const episode = (externalId: string) => ({
		externalId,
		name: externalId,
		properties: { description },
		entitySchemaSlug: "episode",
	});
	const season = (number: number, episodes: number): ProviderDetailsChildEntity => ({
		properties: {},
		name: `Season ${number}`,
		externalId: `s${number}`,
		entitySchemaSlug: "season",
		childEntities: Array.from({ length: episodes }, (_, index) => episode(`s${number}e${index}`)),
	});
	it.effect(
		"sends each child of a long list once, below its parent, in parts that fit a result",
		() =>
			Effect.gen(function* () {
				const children = [season(1, 3), season(2, 40), season(3, 0), season(4, 5)];
				const details = detailsOf(() => children);
				const sent: string[] = [];
				const parents = new Set<string>();
				let part = yield* details();
				for (;;) {
					expect(jsonByteLength(part)).toBeLessThan(SANDBOX_RESULT_MAX_BYTES);
					for (const { externalId, childEntities = [] } of part.childEntities ?? []) {
						parents.add(externalId);
						sent.push(...childEntities.map((child) => child.externalId));
					}
					if (part.childContinuation === undefined) {
						break;
					}
					part = yield* details(part.childContinuation);
				}
				expect([...parents]).toEqual(["s1", "s2", "s3", "s4"]);
				expect(sent).toEqual(
					children.flatMap(({ childEntities = [] }) =>
						childEntities.map(({ externalId }) => externalId),
					),
				);
			}),
	);

	it.effect("fails when the child the last part ended with is gone", () =>
		Effect.gen(function* () {
			let children = [season(1, 40)];
			const details = detailsOf(() => children);
			const { childContinuation } = yield* details();
			children = [season(1, 0)];
			const error = yield* Effect.flip(details(childContinuation));
			expect(error).toMatchObject({ _tag: "ProviderChildrenChangedError" });
		}),
	);
});
