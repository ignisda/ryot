---
kind: feature
audience: developers
---

If your plugin calls `readFoldSubjects`, add the
[`loadIds`](https://docs.ryot.io/plugins/reference/execution.html#incremental-correctness) query and read
the event IDs from the second argument of `loadPage` before your next build. In return, a fold can return
up to about 40 MB of `events` and `rollups`, because `defineFold` splits results that are too large.
