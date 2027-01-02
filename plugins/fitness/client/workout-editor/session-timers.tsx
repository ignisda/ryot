import { useRyotSchedule, useT } from "@ryot-io/plugin-client-sdk/react";
import {
	Badge,
	Button,
	Card,
	ChipButton,
	formatClock,
	IconButton,
	ProgressBar,
} from "@ryot-io/plugin-ui-sdk";
import { AppIcon } from "@ryot-io/plugin-ui-sdk/icon";
import clsx from "clsx";

import type { WorkoutEditorDraft } from "../../shared/workout-editor-draft";
import { type FitnessText, useFitnessMessages } from "../messages";
import { setTitles } from "../set-lots";
import { joinMeta } from "../workout/format";
import { allSetsDone, finalRest, workoutProgressTarget } from "./actions";
import { focusOccurrence } from "./draft-ops";
import {
	activeDurationSeconds,
	pauseCountdown,
	remainingSeconds,
	resumeCountdown,
	shiftCountdown,
	stopwatchSeconds,
} from "./timers";
import type { EditorModel } from "./use-editor-model";

type CountdownKey = "restCountdown" | "executionCountdown";
type Countdown = NonNullable<WorkoutEditorDraft["restCountdown"]>;

type TimerProps = { readonly editor: EditorModel; readonly draft: WorkoutEditorDraft };

const timeClass = (dock: boolean) =>
	clsx("font-display tabular-nums", dock ? "text-metric" : "text-timer");

const upNext = (text: FitnessText, { draft, editor }: TimerProps) => {
	const target = workoutProgressTarget(draft);
	if (target === undefined) {
		return undefined;
	}
	const { set, occurrence } = target;
	const titles = setTitles(
		text,
		occurrence.sets.map(({ setLot }) => setLot),
	);
	return {
		title: titles[occurrence.sets.indexOf(set)] ?? "",
		name: editor.exercises.names.get(occurrence.exerciseId) ?? text("client.editor.exercise"),
		jump: () => {
			editor.actions.change((current) =>
				focusOccurrence(current, occurrence.clientId, set.clientId),
			);
			editor.scrollTo(`set-${set.clientId}`, `occurrence-${occurrence.clientId}`);
		},
	};
};

function PendingRestPrompt(props: {
	readonly seconds: number;
	readonly disabled: boolean;
	readonly onSkipRest: () => void;
	readonly onStartRest: () => void;
}) {
	const text = useFitnessMessages();
	return (
		<div
			role="status"
			className="flex flex-wrap items-center gap-2"
			aria-label={text("client.timers.rest-prompt")}
		>
			<div className="min-w-0 flex-1">
				<p className="text-label font-semibold text-success">
					{text("client.timers.set-completed")}
				</p>
				<p className="text-body font-semibold">
					{text("client.timers.rest-for", { time: formatClock(props.seconds) })}
				</p>
			</div>
			<Button variant="ghost" disabled={props.disabled} onClick={props.onSkipRest}>
				{text("client.timers.skip-rest")}
			</Button>
			<Button disabled={props.disabled} onClick={props.onStartRest}>
				{text("client.timers.start-rest")}
			</Button>
		</div>
	);
}

function StopwatchControls({ draft, editor }: TimerProps) {
	const text = useFitnessMessages();
	const { clock, status } = editor;
	const running = draft.stopwatchStartedAt !== undefined;
	const seconds = stopwatchSeconds(draft, clock.now);
	return (
		<div className="flex items-center gap-2">
			<div className="min-w-0 flex-1">
				<p className="text-label font-semibold text-text-muted">
					{text("client.timers.stopwatch")}
				</p>
				<p
					role="timer"
					aria-label={text("client.timers.stopwatch")}
					className="text-heading font-semibold tabular-nums"
				>
					{formatClock(seconds)}
				</p>
			</div>
			<IconButton
				tone="filled"
				disabled={status.locked}
				onClick={clock.toggleStopwatch}
				label={
					running ? text("client.timers.pause-stopwatch") : text("client.timers.start-stopwatch")
				}
			>
				<AppIcon size="lg" name={running ? "pause" : "play"} />
			</IconButton>
			<Button
				size="sm"
				variant="ghost"
				onClick={clock.resetStopwatch}
				disabled={status.locked || seconds === 0}
			>
				{text("client.timers.reset-stopwatch")}
			</Button>
		</div>
	);
}

