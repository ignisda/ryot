---
kind: feature
audience: developers
---

Sink integration providers can use
[`prepare`](https://docs.ryot.io/plugins/reference/imports-and-ingestion#prepared-deliveries) to return
everything a webhook saves in one call. Use
[`supersede`](https://docs.ryot.io/plugins/reference/imports-and-ingestion#superseded-deliveries) to
identify waiting deliveries that newer ones replace.
