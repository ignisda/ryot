---
kind: fix
audience: admins
credits: [Gronda74]
---

Ryot starts on older Linux kernels, including some Synology NAS and Proxmox VE systems, and warns when
[plugin isolation](https://docs.ryot.io/self-hosting/deployment#plugin-runtime-requirements) is reduced.
If Landlock is disabled at boot, Ryot starts only when seccomp is available.
