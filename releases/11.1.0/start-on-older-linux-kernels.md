---
kind: fix
audience: admins
credits: [Gronda74]
---

Ryot starts on older Linux kernels, on systems without seccomp and on hosts with Landlock disabled at
boot, including some Synology NAS and Proxmox VE systems. Ryot logs a warning when [plugin
isolation](https://docs.ryot.io/self-hosting/deployment#plugin-runtime-requirements) is reduced.
