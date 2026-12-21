import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { parse } from "../../.harness/scripts/vendor/yaml-2.9.0/parser.mjs";
import { needsNativeChecks } from "./desktop-tauri-scope.mjs";

test("merge group skips only a known unrelated diff, including in a sparse checkout", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "desktop-scope-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  const commit = (path) => {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), "fixture");
    git("add", "--", path);
    git("-c", "user.name=CI", "-c", "user.email=ci@example.invalid", "commit", "-qm", path);
    return git("rev-parse", "HEAD");
  };
  git("init", "-q");
  const base = commit("README.md");
  const docs = commit("docs/notes.md");
  assert.equal(needsNativeChecks(base, cwd), false);
  assert.equal(needsNativeChecks("", cwd), true);
  assert.equal(needsNativeChecks("a".repeat(40), cwd), true);
  const desktop = commit("crates/workspacex-core/tests/gateway_integration.rs");
  commit("docs/other.md");
  git("sparse-checkout", "set", "docs");
  assert.equal(needsNativeChecks(docs, cwd), true);
  assert.equal(needsNativeChecks(desktop, cwd), false);
});

test("manual releases join parallel native and Web builds per OS before publishing both installers", () => {
  const workflow = new URL("../workflows/desktop-tauri.yml", import.meta.url);
  const { jobs } = parse(readFileSync(workflow, "utf8"));
  const publish = jobs["publish-oss"];
  const gate = "thin-client-gate";
  const commands = (job) => job.steps.map((step) => step.run).join("\n");
  const needs = (job, ...ids) => assert.deepEqual([job.needs].flat().sort(), ids.sort());
  const manual = (job, ...flags) => {
    assert.ok(job?.if, "Expected a manual-only job or build step");
    const terms = job.if.replaceAll(/\s/g, "").split("&&").map((term) => term.replace(/==true$/, ""));
    const required = ["github.event_name=='workflow_dispatch'", "inputs.build_bundles", ...flags];
    assert.deepEqual(terms.sort(), required.sort());
  };

  for (const [os, format, input, artifact] of [
    ["macos", "app", "macos_artifact_name", "WorkspaceX-Tauri-macOS-dmg"],
    ["windows", "nsis", "artifact_name", "WorkspaceX-Tauri-Windows-exe"],
  ]) {
    const native = jobs[`${os}-rust-tauri`];
    const web = jobs[`${os}-web`];
    const bundle = jobs[`${os}-bundle`];
    needs(native, gate);
    needs(web, gate);
    needs(bundle, `${os}-rust-tauri`, `${os}-web`);
    for (const job of [native, web, bundle]) assert.ok(job["runs-on"].startsWith(`${os}-`));
    for (const source of bundle.needs) {
      assert.ok(bundle.env.BUNDLE_INPUTS.includes(`needs.${source}.outputs.artifact`));
    }
    const download = bundle.steps.find((step) => step.uses?.startsWith("actions/download-artifact@"));
    assert.equal(download.with["artifact-ids"], "${{ env.BUNDLE_INPUTS }}");
    assert.equal(download.with["digest-mismatch"], "error");
    manual(native.steps.find((step) => /tauri build --no-bundle/.test(step.run)));
    manual(web);
    manual(bundle);
    assert.match(commands(web), /stage-web-standalone\.mjs/);
    assert.match(commands(web), /build:embedded/);
    assert.match(commands(bundle), new RegExp(`tauri bundle --bundles ${format}\\b`));
    assert.match(commands(bundle), /check-thin-client-bundle\.mjs --artifact/);
    if (os === "macos") assert.match(commands(bundle), /codesign --verify/);
    const upload = bundle.steps.find((step) => step.uses?.startsWith("actions/upload-artifact@"));
    assert.equal(upload?.with.name, artifact);
    assert.equal(publish.with[input], artifact);
  }
  needs(publish, gate, "macos-bundle", "windows-bundle");
  manual(publish, "inputs.auto_publish_oss");
});
