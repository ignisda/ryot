import { PaginationError } from "@ryot-io/ryotql/paging";
import { createListeners } from "@ryot-io/ts-utils/listeners";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Exit from "effect/Exit";

export type PaginationSnapshot<Page, Param> = {
	readonly stale: boolean;
	readonly appendQueued: boolean;
	readonly pages: readonly Page[];
	readonly nextPageParam: null | Param;
	readonly pageParams: readonly Param[];
	readonly cause: null | Cause.Cause<unknown>;
	readonly operation: null | PaginationOperation;
	readonly errorOperation: null | PaginationOperation;
};

export type PaginationOptions<Page, Param> = {
	readonly initialPageParam: Param;
	readonly mode?: "append" | "replace" | undefined;
	/** An earlier load of the first page, shown until `start` has loaded it again. */
	readonly initialPage?: undefined | { readonly page: Page };
	readonly load: (param: Param, refresh: boolean) => Effect.Effect<Page, unknown>;
	readonly getNextPageParam: (page: Page, param: Param, pages: readonly Page[]) => null | Param;
};

type PaginationOperation = "append" | "initial" | "refresh";

export const paginationItems = <Page, Item>(
	pages: readonly Page[],
	select: (page: Page) => readonly Item[],
	key: (item: Item) => string,
): readonly Item[] => [...new Map(pages.flatMap(select).map((item) => [key(item), item])).values()];

export const createPagination = <Page, Param>(initialOptions: PaginationOptions<Page, Param>) => {
	let options = initialOptions;
	const { initialPage, initialPageParam, getNextPageParam } = initialOptions;
	let snapshot: PaginationSnapshot<Page, Param> = {
		cause: null,
		stale: false,
		operation: null,
		appendQueued: false,
		errorOperation: null,
		pages: initialPage === undefined ? [] : [initialPage.page],
		pageParams: initialPage === undefined ? [] : [initialPageParam],
		nextPageParam:
			initialPage === undefined
				? null
				: getNextPageParam(initialPage.page, initialPageParam, [initialPage.page]),
	};
	let outdated = initialPage !== undefined;
	const listeners = createListeners();
	const waiters = new Set<() => void>();
	let generation = 0;
	let running = false;
	let queuedRefresh = false;
	const publish = (next: PaginationSnapshot<Page, Param>) => {
		snapshot = next;
		listeners.notify();
	};
	const stop = () => {
		generation++;
		running = false;
		queuedRefresh = false;
		for (const complete of waiters) {
			complete();
		}
		waiters.clear();
		publish({ ...snapshot, operation: null, appendQueued: false });
	};
	const execute: (operation: PaginationOperation) => Effect.Effect<void> = Effect.fnUntraced(
		function* (operation: PaginationOperation) {
			if (running) {
				if (
					operation === "append" &&
					snapshot.operation === "refresh" &&
					snapshot.nextPageParam !== null &&
					!snapshot.appendQueued
				) {
					publish({ ...snapshot, appendQueued: true });
				}
				return;
			}
			const version = generation;
			const previous = snapshot;
			let param = options.initialPageParam;
			if (operation === "append") {
				const next = snapshot.nextPageParam;
				if (snapshot.stale || next === null) {
					return;
				}
				param = next;
			} else if (options.mode === "replace" && previous.pageParams.length > 0) {
				param = previous.pageParams.at(-1) ?? options.initialPageParam;
			}
			running = true;
			publish({ ...previous, operation, cause: null, errorOperation: null });
			const request = Effect.gen(function* () {
				const pages: Page[] = [];
				const params: Param[] = [];
				const seen = operation === "append" ? [...previous.pageParams] : [];
				let nextPageParam: null | Param = null;
				const depth =
					operation === "refresh" && options.mode !== "replace"
						? Math.max(1, previous.pages.length)
						: 1;
				for (let index = 0; index < depth; index++) {
					if (generation !== version) {
						break;
					}
					if (seen.some((value) => Equal.equals(value, param))) {
						return yield* new PaginationError({ reason: "cursor-did-not-advance" });
					}
					const page = yield* options.load(
						param,
						operation === "refresh" || previous.errorOperation !== null,
					);
					if (generation !== version) {
						break;
					}
					pages.push(page);
					params.push(param);
					seen.push(param);
					const loadedPages =
						operation === "append" && options.mode !== "replace"
							? [...previous.pages, ...pages]
							: pages;
					const next = yield* Effect.sync(() => options.getNextPageParam(page, param, loadedPages));
					nextPageParam = next;
					if (next !== null && seen.some((value) => Equal.equals(value, next))) {
						return yield* new PaginationError({ reason: "cursor-did-not-advance" });
					}
					if (next === null || index + 1 === depth) {
						break;
					}
					param = next;
				}
				return {
					nextPageParam,
					pages:
						operation === "append" && options.mode !== "replace"
							? [...previous.pages, ...pages]
							: pages,
					pageParams:
						operation === "append" && options.mode !== "replace"
							? [...previous.pageParams, ...params]
							: params,
				};
			});
			const result = yield* Effect.exit(request).pipe(
				Effect.onInterrupt(() =>
					Effect.sync(() => {
						if (generation === version) {
							stop();
						}
					}),
				),
			);
			if (generation !== version) {
				return;
			}
			running = false;
			const appendQueued = snapshot.appendQueued;
			if (Exit.isSuccess(result)) {
				outdated = false;
				publish({
					...result.value,
					cause: null,
					stale: false,
					operation: null,
					errorOperation: null,
					appendQueued: queuedRefresh && appendQueued,
				});
			} else {
				const error = Cause.squash(result.cause);
				publish({
					...previous,
					operation: null,
					cause: result.cause,
					errorOperation: operation,
					appendQueued: queuedRefresh && (appendQueued || operation === "append"),
					stale:
						previous.stale || (error instanceof PaginationError && error.reason === "stale-page"),
				});
			}
			if (queuedRefresh) {
				queuedRefresh = false;
				const pending = [...waiters];
				waiters.clear();
				yield* execute("refresh").pipe(
					Effect.ensuring(
						Effect.sync(() => {
							for (const complete of pending) {
								complete();
							}
						}),
					),
				);
			} else if (appendQueued && Exit.isSuccess(result)) {
				yield* execute("append");
			}
		},
	);
	const refresh = Effect.fnUntraced(function* () {
		if (!running) {
			return yield* execute(snapshot.pages.length === 0 ? "initial" : "refresh");
		}
		return yield* Effect.callback<void>((resume) => {
			queuedRefresh = true;
			const complete = () => resume(Effect.void);
			waiters.add(complete);
			return Effect.sync(() => waiters.delete(complete));
		});
	});
	return {
		stop,
		refresh,
		snapshot: () => snapshot,
		subscribe: listeners.subscribe,
		fetchNextPage: () => execute("append"),
		hasNextPage: () => snapshot.nextPageParam !== null,
		configure: (next: PaginationOptions<Page, Param>) => {
			options = next;
		},
		retry: () =>
			snapshot.errorOperation === "append" && !snapshot.stale ? execute("append") : refresh(),
		start: () => {
			if (running) {
				return Effect.void;
			}
			if (outdated) {
				return execute("refresh");
			}
			return snapshot.pages.length === 0 ? execute("initial") : Effect.void;
		},
	};
};
