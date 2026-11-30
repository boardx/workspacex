import { readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { skillContentDigest, verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const sample = {
  syntheticOnly: true,
  prototypeVersionId: "synthetic-prototype-v2",
  requirementIds: ["R1", "R2", "R3"],
  requirementPriorities: [{ requirementId: "R2", priority: "must" }, { requirementId: "R3", priority: "could" }],
  screens: [{ screenIndex: 0, nodes: [{ nodeId: "N1", requirementIds: ["R1"] }, { nodeId: "N2", requirementIds: [] }] }],
  criteria: [{ criterionId: "C1", requirementId: "R1", screenIndex: 0, nodeIds: ["N1"] }],
  draftSlices: [{ draftId: "D1", kind: "vertical-slice", title: "Existing trace", criterionIds: ["C1"] }],
};

it("runs the verified S076 candidate and distinguishes blocking omissions, gaps and clear scope", async () => {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    "../../../../skills/starter-packs/work-design-traceability/0.2.0.json", import.meta.url,
  ), "utf8")), { packId: "work-design-traceability", packVersion: "0.2.0" });
  const skill = pack.skills[0]!;
  expect(skill.semanticVersion).toBe("1.1.0");
  const manifest = parseYaml(Buffer.from(skill.files.find(file => file.path === "SKILL.md")!.contentBase64, "base64")
    .toString("utf8").split(/^---$/mu)[1]!).metadata.work;
  const compiler = newWorkSkillSchemaValidator();
  const validateInput = compiler.compile(manifest.inputSchema);
  const validateOutput = compiler.compile(manifest.outputSchema);
  const cases = [
    { name: "must-missing", input: sample, expected: {
      scopeState: "blocked", uncoveredMust: ["R2"], uncoveredOther: ["R3"], untracedElements: [{ screenIndex: 0, nodeId: "N2" }],
    } },
    { name: "optional-missing", input: { ...sample, requirementPriorities: [{ requirementId: "R2", priority: "should" }] }, expected: {
      scopeState: "with-gaps", uncoveredMust: [], uncoveredOther: ["R2", "R3"],
    } },
    { name: "clear", input: { ...sample, requirementIds: ["R1"], requirementPriorities: [],
      screens: [{ screenIndex: 0, nodes: [{ nodeId: "N1", requirementIds: ["R1"] }] }] }, expected: {
      scopeState: "clear", uncoveredMust: [], uncoveredOther: [], untracedElements: [],
    } },
    { name: "outside-requirement", input: { ...sample, requirementPriorities: [{ requirementId: "outside", priority: "must" }] },
      refusal: "INPUT_INVALID" },
    { name: "duplicate-priority", input: { ...sample, requirementPriorities: [...sample.requirementPriorities, sample.requirementPriorities[0]!] },
      refusal: "INPUT_INVALID" },
    { name: "forged-draft-reference", input: { ...sample, draftSlices: [{ ...sample.draftSlices[0]!, criterionIds: ["missing"] }] },
      refusal: "OUTPUT_INVARIANT_VIOLATION" },
  ];
  const receipts = [];
  for (const fixture of cases) {
    expect(validateInput(fixture.input)).toBe(true);
    const payload = Buffer.from(JSON.stringify(fixture.input)).toString("base64");
    const execution = await executeScript({
      inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
      script: [
        "const fs = require('node:fs'), path = require('node:path');",
        "const { trace } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/trace.cjs'));",
        `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
        "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'handoff.json'), JSON.stringify(trace(input)));",
      ].join("\n"), timeoutMs: 5_000,
    });
    if (fixture.refusal) {
      expect(execution.exitCode).not.toBe(0);
      expect(execution.stderr).toContain(fixture.refusal);
      expect(execution.files).toEqual([]);
      receipts.push({ case: fixture.name, exitCode: execution.exitCode, reason: fixture.refusal });
      continue;
    }
    expect(execution.exitCode, execution.stderr).toBe(0);
    const draft = execution.files.find(file => file.name === "handoff.json");
    expect(draft).toBeDefined();
    const output = JSON.parse(Buffer.from(draft!.contentBase64, "base64").toString("utf8"));
    expect(validateOutput(output)).toBe(true);
    expect(output).toMatchObject({
      mode: "synthetic-draft-scope-check", gapsAcceptedBy: null, workItemDrafts: [{ draftId: "D1", requirementIds: ["R1"] }],
      ...fixture.expected,
    });
    receipts.push({ case: fixture.name, exitCode: execution.exitCode, output });
  }
  expect(validateInput({ ...sample, syntheticOnly: false })).toBe(false);
  expect(validateInput({ ...sample, requirementPriorities: [{ requirementId: "R2", priority: "P0" }] })).toBe(false);
  const evidence = process.env.WORK_STACK_S076_SCOPE_EVIDENCE;
  if (evidence) writeFileSync(evidence, JSON.stringify({
    stableId: "S076", version: skill.semanticVersion, packDigest: pack.packDigest, versionDigest: skillContentDigest(skill),
    independentReview: false, formalGateDecision: null, receipts,
  }, null, 2) + "\n");
});
