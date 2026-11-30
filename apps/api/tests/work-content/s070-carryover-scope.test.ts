import { readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { skillContentDigest, verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const carry = { candidateId: "existing", tier: "must", remainingPersonDays: 3,
  estimateSource: "carryover-remaining", carryReason: "underestimated", carryCount: 2 };
const sample = {
  syntheticOnly: true, market: "US", startDate: "2026-11-30", endDate: "2026-12-04", ceremonyHours: 0,
  members: [{ principalId: "member", allocation: 1, ptoDates: [], onCallDates: [], recurringMeetingHoursPerWeek: 0 }],
  mustItems: [{ candidateId: "awaiting-new-estimate", estimateSource: "missing" }],
  carryover: [carry, { ...carry, candidateId: "left-out", tier: "wont", remainingPersonDays: 10 }],
};

it("runs the verified S070 candidate and uses only remaining active carryover effort", async () => {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    "../../../../skills/starter-packs/work-sprint-capacity/0.2.0.json", import.meta.url,
  ), "utf8")), { packId: "work-sprint-capacity", packVersion: "0.2.0" });
  const skill = pack.skills[0]!;
  expect(skill.semanticVersion).toBe("1.1.0");
  const manifest = parseYaml(Buffer.from(skill.files.find(file => file.path === "SKILL.md")!.contentBase64, "base64")
    .toString("utf8").split(/^---$/mu)[1]!).metadata.work;
  const compiler = newWorkSkillSchemaValidator();
  const validateInput = compiler.compile(manifest.inputSchema);
  const validateOutput = compiler.compile(manifest.outputSchema);
  const { carryReason: _reason, ...withoutReason } = carry;
  const cases = [
    { name: "at-limit", input: sample, expected: {
      status: "within-carryover-only-limit", remainingLoad: 3,
      deprioritized: ["left-out"],
      active: [{ candidateId: "existing", tier: "must", remainingPersonDays: 3 }],
      chronicCarryover: expect.arrayContaining([{ candidateId: "existing", kind: "chronic-carryover", recommendation: "split-for-review" }]),
    } },
    { name: "over-limit", input: { ...sample, carryover: [{ ...carry, remainingPersonDays: 3.1, carryCount: 1 }] },
      expected: { status: "carryover-alone-exceeds-limit", remainingLoad: 3.1, chronicCarryover: [] } },
    { name: "missing-reason", input: { ...sample, carryover: [withoutReason] }, refusal: "CARRYOVER_REASON_MISSING" },
    { name: "duplicate-across-scope", input: { ...sample, carryover: [{ ...carry, candidateId: "awaiting-new-estimate" }] },
      refusal: "INPUT_INVALID" },
  ];
  const receipts = [];
  for (const fixture of cases) {
    expect(validateInput(fixture.input)).toBe(true);
    const payload = Buffer.from(JSON.stringify(fixture.input)).toString("base64");
    const execution = await executeScript({
      inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
      script: [
        "const fs = require('node:fs'), path = require('node:path');",
        "const { preflight } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/capacity.cjs'));",
        `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
        "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'carryover.json'), JSON.stringify(preflight(input)));",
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
    const draft = execution.files.find(file => file.name === "carryover.json");
    expect(draft).toBeDefined();
    const output = JSON.parse(Buffer.from(draft!.contentBase64, "base64").toString("utf8"));
    expect(validateOutput(output)).toBe(true);
    expect(output).toMatchObject({
      mode: "capacity-carryover-preflight", capacity: { committedLoadLimit: 3 },
      needsEstimate: ["awaiting-new-estimate"], carryover: fixture.expected,
    });
    expect(output).not.toHaveProperty("committed");
    receipts.push({ case: fixture.name, exitCode: execution.exitCode, output });
  }
  expect(validateInput({ ...sample, syntheticOnly: false })).toBe(false);
  expect(validateInput({ ...sample, carryover: [{ ...carry, estimateSource: "team" }] })).toBe(false);
  expect(validateInput({ ...sample, carryover: [{ ...carry, originalEstimate: 20 }] })).toBe(false);
  const evidence = process.env.WORK_STACK_S070_CARRYOVER_EVIDENCE;
  if (evidence) writeFileSync(evidence, JSON.stringify({
    stableId: "S070", version: skill.semanticVersion, packDigest: pack.packDigest, versionDigest: skillContentDigest(skill),
    independentReview: false, formalGateDecision: null, receipts,
  }, null, 2) + "\n");
});
