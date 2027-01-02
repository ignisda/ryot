import { expect, test } from "bun:test";

import { ignoresDelivery } from "./ignored-deliveries";
import type { PluginIgnoredDeliveries } from "./manifest/integrations";

const json = (rawBody: string) => ({ rawBody, contentType: "application/json" });

const ignores = (
	rule: PluginIgnoredDeliveries["rules"][number],
	payload: unknown,
	settings: Record<string, unknown> = {},
) => ignoresDelivery({ rules: [rule] }, json(JSON.stringify(payload)), settings);

test("ignores a delivery by the first of its paths that holds a value, in any letter case", () => {
	const rule = { is: ["Song"], paths: [["Kind"], ["Item", "Type"]] } as const;
	expect(ignores(rule, { item: { type: "SONG" } })).toBe(true);
	expect(ignores(rule, { kind: " ", Item: { Type: "song" } })).toBe(true);
	expect(ignores(rule, { Kind: "film", Item: { Type: "song" } })).toBe(false);
});

test("keeps a delivery that doesn't say what a rule asks, so that its plugin reports it", () => {
	const rule = { isNot: ["film"], paths: [["type"]] } as const;
	expect(ignores(rule, { type: "song" })).toBe(true);
	expect(ignores(rule, { type: "Film" })).toBe(false);
	for (const unreadable of [{}, { type: null }, { type: {} }, "song", null, [{ type: "song" }]]) {
		expect(ignores(rule, unreadable)).toBe(false);
	}
	expect(ignoresDelivery({ rules: [rule] }, json('{"type":"song"'), {})).toBe(false);
});

test("ignores everyone but the person a setting names, and nobody while it is blank", () => {
	const rule = { paths: [["user"]], isNotSetting: "username" } as const;
	expect(ignores(rule, { user: "ben" }, { username: " ana " })).toBe(true);
	expect(ignores(rule, { user: "ana" }, { username: " ana " })).toBe(false);
	expect(ignores(rule, {}, { username: "ana" })).toBe(true);
	for (const settings of [{}, { username: "  " }, { username: null }]) {
		expect(ignores(rule, { user: "ben" }, settings)).toBe(false);
	}
});

const form = (name: string) => ({
	contentType: "multipart/form-data; boundary=abc",
	rawBody: `--abc\r\nContent-Disposition: form-data; name="thumb"\r\n\r\nimage\r\n--abc\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n{"type":"song"}\r\n--abc--`,
});
test("reads the JSON of the form field it is told to", () => {
	const ignored = { formField: "payload", rules: [{ is: ["song"], paths: [["type"]] }] } as const;

	expect(ignoresDelivery(ignored, form("payload"), {})).toBe(true);
	expect(ignoresDelivery(ignored, form("other"), {})).toBe(false);
	expect(ignoresDelivery(ignored, json('{"type":"song"}'), {})).toBe(true);
});
