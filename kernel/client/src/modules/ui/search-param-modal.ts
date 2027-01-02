import { useRef } from "react";

import { useStepBack } from "#/modules/navigation/step-back";

/**
 * A settings overlay whose open state lives in the URL: opening pushes an entry, and every close
 * affordance pops the one it pushed, falling back to a replace when the overlay was entered
 * directly.
 */
export function useSearchParamModal<Target extends readonly unknown[] = []>(input: {
	readonly close: () => void;
	readonly open: (...target: Target) => void;
}) {
	const stepBack = useStepBack();
	const pushed = useRef(false);

	return {
		open: (...target: Target) => {
			pushed.current = true;
			input.open(...target);
		},
		close: () => {
			if (pushed.current) {
				pushed.current = false;
				stepBack(input.close);
				return;
			}
			input.close();
		},
	};
}
