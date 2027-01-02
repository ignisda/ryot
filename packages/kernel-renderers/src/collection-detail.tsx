import { kernelMessage } from "@ryot-io/kernel-messages/message";
import type { RyotClientError } from "@ryot-io/plugin-client-sdk";
import {
	addToCollectionAction,
	BrowserInlineError,
	type BrowserQueryInput,
	EntityBrowserController,
	EntityBrowserResults,
	removeFromCollectionAction,
} from "@ryot-io/plugin-client-sdk/browser";
import { usePluginLocation } from "@ryot-io/plugin-client-sdk/plugin";
import {
	createRyotQuery,
	useDisplayText,
	useEntitlement,
	useHostScreen,
	useRyot,
	useRyotQuery,
	useT,
} from "@ryot-io/plugin-client-sdk/react";
import { chosenViewLayout, PluginScreenFrame } from "@ryot-io/plugin-client-sdk/screen";
import { Effect } from "@ryot-io/plugin-kit/effect";
import type { PaginationError } from "@ryot-io/plugin-kit/ryotql";
import {
	entitlementActionLabel,
	IconButton,
	ResultsSkeleton,
	StatusMessage,
} from "@ryot-io/plugin-ui-sdk";
import { AppIcon } from "@ryot-io/plugin-ui-sdk/icon";
import { type BrowseSchema, loadEntitySchemaBrowse } from "@ryot-io/ryotql-recipes/browse";
import {
	collectionArguments,
	collectionHeaderRecipe,
	type CollectionHeaderResult,
	collectionMemberIdsRecipe,
	collectionMembersAggregateRecipe,
	type CollectionMembersAggregateResult,
	collectionMembersCountRecipe,
	collectionMembersRecipe,
	type CollectionMembersResult,
	collectionMemberTableColumns,
	collectionMemberTypeValue,
	collectionPageLinks,
	collectionPluginPagesRecipe,
	type CollectionPluginPagesResult,
} from "@ryot-io/ryotql-recipes/collections";
import { queryFilterFields } from "@ryot-io/ryotql-recipes/filters";
import { useState } from "react";

import { CollectionOrder } from "./collection-order";

const collectionLayouts = ["grid", "list", "table"] as const;

const headerQuery = createRyotQuery<string, CollectionHeaderResult>(({ input, client }) =>
	client.data.query(collectionHeaderRecipe, { collectionId: input }),
);
const groupsQuery = createRyotQuery<string, CollectionMembersAggregateResult>(({ input, client }) =>
	client.data.query(collectionMembersAggregateRecipe, collectionArguments(input)),
);
const browseQuery = createRyotQuery<
	readonly Pick<BrowseSchema, "slug" | "pluginId">[],
	readonly BrowseSchema[],
	RyotClientError | PaginationError
>(({ input, client }) =>
	loadEntitySchemaBrowse(input, (recipe, after) =>
		client.data.query(recipe, {}, { pages: { schemas: { after } } }),
	),
);
const totalQuery = createRyotQuery<string, number>(({ input, client }) =>
	client.data.query(collectionMembersCountRecipe(), collectionArguments(input)),
);
const pluginPagesQuery = createRyotQuery<readonly string[], CollectionPluginPagesResult>(
	({ input, client }) => {
		const [first, ...rest] = input;
		return first === undefined
			? Effect.succeed([])
			: client.data.query(collectionPluginPagesRecipe, { pluginIds: [first, ...rest] });
	},
);

/** Renders each member type's served name, adding the defining plugin where two names collide. */
const useMemberTypeLabels = (groups: undefined | CollectionMembersAggregateResult) => {
	const t = useT();
	const displayText = useDisplayText();
	const rendered = (groups?.items ?? []).map((group) => ({
		group,
		text: displayText(group.typeLabel),
		value: collectionMemberTypeValue(group),
	}));
	const counts = new Map<string, number>();
	for (const { text } of rendered) {
		counts.set(text, (counts.get(text) ?? 0) + 1);
	}
	return new Map(
		rendered.map(({ text, value, group }) => [
			value,
			(counts.get(text) ?? 0) > 1 && group.ownerName !== null
				? t(
						kernelMessage("renderer.collection-detail.member-type", {
							type: text,
							plugin: displayText(group.ownerName),
						}),
					)
				: text,
		]),
	);
};

