---
kind: feature
audience: developers
---

Provider [`details`](https://docs.ryot.io/plugins/reference/package-layout#population-levels) can return
about 40 MB of child entities, and folds can return as much in `events` and `rollups`. Ryot runs
`details` once per part, so the order of child entities must be stable.
