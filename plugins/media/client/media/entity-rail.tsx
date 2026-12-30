import { PluginLink, useRyotViewport } from "@ryot-io/plugin-client-sdk/plugin";
import {
	AssetArtWell,
	type Text,
	useDisplayText,
	useEntityName,
} from "@ryot-io/plugin-client-sdk/react";
import type { LocalMessage } from "@ryot-io/plugin-kit/messages";
import type { EntityArtworkShape } from "@ryot-io/plugin-kit/schema";
import { Button, liftClass, Shelf, Skeleton } from "@ryot-io/plugin-ui-sdk";
import { artworkFit, fieldSyncState } from "@ryot-io/plugin-ui-sdk/sync";
import clsx from "clsx";
import { Children, type ReactNode } from "react";

import { mediaActivityProfile } from "../../shared/media-activity-profiles";
import type { MediaImageAsset } from "../../shared/media-image";
import { useMediaCopy, useMediaMessages } from "../messages";
import {
	mediaArtworkClass,
	MediaCardActions,
	type MediaCardTarget,
	mediaRailWidthClass,
	type MediaSavedViewPresentationSubject,
} from "./entity-presentation";
import { MediaLibraryTitle } from "./library-title";
import { MediaOverviewSection } from "./primitives";
import { type MediaSyncCounts, mediaSyncCounts } from "./sync-counts";

export type MediaActionTile = MediaCardTarget & {
	readonly item: { readonly schemaSlug: string } & MediaSavedViewPresentationSubject;
};
export type MediaRailStatus =
	| { readonly kind: "ready" }
	| { readonly kind: "pending" }
	| { readonly kind: "error"; readonly retry: () => void };

const PENDING_TILE_COUNT = 4;

type MediaSectionFrameProps = {
	readonly title: Text;
	readonly action?: ReactNode;
	readonly children?: ReactNode;
	readonly titleHidden?: boolean;
	readonly status: MediaRailStatus;
	readonly sync?: undefined | MediaSyncCounts;
};

export function MediaRailFrame(props: MediaSectionFrameProps & { readonly lead?: ReactNode }) {
	const { compact } = useRyotViewport();
	const placeholder = (
		<Shelf compact={compact} label={props.title}>
			{Array.from({ length: PENDING_TILE_COUNT }, (_, index) => (
				<Skeleton
					key={index}
					className={clsx(
						"rounded-sm",
						mediaArtworkClass({ compact, layout: "rail", aspect: "portrait" }),
					)}
				/>
			))}
		</Shelf>
	);
	return (
		<MediaSectionFrame {...props} placeholder={placeholder}>
			{props.lead}
			{Children.count(props.children) === 0 ? null : (
				<Shelf compact={compact} label={props.title}>
					{props.children}
				</Shelf>
			)}
		</MediaSectionFrame>
	);
}

export function MediaSectionFrame(
	props: MediaSectionFrameProps & { readonly placeholder: ReactNode },
) {
	const { status } = props;
	const text = useMediaMessages();
	return (
		<MediaOverviewSection
			sync={props.sync}
			title={props.title}
			action={props.action}
			titleHidden={props.titleHidden}
		>
			{status.kind === "ready" ? props.children : null}
			{status.kind === "pending" ? (
				<div role="status" aria-label={text("section.loading", { title: props.title })}>
					{props.placeholder}
				</div>
			) : null}
			{status.kind === "error" ? (
				<div role="alert" className="flex flex-col items-start gap-2">
					<p className="text-label text-text-muted">{text("section.load-failed")}</p>
					<Button variant="link" onClick={status.retry}>
						{text("common.action.try-again")}
					</Button>
				</div>
			) : null}
		</MediaOverviewSection>
	);
}

export function MediaEntityRailSection<
	Item extends MediaSavedViewPresentationSubject & { readonly isInMediaLibrary: boolean },
>(props: {
	readonly action?: ReactNode;
	readonly items: readonly Item[];
	readonly title: string | LocalMessage;
	readonly aspect: (item: Item) => EntityArtworkShape;
	readonly lines?: undefined | ((item: Item) => readonly (string | undefined)[]);
}) {
	const { local } = useMediaCopy();
	const displayText = useDisplayText();
	if (props.items.length === 0) {
		return null;
	}
	return (
		<MediaRailFrame
			action={props.action}
			status={{ kind: "ready" }}
			sync={mediaSyncCounts(props.items, (item) => item.image ?? undefined)}
			title={typeof props.title === "string" ? displayText(props.title) : local(props.title)}
		>
			{props.items.map((item) => (
				<MediaEntityTile
					item={item}
					key={item.id}
					aspect={props.aspect(item)}
					lines={props.lines?.(item)}
					isInMediaLibrary={item.isInMediaLibrary}
				/>
			))}
		</MediaRailFrame>
	);
}

export function MediaEntityTile(
	props: (
		| MediaActionTile
		| { readonly actions?: undefined; readonly item: MediaSavedViewPresentationSubject }
	) & {
		readonly aspect: EntityArtworkShape;
		readonly art?: undefined | MediaImageAsset;
		readonly isInMediaLibrary?: boolean | undefined;
		readonly lines?: undefined | readonly (string | undefined)[];
	},
) {
	const { compact } = useRyotViewport();
	const { item } = props;
	const text = useMediaMessages();
	const art = props.art ?? item.image ?? undefined;
	const name = useEntityName()(item);
	const logger = props.actions && mediaActivityProfile(props.item.schemaSlug);
	const artworkClass = mediaArtworkClass({ compact, layout: "rail", aspect: props.aspect });
	const link = (
		<PluginLink
			to={{ kind: "entity", entityId: item.id }}
			aria-label={text("common.open-named", { name })}
			aria-description={props.isInMediaLibrary ? text("library.in-library") : undefined}
			className={clsx(
				logger === undefined && liftClass,
				"group flex flex-col gap-2 rounded-md focus-visible:outline-2 focus-visible:outline-accent",
				mediaRailWidthClass({ compact, aspect: props.aspect }),
			)}
		>
			<div className="relative">
				<AssetArtWell
					asset={art}
					monogram={item.name}
					className={artworkClass}
					fit={artworkFit(props.aspect)}
					state={fieldSyncState(art, item)}
					icon={item.restriction ? "lock" : undefined}
				/>
			</div>
			<MediaLibraryTitle
				name={name}
				className="line-clamp-2 text-label font-medium"
				isInMediaLibrary={props.isInMediaLibrary ?? false}
			/>
			{(props.lines ?? []).map((line) =>
				line === undefined ? null : (
					<p key={line} className="line-clamp-1 text-label text-text-muted">
						{line}
					</p>
				),
			)}
		</PluginLink>
	);
	return props.actions === undefined || logger === undefined ? (
		link
	) : (
		<div className={clsx("relative", liftClass)}>
			{link}
			<MediaCardActions name={name} target={props} logger={logger} className={artworkClass} />
		</div>
	);
}
