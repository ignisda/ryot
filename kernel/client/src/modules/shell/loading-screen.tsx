import { useT } from "@ryot-io/i18n/react";
import { kernelMessage } from "@ryot-io/kernel-messages/message";

import { usePageTitle } from "#/modules/navigation/page-title";
import { mainContentProps } from "#/modules/navigation/skip-link";

export function LoadingScreen() {
	const t = useT();
	const title = t(kernelMessage("client.route.authenticated.loading"));
	usePageTitle(title);
	return (
		<main {...mainContentProps} className="grid min-h-dvh place-content-center px-6 text-center">
			<div role="status">
				<h1 className="text-heading font-semibold text-text">{title}</h1>
			</div>
		</main>
	);
}
