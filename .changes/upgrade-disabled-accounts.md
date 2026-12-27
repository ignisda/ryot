---
kind: breaking
audience: admins
action: before-upgrade
---

Before upgrading, make sure every disabled account you want to keep has a password or an OIDC
identity, since Ryot skips accounts with neither and lists their IDs in the migration report.
Ryot looks up missing episodes and seasons for disabled accounts after enabled accounts finish,
without enabling anyone.
