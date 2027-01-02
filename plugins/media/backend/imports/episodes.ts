import { Array } from "@ryot-io/plugin-kit/effect";

import type {
	FindEpisodesInput,
	FindEpisodesOutput,
	ResolveEpisodesInput,
	ResolveEpisodesOutput,
	ResolveEpisodesRef,
} from "../../shared/integration-operations";
import type { ImportEntityRef, ImportEpisodeRef, MediaImportBatchEntityGroup } from "./schemas";

/** How many episodes one activity finds: a script may make 50 requests, and each takes up to two. */
const EPISODES_PER_LOOKUP = 20;
const TMDB_SHOW = "show.tmdb";

type Groups = readonly MediaImportBatchEntityGroup[];
type ResolvedRef = Extract<ImportEntityRef, { kind: "resolved" }>;
type Found = (typeof FindEpisodesOutput.Type)["episodes"][number];
type ToFind = (typeof FindEpisodesInput.Type)["episodes"][number];

const episodeRef = (
	index: number,
	parent: ResolvedRef,
	parentEntityId: string,
	episode: ImportEpisodeRef,
): ResolveEpisodesRef => {
	if (episode.type === "show") {
		const { seasonNumber, episodeNumber } = episode;
		const numbers = { seasonNumber, episodeNumber, showEntityId: parentEntityId };
		if (!("identity" in episode) || !episode.identity) {
			return { ...numbers, index, kind: "show" };
		}
		const { ids, ...known } = episode.identity;
		const externalId = parent.providerSlug === TMDB_SHOW ? ids.tmdb : ids.tvdb;
		return { ...numbers, ...known, index, kind: "show", ...(externalId ? { externalId } : {}) };
	}
	if (episode.type === "show-season") {
		const { type, ...season } = episode;
		return { ...season, index, kind: type, showEntityId: parentEntityId };
	}
	if (episode.type === "podcast") {
		const { type, ...number } = episode;
		return { ...number, index, kind: type, podcastEntityId: parentEntityId };
	}
	const { type, ...title } = episode;
	return { ...title, index, kind: type, podcastEntityId: parentEntityId };
};

/** The other providers' IDs to find an episode of a TMDB show by. */
const episodeToFind = (index: number, parent: ResolvedRef, episode: ImportEpisodeRef): ToFind[] => {
	if (parent.providerSlug !== TMDB_SHOW || !("identity" in episode) || !episode.identity) {
		return [];
	}
	const { tmdb: _tmdb, ...ids } = episode.identity.ids;
	return (ids.imdb ?? ids.tvdb) === undefined ? [] : [{ ...ids, index }];
};

/** The episodes to find for the events and copies of titles Ryot has. */
const episodeLookups = (groups: Groups, entityIds: ReadonlyMap<number, string>) =>
	groups
		.flatMap(({ copies, events, entityRef }, groupIndex) => {
			const parentEntityId = entityIds.get(groupIndex);
			return parentEntityId === undefined || entityRef.kind !== "resolved"
				? []
				: [...events, ...(copies ?? [])].flatMap(({ operationId, unresolvedEpisode: episode }) =>
						episode
							? [{ episode, groupIndex, operationId, parentEntityId, parent: entityRef }]
							: [],
					);
		})
		.map(({ parent, episode, groupIndex, operationId, parentEntityId }, index) => ({
			parent,
			groupIndex,
			operationId,
			parentEntityId,
			toFind: episodeToFind(index, parent, episode),
			ref: episodeRef(index, parent, parentEntityId, episode),
		}));

export type ResolvedEpisodes = {
	readonly groups: Groups;
	readonly entityIds: ReadonlyMap<number, string>;
	readonly lookups: ReturnType<typeof episodeLookups>;
	readonly results: (typeof ResolveEpisodesOutput.Type)["results"];
};

type Step<Yielded, Value> = { readonly [Symbol.iterator]: () => Iterator<Yielded, Value, unknown> };

type EpisodeSteps<Resolving, Finding, Populating> = {
	/** The entity of each show, in order, or null for one Ryot doesn't get. */
	readonly populate: (
		shows: readonly ResolvedRef[],
	) => Step<Populating, readonly (null | string)[]>;
	readonly find: (
		input: typeof FindEpisodesInput.Type,
		part: number,
	) => Step<Finding, typeof FindEpisodesOutput.Type>;
	readonly resolve: (
		input: typeof ResolveEpisodesInput.Type,
		round: "found" | "named",
	) => Step<Resolving, typeof ResolveEpisodesOutput.Type>;
};

