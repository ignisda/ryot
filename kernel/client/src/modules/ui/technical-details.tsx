import type { Text } from "@ryot-io/i18n/text";
import { Disclosure, DisclosurePanel, DisclosureTrigger } from "@ryot-io/plugin-ui-sdk";
import type { ReactNode } from "react";

/** Detail for support and troubleshooting, collapsed until asked for and still found by page search. */
export function TechnicalDetails(props: { readonly label: Text; readonly children: ReactNode }) {
	return (
		<Disclosure className="text-label text-text-muted">
			<DisclosureTrigger variant="inline" className="py-1 font-medium">
				{props.label}
			</DisclosureTrigger>
			<DisclosurePanel hiddenUntilFound>
				<div className="grid gap-2 pt-1 break-all">{props.children}</div>
			</DisclosurePanel>
		</Disclosure>
	);
}
