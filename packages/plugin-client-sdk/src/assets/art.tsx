import type { AssetLocator } from "@ryot-io/contract/modules/assets/schemas";
import { EntityArtWell } from "@ryot-io/plugin-ui-sdk/sync";
import { type ComponentProps, useState } from "react";

import { assetKey } from "./keys";
import { useResolvedAsset } from "./provider";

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
	return (
		<ManagedArt art={art} url={resolved.url} key={assetKey(asset)} refresh={resolved.refresh} />
	);
}

function ManagedArt({
	art,
	url,
	refresh,
}: {
	readonly url: string;
	readonly refresh: () => void;
	readonly art: Omit<ArtWellProps, "url">;
}) {
	const [loaded, setLoaded] = useState<string>();
	const [retried, setRetried] = useState(false);
	return (
		<EntityArtWell
			{...art}
			url={loaded ?? url}
			onImageLoad={setLoaded}
			onImageError={() => {
				setLoaded(undefined);
				if (!retried && (loaded === undefined || loaded === url)) {
					setRetried(true);
					refresh();
				}
			}}
		/>
	);
}
