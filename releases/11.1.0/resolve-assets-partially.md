---
kind: feature
audience: developers
action: before-upgrade
---

If you use
[`client.assets.resolve`](https://github.com/IgnisDa/ryot/blob/main/packages/plugin-client-sdk/README.md#capabilities),
match results by `asset` instead of position. The method skips missing local files and files owned by
someone else instead of failing the whole request.
