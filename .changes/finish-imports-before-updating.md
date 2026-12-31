---
kind: fix
audience: admins
action: before-upgrade
---

If you are updating from 11.0.0, let running imports finish first. An import that is still running during this
update can lose the file you uploaded for it and stop. If you then upload the file again, most imports add
[what they had already added](https://docs.ryot.io/importing/overview.html#before-you-import) a second time.
