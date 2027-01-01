import type { AssetLocator } from "@ryot-io/contract/modules/assets/schemas";
import { EntityArtWell } from "@ryot-io/plugin-ui-sdk/sync";
import { type ComponentProps, useState } from "react";

import { assetKey } from "./keys";
import { type ResolvedAsset, useResolvedAsset } from "./provider";

type ArtWellProps = ComponentProps<typeof EntityArtWell>;

export function AssetArtWell({
	asset,
	state,
	shape = "rounded",
	...props
}: Omit<ArtWellProps, "url" | "state" | "onImageLoad" | "onImageError"> & {
	readonly asset: undefined | AssetLocator;
	readonly state?: undefined | ArtWellProps["state"];
}) {
	const resolved = useResolvedAsset(asset);
	const art = { ...props, shape, state: state ?? (asset === undefined ? "absent" : "ready") };
	if (asset === undefined || !resolved?.refresh) {
		return <EntityArtWell {...art} url={resolved?.url} />;
	}
	return <ManagedArt art={art} key={assetKey(asset)} resolution={resolved} />;
}

function ManagedArt({
	art,
	resolution,
}: {
	readonly resolution: ResolvedAsset;
	readonly art: Omit<ArtWellProps, "url">;
}) {
	const [loaded, setLoaded] = useState<string>();
	const [failed, setFailed] = useState<ResolvedAsset>();
	const { url, refresh } = resolution;
	return (
		<EntityArtWell
			{...art}
			url={loaded ?? url}
			onImageLoad={setLoaded}
			key={failed && failed !== resolution ? "retry" : "initial"}
			onImageError={() => {
				setLoaded(undefined);
				if (!failed && (loaded === undefined || loaded === url)) {
					setFailed(resolution);
					refresh();
				}
			}}
		/>
	);
}
