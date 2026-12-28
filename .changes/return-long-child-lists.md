---
kind: feature
audience: developers
---

A provider's `details` can return up to about 60 MB of child entities. `defineProvider`
[splits results that are too large](https://docs.ryot.io/plugins/reference/package-layout.html#population-levels)
and runs `details` once for each part. Rebuild your plugin to use it, and return children in the same order every time.
