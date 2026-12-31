---
kind: fix
audience: admins
---

The database no longer keeps growing on its own, because Ryot removes titles nobody uses on time and deletes
records of finished background work after about a day. The first start after the upgrade clears old records,
which can take a minute or two on a large instance. PostgreSQL reuses the freed space; run `VACUUM FULL` during
a quiet period if you want the disk space back.
