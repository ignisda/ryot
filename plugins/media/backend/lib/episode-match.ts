import type { ResolveEpisodesRef } from "../../shared/integration-operations";

const DAY_MS = 24 * 60 * 60 * 1000;

type WantedEpisode = Pick<
	Extract<ResolveEpisodesRef, { kind: "show" }>,
	"title" | "airDate" | "externalId" | "seasonNumber" | "episodeNumber"
>;

type StoredEpisode = {
	readonly name: string;
	readonly entityId: string;
	readonly airDate: null | string;
	readonly externalId: null | string;
	readonly seasonNumber: null | number;
	readonly episodeNumber: null | number;
};

/** A date and its neighbours: sources shift air dates by up to a day between time zones. */
export const datesAround = (date: string) =>
	[-1, 0, 1].map((days) =>
		new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, "YYYY-MM-DD".length),
	);

const comparableTitle = (title: string) => {
	const text = title
		.normalize("NFKD")
		.toLowerCase()
		.replaceAll(/[^\p{L}\p{N}]+/gu, "");
	return /^(?:episode)?\d*$/.test(text) ? null : text;
};

const only = <Value>(values: readonly Value[]) => (values.length === 1 ? values[0] : undefined);

/**
 * Picks the stored episode a source means. Its ID decides, then its title and air date together.
 * Short of those it is a guess: the numbers, unless the air date speaks against them, or else the
 * one episode that aired then. Specials share air dates and are numbered freely, so theirs must also
 * have the title.
 */
export const matchShowEpisode = (
	wanted: WantedEpisode,
	candidates: readonly StoredEpisode[],
): { readonly confirmed: boolean; readonly entityId: null | string } => {
	const dates = wanted.airDate === undefined ? [] : datesAround(wanted.airDate);
	const title = wanted.title === undefined ? null : comparableTitle(wanted.title);
	const aired = ({ airDate }: StoredEpisode) => airDate !== null && dates.includes(airDate);
	const titled = ({ name }: StoredEpisode) => title !== null && comparableTitle(name) === title;
	const certain =
		(wanted.externalId === undefined
			? undefined
			: only(candidates.filter(({ externalId }) => externalId === wanted.externalId))) ??
		only(candidates.filter((candidate) => aired(candidate) && titled(candidate)));
	if (certain) {
		return { confirmed: true, entityId: certain.entityId };
	}
	const numbered = only(
		candidates.filter(
			({ seasonNumber, episodeNumber }) =>
				seasonNumber === wanted.seasonNumber && episodeNumber === wanted.episodeNumber,
		),
	);
	const special = wanted.seasonNumber === 0;
	const numbersHold =
		numbered !== undefined &&
		(titled(numbered) ||
			dates.length === 0 ||
			(!special && (numbered.airDate === null || aired(numbered))));
	if (numbersHold) {
		return { confirmed: false, entityId: numbered.entityId };
	}
	const onlyAired = special
		? undefined
		: only(candidates.filter((candidate) => candidate.seasonNumber !== 0 && aired(candidate)));
	return { confirmed: false, entityId: onlyAired?.entityId ?? null };
};
