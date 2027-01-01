import { describe, expect } from "bun:test";

import type { ManagedAssetLocator } from "@ryot-io/contract/modules/assets/schemas";
import { it } from "@ryot-io/testing/effect-test";
import { fireEvent, waitFor } from "@testing-library/dom";
import { Deferred, Effect } from "effect";
import { act, type ReactNode } from "react";

import type { RyotClientAdapter } from "../client/adapter";
import { RyotClientError } from "../client/errors";
import { RyotProvider } from "../queries/provider";
import { setupReactTests } from "../react.test-support";
import { AssetArtWell } from "./art";
import { ManagedAssetProvider, useManagedAssetUrl } from "./provider";

const { makeRoot, makeClock } = setupReactTests();

const makeLocators = (count: number): readonly ManagedAssetLocator[] =>
	Array.from({ length: count }, (_, index) => ({ type: "s3", key: `asset-${index}` }));

const render = (adapter: Partial<RyotClientAdapter>, children: ReactNode) => {
	const clock = makeClock(adapter);
	const { root, container } = makeRoot();
	act(() => root.render(<RyotProvider runtime={clock.runtime}>{children}</RyotProvider>));
	return {
		clock,
		container,
		rerender: (next: ReactNode) =>
			act(() => root.render(<RyotProvider runtime={clock.runtime}>{next}</RyotProvider>)),
	};
};

const successfulAdapter = (
	calls: (readonly ManagedAssetLocator[])[],
	expiresAt = "2026-09-04T13:00:00.000Z",
): Partial<RyotClientAdapter> => ({
	resolveAssets: (assets) => {
		calls.push(assets);
		return Effect.succeed(
			assets.map((asset) => ({
				asset,
				expiresAt,
				url: `https://cdn.test/${asset.type}-${asset.key}`,
			})),
		);
	},
});

