---
title: Contributing
description: Set up a Ryot development environment, validate your changes, and submit a pull request.
sidebar:
  order: 2
---

:::note
Read the `AGENTS.md` files that apply to the code you change before you start. They contain the
project's editing rules.
:::

## Prerequisites

- [Bun](https://bun.sh) at the version pinned by `packageManager` in the root `package.json`
- Git
- [Rustup](https://rustup.rs) and a C/C++ toolchain for the sandbox. Install the channel pinned in
  `kernel/sandbox/native/rust-toolchain.toml` with the default profile, including rustfmt and Clippy.
- [Docker](https://www.docker.com) with Docker Compose
- [Node.js](https://nodejs.org) 24 or newer, only to build the iOS and Android apps or publish the plugin packages

## Set up a development environment

Run these commands from the repository root with Docker running.

```bash
bun install --frozen-lockfile
bun dev
```

The command checks the prerequisites, starts PostgreSQL and object storage, and prints the address
when Ryot is ready: `http://localhost:3005` in the main checkout. The first start builds everything
and takes a few minutes. The server builds the shipped plugins and rebuilds them when you change
them. Use `bun dev:docs`, `bun dev:website` or `bun dev:emails` to run a separate preview.

You need no configuration file. To set provider keys or replace a default, create `apps/server/.env`
in the main checkout. Run `bun run doctor` to check the prerequisites on their own.

Use `bun services:down` to stop the containers and keep their data. The default ports are 5432 for
PostgreSQL and 9000 and 9001 for RustFS.

### Work on several changes at once

Each [Git worktree](https://git-scm.com/docs/git-worktree) runs its own copy of Ryot, so you can run
several side by side:

```bash
git worktree add ../ryot-my-change
cd ../ryot-my-change
bun install --frozen-lockfile
bun dev
```

A worktree gets its own ports, database and storage bucket, and starts with a sample library. Its
address, database and sign-in details are in `tmp/dev.json`. It uses the admin token and the provider
and assistant keys from the main checkout's `apps/server/.env`, ignores the rest of that file and sends no
notifications.

| Command                                                    | What it does                                                  |
| ---------------------------------------------------------- | ------------------------------------------------------------- |
| `bun turbo run check test --filter=@ryot-io/kernel-client` | Checks and unit tests one workspace, here the client          |
| `bun run fix`                                              | Applies lint fixes and formatting                             |
| `bun run generate`                                         | Refreshes generated sources, which the other commands also do |
| `bun run validate`                                         | Checks and unit tests everything your branch affects          |

`bun run validate` compares your branch with `origin/main` and includes uncommitted changes. It also
checks repository-wide rules such as import boundaries, and ends by naming the affected workspaces
with database or sandbox tests, which it leaves to you.

## Pull requests

Every pull request is checked automatically: CI builds the Linux image and runs the tests for the
parts of the repository your change touches. A maintainer can publish a preview image of your pull
request once these checks pass.

[`.changes/README.md`](https://github.com/IgnisDa/ryot/blob/main/.changes/README.md) says whether your
change needs a release note, which becomes part of the [changelog](/changelog). A maintainer adds
the label if it needs one.

## Contributor License Agreement

External contributors must sign the
[Ryot Individual Contributor License Agreement](https://github.com/IgnisDa/ryot/blob/main/CLA.md)
before a pull request can be merged. CLA Assistant asks for an electronic signature on the pull
request.

Only submit work that you have the right to contribute. If an employer or someone else may own
rights in your contribution, get their permission first, and identify any third-party material and
its license in the pull request.
