import { expect, it } from "bun:test";

import { copyOf, refill, rewindChildren } from "./rewind-children";

const texts = (nodes: Iterable<Node>) => [...nodes].map(({ textContent }) => textContent).join("");

const element = (text: string) => {
	const created = document.createElement("p");
	created.textContent = text;
	return created;
};

/** The children in the flow, as they were before `change` and as they are after it. */
const rewound = (change: (parent: HTMLElement, child: (text: string) => Element) => void) => {
	const parent = document.createElement("div");
	const children = new Map(["a", "b", "c", "d"].map((text) => [text, element(text)]));
	parent.append(...children.values());
	const observer = new MutationObserver(() => undefined);
	observer.observe(parent, { childList: true });
	change(parent, (text) => children.get(text) ?? element(text));
	const after = texts(parent.children);
	const { copies, restore } = rewindChildren(parent, observer.takeRecords());
	const before = texts(
		[...parent.children].filter(
			(child) => !(child instanceof HTMLElement && child.style.position === "absolute"),
		),
	);
	const left = new Set(
		[...copies.keys()]
			.filter((node) => node.parentNode === null)
			.map(({ textContent }) => textContent),
	);
	restore();
	expect(texts(parent.children)).toBe(after);
	expect(
		[...parent.children].some(
			(child) => child.hasAttribute("style") && child.getAttribute("style") !== "",
		),
	).toBe(false);
	return { left, before };
};

it("lays the children out as they were before a commit", () => {
	expect(
		rewound((parent, child) => {
			child("b").remove();
			child("c").remove();
		}),
	).toEqual({ before: "abcd", left: new Set(["b", "c"]) });
	expect(rewound((parent, child) => child("b").replaceWith(element("new")))).toEqual({
		before: "abcd",
		left: new Set(["b"]),
	});
	expect(
		rewound((parent, child) => {
			parent.insertBefore(child("d"), child("a"));
			parent.insertBefore(child("b"), null);
			child("a").remove();
			parent.append(element("new"));
		}),
	).toEqual({ before: "abcd", left: new Set(["a"]) });
	expect(
		rewound((parent) => {
			const passing = element("passing");
			parent.prepend(passing);
			passing.remove();
		}),
	).toEqual({ before: "abcd", left: new Set([]) });
	expect(rewound((parent) => parent.replaceChildren())).toEqual({
		before: "abcd",
		left: new Set(["a", "b", "c", "d"]),
	});
});

it("copies an element as it was before it emptied itself on leaving", () => {
	const parent = document.createElement("div");
	const chart = element("");
	chart.append(element("axis"), element("bars"));
	parent.append(chart);
	document.body.append(parent);
	const observer = new MutationObserver(() => undefined);
	observer.observe(parent, { subtree: true, childList: true });
	chart.replaceChildren();
	chart.remove();
	const records = observer.takeRecords();
	const empty = refill(records);
	const { copies, restore } = rewindChildren(
		parent,
		records.filter(({ target }) => target === parent),
	);
	empty();
	expect(texts(copies.values())).toBe("axisbars");
	expect(chart.childNodes.length).toBe(0);
	restore();
	parent.remove();
});

it("keeps the definitions a copied drawing paints with", () => {
	const drawing = document.createElement("div");
	drawing.innerHTML =
		'<svg id="drawing"><defs><linearGradient id="flame"/></defs><path fill="url(#flame)"/></svg>';
	const copy = copyOf(drawing);
	expect(
		[...(copy instanceof Element ? copy.querySelectorAll("[id]") : [])].map(({ id }) => id),
	).toEqual(["flame"]);
});