function CountdownBlock(props: {
	readonly dock: boolean;
	readonly heading: string;
	readonly kind: CountdownKey;
	readonly editor: EditorModel;
	readonly countdown: Countdown;
	readonly jump?: undefined | (() => void);
}) {
	const text = useFitnessMessages();
	const schedule = useRyotSchedule();
	const { countdown } = props;
	const { clock, actions } = props.editor;
	const disabled = props.editor.status.locked;
	const rest = props.kind === "restCountdown";
	const paused = countdown.pausedRemainingSeconds !== undefined;
	const remaining = remainingSeconds(countdown, clock.now);
	const total = countdown.durationSeconds;
	const toggle = () =>
		actions.change(
			(draft) =>
				(paused ? resumeCountdown : pauseCountdown)(
					draft,
					props.kind,
					schedule.now(),
					countdown.clientId,
				).draft,
		);
	const shift = (seconds: number) =>
		actions.change((draft) =>
			shiftCountdown(draft, props.kind, countdown.clientId, seconds, schedule.now()),
		);
	const skip = () => actions.change((draft) => ({ ...draft, [props.kind]: undefined }));
	return (
		<div className="grid min-w-0 grid-cols-1 gap-2">
			<div className="flex min-w-0 items-center gap-2">
				<div className="min-w-0 flex-1">
					<p
						className={clsx(
							"line-clamp-2 text-label font-semibold [overflow-wrap:anywhere]",
							rest ? "text-accent-text" : "text-info",
						)}
					>
						{props.jump ? (
							<button type="button" onClick={props.jump} className="block w-full text-left">
								{props.heading}
							</button>
						) : (
							props.heading
						)}
					</p>
					<p className={timeClass(props.dock)}>
						<span
							role="timer"
							aria-label={
								rest
									? text("client.timers.rest-remaining")
									: text("client.timers.execution-remaining")
							}
						>
							{formatClock(remaining)}
						</span>
						<span className="text-body font-medium text-text-muted">
							{" "}
							{text("client.timers.of-total", { total: formatClock(total) })}
						</span>
					</p>
				</div>
				{props.dock ? (
					<IconButton
						tone="filled"
						onClick={toggle}
						disabled={disabled}
						label={text("client.timers.toggle", {
							action: paused ? "resume" : "pause",
							subject: rest ? "rest" : "set_timer",
						})}
					>
						<AppIcon size="lg" name={paused ? "play" : "pause"} />
					</IconButton>
				) : null}
				{props.dock && !rest ? (
					<Button disabled={disabled} onClick={actions.finishExecution}>
						{text("client.timers.complete-set")}
					</Button>
				) : null}
			</div>
			<ProgressBar
				max={total}
				value={total - remaining}
				tone={rest ? "accent" : "info"}
				fillClassName="duration-1000 ease-linear"
				label={rest ? text("client.timers.rest-progress") : text("client.timers.timer-progress")}
			/>
			<div
				className={clsx("flex flex-wrap items-center gap-1.5", props.dock && "*:min-w-0 *:flex-1")}
			>
				{props.dock ? null : (
					<Button size="sm" onClick={toggle} variant="secondary" disabled={disabled}>
						<AppIcon name={paused ? "play" : "pause"} />
						{paused ? text("client.timers.resume") : text("client.timers.pause")}
					</Button>
				)}
				{rest ? (
					<Button
						size="sm"
						variant="secondary"
						disabled={disabled}
						onClick={() => shift(-15)}
						aria-label={text("client.timers.subtract")}
					>
						{text("client.timers.minus-15")}
					</Button>
				) : null}
				<Button
					size="sm"
					variant="secondary"
					disabled={disabled}
					onClick={() => shift(15)}
					aria-label={text("client.timers.add")}
				>
					{text("client.timers.plus-15")}
				</Button>
				<Button size="sm" onClick={skip} variant="ghost" disabled={disabled}>
					{rest ? text("client.timers.skip-rest") : text("client.timers.cancel-timer")}
				</Button>
				{!props.dock && !rest ? (
					<Button
						size="sm"
						className="ml-auto"
						disabled={disabled}
						onClick={actions.finishExecution}
					>
						{text("client.timers.complete-set")}
					</Button>
				) : null}
			</div>
		</div>
	);
}

const activeTimer = (text: FitnessText, props: TimerProps, dock: boolean) => {
	const { draft, editor } = props;
	if (draft.executionCountdown !== undefined) {
		const countdown = draft.executionCountdown;
		return (
			<CountdownBlock
				dock={dock}
				editor={editor}
				countdown={countdown}
				kind="executionCountdown"
				heading={text("client.timers.working", {
					state: countdown.pausedRemainingSeconds === undefined ? "running" : "paused",
					name: editor.exercises.names.get(countdown.exerciseId) ?? text("client.editor.exercise"),
				})}
			/>
		);
	}
	if (draft.pendingRest !== undefined) {
		return (
			<PendingRestPrompt
				disabled={editor.status.locked}
				seconds={draft.pendingRest.seconds}
				onSkipRest={editor.actions.skipRest}
				onStartRest={editor.actions.startRest}
			/>
		);
	}
	if (draft.restCountdown !== undefined) {
		const countdown = draft.restCountdown;
		const next = upNext(text, props);
		const state = countdown.pausedRemainingSeconds === undefined ? "running" : "paused";
		return (
			<CountdownBlock
				dock={dock}
				editor={editor}
				jump={next?.jump}
				kind="restCountdown"
				countdown={countdown}
				heading={
					next === undefined
						? text("client.timers.resting", { state })
						: text("client.timers.resting-next", { state, next: next.name })
				}
			/>
		);
	}
	return allSetsDone(draft) ? <CompletedWorkout dock={dock} {...props} /> : undefined;
};

