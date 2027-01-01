---
name: verify
description: Runs Ryot and tries a change in a real browser, the way a person would, then reports each requirement with a screenshot. Use before calling any change to a screen, flow, import or integration done, when asked to verify, try or screenshot something, and to reproduce a reported bug.
---

# Verify

Tests show that code does what its author expected. This shows that the person gets what they asked for. Judge what the app does, never what the code says it should do.

## 1. List what must be true

Write three to seven checks from the request, before looking at the implementation again. Each one names an action and what the person then sees. Include:

- the main path, and that the result is still there after a reload
- one case that is empty, invalid or interrupted
- one neighbouring feature the change could have broken

For a bug, reproduce it first, as it was reported: the same screen and window size, and the same kind of record, with as long a name, as many items and the same details filled in. A bare sample record can hide the bug, or a fault in your fix. When the report comes with a recording, run `bun browser frames <file>` to see its most telling frames, and compare yours with it. Without a reproduction you cannot show that it is fixed.

## 2. Start Ryot

Work in a Git worktree: it has its own sample data. The main checkout holds the maintainer's own data, so only look there and change nothing.

Run `bun dev` in the background and wait for `Ryot is ready` in its output. The first start in a worktree builds everything and takes a few minutes; later starts take seconds. `tmp/dev.json` then has the address and the sample account. The server restarts when its code or a plugin changes, and pages fail to load until it is back.

The sample library is small and its records are bare. If a check needs other data, create it through the app; searching for a real title brings its cover and details. Use `bun dev --copy-data` only when the maintainer asks for it.

## 3. Try it

`bun browser <command>` keeps one browser open per worktree between commands.

```bash
bun browser open <frontendUrl>
bun browser wait --text "Email address"
bun browser snapshot -i                 # everything a person can use, with a ref for each
bun browser fill @e10 <email>
bun browser fill @e11 <password>
bun browser press Enter
bun browser snapshot                    # adds the plain text, such as messages and errors
bun browser click @e12
bun browser screenshot tmp/browser/<check>.png
bun browser set viewport 390 844
bun browser set media dark
bun browser set offline on              # and `off`
bun browser frames <video> 1.5 3        # those seconds of a recording, at most 10; fewer seconds show more detail
bun browser console                     # and `errors` for uncaught ones
bun browser network requests --status 400-599 # requests the server answered with an error
```

A new account asks to turn on Media and Fitness, sometimes only once it has saved something: choose Allow. Sign up another account when a check can't be undone. `bun browser --help` lists every command. If Chrome is missing, run `bun browser install` once.

- Commands act at once instead of waiting for the page. After opening a page or following a link, `wait --text` for something on it, then take a new snapshot: old refs stop working.
- Plugin screens are inside a frame. Snapshots include them and their refs work directly, but `wait --text` sees only the current frame: run `bun browser frame iframe` first and `bun browser frame main` afterwards.
- Go through the checks by clicking and typing, not by opening addresses a person would not know.
- For a screen you changed, look at a wide window, a 390-pixel one and both themes. The browser starts in the theme of this computer, so set each one.
- Open every screenshot you take. Look for cut-off text, overlaps, missing images and wrong wording, not only for the element you expected.
- Read the console errors and failed requests at the end.

### What happens between two screens

A screenshot only shows where the app came to rest. Every click, key press and Back through `bun browser` is also recorded, and prints what happened on the way:

```text
Motion, in ms after the action (19 frames until 822 ms):
  PROBLEM    15  dialog "Log" pops in: its first frame is already its final one, so no entrance played
  Frames: tmp/browser/motion/133156-click-e12.png
```

The picture shows the moments in between side by side, up close when the change is in one part of the screen.

- Anything that opens, closes, loads or moves because of your change needs a check of its own in step 1, such as "the sheet slides up, and slides down again when closed".
- Open the frames of each of those checks. For every one between the first and the last, ask whether the app would look broken if it stopped there: something cut off by accident, shown twice, or half faded over something else. If so, it isn't done. The printed lines find common faults, not ugly motion.
- Fix every `PROBLEM` your change causes. Look at the frames for each `CHECK` and decide; another tab's content may change at once, but a part that opens, closes or makes room may not. For one that was there before your change, say so in the report and leave it.
- Try the way out as well as the way in: Escape, Back, the close button, and the same action a second time, when data is already loaded.
- Repeat an action before trusting a single odd result. The first visit after `bun dev` starts is slower than any other.
- Run `bun browser set media dark reduced-motion` once: what moved must now change at once and still make sense.

### What only a phone shows

The browser has no on-screen keyboard and isn't Safari. When a check depends on either, or on the iOS or Android app, use a phone, simulator or emulator if your environment already gives you one, with whichever tool controls it. Record its screen while you act, then run `bun browser frames` on the recording. Typing on a phone opens the keyboard over half the screen, so check what that does to whatever you changed. Don't install a simulator for this: without one, report the check as not tried.

When a check fails, fix the cause, then repeat every check the fix could affect.

## 4. Report

Give one line per check: what you did, what happened, and pass, fail or not tried, with its screenshot, or its frames when the check is about motion. Name what you could not see, such as the keyboard on a phone, swipes, the iOS and Android apps, or a provider without a key. Never report a check as passed because of a test or because the code looks right.

Close the browser with `bun browser close` and stop the `bun dev` you started.
