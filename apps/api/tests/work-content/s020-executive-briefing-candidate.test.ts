import { readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { ExecutiveBriefingCandidateInput, ExecutiveBriefingCandidateOutput } from "@repo/contracts/executive-briefing-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { skillContentDigest, verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const basic = ExecutiveBriefingCandidateInput.parse({
  mode: "direct-chat", sourceReportRefs: [], requireIndependentSupport: true,
  items: [{
    kind: "audited-claim", claimId: "claim-1", text: "The order count was 18 in week 1.",
    allowedAssertion: "preliminary", independentSupportCount: 1, supportClusterIds: ["one"], sensitivity: "normal",
  }],
  requiredCaveats: ["Only the weekly sample was supplied.", "The source report has not been cross-checked."],
  question: "What is in the weekly material?",
  audience: { tier: "team", locale: "en-US" },
  lengthBudget: { bodyMax: 200, bodyUnit: "words", blufMaxChars: 250 },
});

it.each([
  { packVersion: "0.1.0", version: "1.0.1", machineCompatible: false },
  { packVersion: "0.2.0", version: "1.0.2", machineCompatible: true },
  { packVersion: "0.3.0", version: "1.0.3", machineCompatible: true },
])("executes immutable S020 $version with distinct Chat and workflow outcomes", async ({ packVersion, version, machineCompatible }) => {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    `../../../../skills/starter-packs/work-executive-briefing/${packVersion}.json`, import.meta.url,
  ), "utf8")), { packId: "work-executive-briefing", packVersion });
  const [skill] = pack.skills;
  if (!skill || pack.skills.length !== 1) throw new Error("expected one S020 package skill");
  expect(skill.semanticVersion).toBe(version);
  const manifest = skill.files.find(file => file.path === "SKILL.md");
  if (!manifest) throw new Error("missing packed SKILL.md");
  const frontmatter = Buffer.from(manifest.contentBase64, "base64").toString("utf8").split(/^---$/m)[1];
  if (!frontmatter) throw new Error("missing frontmatter");
  const { inputSchema, outputSchema } = parseYaml(frontmatter).metadata.work;
  const compiler = newWorkSkillSchemaValidator();
  const validateInput = compiler.compile(inputSchema);
  if (!machineCompatible) expect(() => compiler.compile(outputSchema)).toThrow(/items/);
  const validateOutput = machineCompatible ? compiler.compile(outputSchema) : null;

  const purportedStrong = {
    ...basic.items[0]!, allowedAssertion: "state" as const, supportClusterIds: ["one", "two"], independentSupportCount: 2,
  };
  const cases = [
    { id: "workflow-refuses-weak", input: { ...basic, mode: "workflow-stage" }, code: "S020_BLUF_UNSUPPORTED" },
    { id: "workflow-refuses-unverified", input: { ...basic, mode: "workflow-stage", items: [purportedStrong] }, code: "S020_DEPENDENCY_UNAVAILABLE" },
    { id: "chat-weak-to-preliminary", input: basic },
    { id: "chat-clamps-strong", input: { ...basic, items: [purportedStrong] } },
    { id: "chat-respects-omit", input: { ...basic, items: [{ ...purportedStrong, overclaimAllowed: "omit" }] }, code: "S020_INSUFFICIENT_POINTS" },
    { id: "chat-rejects-elevated", input: { ...basic, items: [{ ...purportedStrong, text: "This proves that policy changes caused the increase." }] }, code: "S020_INSUFFICIENT_POINTS" },
    { id: "chat-preserves-caveats-or-refuses", input: { ...basic, lengthBudget: { ...basic.lengthBudget, bodyMax: 12 } }, code: "S020_BUDGET_UNSATISFIABLE" },
  ];
  const records = [];
  for (const testCase of cases) {
    const input = ExecutiveBriefingCandidateInput.parse(testCase.input);
    expect(validateInput(input), testCase.id).toBe(true);
    const payload = Buffer.from(JSON.stringify(input)).toString("base64");
    const run = await executeScript({
      inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
      script: [
        "const fs = require('node:fs'), path = require('node:path');",
        "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/brief.cjs'));",
        `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
        "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'result.json'), JSON.stringify(method.brief(input)));",
      ].join("\n"), timeoutMs: 5_000,
    });
    expect(run.exitCode, run.stderr).toBe(0);
    const file = run.files.find(item => item.name === "result.json");
    const output = ExecutiveBriefingCandidateOutput.parse(JSON.parse(Buffer.from(file!.contentBase64, "base64").toString("utf8")));
    if (validateOutput) {
      expect(validateOutput(output), testCase.id).toBe(true);
      if (output.ok) {
        for (const field of ["conflicts", "unknowns", "risks", "omittedForAudience", "distributionFlags"]) {
          expect(validateOutput({ ...output, [field]: ["invented"] }), field).toBe(false);
        }
      }
    }
    if (testCase.code) {
      expect(output).toMatchObject({ ok: false, error: { code: testCase.code } });
      expect(output).not.toHaveProperty("draftKind");
    } else {
      expect(output).toMatchObject({
        ok: true, draftKind: "preliminary-draft", bluf: null, caveats: basic.requiredCaveats,
        provisionalLead: { assertion: "preliminary", refId: "claim-1" },
        keyPoints: [{ assertion: "preliminary", refId: "claim-1" }],
        notDecided: "No decision has been made.",
      });
    }
    records.push({ id: testCase.id, exitCode: run.exitCode, output });
  }
  const evidencePath = packVersion === "0.3.0" ? process.env.WORK_STACK_S020_BUDGET_EVIDENCE
    : packVersion === "0.2.0" ? process.env.WORK_STACK_S020_SCHEMA_EVIDENCE : process.env.WORK_STACK_S020_DEV_EVIDENCE;
  if (evidencePath) {
    writeFileSync(evidencePath, JSON.stringify({
      stableId: "S020", version: skill.semanticVersion, versionDigest: `sha256:${skillContentDigest(skill)}`,
      scope: "developer subprocess only; no verified source-report reads, product Chat or workflow success",
      independentReview: false, formalGateDecision: null, records,
    }, null, 2) + "\n");
  }
}, 30_000);

it.each([
  { id: "lead-character-budget", first: "The source lists queue records for " + "each available group ".repeat(6), bodyMax: 200, blufMaxChars: 80 },
  { id: "body-budget", first: "The source lists " + "the queue group ".repeat(8), bodyMax: 82, blufMaxChars: 250 },
])("selects a shorter qualifying lead when the first point fails $id", async ({ first, bodyMax, blufMaxChars }) => {
  const input = ExecutiveBriefingCandidateInput.parse({
    ...basic,
    lengthBudget: { ...basic.lengthBudget, bodyMax, blufMaxChars },
    items: [
      { ...basic.items[0]!, claimId: "long", text: first },
      { ...basic.items[0]!, claimId: "compact", text: "Queue entries exist." },
      { ...basic.items[0]!, claimId: "excluded", text: "This proves a cause." },
    ],
  });
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  const outcomes = [];
  for (const packVersion of ["0.2.0", "0.3.0"]) {
    const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
      `../../../../skills/starter-packs/work-executive-briefing/${packVersion}.json`, import.meta.url,
    ), "utf8")), { packId: "work-executive-briefing", packVersion });
    const [skill] = pack.skills;
    if (!skill) throw new Error("missing S020 pack");
    const manifest = skill.files.find(file => file.path === "SKILL.md");
    const contract = parseYaml(Buffer.from(manifest!.contentBase64, "base64").toString("utf8").split(/^---$/m)[1]!).metadata.work;
    const compiler = newWorkSkillSchemaValidator();
    expect(compiler.compile(contract.inputSchema)(input)).toBe(true);
    const run = await executeScript({
      inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
      script: [
        "const fs = require('node:fs'), path = require('node:path');",
        "const { brief } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/brief.cjs'));",
        `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
        "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'result.json'), JSON.stringify(brief(input)));",
      ].join("\n"), timeoutMs: 5_000,
    });
    expect(run.exitCode, run.stderr).toBe(0);
    const file = run.files.find(item => item.name === "result.json")!;
    const draft = ExecutiveBriefingCandidateOutput.parse(JSON.parse(Buffer.from(file.contentBase64, "base64").toString("utf8")));
    expect(compiler.compile(contract.outputSchema)(draft)).toBe(true);
    outcomes.push(draft);
  }
  expect(outcomes[0]).toMatchObject({ ok: false, error: { code: "S020_BUDGET_UNSATISFIABLE" } });
  expect(outcomes[1]).toMatchObject({
    ok: true, bluf: null, provisionalLead: { refId: "compact" }, keyPoints: [{ refId: "compact" }],
    caveats: basic.requiredCaveats, stats: { itemsUsed: 1, itemsIn: 3 },
  });
});
