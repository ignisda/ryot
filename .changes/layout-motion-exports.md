---
kind: breaking
audience: developers
action: before-upgrade
---

`@ryot-io/plugin-ui-sdk` no longer exports `Collapse`, `MotionList`, `MotionSwap`,
`MotionScrollRoot` or `usePrefersReducedMotion`, and a plugin that imports one stops loading. Remove
them, render the content plainly and rebuild: Ryot now moves what comes and goes by itself, and
respects reduced motion.
