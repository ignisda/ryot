import { firstPathText, formFieldText, textValue } from "@ryot-io/ts-utils/payload";
import { isObjectRecord } from "@ryot-io/ts-utils/predicates";
import { Result } from "effect";

import type { PluginIgnoredDeliveries } from "./manifest/integrations";

/** Whether a rule matches the delivery. One whose JSON can't be read matches none, so its plugin reports it. */
export const ignoresDelivery = (
	{ rules, formField }: PluginIgnoredDeliveries,
	delivery: { readonly rawBody: string; readonly contentType: string },
	settings: Readonly<Record<string, unknown>>,
) => {
	const body = formField === undefined ? delivery.rawBody : formFieldText(delivery, formField);
	const payload = Result.getOrNull(Result.try((): unknown => JSON.parse(body ?? "")));
	return (
		isObjectRecord(payload) &&
		rules.some((rule) => {
			const value = firstPathText(payload, rule.paths);
			if ("isNotSetting" in rule) {
				const setting = textValue(settings[rule.isNotSetting]);
				return setting !== undefined && value !== setting;
			}
			if (value === undefined) {
				return false;
			}
			const isListed = (values: ReadonlyArray<string>) =>
				values.some((known) => known.toLowerCase() === value.toLowerCase());
			return "is" in rule ? isListed(rule.is) : !isListed(rule.isNot);
		})
	);
};
