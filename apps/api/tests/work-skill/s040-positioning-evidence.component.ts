import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PositioningEvidenceInput, PositioningEvidenceOutput } from "@repo/contracts/positioning-evidence-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-positioning-evidence";
const packVersion = "0.1.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = PositioningEvidenceInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { evaluate } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/evaluate.cjs'));",
      `const output = evaluate(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'positioning-evidence-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["positioning-evidence-draft.json"]);
  return PositioningEvidenceOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const proposal = { id: "position", audience: "operators", benefit: "fast-setup", alternative: "manual" };
const citation = { proposalId: proposal.id, audience: proposal.audience, benefit: proposal.benefit,
  alternative: proposal.alternative, relation: "supports", ref: "interview-a" };
const base = { syntheticOnly: true, scope: "offline-positioning-evidence", proposals: [proposal] };

test("matches the full coordinates and deduplicates identical supporting references", async () => {
  const output = await run({ ...base, citations: [citation, citation, { ...citation, alternative: "template", ref: "different-comparator" }] });
  deepStrictEqual(output.findings[0], { ...proposal, state: "ready-for-review", supportingRefs: ["interview-a"], contradictingRefs: [] });
  deepStrictEqual(output.unalignedRefs, ["different-comparator"]);
  equal(output.humanReviewRequired, true);
});
test("distinguishes unsupported, contradicted and mixed proposals", async () => {
  const contrary = { ...citation, relation: "contradicts", ref: "interview-b" };
  equal((await run({ ...base, citations: [] })).findings[0]?.state, "needs-evidence");
  equal((await run({ ...base, citations: [contrary] })).findings[0]?.state, "contradicted");
  const mixed = await run({ ...base, citations: [citation, contrary] });
  equal(mixed.findings[0]?.state, "mixed-evidence");
  deepStrictEqual(mixed.findings[0]?.contradictingRefs, ["interview-b"]);
});
test("rejects citations to an undeclared proposal and publication fields", async () => {
  const invalid = await sandbox({ ...base, citations: [{ ...citation, proposalId: "missing" }] });
  ok(invalid.exitCode !== 0);
  deepStrictEqual(invalid.files, []);
  throws(() => PositioningEvidenceInput.parse({ ...base, citations: [], publish: true }));
});
