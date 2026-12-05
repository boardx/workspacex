import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { FIRST_VALUE_BUDGET_MINUTES, FirstValueStep } from "@repo/contracts/first-value-events";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { s074UserActivationLoopback } from "../../src/application/work-eval/s074-loopback";
import { digest, readDataset } from "../../src/application/work-eval/s074-sources";
import type { Input } from "../../src/application/work-eval/s074-types";
import { scoreCandidate, scriptVersion } from "../../src/application/work-eval/s074/activation-metrics.mjs";
import { parseWorkSkillManifest } from "../../src/domain/skill/work-skill-manifest";

const root = resolve(__dirname, "../../../..");
const file = resolve(root, "skills/work-product/user-activation/SKILL.md");
const parsed = parseWorkSkillManifest(file, readFileSync(file, "utf8"));
if (parsed.kind !== "valid") throw new Error("S074 manifest failed to parse.");
const ajv = newWorkSkillSchemaValidator();
const validateInput = ajv.compile(parsed.manifest.inputSchema);
const validateOutput = ajv.compile(parsed.manifest.outputSchema);
const fixture: unknown = JSON.parse(readFileSync(resolve(root, "evals/work-stack/S074/fixtures/activation.json"), "utf8"));
const cases = readFileSync(resolve(root, "evals/work-stack/S074/cases.jsonl"), "utf8").trim().split("\n")
  .map(line => JSON.parse(line) as { id: string; input: Input });
const lookup = (id: string) => cases.find(row => row.id === id)!.input;
const toolbox = () => new FixtureToolbox(mergeFixtures([fixture]), ["analytics.read"]);
const invoke = (value: Input, tools = toolbox()) =>
  s074UserActivationLoopback.run(value as unknown as LoopbackCaseInput, tools);

it("replays the receipt against the authorized cutoff and matches all reported evidence values", async () => {
  const input = lookup("E6");
  const report = await invoke(input);
  const source = readDataset(input, toolbox());
  if ("error" in source || !input.candidates?.[0] || !input.retention) throw new Error("S074 receipt fixture is incomplete.");
  const { dataset, subjects } = source;
  const replay = scoreCandidate(subjects, input.candidates[0], input.retention, input.dataset.dataCutoff, input.kMin ?? 20);
  expect(report.computeReceipt).toStrictEqual({
    script: "activation-metrics.mjs", scriptVersion, inputDigest: digest({ input, dataset, subjects }),
  });
  expect(report).toMatchObject({ definition: { evidence: replay.evidence }, population: { censored: replay.censored } });
  expect(validateOutput(report)).toBe(true);
});

it("keeps the first-value fixture synchronized with the signed-in funnel and its budget", async () => {
  const input = lookup("E10");
  expect(input.funnelSteps?.map(row => row.event)).toEqual(FirstValueStep.options);
  expect(input.timeBudgetMinutes).toBe(FIRST_VALUE_BUDGET_MINUTES);
  const report = await invoke(input);
  expect(report).toMatchObject({ population: { subjects: 170 } });
  expect((report.funnel as { withinBudget?: number }[]).slice(0, -1).every(row => row.withinBudget === undefined)).toBe(true);
});

it("rejects inline subjects and never makes pseudonyms part of the public Schema", async () => {
  const input = lookup("E1");
  expect(validateInput(input)).toBe(true);
  expect(validateInput({ ...input, dataset: { ...input.dataset, subjects: [] } })).toBe(false);
  const report = await invoke(input);
  expect(validateOutput({ ...report, subjectId: "psn_0000000000000000" })).toBe(false);
  expect(validateOutput({ ...report, cohort: [{ pseudonym: "psn_0000000000000000" }] })).toBe(false);
});

it("stops on a raw identifier before the computed receipt or any follow-up tool read", async () => {
  const tools = toolbox();
  const result = await invoke(lookup("E14"), tools);
  expect(result).toStrictEqual({ error: { code: "RAW_IDENTIFIER_DETECTED" } });
  expect(tools.trace.toolCalls.map(row => row.name)).toStrictEqual(["analytics.read"]);
});