const CollectionSummary = (props: {
	readonly header: undefined | CollectionHeaderResult;
	readonly groups: undefined | CollectionMembersAggregateResult;
}) => {
	const t = useT();
	const typeLabels = useMemberTypeLabels(props.groups);
	const description = props.header?.description;
	const items = props.groups?.items ?? [];
	const hasMore = props.groups?.pageInfo.hasMore === true;
	return (
		<>
			{description ? <p className="text-body text-text-muted">{description}</p> : null}
			{(items.length > 1 || hasMore) && (
				<section
					aria-label={t(kernelMessage("renderer.collection-detail.summary"))}
					className="flex flex-wrap items-center gap-x-3 gap-y-1 text-label text-text-muted"
				>
					{items.map((group) => (
						<span key={JSON.stringify([group.ownerPluginId, group.entitySchemaSlug])}>
							{t(
								kernelMessage("renderer.collection-detail.type-count", {
									count: group.count,
									type: typeLabels.get(collectionMemberTypeValue(group)) ?? group.typeLabel,
								}),
							)}
						</span>
					))}
					{hasMore && <span>{t(kernelMessage("renderer.collection-detail.more-types"))}</span>}
				</section>
			)}
		</>
	);
};

/** The page before its collection is known, or after it couldn't be loaded. */
const UnreadCollection = (props: {
	readonly total: number | undefined;
	readonly onRetry: undefined | (() => void);
	readonly header: undefined | CollectionHeaderResult;
	readonly groups: undefined | CollectionMembersAggregateResult;
}) => {
	const t = useT();
	const { search } = usePluginLocation();
	const unnamed =
		props.header === undefined && props.onRetry === undefined
			? null
			: kernelMessage("definition.entity-schema.collection");
	return (
		<PluginScreenFrame
			titleIcon="library"
			meta={<div className="h-10" />}
			title={props.header?.name ?? unnamed}
		>
			{props.onRetry === undefined ? (
				<div className="grid grid-cols-1 gap-5">
					<CollectionSummary header={props.header} groups={props.groups} />
					<ResultsSkeleton
						count={props.total}
						label={t(kernelMessage("common.status.loading"))}
						layout={chosenViewLayout(search, collectionLayouts, "grid")}
					/>
				</div>
			) : (
				<BrowserInlineError
					onRetry={props.onRetry}
					title={t(kernelMessage("renderer.collection-detail.load-failed"))}
				/>
			)}
		</PluginScreenFrame>
	);
};

