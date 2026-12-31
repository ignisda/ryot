---
kind: fix
audience: admins
---

Updating Ryot recalculates everyone's totals only when the way they are calculated has changed, so unrelated
changes no longer keep a server busy for a long time after an update. The update that brings this change still
recalculates them once.
