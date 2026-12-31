---
kind: feature
audience: developers
---

List timestamps that only record when a source last confirmed its data in
[`freshnessProperties`](https://docs.ryot.io/plugins/reference/data-contracts#freshness). When only those
timestamps change, Ryot saves them without running hooks or folds or changing `updatedAt`.
