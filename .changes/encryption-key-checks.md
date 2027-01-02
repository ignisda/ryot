---
kind: fix
audience: admins
---

Imports and integration syncs no longer keep the database busy checking every stored secret. The first start after upgrading updates the import history table, which can take a few seconds on a large instance.
