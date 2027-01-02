import type { Message } from "@ryot-io/i18n/message";
import { useT } from "@ryot-io/i18n/react";
import { kernelMessage } from "@ryot-io/kernel-messages/message";
import { Dialog, RowGroup } from "@ryot-io/plugin-ui-sdk";
import { AppIcon } from "@ryot-io/plugin-ui-sdk/icon";
import { useNavigate } from "@tanstack/react-router";

import { activateLink } from "#/modules/navigation/link-activation";
import {
	NAVIGATION_EDITOR_HREF,
	useOpenNavigationEditor,
} from "#/modules/shell/navigation-editor/open";

const CREATE_TRACKER_HREF = "/trackers/new";

const CHOOSE_PAGES_HREF = `${NAVIGATION_EDITOR_HREF}?section=add`;

export function AddTrackerDialog(props: { readonly onClose: () => void }) {
	const t = useT();
	const navigate = useNavigate();
	const openEditor = useOpenNavigationEditor();
	return (
		<Dialog
			onClose={props.onClose}
			closeLabel={t(kernelMessage("common.action.close"))}
			title={t(kernelMessage("client.trackers.add.title"))}
		>
			<RowGroup>
				<ul className="divide-y divide-border">
					<Choice
						icon="plus"
						href={CREATE_TRACKER_HREF}
						title={kernelMessage("client.trackers.add.create")}
						onOpen={() => void navigate({ href: CREATE_TRACKER_HREF })}
						description={kernelMessage("client.trackers.add.create.description")}
					/>
					<Choice
						icon="layers-3"
						href={CHOOSE_PAGES_HREF}
						title={kernelMessage("client.trackers.add.existing")}
						description={kernelMessage("client.trackers.add.existing.description")}
						onOpen={() => {
							props.onClose();
							openEditor("add");
						}}
					/>
				</ul>
			</RowGroup>
		</Dialog>
	);
}

function Choice(props: {
	readonly icon: string;
	readonly href: string;
	readonly title: Message;
	readonly onOpen: () => void;
	readonly description: Message;
}) {
	const t = useT();
	return (
		<li>
			<a
				href={props.href}
				onClick={activateLink(props.onOpen)}
				className="flex min-h-14 items-center gap-4 px-4 py-3 transition-colors duration-100 hover:bg-hover motion-reduce:transition-none"
			>
				<AppIcon name={props.icon} className="shrink-0 text-text-muted" />
				<span className="grid min-w-0 flex-1">
					<span className="text-body font-medium text-text">{t(props.title)}</span>
					<span className="text-label text-text-muted">{t(props.description)}</span>
				</span>
				<AppIcon name="chevron-right" className="shrink-0 text-text-muted" />
			</a>
		</li>
	);
}
