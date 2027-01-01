# Ryot CLI

`ryot plugin build`, `ryot plugin push` and `ryot plugin messages` turn a plugin package into an
installable archive or push it to a server. The
[CLI reference](../../apps/docs/src/content/docs/plugins/reference/cli.md) describes the commands, their flags, each
build step and the archive. This page covers how the CLI is built.

## Build

The CLI reads the package's source tree under the policy of `@ryot-io/plugin-archive/source` and builds
it with `buildPluginSource` from `@ryot-io/plugin-build`. It supplies the build's ports: in-process
backend and client compilers, a declarer that imports authored modules with Bun and declares their
default exports with `declarationFragment`, and dependency sources. It reads a dependency's source tree
as it reads the plugin's own, and reuses the declarations for validation.

The build records the CLI's own installed package version as the manifest's `ryotRelease`, which
servers compare with their own release (see
[Match the Ryot version](../../apps/docs/src/content/docs/plugins/authoring/building-and-distributing.md#match-the-ryot-version)).
In a checkout every workspace, and so every archive built there, has `0.0.0`.

## Push

`ryot plugin push` packs the source-only archive in memory. It creates a temporary upload intent,
uploads the bytes to the intent's URL, then calls `POST /plugins/push` with the upload token and the
API key as `x-api-key`. The server side is described in
[Private installation](../../kernel/backend/src/modules/plugins/README.md#private-installation) and
[Activation approval](../../kernel/backend/src/modules/plugins/README.md#activation-approval). A failed
push prints the server's `build-failed` or `validation-failed` diagnostics in the build's format, or the
failure's reason code.

## Messages

`ryot plugin messages` compiles the catalogs with `compilePluginCatalogs` from `@ryot-io/plugin-build`,
which validates them with the shared catalog validator from `@ryot-io/i18n`.
