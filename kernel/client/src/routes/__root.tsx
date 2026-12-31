import "#/styles/app.css";
import { OverlayBackProvider, ViewportProvider } from "@ryot-io/plugin-ui-sdk";
import { createRootRouteWithContext, Outlet, redirect, useRouter } from "@tanstack/react-router";
import { Effect } from "effect";

import type { clientLoginFor } from "#/api/login";
import { useRemoteDeletionCleanup } from "#/modules/auth/remote-deletion";
import { DeviceLifecycle } from "#/modules/device/lifecycle";
import { KernelI18nProvider } from "#/modules/i18n/provider";
import type { I18nStore } from "#/modules/i18n/store";
import type { BackInterceptors } from "#/modules/navigation/back-interceptors";
import { MainViewProvider } from "#/modules/navigation/main-view";
import { isNativePlatform } from "#/modules/navigation/native-navigation";
import { PageTitleProvider } from "#/modules/navigation/page-title";
import { SkipToContentLink } from "#/modules/navigation/skip-link";
import { BackClosesOverlays } from "#/modules/navigation/step-back";
import { ServerService } from "#/modules/server/service";
import { useIsDesktop } from "#/modules/shell/breakpoint";
import { LoadingScreen } from "#/modules/shell/loading-screen";
import { useSafeAreaInsets } from "#/modules/shell/safe-area";
import { bottomBar } from "#/modules/theme/bottom-bar";
import { ThemeController } from "#/modules/theme/controller";
import type { ThemeStore } from "#/modules/theme/store";
import { paintSystemBars } from "#/modules/theme/system-bars";
import type { ClientRuntime } from "#/runtime";

export type RouterContext = {
	readonly i18n: I18nStore;
	readonly theme: ThemeStore;
	readonly runtime: ClientRuntime;
	readonly hostedOAuthQuery: () => string;
	readonly backInterceptors: BackInterceptors;
	readonly getLogin: ReturnType<typeof clientLoginFor>;
};

export const Route = createRootRouteWithContext<RouterContext>()({
	component: RootComponent,
	pendingComponent: LoadingRyot,
	search: {
		middlewares: [
			({ next, search }) => {
				const result = next(search);
				return "app" in search && typeof search.app === "string"
					? { ...result, app: search.app }
					: result;
			},
		],
	},
	beforeLoad: ({ context, location }) =>
		isNativePlatform() && location.pathname !== "/update-required"
			? context.runtime.runPromise(
					Effect.gen(function* () {
						const server = yield* Effect.flatMap(ServerService, (service) => service.selected);
						if (server === null) {
							return;
						}
						const compatibility = yield* Effect.flatMap(ServerService, (service) =>
							service.compatibility(server),
						);
						if (compatibility !== undefined && compatibility.code !== "compatible") {
							throw redirect({
								replace: true,
								to: "/update-required",
								search: { redirect: location.href },
							});
						}
					}),
				)
			: undefined,
});

// This replaces the root component, so it brings its own providers. After a redirect it can render
// before the root match has its route context, so it reads the context from the router.
function LoadingRyot() {
	const { i18n } = useRouter().options.context;
	return (
		<KernelI18nProvider store={i18n}>
			<PageTitleProvider>
				<LoadingScreen />
			</PageTitleProvider>
		</KernelI18nProvider>
	);
}

function RootComponent() {
	const { i18n, theme, runtime, backInterceptors } = Route.useRouteContext();
	const compact = !useIsDesktop();
	const { safeAreaBottom } = useSafeAreaInsets();
	useRemoteDeletionCleanup(runtime);
	return (
		<KernelI18nProvider store={i18n}>
			<OverlayBackProvider adapter={backInterceptors}>
				<ViewportProvider compact={compact} safeAreaBottom={safeAreaBottom}>
					<BackClosesOverlays />
					<PageTitleProvider>
						<DeviceLifecycle runtime={runtime} />
						<SkipToContentLink />
						<ThemeController
							theme={theme}
							runtime={runtime}
							bottomBar={bottomBar}
							paintSystemBars={paintSystemBars}
						/>
						<MainViewProvider>
							<Outlet />
						</MainViewProvider>
					</PageTitleProvider>
				</ViewportProvider>
			</OverlayBackProvider>
		</KernelI18nProvider>
	);
}
