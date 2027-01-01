import { test } from "bun:test";
import assert from "node:assert/strict";

import { parseNameStatus, releaseNoteProblem } from "./release-note";

const problem = (lines: string[], labeled = false) =>
	releaseNoteProblem(parseNameStatus(lines.join("\n")), { labeled });

test("a shipped change needs a fragment", () => {
	assert.match(
		problem([
			"M\tkernel/backend/src/modules/system/routes.ts",
			"A\tinfrastructure/helm/ryot/values.yaml",
		]) ?? "",
		/kernel\/backend\/src\/modules\/system\/routes\.ts, infrastructure\/helm\/ryot\/values\.yaml/,
	);
	assert.match(problem(["M\tDockerfile"]) ?? "", /without a release-note fragment/);
});

test("an added or edited fragment satisfies the check", () => {
	assert.equal(
		problem(["M\tplugins/media/backend/sync.ts", "A\t.changes/plex-sync.md"]),
		undefined,
	);
	assert.equal(
		problem(["M\tplugins/media/backend/sync.ts", "M\t.changes/plex-sync.md"]),
		undefined,
	);
});

test("a release that also updates translations satisfies the check", () => {
	const translation = "M\tpackages/kernel-messages/messages/de.json";
	assert.equal(
		problem([translation, "D\t.changes/plex-sync.md", "A\treleases/11.1.0/_release.md"]),
		undefined,
	);
	assert.notEqual(problem([translation, "M\treleases/11.0.0/_release.md"]), undefined);
});

test("removing a fragment or editing the guide does not satisfy the check", () => {
	assert.notEqual(
		problem(["M\tkernel/client/src/main.tsx", "D\t.changes/plex-sync.md"]),
		undefined,
	);
	assert.notEqual(problem(["M\tkernel/client/src/main.tsx", "M\t.changes/README.md"]), undefined);
});

test("a change that no release ships adds no fragment", () => {
	const note = "A\t.changes/checkout.md";
	assert.match(
		problem([note, "M\tapps/website/server.ts", "M\tapps/website/tests/e2e/run.ts"]) ?? "",
		/\.changes\/checkout\.md.*changes nothing that a release ships/,
	);
	assert.equal(problem([note, "M\tapps/website/server.ts", "M\tDockerfile"]), undefined);
	assert.equal(problem([note, "M\tbun.lock"]), undefined);
	assert.equal(problem([note, "M\tapps/docs/src/content/docs/agents/index.md"]), undefined);
	assert.equal(problem([note]), undefined);
	assert.equal(problem(["D\t.changes/checkout.md", "M\tapps/website/server.ts"]), undefined);
});

test("the label excuses a missing fragment but not a needless one", () => {
	assert.equal(problem(["M\tkernel/client/src/main.tsx"], true), undefined);
	assert.notEqual(
		problem(["A\t.changes/checkout.md", "M\tapps/website/server.ts"], true),
		undefined,
	);
});

test("test helpers beside shipped code need no fragment", () => {
	assert.equal(
		problem([
			"M\tkernel/sandbox/native/tests/admission.rs",
			"M\tplugins/media/tests/client/screen-fixture.tsx",
			"M\tkernel/client/src/persistence/storage.test-layer.ts",
			"M\tkernel/backend/src/modules/plugins/test-support.ts",
		]),
		undefined,
	);
	assert.notEqual(
		problem(["M\tkernel/client/src/modules/notifications/test-outcome.tsx"]),
		undefined,
	);
});
