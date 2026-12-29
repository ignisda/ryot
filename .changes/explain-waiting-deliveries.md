---
kind: fix
---

An integration run shows **Waiting for setup** only when something needs setting up. A play Ryot accepted
while its file storage was unavailable is now added once the storage is back, instead of waiting for a week and
then being lost.
