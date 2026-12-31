---
kind: fix
audience: admins
---

Ryot retries writes to S3-compatible storage after a temporary outage or a dropped connection. If a write
still fails, the server log shows the HTTP status for a rejected conditional write or an error code for
other failures.