describe("ManagedAssetProvider", () => {
	it.live("issues one resolve query per batch and none for an empty provider", () =>
		Effect.gen(function* () {
			const calls: (readonly ManagedAssetLocator[])[] = [];
			render(
				successfulAdapter(calls),
				<>
					<ManagedAssetProvider assets={makeLocators(65)}>content</ManagedAssetProvider>
					<ManagedAssetProvider assets={[]}>empty</ManagedAssetProvider>
				</>,
			);

			yield* Effect.promise(() =>
				waitFor(() => expect(calls.map((batch) => batch.length)).toEqual([64, 1])),
			);
		}),
	);

	it.live("does not query again when locators are reordered or repeated", () =>
		Effect.gen(function* () {
			const calls: (readonly ManagedAssetLocator[])[] = [];
			const locators = makeLocators(3);
			const mounted = render(
				successfulAdapter(calls),
				<ManagedAssetProvider assets={locators}>content</ManagedAssetProvider>,
			);
			yield* Effect.promise(() => waitFor(() => expect(calls).toHaveLength(1)));

			mounted.rerender(
				<ManagedAssetProvider assets={[...locators.toReversed(), ...locators.slice(0, 1)]}>
					content
				</ManagedAssetProvider>,
			);
			yield* Effect.promise(() => mounted.clock.advance(0));

			expect(calls).toHaveLength(1);
		}),
	);

	it.live("refreshes one minute before the earliest expiry", () =>
		Effect.gen(function* () {
			const calls: (readonly ManagedAssetLocator[])[] = [];
			const clock = makeClock(successfulAdapter(calls, "2026-09-04T12:05:00.000Z"));
			yield* Effect.promise(() => clock.setTime(Date.parse("2026-09-04T12:00:00.000Z")));
			const { root } = makeRoot();
			act(() =>
				root.render(
					<RyotProvider runtime={clock.runtime}>
						<ManagedAssetProvider assets={makeLocators(1)}>content</ManagedAssetProvider>
					</RyotProvider>,
				),
			);
			yield* Effect.promise(() => waitFor(() => expect(calls).toHaveLength(1)));

			yield* Effect.promise(() => clock.advance(4 * 60_000 - 1));
			expect(calls).toHaveLength(1);
			yield* Effect.promise(() => clock.advance(1));
			yield* Effect.promise(() => waitFor(() => expect(calls).toHaveLength(2)));
		}),
	);

	it.live("retries network failures until access is denied", () =>
		Effect.gen(function* () {
			const asset = { type: "s3", key: "cover" } as const;
			let calls = 0;
			const clock = makeClock({
				resolveAssets: (assets) => {
					calls++;
					if (calls > 2) {
						return Effect.fail(new RyotClientError({ reason: "asset-failed" }));
					}
					if (calls === 2) {
						return Effect.fail(new RyotClientError({ reason: "transport" }));
					}
					return Effect.succeed(
						assets.map((requested) => ({
							asset: requested,
							url: "https://cdn.test/stable-cover",
							expiresAt: "2026-09-04T12:05:00.000Z",
						})),
					);
				},
			});
			yield* Effect.promise(() => clock.setTime(Date.parse("2026-09-04T12:00:00.000Z")));
			const Probe = () => <p>{useManagedAssetUrl(asset) ?? "placeholder"}</p>;
			const { root, container } = makeRoot();
			act(() =>
				root.render(
					<RyotProvider runtime={clock.runtime}>
						<ManagedAssetProvider assets={[asset]}>
							<Probe />
						</ManagedAssetProvider>
					</RyotProvider>,
				),
			);
			yield* Effect.promise(() =>
				waitFor(() => expect(container.textContent).toBe("https://cdn.test/stable-cover")),
			);

			yield* Effect.promise(() => clock.advance(4 * 60_000));
			yield* Effect.promise(() => waitFor(() => expect(calls).toBe(2)));
			expect(container.textContent).toBe("https://cdn.test/stable-cover");
			yield* Effect.promise(() => clock.advance(60_000));
			yield* Effect.promise(() => waitFor(() => expect(container.textContent).toBe("placeholder")));
			yield* Effect.promise(() => clock.advance(120_000));
			expect(calls).toBe(3);
		}),
	);

	it.live(
		"keeps a loaded picture through page refresh, pagination and renewal until access is lost",
		() =>
			Effect.gen(function* () {
				const asset: ManagedAssetLocator = { type: "s3", key: "cover" };
				const extra: ManagedAssetLocator = { type: "s3", key: "row" };
				const calls: (readonly ManagedAssetLocator[])[] = [];
				const clock = makeClock({
					resolveAssets: (assets) => {
						calls.push(assets);
						return Effect.succeed(
							calls.length > 3
								? []
								: assets.map((requested) => ({
										asset: requested,
										expiresAt: "2026-09-04T12:05:00.000Z",
										url: `https://cdn.test/${requested.key}/${calls.length}`,
									})),
						);
					},
				});
				yield* Effect.promise(() => clock.setTime(Date.parse("2026-09-04T12:00:00.000Z")));
				const { root, container } = makeRoot();
				const view = (assets: readonly ManagedAssetLocator[]) =>
					act(() =>
						root.render(
							<RyotProvider runtime={clock.runtime}>
								<ManagedAssetProvider assets={assets}>
									<AssetArtWell asset={asset} monogram="Cover" className="size-10" />
								</ManagedAssetProvider>
							</RyotProvider>,
						),
					);
				view([asset]);
				yield* Effect.promise(() =>
					waitFor(() =>
						expect(container.querySelector("img")?.src).toBe("https://cdn.test/cover/1"),
					),
				);
				const img = container.querySelector("img");
				if (!img) {
					throw new Error("Missing image");
				}
				act(() => {
					fireEvent.load(img);
				});
				yield* clock.client.mutationCompleted.refresh;
				view([asset, extra]);
				yield* Effect.promise(() => waitFor(() => expect(calls).toEqual([[asset], [extra]])));
				yield* Effect.promise(() => clock.advance(4 * 60000));
				expect(container.querySelector("img")).toBe(img);
				expect(img.src).toBe("https://cdn.test/cover/1");
				act(() => {
					fireEvent.error(img);
				});
				yield* Effect.promise(() =>
					waitFor(() =>
						expect(container.querySelector("img")?.src).toBe("https://cdn.test/cover/3"),
					),
				);
				expect(calls).toHaveLength(4);
				yield* Effect.promise(() => clock.advance(60000));
				yield* Effect.promise(() =>
					waitFor(() => expect(container.querySelector("img")).toBeNull()),
				);
			}),
	);
	it.live("cancels a discarded batch and stops renewal after a rejected request", () =>
		Effect.gen(function* () {
			const assets = makeLocators(1);
			let cancelled = false;
			let calls = 0;
			const { clock, rerender } = render(
				{
					resolveAssets: () => {
						calls++;
						return calls === 1
							? Effect.never.pipe(
									Effect.onInterrupt(() =>
										Effect.sync(() => {
											cancelled = true;
										}),
									),
								)
							: Effect.fail(new RyotClientError({ reason: "asset-failed" }));
					},
				},
				<ManagedAssetProvider assets={assets}>first</ManagedAssetProvider>,
			);
			yield* Effect.promise(() => waitFor(() => expect(calls).toBe(1)));
			rerender(<ManagedAssetProvider assets={[]}>empty</ManagedAssetProvider>);
			yield* Effect.promise(() => clock.advance(1));
			yield* Effect.promise(() => waitFor(() => expect(cancelled).toBe(true)));
			rerender(<ManagedAssetProvider assets={assets}>again</ManagedAssetProvider>);
			yield* Effect.promise(() => waitFor(() => expect(calls).toBe(2)));
			yield* Effect.promise(() => clock.advance(120000));
			expect(calls).toBe(2);
		}),
	);
	for (const repeated of [false, true]) {
		it.live(`retries a failed picture once with a ${repeated ? "repeated" : "new"} link`, () =>
			Effect.gen(function* () {
				const asset: ManagedAssetLocator = { type: "s3", key: "one" };
				let calls = 0;
				const renew = yield* Deferred.make<void>();
				const { container } = render(
					{
						resolveAssets: () => {
							calls++;
							const url = `https://cdn.test/${repeated ? 1 : calls}`;
							const result = [{ url, asset, expiresAt: "2026-09-04T12:05:00.000Z" }];
							return calls === 1
								? Effect.succeed(result)
								: Effect.as(Deferred.await(renew), result);
						},
					},
					<ManagedAssetProvider assets={[asset]}>
						<AssetArtWell asset={asset} monogram="One" className="size-10" />
					</ManagedAssetProvider>,
				);
				const picture = (id: number) =>
					Effect.promise(() =>
						waitFor(() => {
							const img = container.querySelector("img");
							if (!img) {
								throw new Error("Missing picture");
							}
							expect(img.src).toBe(`https://cdn.test/${id}`);
							return img;
						}),
					);
				const first = yield* picture(1);
				act(() => {
					fireEvent.error(first);
				});
				yield* Effect.promise(() => waitFor(() => expect(calls).toBe(2)));
				expect(container.querySelector("img")).toBeNull();
				yield* Deferred.succeed(renew, undefined);
				const second = yield* picture(repeated ? 1 : 2);
				act(() => {
					fireEvent.error(second);
				});
				expect(container.querySelector("img")).toBeNull();
				expect(calls).toBe(2);
			}),
		);
	}
});
