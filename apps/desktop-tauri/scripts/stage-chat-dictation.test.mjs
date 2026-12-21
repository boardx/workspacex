import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { checkThinClientBundle } from "./check-thin-client-bundle.mjs";
import { stageChatDictation } from "./stage-web-standalone.mjs";

test("standalone dictation loads the current platform addon without bundling weights", () => {
  const dir = mkdtempSync(join(tmpdir(), "wsx-stage-dictation-"));
  try {
    stageChatDictation(dir);
    const platform = process.platform === "win32" ? "win" : process.platform;
    assert.deepEqual(readdirSync(join(dir, "node_modules")).sort(), [
      "sherpa-onnx-node", `sherpa-onnx-${platform}-${process.arch}`,
    ].sort());
    const result = spawnSync(process.execPath, ["-e", `
      const {OfflineRecognizer} = require('sherpa-onnx-node');
      if (typeof OfflineRecognizer !== 'function') process.exit(1);
      require('./chat-dictation.cjs');
    `], { cwd: dir, encoding: "utf8", input: '{"audio":"AAA="}\n', timeout: 30_000 });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), { error: "ASR_PROVIDER_UNAVAILABLE" });
    const report = checkThinClientBundle({ dir });
    assert.equal(report.ok, true, JSON.stringify(report.violations));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
