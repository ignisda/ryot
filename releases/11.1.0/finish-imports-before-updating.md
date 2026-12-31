---
kind: fix
audience: admins
action: before-upgrade
---

If you're updating from 11.0.0 or 11.0.1, let running imports finish first. This update can interrupt an
import and lose its uploaded file, and [starting
over](https://docs.ryot.io/importing/overview#before-you-import) can create duplicates.
