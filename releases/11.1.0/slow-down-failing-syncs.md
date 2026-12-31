---
kind: feature
---

When a scheduled integration keeps failing, Ryot [retries less
often](https://docs.ryot.io/integrations/overview#scheduled-integrations-try-less-often), up to 12 hours
apart, and returns to its usual schedule after a successful sync. **Settings → Integrations** shows the
next attempt and lets you try sooner with **Sync all**.
