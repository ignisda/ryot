---
kind: fix
audience: developers
---

A [plugin cron](https://docs.ryot.io/plugins/reference/data-contracts#crons) no longer waits for other
plugins' crons. If its previous run is still active, Ryot skips the next scheduled run.
