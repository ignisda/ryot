---
kind: feature
audience: developers
---

A fold can return up to about 40 MB of `events` and `rollups`: `defineFold` splits what doesn't fit one result. `readFoldSubjects` now also needs [`loadIds`](https://docs.ryot.io/plugins/reference/execution.html#incremental-correctness), and `loadPage` receives the event IDs to load as its second argument, so update folds that call it before their next build.
