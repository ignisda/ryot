import { expect, test } from "bun:test";

import { ignoresDelivery } from "@ryot-io/contract/modules/plugins/ignored-deliveries";

import { mediaSourceIntegrationProviders } from "./providers";

const ignores = (slug: string, payload: unknown, settings: Record<string, unknown> = {}) => {
	const provider = mediaSourceIntegrationProviders.find((candidate) => candidate.slug === slug);
	if (!provider || !("ignore" in provider)) {
		throw new Error(`${slug} ignores nothing`);
	}
	const delivery = { contentType: "application/json", rawBody: JSON.stringify(payload) };
	return ignoresDelivery(provider.ignore, delivery, settings);
};

const unofficial = (Event: string, Type: string) => ({
	Event,
	User: { Name: "ana" },
	Series: { Type: "Series" },
	Session: { UserName: "ben", PlayState: { PositionTicks: 10 } },
	Item: { Type, Name: "Name", ProviderIds: {}, RunTimeTicks: 100 },
});

const official = (NotificationType: string, ItemType = "Movie") => ({
	ItemType,
	NotificationType,
	RunTimeTicks: 100,
	Provider_tmdb: "7",
	PlaybackPositionTicks: 10,
	NotificationUsername: "ana",
});

const plex = (event: string, metadata: Record<string, unknown> = { type: "movie" }) => ({
	event,
	Account: { title: "ana" },
	Metadata: { duration: 100, viewOffset: 10, ...metadata },
});

const emby = (Type: string) => ({
	Event: "playback.progress",
	PlaybackInfo: { PositionTicks: 10 },
	Item: { Type, Name: "Name", RunTimeTicks: 100 },
});
test("ignores what Jellyfin sends about anything but playing a movie or an episode", () => {
	for (const ignored of [
		unofficial("Progress", "Audio"),
		unofficial("ItemUpdated", "Season"),
		unofficial("ItemUpdated", "UserView"),
		unofficial("MarkUnplayed", "Movie"),
		official("PlaybackProgress", "Audio"),
		official("ItemAdded"),
		official("SessionStart"),
		official("MarkUnplayed"),
	]) {
		expect(ignores("jellyfin_sink", ignored)).toBe(true);
	}
	for (const kept of [
		...["Play", "Stop", "Pause", "Resume", "Progress", "MarkPlayed"].flatMap((event) => [
			unofficial(event, "Movie"),
			unofficial(event, "Episode"),
		]),
		...["PlaybackStart", "PlaybackProgress", "PlaybackStop", "MarkPlayed"].map((type) =>
			official(type),
		),
	]) {
		expect(ignores("jellyfin_sink", kept)).toBe(false);
	}
});

test("ignores music and photos from Emby and Plex, and what Plex sends besides playback", () => {
	expect(ignores("emby", emby("Audio"))).toBe(true);
	expect(ignores("emby", emby("Movie"))).toBe(false);
	expect(ignores("emby", emby("Episode"))).toBe(false);
	for (const ignored of [
		plex("media.play", { type: "track", librarySectionType: "artist" }),
		plex("media.play", { type: "photo" }),
		plex("media.rate"),
		plex("library.new"),
		{ Server: { title: "Home" }, event: "admin.database.backup" },
	]) {
		expect(ignores("plex_sink", ignored)).toBe(true);
	}
	for (const event of ["play", "stop", "pause", "resume", "scrobble"]) {
		expect(ignores("plex_sink", plex(`media.${event}`))).toBe(false);
		expect(ignores("plex_sink", plex(event, { type: "episode" }))).toBe(false);
	}
});

test("ignores everyone but the person the username setting names", () => {
	for (const [slug, payload] of [
		["jellyfin_sink", unofficial("Progress", "Movie")],
		["jellyfin_sink", official("PlaybackProgress")],
		["plex_sink", plex("media.pause")],
	] as const) {
		expect(ignores(slug, payload, { username: "ben" })).toBe(true);
		expect(ignores(slug, payload, { username: "ana" })).toBe(false);
	}
});
