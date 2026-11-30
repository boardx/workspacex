import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PacketCompletenessInput, PacketCompletenessOutput } from "@repo/contracts/packet-completeness-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-packet-completeness";
const packVersion = "0.1.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = PacketCompletenessInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { check } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/check.cjs'));",
      `const output = check(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'packet-completeness-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["packet-completeness-draft.json"]);
  return PacketCompletenessOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const base = { syntheticOnly: true, scope: "offline-materials-packet" };
const slot = (slot: string) => ({ slot, currentRevision: "r2" });
test("distinguishes exact materials, stale revisions and missing slots", async () => {
  const output = await run({ ...base, required: [slot("a"), slot("b"), slot("c")], materials: [
    { slot: "a", revision: "r2", evidenceRef: "copy-a" }, { slot: "b", revision: "r1", evidenceRef: "copy-b" },
  ] });
  deepStrictEqual(output.findings.map(row => row.status), ["present", "stale", "missing"]);
  equal(output.humanReviewRequired, true);
});
test("retains conflict and uncited cases", async () => {
  const output = await run({ ...base, required: [slot("a"), slot("b")], materials: [
    { slot: "a", revision: "r2", evidenceRef: "copy-a" }, { slot: "a", revision: "r2", evidenceRef: "copy-b" },
    { slot: "b", revision: "r2", evidenceRef: null },
  ] });
  deepStrictEqual(output.findings.map(row => [row.status, row.evidenceRefs]), [["conflicting", ["copy-a", "copy-b"]], ["uncited", []]]);
});
test("rejects undeclared slots and transaction execution data", async () => {
  const invalid = await sandbox({ ...base, required: [slot("a")], materials: [{ slot: "b", revision: "r2", evidenceRef: "copy" }] });
  ok(invalid.exitCode !== 0);
  deepStrictEqual(invalid.files, []);
  throws(() => PacketCompletenessInput.parse({ ...base, required: [slot("a")], materials: [], execute: true }));
});
