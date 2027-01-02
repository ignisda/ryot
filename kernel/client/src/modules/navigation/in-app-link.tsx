import { useNavigate } from "@tanstack/react-router";
import type { ComponentProps } from "react";

import { activateLink } from "./link-activation";

/** A link to another of the app's screens that opens it without loading the app again. */
export function InAppLink(props: ComponentProps<"a"> & { readonly href: string }) {
	const navigate = useNavigate();
	return <a {...props} onClick={activateLink(() => navigate({ href: props.href }))} />;
}
