import { expect } from "bun:test";

import type { JsonValue } from "@ryot-io/contract/schema/json";
import { defineSandboxTestHost, runSandboxTestScript } from "@ryot-io/plugin-backend-sdk/testing";
import { Effect } from "@ryot-io/plugin-kit/effect";
import { it } from "@ryot-io/testing/effect-test";
import { sortBy } from "@ryot-io/ts-utils/lodash";

import {
	execution,
	hostFailure,
	hostSuccess,
	httpSuccess,
} from "../../tests/backend/automations/automation-test-utils";
import definition from "./find-episodes.sandbox";

it.effect("remembers each episode it finds, and asks again for the ones it didn't", () =>
	Effect.gen(function* () {
		const requests: string[] = [];
		const cache = new Map<string, JsonValue>();
		const find = () =>
			runSandboxTestScript(
				definition,
				{
					episodes: [
						{ index: 4, tvdb: "1" },
						{ index: 7, imdb: "tt2" },
						{ index: 8, tvdb: "3" },
						{ index: 9, tvdb: "4" },
						{ index: 10, imdb: "tt5" },
					],
				},
				defineSandboxTestHost(definition.manifest, {
					log: () => hostSuccess(null),
					getCachedValue: (key) => hostSuccess(cache.get(key) ?? null),
					getPluginConfig: () => hostSuccess({ tmdbAccessToken: "token" }),
					setCachedValue: (key, value) => {
						cache.set(key, value);
						return hostSuccess(null);
					},
					httpCall: (_method, url) => {
						const id = new URL(url).pathname.split("/").at(-1) ?? "";
						requests.push(id);
						if (id === "4") {
							return hostFailure("request failed");
						}
						return httpSuccess({
							tv_episode_results:
								id === "3" ? [] : [{ show_id: 10, id: Number(id.replace("tt", "")) * 100 }],
						});
					},
				}),
				execution,
			);
		const found = {
			output: {
				episodes: [
					{ index: 4, showId: "10", episodeId: "100" },
					{ index: 7, showId: "10", episodeId: "200" },
					{ index: 10, showId: "10", episodeId: "500" },
				],
			},
		};
		expect(yield* find()).toEqual(found);
		requests.length = 0;
		expect(yield* find()).toEqual(found);
		expect(sortBy(requests)).toEqual(["3", "4"]);
	}),
);
