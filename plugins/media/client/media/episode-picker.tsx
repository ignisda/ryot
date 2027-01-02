import type { Text } from "@ryot-io/plugin-client-sdk/react";
import { paginationItems, useRyotInfiniteQuery } from "@ryot-io/plugin-client-sdk/react";
import { nextPageCursor } from "@ryot-io/plugin-kit/ryotql";
import {
	Field,
	LoadMoreButton,
	RadioGroup,
	Select,
	Skeleton,
	StatusMessage,
} from "@ryot-io/plugin-ui-sdk";
import clsx from "clsx";
import { type RefObject, useLayoutEffect, useRef } from "react";

import type { MediaActivityProfile } from "../../shared/media-activity-profiles";
import { useMediaCopy } from "../messages";
import { podcastEpisodesQuery } from "../podcast/episodes-query";
import { type ActivityEpisode, episodeCodeMessage, seasonMessage } from "./activity-log/episodes";
import { activityLogSeasonsQuery, showSeasonChoicesQuery } from "./activity-log/queries";

export type EpisodePager = {
	readonly isError: boolean;
	readonly retry: () => void;
	readonly isPending: boolean;
	readonly hasNextPage: boolean;
	readonly fetchNextPage: () => void;
	readonly isFetchingNextPage: boolean;
	readonly choices: readonly ActivityEpisode[];
};

const FIRST_PAGE: null | string = null;

const usePodcastEpisodes = (entityId: string, enabled: boolean): EpisodePager => {
	const query = useRyotInfiniteQuery(
		podcastEpisodesQuery,
		{ entityId, containerId: entityId },
		{
			enabled,
			initialPageParam: FIRST_PAGE,
			getNextPageParam: nextPageCursor,
			getPageInput: (input, after) => ({ ...input, after }),
		},
	);
	const choices = paginationItems(
		query.pages,
		(page) => page.items,
		(item) => item.id,
	).map((item) => ({
		id: item.id,
		name: item.name,
		state: item.state,
		seasonNumber: null,
		runtime: item.runtime,
		position: item.position,
		episodeNumber: item.episodeNumber,
		progressPercent: item.progressPercent,
	}));
	return {
		choices,
		retry: query.retry,
		isError: query.isError,
		isPending: query.isPending,
		hasNextPage: query.hasNextPage,
		fetchNextPage: query.fetchNextPage,
		isFetchingNextPage: query.isFetchingNextPage,
	};
};

const useSeasonEpisodes = (entityId: string, seasonNumber: number | undefined): EpisodePager => {
	const query = useRyotInfiniteQuery(
		showSeasonChoicesQuery,
		{ showEntityId: entityId, seasonNumber: seasonNumber ?? 0 },
		{
			initialPageParam: FIRST_PAGE,
			getNextPageParam: nextPageCursor,
			enabled: seasonNumber !== undefined,
			getPageInput: (input, after) => ({ ...input, after }),
		},
	);
	const choices = paginationItems(
		query.pages,
		(page) => page.items,
		(item) => item.id,
	).map((item) => ({
		id: item.id,
		name: item.name,
		state: item.state,
		runtime: item.runtime,
		position: item.position,
		seasonNumber: seasonNumber ?? 0,
		episodeNumber: item.episodeNumber,
		progressPercent: item.progressPercent,
	}));
	return {
		choices,
		retry: query.retry,
		isError: query.isError,
		isPending: query.isPending,
		hasNextPage: query.hasNextPage,
		fetchNextPage: query.fetchNextPage,
		isFetchingNextPage: query.isFetchingNextPage,
	};
};

export type ActivitySeasons = ReturnType<typeof useActivitySeasons>;

/** A show's seasons, read by whatever stays mounted so returning to the picker doesn't reload them. */
export function useActivitySeasons(entityId: string, enabled: boolean) {
	const query = useRyotInfiniteQuery(
		activityLogSeasonsQuery,
		{ entityId },
		{
			enabled,
			initialPageParam: FIRST_PAGE,
			getNextPageParam: nextPageCursor,
			getPageInput: (input, after) => ({ ...input, after }),
		},
	);
	const seasons = paginationItems(
		query.pages,
		(page) => page.items,
		(season) => season.id,
	);
	return {
		seasons,
		retry: query.retry,
		isError: query.isError,
		isPending: query.isPending,
		hasNextPage: query.hasNextPage,
		fetchNextPage: query.fetchNextPage,
		isFetchingNextPage: query.isFetchingNextPage,
	};
}

/** The episodes to choose among, none for a show before a season is picked. */
export function useEpisodePager(input: {
	readonly entityId: string;
	readonly enabled?: boolean;
	readonly seasonNumber: number | undefined;
	readonly family: MediaActivityProfile["family"];
}): undefined | EpisodePager {
	const enabled = input.enabled !== false;
	const show = input.family === "show";
	const podcast = usePodcastEpisodes(input.entityId, enabled && input.family === "podcast");
	const season = useSeasonEpisodes(
		input.entityId,
		enabled && show ? input.seasonNumber : undefined,
	);
	if (input.family === "podcast") {
		return podcast;
	}
	return show && input.seasonNumber !== undefined ? season : undefined;
}

export function EpisodeChoice(props: {
	readonly emptyMessage: Text;
	readonly seasons: ActivitySeasons;
	readonly family: "show" | "podcast";
	readonly selectedId: string | undefined;
	readonly pager: undefined | EpisodePager;
	readonly seasonNumber: number | undefined;
	readonly onSelect: (episodeId: string) => void;
	readonly onSeason: (season: { readonly id: string; readonly seasonNumber: number }) => void;
}) {
	return (
		<div className="flex flex-col gap-3">
			{props.family === "show" ? (
				<ActivitySeasonSelector
					seasons={props.seasons}
					onSeason={props.onSeason}
					seasonNumber={props.seasonNumber}
				/>
			) : null}
			{props.pager === undefined ? null : (
				<EpisodeList
					pager={props.pager}
					family={props.family}
					onSelect={props.onSelect}
					selectedId={props.selectedId}
					emptyMessage={props.emptyMessage}
				/>
			)}
		</div>
	);
}

