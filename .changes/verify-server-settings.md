---
kind: breaking
audience: admins
action: before-upgrade
---

Use `SERVER_EGRESS_ALLOWED_NETWORKS` to allow access to [local services](https://docs.ryot.io/self-hosting/configuration.html#private-network-access),
including any you previously allowed with `NOTIFICATIONS_ALLOW_PRIVATE_NETWORKS`.
Ryot won't start with partial settings for [email](https://docs.ryot.io/self-hosting/configuration.html#smtp-delivery-settings)
(`SERVER_SMTP_SERVER`, `SERVER_SMTP_USER`, `SERVER_SMTP_PASSWORD`) or
[single sign-on](https://docs.ryot.io/self-hosting/configuration.html#oidc-provider) (all three `SERVER_OIDC_*` settings).
