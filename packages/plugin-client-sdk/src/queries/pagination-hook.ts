import { RegistryContext } from "@effect/atom-react";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import {
	useCallback,
	useContext,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";

import { useEntityRefresh } from "../refresh/entity-hooks";
import { usePageRefresh } from "../refresh/page-registry";
import { isQueryDefinition, type RyotQuery } from "./definitions";
import { createPagination, type PaginationOptions, type PaginationSnapshot } from "./pagination";
import { RyotContext } from "./provider";
import { type ReportedPageInput, type ReportingPageParam, reportingPageParam } from "./reported";

const createResource = <Page, Param, Input>(
	options: PaginationOptions<Page, Param> & {
		readonly identity: unknown;
		readonly input?: Input | undefined;
	},
	previous?: PaginationSnapshot<Page, Param> & { readonly input: Input | undefined },
) => ({
	previous,
	input: options.input,
	identity: options.identity,
	pagination: createPagination(options),
});

export const usePagination = <Page, Param, Input = undefined>(
	options: PaginationOptions<Page, Param> & {
		readonly identity: unknown;
		/** What the pages answer, returned as `shownInput` for the pages on show. */
		readonly input?: Input | undefined;
		readonly enabled?: boolean | undefined;
		readonly keepPrevious?: boolean | undefined;
	},
) => {
	const [stored, setStored] = useState(() => createResource(options));
	let resource = stored;
	if (stored.identity !== options.identity) {
		const last = stored.pagination.snapshot();
		const shown = last.pages.length > 0 ? { ...last, input: stored.input } : stored.previous;
		resource = createResource(options, options.enabled === false ? undefined : shown);
		setStored(resource);
	}
	const { pagination } = resource;
	useLayoutEffect(() => {
		pagination.configure(options);
	});
	const controller = useRef<
		undefined | { readonly lifetime: AbortController; readonly pagination: typeof pagination }
	>(undefined);
	const run = useCallback(
		(work: Effect.Effect<void>) => {
			const active = controller.current;
			if (
				options.enabled !== false &&
				active?.pagination === pagination &&
				!active.lifetime.signal.aborted
			) {
				Effect.runFork(work, { signal: active.lifetime.signal });
			}
		},
		[options.enabled, pagination],
	);
	useEffect(() => {
		const lifetime = new AbortController();
		controller.current = { lifetime, pagination };
		run(pagination.start());
		return () => {
			pagination.stop();
			lifetime.abort();
		};
	}, [pagination, run]);
	const current = useSyncExternalStore(
		pagination.subscribe,
		pagination.snapshot,
		pagination.snapshot,
	);
	const previous =
		options.keepPrevious === true && current.pages.length === 0 && current.cause === null
			? resource.previous
			: undefined;
	const snapshot =
		previous === undefined
			? current
			: { ...current, pages: previous.pages, pageParams: previous.pageParams };
	const retry = useCallback(() => run(pagination.retry()), [pagination, run]);
	const refetch = useCallback(() => run(pagination.refresh()), [pagination, run]);
	const fetchNextPage = useCallback(() => run(pagination.fetchNextPage()), [pagination, run]);
	const loadMore = useCallback(
		() => (snapshot.errorOperation === "append" ? retry() : fetchNextPage()),
		[fetchNextPage, retry, snapshot.errorOperation],
	);
	const error = snapshot.cause === null ? null : Cause.squash(snapshot.cause);
	const isPending = snapshot.pages.length === 0 && snapshot.cause === null;
	const isError = snapshot.cause !== null;
	let status: "error" | "pending" | "success" = "success";
	if (isError) {
		status = "error";
	} else if (isPending) {
		status = "pending";
	}
	return {
		...snapshot,
		retry,
		status,
		refetch,
		isError,
		loadMore,
		isPending,
		fetchNextPage,
		refresh: pagination.refresh,
		data: snapshot.pages.at(-1),
		isPrevious: previous !== undefined,
		hasNextPage: pagination.hasNextPage(),
		isFetching: snapshot.operation !== null,
		isRefreshing: snapshot.operation === "refresh",
		isSuccess: snapshot.pages.length > 0 && !isError,
		shownInput: previous === undefined ? options.input : previous.input,
		isFetchingNextPage: snapshot.operation === "append" || snapshot.appendQueued,
		error:
			error === null || error instanceof Error ? error : new Error("Pagination request failed"),
	};
};

export const useRyotInfiniteQuery = <QueryInput, Input, Page, Param, Failure extends Error>(
	query: RyotQuery<QueryInput, Page, Failure>,
	input: Input,
	options: {
		readonly initialPageParam: Param;
		readonly skipPageRefresh?: boolean;
		readonly enabled?: boolean | undefined;
		/** Answers with the last input's pages, marked `isPrevious`, until this input's arrive. */
		readonly keepPrevious?: boolean | undefined;
		readonly mode?: "append" | "replace" | undefined;
		readonly getPageInput: (input: Input, param: Param) => QueryInput;
		readonly getNextPageParam: PaginationOptions<Page, Param>["getNextPageParam"];
	},
) => {
	const context = useContext(RyotContext);
	const registry = useContext(RegistryContext);
	if (!context) {
		throw new Error("useRyotInfiniteQuery must be used within RyotProvider");
	}
	if (!isQueryDefinition(query)) {
		throw new Error("useRyotInfiniteQuery requires createRyotQuery");
	}
	const { client, schedule, hostServices } = context;
	const inputKey = JSON.stringify(input);
	const enabled = options.enabled !== false;
	const identity = useMemo(
		() => ({
			query,
			client,
			registry,
			inputKey,
			mode: options.mode,
			initialPageParam: options.initialPageParam,
		}),
		[query, registry, client, inputKey, options.mode, options.initialPageParam],
	);
	const lastFirstPage = query.lastData(
		client,
		options.getPageInput(input, options.initialPageParam),
	);
	useEffect(() => registry.mount(lastFirstPage), [registry, lastFirstPage]);
	const kept = registry.get(lastFirstPage);
	const result = usePagination<Page, Param, Input>({
		input,
		enabled,
		identity,
		mode: options.mode,
		keepPrevious: options.keepPrevious,
		initialPageParam: options.initialPageParam,
		getNextPageParam: options.getNextPageParam,
		initialPage: kept === undefined ? undefined : { page: kept.data },
		load: (param, refresh) =>
			Effect.suspend(() => {
				const atom = query.atom(
					registry,
					client,
					schedule,
					hostServices,
					options.getPageInput(input, param),
					true,
				);
				return Effect.acquireUseRelease(
					Effect.sync(() => {
						if (refresh) {
							registry.refresh(atom);
						}
						return registry.mount(atom);
					}),
					() => AtomRegistry.getResult(registry, atom, { suspendOnWaiting: true }),
					(release) => Effect.sync(release),
				).pipe(
					Effect.tap((data) =>
						Effect.sync(() => {
							if (param === options.initialPageParam) {
								registry.set(lastFirstPage, { data });
							}
						}),
					),
				);
			}),
	});
	usePageRefresh(() => (enabled && !options.skipPageRefresh ? result.refresh() : Effect.void));
	const interests =
		result.pages.length === 0
			? [
					query.entityWatch?.({
						data: undefined,
						input: options.getPageInput(input, options.initialPageParam),
					}),
				]
			: result.pages.map((data, index) =>
					query.entityWatch?.({
						data,
						input: options.getPageInput(
							input,
							result.pageParams[index] ?? options.initialPageParam,
						),
					}),
				);
	useEntityRefresh({
		blocked: false,
		identity: inputKey,
		onRefresh: result.refresh,
		enabled: query.entityWatch !== undefined && enabled,
		interest: {
			assets: [...new Set(interests.flatMap((interest) => interest?.assets ?? []))],
			visible: [...new Set(interests.flatMap((interest) => interest?.visible ?? []))],
			foreground: [...new Set(interests.flatMap((interest) => interest?.foreground ?? []))],
		},
	});
	return { ...result, shownInput: result.shownInput ?? input };
};

const reportedPageInput = <Input>(input: Input, page: ReportingPageParam) => ({ ...input, page });

export const useReportedPages = <
	Input,
	Page extends Parameters<typeof reportingPageParam>[0],
	Failure extends Error,
>(
	query: RyotQuery<ReportedPageInput<Input>, Page, Failure>,
	input: Input,
	options?: { readonly keepPrevious?: boolean | undefined },
) =>
	useRyotInfiniteQuery(query, input, {
		initialPageParam: null,
		getPageInput: reportedPageInput,
		keepPrevious: options?.keepPrevious,
		getNextPageParam: reportingPageParam,
	});
