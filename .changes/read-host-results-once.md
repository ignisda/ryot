---
kind: fix
audience: developers
---

Plugin scripts can download more in one run, because Ryot frees each host call's result once your script has
read it. [Run the Effect a host method returns once](https://docs.ryot.io/plugins/reference/execution.html#host-call-budget-and-cache):
running the same Effect again now fails in workflow activities, provider `details` and other runs Ryot can
replay. Keep the value, or call the method again.
