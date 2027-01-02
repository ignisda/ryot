import type { ClientSectionSlot } from "@ryot-io/contract/modules/plugins/manifest/client";
import type { PluginIdentityReference } from "@ryot-io/contract/modules/plugins/references";
import type { PluginId } from "@ryot-io/contract/schema/brands";
import type { Message } from "@ryot-io/i18n/message";
import { useT } from "@ryot-io/i18n/react";
import { kernelMessage } from "@ryot-io/kernel-messages/message";
import { Skeleton, StatusMessage } from "@ryot-io/plugin-ui-sdk";
import { Effect, Schema } from "effect";
import {
	Component,
	type ComponentType,
	createContext,
	type ReactNode,
	useContext,
	useEffect,
	useEffectEvent,
	useState,
} from "react";

import type { AnalyticsSectionProps } from "../analytics/sections";
import type { HomeSectionProps } from "../home/sections";
import { useRyotSchedule } from "../queries/provider";

export type LocalPluginReference = Extract<PluginIdentityReference, { readonly kind: "local" }>;

export type ClientSections = {
	readonly [Slot in ClientSectionSlot]?: readonly ClientSectionRegistration<SectionProps[Slot]>[];
};

export type ClientSectionRegistration<Props> = {
	readonly slug: string;
	readonly icon: string;
	readonly name: Message;
	readonly ownerPluginId: PluginId;
	readonly load: null | (() => Promise<ComponentType<Props>>);
};

type SectionProps = { readonly home: HomeSectionProps; readonly analytics: AnalyticsSectionProps };

class ClientSectionLoadError extends Schema.TaggedError<
	ClientSectionLoadError,
	{ readonly brand: unique symbol }
>()("ClientSectionLoadError", { cause: Schema.Unknown }) {}

const ClientSectionsContext = createContext<ClientSections>({});

export const ClientSectionsProvider = ({
	children,
	sections,
}: {
	readonly children: ReactNode;
	readonly sections: ClientSections;
}) => <ClientSectionsContext.Provider value={sections}>{children}</ClientSectionsContext.Provider>;

export const useClientSections = <Slot extends ClientSectionSlot>(slot: Slot) =>
	useContext(ClientSectionsContext)[slot] ?? [];

export const sectionReference = ({
	ownerPluginId,
}: {
	readonly ownerPluginId: PluginId;
}): LocalPluginReference => ({ kind: "local", pluginId: ownerPluginId });

class SectionBoundary extends Component<
	{
		readonly retry: () => void;
		readonly children: ReactNode;
		readonly resetKey: string | undefined;
	},
	{ readonly failed: boolean; readonly resetKey: string | undefined }
> {
	override state = { failed: false, resetKey: this.props.resetKey };
	static getDerivedStateFromError() {
		return { failed: true };
	}
	static getDerivedStateFromProps(
		{ resetKey }: { readonly resetKey: string | undefined },
		state: { readonly resetKey: string | undefined },
	) {
		return resetKey === state.resetKey ? null : { resetKey, failed: false };
	}
	override render() {
		return this.state.failed ? <SectionFailure retry={this.props.retry} /> : this.props.children;
	}
}

const SectionFailure = ({ retry }: { readonly retry: () => void }) => {
	const t = useT();
	return (
		<StatusMessage
			tone="error"
			action={{ onClick: retry, label: t(kernelMessage("common.action.try-again")) }}
		>
			{t(kernelMessage("sdk.section.failed"))}
		</StatusMessage>
	);
};

type LoadedSection<Props> =
	| { readonly state: "loading" }
	| { readonly state: "failed"; readonly resetKey: string | undefined }
	| { readonly state: "ready"; readonly component: ComponentType<Props> };

const SectionContent = <Props extends object>({
	props,
	retry,
	resetKey,
	placeholder,
	registration,
}: {
	readonly props: Props;
	readonly retry: () => void;
	readonly placeholder: ReactNode;
	readonly resetKey: string | undefined;
	readonly registration: ClientSectionRegistration<Props>;
}) => {
	const t = useT();
	const schedule = useRyotSchedule();
	const [loaded, setLoaded] = useState<LoadedSection<Props>>({ state: "loading" });
	const fail = useEffectEvent(() => setLoaded({ resetKey, state: "failed" }));
	if (loaded.state === "failed" && loaded.resetKey !== resetKey) {
		setLoaded({ state: "loading" });
	}
	const failed = loaded.state === "failed";
	useEffect(() => {
		const load = registration.load;
		if (load === null || failed) {
			return undefined;
		}
		return schedule.run(
			Effect.tryPromise({
				try: load,
				catch: (cause) => new ClientSectionLoadError({ cause }),
			}).pipe(
				Effect.match({
					onFailure: () => fail(),
					onSuccess: (component) => setLoaded({ component, state: "ready" }),
				}),
			),
			() => undefined,
		);
	}, [failed, registration, schedule]);
	if (registration.load === null) {
		return (
			<StatusMessage tone="pending">{t(kernelMessage("sdk.section.unavailable"))}</StatusMessage>
		);
	}
	if (loaded.state === "loading") {
		return (
			<div role="status" aria-label={t(kernelMessage("sdk.section.loading"))}>
				{placeholder ?? <Skeleton className="h-44 rounded-xl" />}
			</div>
		);
	}
	if (loaded.state === "failed") {
		return <SectionFailure retry={retry} />;
	}
	const Section = loaded.component;
	return <Section {...props} />;
};

export const ClientSection = <Props extends object>({
	props,
	resetKey,
	placeholder,
	registration,
}: {
	readonly props: Props;
	/** A change gives a failed section another go; a working one stays mounted. */
	readonly resetKey?: string;
	readonly placeholder?: ReactNode;
	readonly registration: ClientSectionRegistration<Props>;
}) => {
	const [attempt, setAttempt] = useState(0);
	const retry = () => setAttempt((value) => value + 1);
	return (
		<SectionBoundary key={attempt} retry={retry} resetKey={resetKey}>
			<SectionContent
				props={props}
				retry={retry}
				resetKey={resetKey}
				placeholder={placeholder}
				registration={registration}
			/>
		</SectionBoundary>
	);
};
