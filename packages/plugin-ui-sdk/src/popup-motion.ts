import { useState } from "react";

/**
 * The quick fade every menu, picker and tooltip opens and closes with. A tooltip that follows its
 * neighbour's shows at once.
 */
export const popupFadeClass =
	"transition-opacity duration-100 ease-out data-ending-style:opacity-0 data-starting-style:opacity-0 data-[instant=delay]:transition-none motion-reduce:transition-none";

/** What a popup last showed while open, for it to keep while it fades. */
export const useLastOpen = <Value>(open: boolean, value: Value) => {
	const [last, setLast] = useState(value);
	if (open && last !== value) {
		setLast(value);
	}
	return open ? value : last;
};
