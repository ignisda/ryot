---
kind: feature
audience: admins
---

For [email notifications](https://docs.ryot.io/self-hosting/configuration.html#smtp-delivery-settings),
set `SERVER_SMTP_PORT=587` to use STARTTLS or keep the default port 465 for implicit TLS.
If your provider uses a different port, set `SERVER_SMTP_SECURE=true` for implicit TLS or
`false` to require STARTTLS.
