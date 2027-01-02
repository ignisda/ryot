import type { Text } from "@ryot-io/i18n/text";
import { Skeleton } from "@ryot-io/plugin-ui-sdk";

/** Table rows that hold the place of a first page, under the table's own header. */
export const loadingRows = (label: Text) =>
	[0, 1, 2].map((index) => ({
		id: `loading-${index}`,
		cellClassName: "px-3 py-3",
		content: (
			<div role={index === 0 ? "status" : undefined}>
				{index === 0 && <span className="sr-only">{label}</span>}
				<Skeleton className="h-8" />
			</div>
		),
	}));
