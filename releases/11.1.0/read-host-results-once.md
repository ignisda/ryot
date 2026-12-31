---
kind: fix
audience: developers
action: before-upgrade
---

If your plugin runs the same host call's Effect twice, including through `Effect.retry`, [cache the value
or call the method again](https://docs.ryot.io/plugins/reference/execution#host-call-budget-and-cache).
In runs Ryot can replay, including workflow activities and provider `details`, the second read fails
because Ryot frees the result after the first.
