---
kind: fix
---

Searches, imports and the exercise library no longer time out when one of a service's addresses can't be
reached from your server. Ryot now uses another address of the same service. If the exercise library
still can't be downloaded, Ryot tries again the next night instead of the next week.
