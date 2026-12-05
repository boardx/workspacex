import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { s065OpportunityMappingLoopback } from "../../src/application/work-eval/s065-loopback";
import { parseWorkSkillManifest } from "../../src/domain/skill/work-skill-manifest";

const skill = resolve(__dirname, "../../../../skills/work-product/opportunity-mapping/SKILL.md");
const parsed = parseWorkSkillManifest(skill, readFileSync(skill, "utf8"));
if (parsed.kind !== "valid") throw new Error("S065 manifest failed to parse.");
const validator = newWorkSkillSchemaValidator();
const input = validator.compile(parsed.manifest.inputSchema);
const output = validator.compile(parsed.manifest.outputSchema);
const request = { mode: "build", locale: "en-US", outcome: { actor: "Dispatchers", behavior: "Complete dispatch", direction: "increase" },
  seedOpportunities: ["Dispatchers need to find open inventory space"] };

it("rejects caller-supplied evidence, confidence, prevalence and accepted decisions", async () => {
  const ref = { skill: "S063", synthesisId: "synthetic-source" };
  expect(input({ ...request, synthesisRefs: [ref] })).toBe(true);
  expect(input({ ...request, synthesisRefs: [{ ...ref, confidence: "high", prevalence: { experienceParticipants: 9, of: 9 } }] })).toBe(false);
  expect(input({ ...request, findings: [{ findingId: "F1", claim: "Synthetic evidence" }] })).toBe(false);
  const map = await s065OpportunityMappingLoopback.run(request as unknown as LoopbackCaseInput,
    new FixtureToolbox(mergeFixtures([]), ["wx_knowledge_read"]));
  expect(output(map)).toBe(true);
  expect(output({ ...map, score: 95 })).toBe(false);
  expect(output({ ...map, decision: { status: "accepted", proposedTarget: "O1", targetPath: ["O1"] } })).toBe(false);
});

it("keeps a ref-only minimal error independent of success-only Schema conditions", async () => {
  const problem = await s065OpportunityMappingLoopback.run({
    ...request, synthesisRefs: [{ skill: "S063", synthesisId: "missing" }],
  } as unknown as LoopbackCaseInput, new FixtureToolbox(mergeFixtures([]), ["wx_knowledge_read"]));
  expect(problem).toStrictEqual({ error: { code: "SYNTHESIS_REF_NOT_FOUND" } });
  expect(output(problem)).toBe(true);
  expect(output({ ...problem, opportunities: [] })).toBe(false);
});