const CollectionBrowser = ({
	total,
	groups,
	header,
	schemas,
	onReorder,
	identityKey,
	collectionId,
	schemasLoading,
}: {
	readonly total: number;
	readonly identityKey: string;
	readonly collectionId: string;
	readonly onReorder: () => void;
	readonly schemasLoading: boolean;
	readonly header: CollectionHeaderResult;
	readonly schemas: readonly BrowseSchema[];
	readonly groups: CollectionMembersAggregateResult;
}) => {
	const ryot = useRyot();
	const t = useT();
	const openScreen = useHostScreen();
	const reorder = useEntitlement("pro");
	const pluginPages = useRyotQuery(pluginPagesQuery, [
		...new Set(groups.items.flatMap(({ ownerPluginId }) => ownerPluginId ?? [])),
	]);
	const pageActions = collectionPageLinks(collectionId, groups, pluginPages.data ?? []).map(
		(link) => ({
			icon: link.icon,
			label: t(link.label),
			key: `${link.packageId}${link.path}`,
			onSelect: () =>
				ryot.navigation.push({
					search: {},
					path: link.path,
					kind: "plugin-route",
					packageId: link.packageId,
				}),
		}),
	);
	const editCollection = () =>
		openScreen(ryot.screens.editCollection({ collectionId }), (outcome) => {
			if (outcome.kind === "deleted") {
				ryot.navigation.replace({
					kind: "saved-view",
					reference: { kind: "kernel", slug: "collections" },
				});
			}
		});
	const memberDetails = (entityId: string) =>
		openScreen(ryot.screens.addToCollection({ entityId, collectionId }));
	const membershipPropertiesSchema = header?.membershipPropertiesSchema ?? null;
	const fields = { groups, schemas, membershipPropertiesSchema };
	const buildMembers = () => {
		const recipe = collectionMembersRecipe({ fields });
		return {
			recipe,
			key: identityKey,
			controlQuery: createRyotQuery(({ client }) =>
				client.data.describe(
					{ kind: "inline", query: "members", document: recipe.document },
					collectionArguments(collectionId),
				),
			),
			query: createRyotQuery<BrowserQueryInput, CollectionMembersResult>(
				({ client, input: { filter, cursor, searchText, sortChoice } }) =>
					client.data.query(
						recipe,
						{ ...collectionArguments(collectionId), searchText },
						{
							...(filter === null ? {} : { filter }),
							...(sortChoice === "" ? {} : { sort: sortChoice }),
							pages: { members: cursor === null ? {} : { after: cursor } },
						},
					),
				{ cancelOnUnmount: true },
			),
		};
	};
	const [members, setMembers] = useState(buildMembers);
	if (!schemasLoading && members.key !== identityKey) {
		setMembers(buildMembers());
	}
	const controls = useRyotQuery(members.controlQuery, undefined, { keepPrevious: true });
	const sortChoices = controls.data?.sort ?? [];
	const typeLabels = useMemberTypeLabels(groups);
	const filterFields = queryFilterFields(controls.data?.filter ?? []).map((control) => {
		if (control.key === "collections") {
			return Object.assign({}, control, {
				label: t(kernelMessage("renderer.collection-detail.also-in-collection")),
			});
		}
		return control.key === "member-type" && "choices" in control
			? Object.assign({}, control, {
					choices: control.choices.map((choice) =>
						Object.assign({}, choice, { label: typeLabels.get(choice.value) ?? choice.label }),
					),
				})
			: control;
	});
	const typeColumn = collectionMemberTableColumns(membershipPropertiesSchema)[1]?.field;
	if (controls.data === undefined) {
		return (
			<UnreadCollection
				total={total}
				header={header}
				groups={groups}
				onRetry={controls.error ? controls.refetch : undefined}
			/>
		);
	}
	return (
		<EntityBrowserController
			icon="library"
			knownTotal={total}
			defaultLayout="grid"
			query={members.query}
			identityKey={members.key}
			sortChoices={sortChoices}
			filterFields={filterFields}
			layouts={collectionLayouts}
			share={{ id: collectionId, kind: "collection" }}
			defaultSortLabel={t(kernelMessage("renderer.collection-order.label"))}
			errorTitle={t(kernelMessage("renderer.collection-detail.load-failed"))}
			renderSummary={() => <CollectionSummary header={header} groups={groups} />}
			name={header?.name ?? t(kernelMessage("definition.entity-schema.collection"))}
			add={{
				searchesOnline: false,
				label: t(kernelMessage("renderer.collection-detail.add-items")),
				open: () =>
					openScreen(ryot.screens.changeCollectionMembers({ collectionId, kind: "fill" })),
			}}
			count={(client, { filter, searchText }) =>
				client.data.query(
					collectionMembersCountRecipe({ fields }),
					{ ...collectionArguments(collectionId), searchText },
					filter === null ? {} : { filter },
				)
			}
			selection={{
				actions: [addToCollectionAction(ryot), removeFromCollectionAction(ryot, collectionId)],
				readIds: (client, { after, filter, searchText }) =>
					client.data.query(
						collectionMemberIdsRecipe({ fields }),
						{ ...collectionArguments(collectionId), searchText },
						{
							...(filter === null ? {} : { filter }),
							pages: { memberIds: after === undefined ? {} : { after } },
						},
					),
			}}
			menuActions={[
				...pageActions,
				{
					icon: "star",
					key: "reviews",
					label: t(kernelMessage("renderer.collection-detail.reviews")),
					onSelect: () => openScreen(ryot.screens.manageCollectionReviews({ collectionId })),
				},
				{
					key: "reorder",
					onSelect: onReorder,
					icon: "arrow-up-down",
					disabled: !reorder.granted,
					label: entitlementActionLabel(
						t,
						t(kernelMessage("renderer.collection-detail.reorder")),
						"pro",
						reorder.granted,
					),
				},
				{
					key: "edit",
					icon: "pencil",
					onSelect: editCollection,
					label: t(kernelMessage("renderer.collection-detail.edit")),
				},
			]}
			renderResults={(results) => (
				<EntityBrowserResults
					layout={results.layout}
					settled={results.settled}
					sorting={results.sorting}
					selection={results.selection}
					viewContext={{ collectionId }}
					columns={collectionMemberTableColumns(membershipPropertiesSchema)}
					items={results.items.map((item) =>
						Object.assign({}, item, {
							cells: item.cells.map((cell) =>
								cell.key === typeColumn
									? Object.assign({}, cell, {
											value: {
												displayKind: "text" as const,
												value: typeLabels.get(collectionMemberTypeValue(item)) ?? cell.value.value,
											},
										})
									: cell,
							),
						}),
					)}
					renderItemActions={(item) => (
						<IconButton
							size="sm"
							onClick={() => memberDetails(item.entityId)}
							tone={results.layout === "grid" ? "glass" : "ghost"}
							label={t(
								kernelMessage("renderer.collection-detail.member-details", {
									name: item.restriction ?? item.name ?? "",
								}),
							)}
						>
							<AppIcon size="sm" name="library" />
						</IconButton>
					)}
				/>
			)}
		/>
	);
};

