---
kind: feature
action: after-upgrade
---

A scheduled integration that keeps failing, such as when your Plex server is off, no longer pauses. Ryot
[tries less often](https://docs.ryot.io/integrations/overview#scheduled-integrations-try-less-often), up to
12 hours apart, shows when the next try is, and returns to normal once it works. If one of yours is already
paused, resume it in **Settings → Integrations**. To try sooner, select **Sync all** there.
