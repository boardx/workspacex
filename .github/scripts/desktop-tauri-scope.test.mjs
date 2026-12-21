import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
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