export function ActivitySeasonSelector(props: {
	readonly seasons: ActivitySeasons;
	readonly seasonNumber: number | undefined;
	readonly onSeason: (season: { readonly id: string; readonly seasonNumber: number }) => void;
}) {
	const { text, local } = useMediaCopy();
	const query = props.seasons;
	const { seasons } = query;
	const choices = seasons.map((season) => ({
		value: String(season.seasonNumber),
		label: local(seasonMessage(season.seasonNumber)),
	}));
	if (
		props.seasonNumber !== undefined &&
		!seasons.some((season) => season.seasonNumber === props.seasonNumber)
	) {
		choices.push({
			value: String(props.seasonNumber),
			label: local(seasonMessage(props.seasonNumber)),
		});
	}
	return (
		<div className="flex flex-col gap-2">
			<Field label={text("episodes.season")}>
				{(control) => (
					<Select
						id={control.id}
						choices={choices}
						label={text("episodes.season")}
						value={String(props.seasonNumber ?? "")}
						onChange={(value) => {
							const season = seasons.find((candidate) => candidate.seasonNumber === Number(value));
							if (season !== undefined) {
								props.onSeason(season);
							}
						}}
					/>
				)}
			</Field>
			{query.isPending ? (
				<StatusMessage tone="pending" className={choices.length === 0 ? undefined : "sr-only"}>
					{text("episodes.seasons-loading")}
				</StatusMessage>
			) : null}
			{query.isError ? (
				<StatusMessage
					tone="error"
					action={{ onClick: query.retry, label: text("common.action.try-again") }}
				>
					{text("episodes.seasons-failed")}
				</StatusMessage>
			) : null}
			{query.hasNextPage ? (
				<LoadMoreButton
					onClick={query.fetchNextPage}
					label={text("episodes.seasons-load-more")}
					isFetchingNextPage={query.isFetchingNextPage}
				/>
			) : null}
		</div>
	);
}

const useSelectedInView = (list: RefObject<null | HTMLElement>, firstId: string | undefined) => {
	useLayoutEffect(() => {
		const option = firstId === undefined ? null : list.current?.querySelector("[data-checked]");
		const scroller = option?.closest<HTMLElement>("[role=radiogroup]");
		if (option && scroller) {
			const box = option.getBoundingClientRect();
			const view = scroller.getBoundingClientRect();
			scroller.scrollTop += box.top - view.top - (view.height - box.height) / 2;
		}
	}, [list, firstId]);
};

/** Holds the place of the episode list, at the height of one long enough to scroll. */
export function EpisodeListPlaceholder() {
	const { text } = useMediaCopy();
	return (
		<div role="status">
			<span className="sr-only">{text("episodes.loading")}</span>
			<Skeleton className="h-56 rounded-md" />
		</div>
	);
}

export function EpisodeList(props: {
	readonly emptyMessage: Text;
	readonly pager: EpisodePager;
	readonly family: "show" | "podcast";
	readonly selectedId: string | undefined;
	readonly onSelect: (id: string) => void;
	readonly stateLabel?: (episode: ActivityEpisode) => string | undefined;
}) {
	const { pager, family } = props;
	const { text, local } = useMediaCopy();
	const list = useRef<HTMLDivElement>(null);
	useSelectedInView(list, pager.choices[0]?.id);
	if (pager.isError && pager.choices.length === 0) {
		return (
			<StatusMessage
				tone="error"
				action={{ onClick: pager.retry, label: text("common.action.try-again") }}
			>
				{text("episodes.load-failed")}
			</StatusMessage>
		);
	}
	if (pager.isPending) {
		return <EpisodeListPlaceholder />;
	}
	if (pager.choices.length === 0) {
		return <p className="text-text-muted">{props.emptyMessage}</p>;
	}
	return (
		<div ref={list} className="flex flex-col gap-2">
			<RadioGroup
				value={props.selectedId}
				onChange={props.onSelect}
				label={text("property.episode")}
				className="max-h-56 overflow-y-auto rounded-md border border-border"
				options={pager.choices.map((episode) => {
					const state = props.stateLabel?.(episode);
					const code = local(episodeCodeMessage({ family }, episode));
					return {
						code,
						state,
						episode,
						value: episode.id,
						label: state === undefined ? code : text("episodes.choice-with-state", { code, state }),
					};
				})}
				renderOption={(option, selected) => ({
					className: clsx(
						"flex min-h-11 w-full items-center justify-between gap-3 border-t border-border px-3 text-left first:border-t-0",
						selected ? "bg-brand-soft" : "hover:bg-hover",
					),
					content: (
						<>
							<span className="min-w-0 flex-1 truncate">
								<span className="font-medium text-text">{option.code}</span>
								{option.episode.name === "" ? null : (
									<span className="text-text-muted">
										{text("episodes.name-suffix", { name: option.episode.name })}
									</span>
								)}
							</span>
							{option.state === undefined ? null : (
								<span className="shrink-0 text-label text-text-muted">{option.state}</span>
							)}
						</>
					),
				})}
			/>
			{pager.hasNextPage ? (
				<LoadMoreButton
					onClick={pager.fetchNextPage}
					disabled={pager.isFetchingNextPage}
					isFetchingNextPage={pager.isFetchingNextPage}
				/>
			) : null}
		</div>
	);
}
