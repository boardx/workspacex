import { readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { OrganizationalResearchPlanInput, OrganizationalResearchPlanOutput } from "@repo/contracts/organizational-research-plan-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { skillContentDigest, verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const frame = { subject: "Queues in a fictional service desk", change: "Existing ticket routing",
  baseline: "Previous routing", metric: "Resolved ticket count", timeWindow: "Matching fictional weeks" };
const sample = {
  compatibility: "S170-synthetic-organizational-frame-v1", syntheticOnly: true, mode: "plan", planningRegime: "organizational",
  decisionContext: { decision: "Decide whether to review queue staffing" },
  items: [{ questionId: "Q1", frame }, { questionId: "Q2", frame: { ...frame, metric: null, baseline: null } }],
};

it("frames only a fictional organizational comparison and preserves unresolved inputs", async () => {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    "../../../../skills/starter-packs/work-organizational-research-plan/0.1.0.json", import.meta.url,
  ), "utf8")), { packId: "work-organizational-research-plan", packVersion: "0.1.0" });
  const [skill] = pack.skills;
  if (!skill) throw new Error("missing S170 candidate");
  expect(skill.semanticVersion).toBe("1.0.1");
  expect(OrganizationalResearchPlanInput.safeParse(sample).success).toBe(true);
  const markdown = Buffer.from(skill.files.find(file => file.path === "SKILL.md")!.contentBase64, "base64").toString("utf8");
  const work = parseYaml(markdown.split(/^---$/m)[1]!).metadata.work;
  const compiler = newWorkSkillSchemaValidator();
  const validateInput = compiler.compile(work.inputSchema);
  const validateOutput = compiler.compile(work.outputSchema);
  const cases = [
    { id: "comparison-and-open-slots", input: sample, valid: true, expected: { framework: "org-frame", items: [
      { questionId: "Q1", status: "draft-ready", claimType: "descriptive", minimumEvidenceDesign: "system-record" },
      { questionId: "Q2", status: "needs-context", openSlots: ["baseline", "metric"] },
    ] } },
    { id: "missing-decision", input: { ...sample, decisionContext: null }, valid: true,
      expected: { ok: false, error: "PLAN_DECISION_CONTEXT_MISSING" } },
    { id: "duplicate-item", input: { ...sample, items: [sample.items[0], sample.items[0]] }, valid: true,
      expected: { ok: false, error: "PLAN_INPUT_INVALID" } },
    { id: "unsupported-regime", input: { ...sample, planningRegime: "clinical-evidence" }, valid: false,
      expected: { ok: false, error: "PLAN_INPUT_INVALID" } },
  ];

  const records = [];
  for (const { id, input, expected, valid } of cases) {
    expect(validateInput(input), id).toBe(valid);
    const payload = Buffer.from(JSON.stringify(input)).toString("base64");
    const execution = await executeScript({
      inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
      script: [
        "const fs = require('node:fs'), path = require('node:path');",
        "const { framePlan } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/frame.cjs'));",
        `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
        "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'plan.json'), JSON.stringify(framePlan(input)));",
      ].join("\n"), timeoutMs: 5_000,
    });
    expect(execution.exitCode, execution.stderr).toBe(0);
    const raw = execution.files.find(file => file.name === "plan.json");
    if (!raw) throw new Error("missing organizational frame draft");
    const output = OrganizationalResearchPlanOutput.parse(JSON.parse(Buffer.from(raw.contentBase64, "base64").toString("utf8")));
    expect(validateOutput(output), id).toBe(true);
    expect(output, id).toMatchObject(expected);
    if (output.ok) expect(output.status).toBe("draft-review-required");
    records.push({ id, exitCode: execution.exitCode, output });
  }
  if (process.env.WORK_STACK_S170_DEV_EVIDENCE) {
    writeFileSync(process.env.WORK_STACK_S170_DEV_EVIDENCE, JSON.stringify({
      stableId: "S170", version: skill.semanticVersion, versionDigest: `sha256:${skillContentDigest(skill)}`,
      scope: "local synthetic organizational planning draft", independentReview: false, formalGateDecision: null, records,
    }, null, 2) + "\n");
  }
});
