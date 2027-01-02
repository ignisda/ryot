---
kind: feature
audience: developers
---

Plugin screens now move what comes and goes by themselves, and respect reduced motion. This replaces
`Collapse`, `MotionList`, `MotionSwap`, `MotionScrollRoot` and `usePrefersReducedMotion`, which
`@ryot-io/plugin-ui-sdk` no longer exports: if your plugin imports one, render the content plainly
and rebuild it.