const timerStateKey = (draft: WorkoutEditorDraft) => {
	if (draft.executionCountdown !== undefined) {
		return `execution:${draft.executionCountdown.clientId}`;
	}
	if (draft.pendingRest !== undefined) {
		return `prompt:${draft.pendingRest.setId}`;
	}
	if (draft.restCountdown !== undefined) {
		return `rest:${draft.restCountdown.clientId}`;
	}
	return allSetsDone(draft) ? "done" : "idle";
};

export function RailTimers(props: TimerProps & { readonly startedAt: string | undefined }) {
	const text = useFitnessMessages();
	const { draft, editor } = props;
	const { clock, status } = editor;
	const paused = draft.activeDurationStartedAt === undefined;
	const active = activeTimer(text, props, false);
	return (
		<>
			<Card className="grid gap-2.5 p-3.5">
				<div className="flex items-center gap-2">
					{paused ? <Badge variant="warning">{text("client.timers.paused")}</Badge> : null}
					<span className="flex-1" />
					{props.startedAt === undefined ? null : (
						<span className="text-label text-text-muted">
							{text("client.home.draft-started", { time: props.startedAt })}
						</span>
					)}
				</div>
				<p
					role="timer"
					className="font-display text-timer tabular-nums"
					aria-label={text("client.workout.active-duration")}
				>
					{formatClock(activeDurationSeconds(draft, clock.now) ?? 0)}
				</p>
				<Button size="sm" variant="secondary" disabled={status.locked} onClick={clock.togglePause}>
					<AppIcon name={paused ? "play" : "pause"} />
					{paused ? text("client.home.draft-live-resume") : text("client.editor.pause")}
				</Button>
			</Card>
			<Card className="p-3.5">
				<div className="min-w-0" key={timerStateKey(draft)}>
					{active ?? <StopwatchControls draft={draft} editor={editor} />}
				</div>
			</Card>
			{active === undefined ? null : (
				<Card className="p-3.5">
					<StopwatchControls draft={draft} editor={editor} />
				</Card>
			)}
		</>
	);
}

export function DockTimers(props: TimerProps) {
	const t = useT();
	const text = useFitnessMessages();
	const { draft, editor } = props;
	const { clock, status } = editor;
	const active = activeTimer(text, props, true);
	if (active !== undefined) {
		return (
			<div className="min-w-0" key={timerStateKey(draft)}>
				{active}
			</div>
		);
	}
	const running = draft.stopwatchStartedAt !== undefined;
	const stopwatch = stopwatchSeconds(draft, clock.now);
	const next = upNext(text, props);
	return (
		<div className="min-w-0" key={timerStateKey(draft)}>
			<div className="flex items-center gap-2">
				{running || stopwatch > 0 ? (
					<ChipButton
						className="tabular-nums"
						disabled={status.locked}
						onClick={clock.toggleStopwatch}
						icon={<AppIcon name={running ? "pause" : "timer"} />}
						aria-label={text("client.timers.stopwatch-toggle", {
							time: formatClock(stopwatch),
							action: running ? "pause" : "resume",
						})}
					>
						{formatClock(stopwatch)}
					</ChipButton>
				) : null}
				{next === undefined ? (
					<span className="flex-1" />
				) : (
					<button type="button" onClick={next.jump} className="min-w-0 flex-1 py-0.5 text-left">
						<span className="block text-label text-text-muted">
							{text("client.timers.up-next")}
						</span>
						<span className="block truncate text-body font-semibold">
							{joinMeta(t, [next.name, next.title])}
						</span>
					</button>
				)}
				<Button
					variant="secondary"
					disabled={status.locked}
					onClick={() => editor.overlays.open("picker")}
				>
					<AppIcon name="plus" />
					{text("client.editor.exercise")}
				</Button>
			</div>
		</div>
	);
}

function CompletedWorkout({ dock, draft, editor }: TimerProps & { readonly dock: boolean }) {
	const text = useFitnessMessages();
	return (
		<div className="flex flex-wrap items-center gap-2">
			<span className="flex-1 text-body font-semibold text-success">
				{text("client.timers.all-done")}
			</span>
			{finalRest(draft) === undefined ? null : (
				<Button
					size="sm"
					variant="secondary"
					disabled={editor.status.locked}
					onClick={editor.actions.startRest}
				>
					{text("client.timers.start-rest")}
				</Button>
			)}
			{dock ? (
				<Button disabled={editor.status.saveBlocked} onClick={() => editor.overlays.open("finish")}>
					{text("client.editor.finish")}
				</Button>
			) : null}
		</div>
	);
}
