import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { FunnelHandoffInput, FunnelHandoffOutput } from "@repo/contracts/funnel-handoff-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-funnel-handoff";
const packVersion = "0.1.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = FunnelHandoffInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { reconcile } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/reconcile.cjs'));",
      `const output = reconcile(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'funnel-handoff-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["funnel-handoff-draft.json"]);
  return FunnelHandoffOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const base = { syntheticOnly: true, scope: "offline-funnel-handoffs", window: "week-one" };
const handoff = (fromStage: string, toStage: string, sent: number | null, received: number | null, evidenceRef: string | null = fromStage) =>
  ({ fromStage, toStage, sent, received, evidenceRef });

test("keeps under-received and over-received handoffs distinct, with signed differences", async () => {
  const result = await run({ ...base, handoffs: [handoff("a", "b", 12, 8), handoff("b", "c", 7, 8)] });
  deepStrictEqual(result.handoffs.map(row => [row.state, row.delta]), [["receipts-below-sends", -4], ["receipts-above-sends", 1]]);
  equal(result.humanReviewRequired, true);
});
test("retains a known zero and preserves unknown counts or missing citations", async () => {
  const result = await run({ ...base, handoffs: [handoff("a", "b", 0, 0), handoff("b", "c", 0, null), handoff("c", "d", 4, 4, null)] });
  deepStrictEqual(result.handoffs.map(row => [row.state, row.delta]), [["reconciled", 0], ["missing-evidence", null], ["missing-evidence", null]]);
});
test("rejects ambiguous repeated/reentrant handoff declarations and non-aggregate input", async () => {
  const row = handoff("a", "b", 2, 2);
  for (const handoffs of [[row, row], [handoff("a", "a", 2, 2)]]) {
    const invalid = await sandbox({ ...base, handoffs });
    ok(invalid.exitCode !== 0);
    deepStrictEqual(invalid.files, []);
  }
  throws(() => FunnelHandoffInput.parse({ ...base, handoffs: [row], customer: "sample" }));
});
