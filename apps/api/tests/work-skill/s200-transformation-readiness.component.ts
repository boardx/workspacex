import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { TransformationReadinessInput, TransformationReadinessOutput } from "@repo/contracts/transformation-readiness-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-transformation-readiness";
const packVersion = "0.1.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = TransformationReadinessInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { assess } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/assess.cjs'));",
      `const output = assess(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'transformation-readiness-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["transformation-readiness-draft.json"]);
  return TransformationReadinessOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const facets = ["baseline", "accountability", "evaluation", "rollback"] as const;
const base = {
  syntheticOnly: true, scope: "offline-transformation-evidence", workstreamIds: ["stock"],
  observations: facets.map(facet => ({ workstreamId: "stock", facet, evidenceRef: facet + "-note", outcome: "present" })),
};
test("all four distinct criteria retain evidence refs and are ready for human review", async () => {
  const result = await run(base);
  equal(result.humanReviewRequired, true);
  equal(result.workstreams[0]?.readiness, "ready-for-review");
  deepStrictEqual(result.workstreams[0]?.checks.map(row => [row.state, row.evidenceRefs]), facets.map(facet => ["present", [facet + "-note"]]));
});
test("an empty workstream stays unknown, and contradictory evidence stays attributed", async () => {
  const result = await run({ ...base, workstreamIds: ["stock", "billing"], observations: [
    ...base.observations, { workstreamId: "stock", facet: "rollback", evidenceRef: "rollback-incident", outcome: "gap" },
  ] });
  deepStrictEqual(result.workstreams.map(row => row.readiness), ["has-gaps", "needs-evidence"]);
  deepStrictEqual(result.workstreams[0]?.checks[3], { facet: "rollback", state: "conflicting", evidenceRefs: ["rollback-note", "rollback-incident"] });
  ok(result.workstreams[1]?.checks.every(row => row.state === "missing"));
});
test("rejects undeclared workstreams in the sandbox and arbitrary request extensions at the boundary", async () => {
  const result = await sandbox({ ...base, workstreamIds: ["billing"] });
  ok(result.exitCode !== 0);
  deepStrictEqual(result.files, []);
  throws(() => TransformationReadinessInput.parse({ ...base, deploy: true }));
});
