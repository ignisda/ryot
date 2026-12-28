---
kind: fix
audience: admins
action: before-upgrade
---

Ryot now stops at startup if `FRONTEND_URL` is missing. Before, it started with Ryot Cloud's address and nobody could sign in. Set `FRONTEND_URL` to the exact address you open Ryot at, or `config.frontendUrl` in the Helm chart. See [Configuration](https://docs.ryot.io/self-hosting/configuration).
