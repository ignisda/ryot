---
kind: feature
audience: developers
---

Built plugins are much smaller. Scripts now use the backend SDK that Ryot provides instead of each carrying a copy, and leave out schemas they never read. Build your plugin again with the current CLI to benefit; plugins that are already installed keep working.
