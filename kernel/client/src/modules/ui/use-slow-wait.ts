import { useRyotSchedule } from "@ryot-io/plugin-client-sdk/react";
import { useEffect, useState } from "react";

/** Whether a wait has lasted long enough to say so. Most are over before a dialog could open. */
export const useSlowWait = (waiting: boolean) => {
	const schedule = useRyotSchedule();
	const [slow, setSlow] = useState(false);
	useEffect(() => {
		if (!waiting) {
			return undefined;
		}
		const cancel = schedule.after(400, () => setSlow(true));
		return () => {
			cancel();
			setSlow(false);
		};
	}, [schedule, waiting]);
	return waiting && slow;
};
