import { useFormatters, useT } from "@ryot-io/i18n/react";
import { kernelMessage } from "@ryot-io/kernel-messages/message";
import { RatingValue } from "@ryot-io/plugin-ui-sdk";
import type { FieldSyncState } from "@ryot-io/plugin-ui-sdk/sync";
import { displayValueText } from "@ryot-io/plugin-ui-sdk/table";
import type { EntityBrowserResult } from "@ryot-io/ryotql-recipes/saved-views";

import { AssetArtWell } from "../assets/art";
import { useUserPreferences } from "../queries/account";

type SavedViewCellValue = SavedViewCell["value"];
type SavedViewCell = EntityBrowserResult["items"][number]["cells"][number];
type SavedViewCellAsset = Extract<
	SavedViewCellValue,
	{ readonly displayKind: "managed-asset" }
>["value"];

export const itemCountMessage = (count: number) =>
	kernelMessage("sdk.browser.item-count", { count });

export const isAssetCell = (
	cell: SavedViewCell,
): cell is SavedViewCell & { readonly value: { readonly displayKind: "managed-asset" } } =>
	cell.value.displayKind === "managed-asset";

export const managedCellAssets = (cells: readonly SavedViewCell[]) =>
	cells.flatMap(({ value }) =>
		value.displayKind === "managed-asset" && value.value !== null && value.value.type !== "remote"
			? [value.value]
			: [],
	);

export function CellThumbnail({
	asset,
	state,
	monogram,
	className,
}: {
	readonly monogram: string;
	readonly className: string;
	readonly state: FieldSyncState;
	readonly asset: undefined | SavedViewCellAsset;
}) {
	return (
		<AssetArtWell
			state={state}
			monogram={monogram}
			className={className}
			asset={asset ?? undefined}
		/>
	);
}

export function CellValue({
	value,
	monogram = "",
	state = "ready",
}: {
	readonly monogram?: string;
	readonly state?: FieldSyncState;
	readonly value: SavedViewCellValue;
}) {
	const t = useT();
	const formatters = useFormatters();
	if (value.value === null) {
		return null;
	}
	if (value.displayKind === "managed-asset") {
		return (
			<CellThumbnail
				state={state}
				asset={value.value}
				monogram={monogram}
				className="size-10 shrink-0"
			/>
		);
	}
	if (value.displayKind === "rating") {
		return <RatingCell rating={value.value} />;
	}
	const content = displayValueText(t, formatters, value);
	return value.displayKind === "date" ? <time dateTime={value.value}>{content}</time> : content;
}

function RatingCell({ rating }: { readonly rating: number }) {
	const preferences = useUserPreferences();
	return preferences.data === undefined ? null : (
		<RatingValue rating={rating} scale={preferences.data.ratingScale} />
	);
}
