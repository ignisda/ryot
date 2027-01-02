---
kind: feature
audience: developers
---

A plugin's webhook integration can list the updates it never imports in `ignore`, and Ryot drops them without running plugin code. The webhook then answers with a `runId` of `null`. See [ignored deliveries](https://docs.ryot.io/plugins/reference/imports-and-ingestion#ignored-deliveries).
