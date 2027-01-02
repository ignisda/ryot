import { expect, it } from "bun:test";

import { matchShowEpisode } from "./episode-match";

const stored = (
	entityId: string,
	seasonNumber: number,
	episodeNumber: number,
	airDate: null | string,
	name = entityId,
) => ({ name, airDate, entityId, seasonNumber, episodeNumber, externalId: `id-${entityId}` });

const episodes = [
	stored("first", 1, 1, "2020-01-01", "The Beginning"),
	stored("second", 1, 2, "2020-01-08", "Episode 2"),
	stored("double", 1, 3, "2020-01-15", "Part One"),
	stored("double-end", 1, 4, "2020-01-15", "Part Two"),
	stored("undated", 1, 5, null),
	stored("special", 0, 1, "2020-01-08", "Behind the Scenes"),
];

const numbers = (seasonNumber: number, episodeNumber: number) => ({ seasonNumber, episodeNumber });

it.each([
	[
		"the ID over everything else",
		{ ...numbers(1, 1), airDate: "2020-01-01", externalId: "id-double" },
		"double",
		true,
	],
	[
		"title and date over the numbers",
		{ ...numbers(1, 1), title: "part two!", airDate: "2020-01-16" },
		"double-end",
		true,
	],
	["the numbers when nothing else is known", numbers(1, 2), "second", false],
	[
		"the numbers when the date agrees",
		{ ...numbers(1, 2), airDate: "2020-01-09" },
		"second",
		false,
	],
	[
		"the numbers when the episode has no date",
		{ ...numbers(1, 5), airDate: "2021-01-01" },
		"undated",
		false,
	],
	[
		"the one regular episode aired then",
		{ ...numbers(2, 1), airDate: "2020-01-08" },
		"second",
		false,
	],
	[
		"the date over numbers it contradicts",
		{ ...numbers(1, 1), airDate: "2020-01-08" },
		"second",
		false,
	],
	["nothing when two aired then", { ...numbers(1, 1), airDate: "2020-01-15" }, null, false],
	["nothing for numbers of another date", { ...numbers(1, 1), airDate: "2022-01-01" }, null, false],
	[
		"a special by its title",
		{ ...numbers(0, 1), airDate: "2020-03-01", title: "Behind the scenes" },
		"special",
		false,
	],
	[
		"nothing for a special of another title",
		{ ...numbers(0, 1), title: "Bloopers", airDate: "2020-01-08" },
		null,
		false,
	],
] as const)("matches %s", (_rule, wanted, entityId, confirmed) => {
	expect(matchShowEpisode(wanted, episodes)).toEqual({ entityId, confirmed });
});

it("does not take a generic title and a date for certain", () => {
	expect(
		matchShowEpisode({ ...numbers(1, 2), title: "Episode 2", airDate: "2020-01-08" }, episodes),
	).toEqual({ confirmed: false, entityId: "second" });
});
