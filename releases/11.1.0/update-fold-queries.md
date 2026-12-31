---
kind: feature
audience: developers
action: after-upgrade
---

Before rebuilding a plugin that uses
[`readFoldSubjects`](https://docs.ryot.io/plugins/reference/execution#incremental-correctness), add a
`loadIds` query. Update `loadPage` to take event IDs (or `undefined` for all events) as its second
argument and the cursor as its third, and return each event's `id`.