/** The one show all of a group's episodes were found in, unless the group also files its own show. */
const foundShow = (
	group: MediaImportBatchEntityGroup,
	foundIn: readonly (string | undefined)[],
): string | undefined =>
	!group.monitored &&
	group.collectionMemberships.length === 0 &&
	foundIn.length === group.events.length + (group.copies?.length ?? 0) &&
	foundIn.every((showId) => showId === foundIn[0])
		? foundIn[0]
		: undefined;

/** Puts each group whose episodes were all found in one show under that show. */
const moveGroups = (
	{ groups, lookups, entityIds }: Omit<ResolvedEpisodes, "results">,
	foundIn: (index: number) => string | undefined,
	showEntityIds: ReadonlyMap<string, null | string>,
): Pick<ResolvedEpisodes, "groups" | "entityIds"> => {
	const movedEntityIds = new Map(entityIds);
	const movedGroups = groups.map((group, groupIndex) => {
		const showId = foundShow(
			group,
			lookups.flatMap((lookup, index) =>
				lookup.groupIndex === groupIndex ? [foundIn(index)] : [],
			),
		);
		const showEntityId = showId === undefined ? undefined : showEntityIds.get(showId);
		if (showId === undefined || !showEntityId || group.entityRef.kind !== "resolved") {
			return group;
		}
		movedEntityIds.set(groupIndex, showEntityId);
		return Object.assign({}, group, { entityRef: { ...group.entityRef, externalId: showId } });
	});
	return { groups: movedGroups, entityIds: movedEntityIds };
};

/**
 * Resolves every episode the groups name. One that its show doesn't clearly have is found on TMDB by
 * the IDs other providers gave it, and may turn out to belong to another show.
 */
export function* resolveGroupEpisodes<Resolving, Finding, Populating>(
	groups: Groups,
	entityIds: ReadonlyMap<number, string>,
	steps: EpisodeSteps<Resolving, Finding, Populating>,
): Generator<Finding | Resolving | Populating, ResolvedEpisodes, unknown> {
	const lookups = episodeLookups(groups, entityIds);
	if (lookups.length === 0) {
		return { groups, lookups, entityIds, results: [] };
	}
	const { results } = yield* steps.resolve({ refs: lookups.map(({ ref }) => ref) }, "named");
	const unclear = results.flatMap(({ index, confirmed }) =>
		confirmed ? [] : (lookups[index]?.toFind ?? []),
	);
	const found = new Map<number, Found>();
	for (const [part, episodes] of Array.chunksOf(unclear, EPISODES_PER_LOOKUP).entries()) {
		for (const episode of (yield* steps.find({ episodes }, part)).episodes) {
			found.set(episode.index, episode);
		}
	}
	if (found.size === 0) {
		return { groups, lookups, results, entityIds };
	}
	const showEntityIds = new Map<string, null | string>(
		lookups.flatMap(({ parent, parentEntityId }) =>
			parent.providerSlug === TMDB_SHOW ? [[parent.externalId, parentEntityId] as const] : [],
		),
	);
	const newShows = new Map<string, ResolvedRef>();
	for (const { index, showId } of found.values()) {
		const lookup = lookups[index];
		if (lookup && !showEntityIds.has(showId)) {
			newShows.set(showId, { ...lookup.parent, externalId: showId });
		}
	}
	if (newShows.size > 0) {
		const populated = yield* steps.populate([...newShows.values()]);
		for (const [position, showId] of [...newShows.keys()].entries()) {
			showEntityIds.set(showId, populated[position] ?? null);
		}
	}
	const refs = [...found.values()].flatMap(({ index, showId, episodeId }) => {
		const ref = lookups[index]?.ref;
		const showEntityId = showEntityIds.get(showId);
		return ref?.kind === "show" && showEntityId
			? [{ ...ref, showEntityId, externalId: episodeId }]
			: [];
	});
	const confirmed = new Map(
		(refs.length > 0 ? (yield* steps.resolve({ refs }, "found")).results : []).flatMap((result) =>
			result.confirmed ? [[result.index, result] as const] : [],
		),
	);
	return {
		lookups,
		...moveGroups(
			{ groups, lookups, entityIds },
			(index) => (confirmed.has(index) ? found.get(index)?.showId : undefined),
			showEntityIds,
		),
		// An episode TMDB names but Ryot lacks is missing: the first guess was a different one.
		results: results.map((result) =>
			found.has(result.index)
				? (confirmed.get(result.index) ?? { entityId: null, confirmed: false, index: result.index })
				: result,
		),
	};
}
