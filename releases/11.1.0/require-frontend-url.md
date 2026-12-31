---
kind: fix
audience: admins
action: before-upgrade
---

Set [`FRONTEND_URL`](https://docs.ryot.io/self-hosting/configuration), or `config.frontendUrl` in the
Helm chart, to the exact address you use to open Ryot. Without it, Ryot stops at startup to prevent
sign-in failures.