const CollectionDetail = ({ collectionId }: { readonly collectionId: string }) => {
	const t = useT();
	const [reordering, setReordering] = useState(false);
	const header = useRyotQuery(headerQuery, collectionId);
	const groups = useRyotQuery(groupsQuery, collectionId);
	const total = useRyotQuery(totalQuery, collectionId);
	const schemas = useRyotQuery(
		browseQuery,
		(groups.data?.items ?? []).map(({ ownerPluginId, entitySchemaSlug }) => ({
			slug: entitySchemaSlug,
			pluginId: ownerPluginId,
		})),
		{ keepPrevious: true },
	);
	if (
		header.data === undefined ||
		groups.data === undefined ||
		total.data === undefined ||
		schemas.data === undefined
	) {
		const failed = [header, groups, total, schemas].filter(({ isError }) => isError);
		return (
			<UnreadCollection
				total={total.data}
				header={header.data}
				groups={groups.data}
				onRetry={failed.length === 0 ? undefined : () => failed.forEach(({ refetch }) => refetch())}
			/>
		);
	}
	const schemaKey = JSON.stringify([
		header.data?.membershipPropertiesSchema ?? null,
		groups.data.items.length > 0,
		schemas.data,
	]);
	const identityKey = JSON.stringify([collectionId, schemaKey]);
	if (reordering) {
		return (
			<CollectionOrder
				collectionId={collectionId}
				onClose={() => setReordering(false)}
				name={header.data?.name ?? t(kernelMessage("definition.entity-schema.collection"))}
			/>
		);
	}
	return (
		<CollectionBrowser
			key={collectionId}
			total={total.data}
			header={header.data}
			groups={groups.data}
			schemas={schemas.data}
			identityKey={identityKey}
			collectionId={collectionId}
			schemasLoading={schemas.isPrevious}
			onReorder={() => setReordering(true)}
		/>
	);
};

export default function CollectionDetailPage() {
	const t = useT();
	const location = usePluginLocation();
	return location.kind !== "entity" ? (
		<PluginScreenFrame title={kernelMessage("definition.entity-schema.collection")}>
			<StatusMessage tone="error">{t(kernelMessage("renderer.view.invalid"))}</StatusMessage>
		</PluginScreenFrame>
	) : (
		<CollectionDetail collectionId={location.entityId} />
	);
}
