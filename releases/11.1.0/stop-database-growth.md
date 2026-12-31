---
kind: fix
audience: admins
---

Ryot removes unused titles on time, skips unnecessary writes when checking for updates and clears
finished background records after about a day. The first startup clears old records, which can take a
minute or two on large servers, and PostgreSQL reuses the freed space.
