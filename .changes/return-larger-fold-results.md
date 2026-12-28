---
kind: feature
audience: developers
---

If your plugin calls `readFoldSubjects`, add the
[`loadIds`](https://docs.ryot.io/plugins/reference/execution.html#incremental-correctness) query and update
`loadPage` before your next build. Its second argument is now the event IDs to load, or `undefined` to load
every event. The cursor is the third, and each row it returns needs the event's `id`. In return, a fold can
return up to about 40 MB of `events` and `rollups`, because `defineFold` splits results that are too large.
