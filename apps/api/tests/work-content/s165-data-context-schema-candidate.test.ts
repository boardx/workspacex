import { readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import { DataContextCandidateInput, DataContextCandidateOutput } from "@repo/contracts/data-context-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { skillContentDigest, verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const scope = { projectId: "synthetic-project", datasetId: "synthetic-metrics" };
const metadata = {
  scope, rowGrain: "event", timeBasis: null,
  evidence: { sourceId: "a", versionId: "v1", anchor: "row-grain", sha256: "1".repeat(64) },
  fields: [{ key: "amount", kind: "integer", unit: "items", nullable: false }],
};
const sample = {
  syntheticOnly: true, intent: "Compare synthetic metadata", scope, requestedFields: ["amount", "unknown-key"],
  sources: [metadata, { ...metadata, rowGrain: "daily-total", evidence: { ...metadata.evidence, sourceId: "b" }, fields: [] }],
};

function readPackage(version: string) {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    `../../../../skills/starter-packs/work-data-context/${version}.json`, import.meta.url,
  ), "utf8")), { packId: "work-data-context", packVersion: version });
  const [skill] = pack.skills;
  if (!skill) throw new Error("missing exact S165 package");
  const manifest = skill.files.find(file => file.path === "SKILL.md");
  const work = parseYaml(Buffer.from(manifest!.contentBase64, "base64").toString("utf8").split(/^---$/m)[1]!).metadata.work;
  return { skill, work };
}

it("keeps the immutable method and validates unknown, declared and conflicting metadata exactly", async () => {
  const old = readPackage("0.1.0");
  const next = readPackage("0.2.0");
  expect(next.skill.semanticVersion).toBe("0.2.0");
  expect(old.skill.files.find(file => file.path === "scripts/extract.cjs")).toEqual(
    next.skill.files.find(file => file.path === "scripts/extract.cjs"),
  );
  const compiler = newWorkSkillSchemaValidator();
  expect(() => compiler.compile(old.work.outputSchema)).toThrow(/items/);
  const inputValidator = compiler.compile(next.work.inputSchema);
  const outputValidator = compiler.compile(next.work.outputSchema);

  const input = DataContextCandidateInput.parse(sample);
  expect(inputValidator(input)).toBe(true);
  const outcomes = [];
  for (const { skill } of [old, next]) {
    const value = Buffer.from(JSON.stringify(input)).toString("base64");
    const run = await executeScript({
      inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
      script: [
        "const fs = require('node:fs'), path = require('node:path');",
        "const { extractDataContext } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/extract.cjs'));",
        `const input = JSON.parse(Buffer.from('${value}', 'base64').toString('utf8'));`,
        "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'result.json'), JSON.stringify(extractDataContext(input)));",
      ].join("\n"), timeoutMs: 5_000,
    });
    expect(run.exitCode, run.stderr).toBe(0);
    const file = run.files.find(item => item.name === "result.json");
    if (!file) throw new Error("missing context output");
    outcomes.push(DataContextCandidateOutput.parse(JSON.parse(Buffer.from(file.contentBase64, "base64").toString("utf8"))));
  }

  const [before, output] = outcomes;
  if (!output) throw new Error("missing new context output");
  expect(output).toEqual(before);
  expect(outputValidator(output)).toBe(true);
  expect(output.artifact).toMatchObject({
    rowGrain: { status: "conflicting" }, timeBasis: { status: "unknown", alternatives: [] },
    fields: [{ key: "amount", definition: { status: "declared" } }, { key: "unknown-key", definition: { status: "unknown" } }],
  });
  const firstDeclaration = output.artifact.rowGrain.alternatives[0]!;
  const noEvidence = { ...firstDeclaration, evidence: [] };
  expect(outputValidator({ ...output, artifact: { ...output.artifact, timeBasis: {
    status: "unknown", alternatives: [{ value: "event-time-utc", evidence: [metadata.evidence] }],
  } } })).toBe(false);
  expect(outputValidator({ ...output, artifact: { ...output.artifact, rowGrain: {
    status: "conflicting", alternatives: [firstDeclaration],
  } } })).toBe(false);
  expect(outputValidator({ ...output, artifact: { ...output.artifact, rowGrain: {
    status: "declared", alternatives: [noEvidence],
  } } })).toBe(false);
  const outputPath = process.env.WORK_STACK_S165_SCHEMA_EVIDENCE;
  if (outputPath) writeFileSync(outputPath, JSON.stringify({
    stableId: "S165", version: next.skill.semanticVersion, versionDigest: `sha256:${skillContentDigest(next.skill)}`,
    scope: "developer-only package execution and strict format validation", independentReview: false, formalGateDecision: null,
    validatedOutput: output,
  }, null, 2) + "\n");
});
