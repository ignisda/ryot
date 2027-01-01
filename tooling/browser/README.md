# Browser

`bun browser <command>` passes each command to [`agent-browser`](https://github.com/vercel-labs/agent-browser),
with one browser session per worktree. The [verify skill](../../.agents/skills/verify/SKILL.md) says
how to use it.

Commands that act like a person (clicks, key presses, Back) are also recorded, so an agent sees what
happens between two screens:

1. `probe.ts` runs in every frame of the page, including plugin frames. On each animation frame it
   notes where open menus and dialogs are, which parts came or went without moving or fading, and
   which fade in over something still fading out. It also collects layout shifts and stalls, and
   when the page hides a frame, because a plugin can't tell that its closing sheet is out of sight.
2. `record.ts` installs the probe, runs the action and reads the probes until nothing has moved or
   loaded for half a second, at most ten seconds. It reads them all along, because a frame that goes
   away takes its measurements with it.
3. `report.ts` turns the measurements into findings. It also compares whole frames from Chrome's
   screencast, which is the only way to see a flash or an empty screen between two documents.
4. `strip.ts` draws the frames that matter into one picture in `tmp/browser/motion`, cropped to the
   part that changed.

A part that changes at once counts only within 300 ms of the action, because later changes are data
arriving, and not when the address changes, because pages replace each other at once.

`e2e/src/browser/motion.test.ts` checks the probe against small pages with a known fault. Browser
tests can use `record.ts` and `report.ts` the same way to keep a screen's own motion. They leave out
the frame comparison, whose result depends on how fast the machine draws.

`bun browser frames <recording> [from second] [to second]` treats a video the same way: it finds the
changes and draws the strip, at most ten seconds at a time. A video has no elements to name, so it
only says how much of the screen changed and how quickly, and points out a frame that changes far
more than the ones around it. Use it for what the browser can't show,
such as the on-screen keyboard, Safari on an iPhone or a clip that came with a bug report. Any tool
can make the recording.

Everything else runs in real time in Chromium. Slowing animations down would change how they race
with loading.
