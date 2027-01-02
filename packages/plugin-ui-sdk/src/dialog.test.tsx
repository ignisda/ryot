import { describe, expect, it } from "bun:test";

import { testText } from "@ryot-io/kernel-messages/testing";
import { fireEvent, screen } from "@testing-library/react";

import { Dialog, DialogFlow } from "./dialog";
import { render } from "./i18n.test-support";
import { ViewportProvider } from "./viewport";

const renderSheet = (props: { readonly onClose: () => void; readonly dismissible: boolean }) =>
	render(
		<ViewportProvider compact safeAreaBottom={34}>
			<Dialog
				onClose={props.onClose}
				title={testText("Entry 1")}
				dismissible={props.dismissible}
				closeLabel={testText("Close entry")}
				footer={<button type="button">Done</button>}
			>
				<p>Entry options</p>
			</Dialog>
		</ViewportProvider>,
	);

describe("Dialog on a compact screen", () => {
	it("closes on Escape when dismissible", () => {
		const closes: Array<string> = [];
		renderSheet({ dismissible: true, onClose: () => closes.push("close") });

		fireEvent.keyDown(screen.getByRole("dialog", { name: "Entry 1" }), { key: "Escape" });
		expect(closes).toEqual(["close"]);
	});

	it("stays open on Escape when not dismissible", () => {
		const closes: Array<string> = [];
		renderSheet({ dismissible: false, onClose: () => closes.push("close") });

		fireEvent.keyDown(screen.getByRole("dialog", { name: "Entry 1" }), { key: "Escape" });
		expect(closes).toEqual([]);
		expect(screen.getByRole("dialog", { name: "Entry 1" })).toBeTruthy();
	});
});

describe("DialogFlow", () => {
	it("keeps one dialog open as its steps change, each closing itself", () => {
		const closes: Array<string> = [];
		const flow = (name: string) => (
			<ViewportProvider compact safeAreaBottom={34}>
				<DialogFlow>
					<Dialog
						key={name}
						title={testText(name)}
						onClose={() => closes.push(name)}
						closeLabel={testText("Close step")}
					>
						<p>{name} options</p>
					</Dialog>
				</DialogFlow>
			</ViewportProvider>
		);
		const view = render(flow("Step 1"));
		const dialog = screen.getByRole("dialog");
		view.rerender(flow("Step 2"));

		expect(screen.getByRole("dialog", { name: "Step 2" })).toBe(dialog);
		fireEvent.keyDown(dialog, { key: "Escape" });
		expect(closes).toEqual(["Step 2"]);
	});
});
