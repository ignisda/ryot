# Release-note fragments

A release collects these fragments into its notes, so users, administrators and plugin developers
read this text. Whether a pull request adds one depends on what it changes:

| Change                                                                     | What it needs                       |
| -------------------------------------------------------------------------- | ----------------------------------- |
| Something readers would notice in what a release ships                     | One Markdown file here per change   |
| What a release ships, but nothing readers would notice, such as a refactor | The `no-release-note` label         |
| Only the website, docs, tests or repository tooling                        | Nothing, and it must not add a file |

A release ships the app, its plugins, image and Helm chart, the published packages, the browser
extension and the Kodi add-on. The server also gives agents the docs pages under `agents`,
`plugins/authoring` and `plugins/reference`, so a change there that readers would notice can have a file.

The `Release Note` workflow enforces this. To check before opening the pull request, run
`bun tooling/repository/release/release-note.ts origin/main`, naming its base branch. `bun run check` validates
every fragment, introduction and release, including links to the docs.
[Releasing](../tooling/repository/release/README.md) describes how fragments become release notes.

To draft a release introduction, write Markdown in `.changes/introductions/<version>.md`, such as
`.changes/introductions/11.0.0.md`. Omit front matter and headings, and use full URLs for links.
Release preparation adds the date and moves the matching introduction into `_release.md`.
GitHub and the docs show the introduction and every fragment. **What's new** in the app shows the
introduction and the `users` fragments, without those marked `action: before-upgrade` and without
fixes that need no action.

Name the file after the change in kebab case, for example `.changes/share-collections.md`:

```md
---
kind: security
audience: admins
action: after-upgrade
advisory: GHSA-h7f3-wvfx-9r6g
credits: [dquangpt]
---

Uploads used by imports now require a session and are deleted once the import has run.
```

| Field      | Required | Values                                                                                                                                                                                                                              |
| ---------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kind`     | Yes      | `breaking` (an existing setup, data or API stops working until the reader acts; needs a major release), `security`, `deprecation` (something will be removed or become required later), `feature` (new or improved behavior), `fix` |
| `audience` | No       | `users` (default), `admins` for people who run an instance (configuration, deployment, images, the Helm chart), `developers` for people building on Ryot (plugin SDKs and CLI, the HTTP API, MCP)                                   |
| `action`   | No       | `before-upgrade` or `after-upgrade` when the reader must do something, such as set an environment variable, take a backup, run a job, or reinstall the app                                                                          |
| `advisory` | No       | The `GHSA-…` identifier of the repository security advisory, only on `security` notes                                                                                                                                               |
| `credits`  | No       | GitHub usernames, without `@`, of the people who reported or contributed the change                                                                                                                                                 |

A vulnerability that isn't public yet gets its note in a
[security release](../tooling/repository/release/README.md#security-releases), never here.

Write the text for the reader, not the code:

- Say what changed for them in one or two sentences, and what they must do if `action` is set.
  Text besides code and links is limited to 500 characters.
  Name configuration, commands and API fields exactly, and link the documentation page that covers
  them with its full URL, such as `https://docs.ryot.io/self-hosting/configuration`, because the
  notes also appear on GitHub.
- Write about your own change. Leave other fragments alone unless your change makes one wrong; the
  release pull request combines and rewords them as a set.
- Leave out pull request and issue numbers or links, commit hashes, `@` mentions, internal names
  and advisory links; the release adds advisory links and `credits`, and links the full diff.
- Mark paid features with `[PRO]` and unfinished ones with `[BETA]`. Images are allowed. Headings
  are not, because the release notes group fragments under their own headings.
