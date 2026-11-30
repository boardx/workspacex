import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { SalesPlaybookInput, SalesPlaybookOutput } from "@repo/contracts/sales-playbook-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-sales-playbook";
const packVersion = "0.1.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = SalesPlaybookInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { review } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/review.cjs'));",
      `const output = review(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'sales-playbook-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["sales-playbook-draft.json"]);
  return SalesPlaybookOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const objection = (id: string, segment: string, topic: string, rationaleRef: string | null = id) => ({ id, segment, topic, rationaleRef });
const play = (id: string, segment: string, topics: string[], materialRef: string | null = id) => ({ id, segment, topics, materialRef });
const base = {
  syntheticOnly: true, scope: "offline-sales-playbook-coverage",
  objections: [objection("first", "team", "integration"), objection("second", "team", "training"),
    objection("third", "independent", "integration"), objection("fourth", "team", "integration", null)],
  plays: [play("demo", "team", ["integration"]), play("draft", "team", ["training"], null)],
};
test("matches a play to both audience and objection and leaves all missing inputs distinguishable", async () => {
  const output = await run(base);
  deepStrictEqual(output.findings.map(row => row.status),
    ["ready-for-review", "needs-material", "needs-play", "missing-objection-context"]);
  deepStrictEqual(output.findings[0]?.readyPlayIds, ["demo"]);
  deepStrictEqual(output.findings[1]?.missingMaterialPlayIds, ["draft"]);
  equal(output.humanReviewRequired, true);
});
test("retains cited plays and uncited alternatives separately", async () => {
  const output = await run({ ...base, plays: [...base.plays, play("uncited", "team", ["integration"], null)] });
  deepStrictEqual(output.findings[0]?.readyPlayIds, ["demo"]);
  deepStrictEqual(output.findings[0]?.missingMaterialPlayIds, ["uncited"]);
});
test("rejects duplicate play IDs and external action fields", async () => {
  const invalid = await sandbox({ ...base, plays: [base.plays[0], base.plays[0]] });
  ok(invalid.exitCode !== 0);
  deepStrictEqual(invalid.files, []);
  throws(() => SalesPlaybookInput.parse({ ...base, send: true }));
});
