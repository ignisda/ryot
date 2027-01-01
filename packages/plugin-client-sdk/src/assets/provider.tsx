import type { AssetLocator, ManagedAssetLocator } from "@ryot-io/contract/modules/assets/schemas";
import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useState,
} from "react";

import type { ManagedAssetResolution } from "../client/adapter";
import { RyotClientError } from "../client/errors";
import { createRyotQuery } from "../queries/definitions";
import { useRyotQuery } from "../queries/hooks";
import { RyotContext, useRyotSchedule } from "../queries/provider";
import {
	canonicalAssetBatchKey,
	type ManagedAssetBatch,
	managedAssetBatches,
	managedAssetKey,
} from "./keys";

const ASSET_REFRESH_LEAD_MS = 60_000;

const useStableManagedAssetLocators = (locators: readonly ManagedAssetLocator[]) => {
	const key = canonicalAssetBatchKey(locators);
	const [stable, setStable] = useState({ key, locators });
	if (stable.key !== key) {
		setStable({ key, locators });
		return locators;
	}
	return stable.locators;
};

const managedAssetBatchQuery = createRyotQuery<
	readonly ManagedAssetLocator[],
	readonly ManagedAssetResolution[]
>(({ input, client }) => client.assets.resolve(input), { cancelOnUnmount: true });

export type ResolvedAsset = { readonly url: string; readonly refresh: () => void };

const ManagedAssetContext = createContext<{
	readonly keys: ReadonlySet<string>;
	readonly resolved: ReadonlyMap<string, ResolvedAsset>;
}>({ keys: new Set(), resolved: new Map() });

export function useAssetUrl(asset: undefined | AssetLocator) {
	return useResolvedAsset(asset)?.url;
}

export function useManagedAssetUrl(asset: undefined | ManagedAssetLocator) {
	return useResolvedAsset(asset)?.url;
}

export function useResolvedAsset(asset: undefined | AssetLocator) {
	const { resolved } = useContext(ManagedAssetContext);
	if (asset === undefined) {
		return undefined;
	}
	return asset.type === "remote"
		? { url: asset.url, refresh: undefined }
		: resolved.get(managedAssetKey(asset));
}

export function ManagedAssetProvider(props: {
	readonly children: ReactNode;
	readonly assets: readonly ManagedAssetLocator[];
}) {
	const client = useContext(RyotContext)?.client;
	const parent = useContext(ManagedAssetContext);
	const stableAssets = useStableManagedAssetLocators(props.assets);
	const owned = useMemo(
		() => stableAssets.filter((asset) => !parent.keys.has(managedAssetKey(asset))),
		[parent.keys, stableAssets],
	);
	const [state, setState] = useState(() => ({
		owned,
		client,
		batches: managedAssetBatches(owned),
		resolved: new Map<string, ResolvedAsset>(),
	}));
	if (state.owned !== owned || state.client !== client) {
		const keys = new Set(owned.map(managedAssetKey));
		const kept =
			state.client === client
				? state.batches.filter((batch) =>
						batch.locators.every((asset) => keys.has(managedAssetKey(asset))),
					)
				: [];
		const resolved = new Map<string, ResolvedAsset>();
		if (state.client === client) {
			for (const [key, value] of state.resolved) {
				if (keys.has(key)) {
					resolved.set(key, value);
				}
			}
		}
		for (const batch of kept) {
			for (const asset of batch.locators) {
				keys.delete(managedAssetKey(asset));
			}
		}
		setState({
			owned,
			client,
			resolved,
			batches: [
				...kept,
				...managedAssetBatches(owned.filter((asset) => keys.has(managedAssetKey(asset)))),
			],
		});
	}
	const onResolved = useCallback(
		(batch: ManagedAssetBatch, values: readonly ManagedAssetResolution[], refresh: () => void) => {
			setState((previous) => {
				if (!previous.batches.includes(batch)) {
					return previous;
				}
				const resolved = new Map(previous.resolved);
				for (const asset of batch.locators) {
					resolved.delete(managedAssetKey(asset));
				}
				for (const { url, asset } of values) {
					resolved.set(managedAssetKey(asset), { url, refresh });
				}
				return { ...previous, resolved };
			});
		},
		[],
	);
	const keys = useMemo(
		() => new Set([...parent.keys, ...owned.map(managedAssetKey)]),
		[parent.keys, owned],
	);
	const value = useMemo(
		() => ({ keys, resolved: new Map([...parent.resolved, ...state.resolved]) }),
		[keys, parent.resolved, state.resolved],
	);
	return (
		<ManagedAssetContext.Provider value={value}>
			{state.batches.map((batch) => (
				<ManagedAssetBatchResolver batch={batch} key={batch.key} onResolved={onResolved} />
			))}
			{props.children}
		</ManagedAssetContext.Provider>
	);
}

function ManagedAssetBatchResolver({
	batch,
	onResolved,
}: {
	readonly batch: ManagedAssetBatch;
	readonly onResolved: (
		batch: ManagedAssetBatch,
		values: readonly ManagedAssetResolution[],
		refresh: () => void,
	) => void;
}) {
	const schedule = useRyotSchedule();
	const { data, error, refetch, isFetching } = useRyotQuery(
		managedAssetBatchQuery,
		batch.locators,
		{ refreshOnMutation: false },
	);

	const retry = error instanceof RyotClientError && error.reason === "transport";
	const rejected = error !== null && !retry;
	useEffect(() => {
		if (rejected) {
			onResolved(batch, [], refetch);
		} else if (data !== undefined) {
			onResolved(batch, data, refetch);
		}
	}, [data, rejected, batch, refetch, onResolved]);
	useEffect(() => {
		if (isFetching || rejected || (!retry && !data?.length)) {
			return undefined;
		}
		const earliestExpiry = Math.min(...(data ?? []).map((value) => Date.parse(value.expiresAt)));
		const delay = retry
			? ASSET_REFRESH_LEAD_MS
			: Math.max(ASSET_REFRESH_LEAD_MS, earliestExpiry - ASSET_REFRESH_LEAD_MS - schedule.now());
		return schedule.after(delay, refetch);
	}, [data, isFetching, rejected, retry, schedule, refetch]);
	return null;
}
