---
kind: feature
audience: developers
---

A provider's `details` can return up to about 60 MB of child entities. Ryot
[splits results that are too large](https://docs.ryot.io/plugins/reference/package-layout.html#population-levels)
and runs `details` once for each part. Return children in the same order every time. One child
still has to fit a 4 MB result together with its parents.
