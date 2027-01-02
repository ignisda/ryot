export type StyledElement = SVGElement | HTMLElement;

export type Rewound = {
	/** Puts the added children back into the flow and takes the copies out. */
	readonly restore: () => void;
	/** Children that the changes put where they are now, new or moved. */
	readonly added: ReadonlySet<Node>;
	/** Copies standing where removed and moved children were, by the original. */
	readonly copies: ReadonlyMap<Node, Node>;
};

export const isStyled = (node: Node): node is StyledElement =>
	node instanceof HTMLElement || node instanceof SVGElement;

/** A look-alike that nobody can reach or find in the page. */
export const copyOf = (node: Node) => {
	const copy = node.cloneNode(true);
	if (isStyled(copy)) {
		copy.toggleAttribute("inert", true);
		copy.ariaHidden = "true";
		// Drawings refer to their own definitions by id.
		for (const element of [copy, ...copy.querySelectorAll("[id]:not(defs *), [name]")]) {
			element.removeAttribute("id");
			element.removeAttribute("name");
		}
	}
	return copy;
};

function* newestFirst(records: ReadonlyArray<MutationRecord>) {
	for (let index = records.length; index > 0; index--) {
		const record = records[index - 1];
		if (record !== undefined) {
			yield record;
		}
	}
}

/** Puts back what elements emptied themselves of as they left, like charts do. Returns the undo. */
export const refill = (records: ReadonlyArray<MutationRecord>) => {
	const nodes: Node[] = [];
	for (const { target, nextSibling, removedNodes } of newestFirst(records)) {
		for (const node of target.isConnected ? [] : removedNodes) {
			if (node.parentNode === null) {
				target.insertBefore(node, nextSibling?.parentNode === target ? nextSibling : null);
				nodes.push(node);
			}
		}
	}
	return () => {
		for (const node of nodes) {
			node.parentNode?.removeChild(node);
		}
	};
};

/**
 * Lays out a parent's children as they were before `records`. React owns the originals, so copies
 * stand in for the ones that left. Added children only leave the flow: hiding them would take the
 * focus they may just have received.
 */
export const rewindChildren = (
	parent: HTMLElement,
	records: ReadonlyArray<MutationRecord>,
): Rewound => {
	const added = new Set<Node>();
	const copies = new Map<Node, Node>();
	const undo = ({ addedNodes, nextSibling, removedNodes }: MutationRecord) => {
		for (const node of addedNodes) {
			const copy = copies.get(node);
			if (copy === undefined) {
				added.add(node);
			} else {
				parent.removeChild(copy);
				copies.delete(node);
			}
		}
		const following = nextSibling && (copies.get(nextSibling) ?? nextSibling);
		for (const node of removedNodes) {
			const copy = copyOf(node);
			parent.insertBefore(copy, following?.parentNode === parent ? following : null);
			copies.set(node, copy);
		}
	};
	for (const record of newestFirst(records)) {
		undo(record);
	}

	const positions = [...added].flatMap((node) => {
		if (!isStyled(node) || node.parentNode !== parent) {
			return [];
		}
		const { position } = node.style;
		node.style.position = "absolute";
		return [{ node, position }];
	});
	return {
		added,
		copies,
		restore: () => {
			for (const { node, position } of positions) {
				node.style.position = position;
			}
			for (const copy of copies.values()) {
				copy.parentNode?.removeChild(copy);
			}
		},
	};
};
