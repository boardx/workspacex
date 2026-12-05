import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { s066ProductBrainstormingLoopback } from "../../src/application/work-eval/s066-loopback";
import { parseWorkSkillManifest } from "../../src/domain/skill/work-skill-manifest";

const file = resolve(__dirname, "../../../../skills/work-product/product-brainstorming/SKILL.md");
const parsed = parseWorkSkillManifest(file, readFileSync(file, "utf8"));
if (parsed.kind !== "valid") throw new Error("S066 manifest failed to parse.");
const ajv = newWorkSkillSchemaValidator();
const validateInput = ajv.compile(parsed.manifest.inputSchema);
const validateOutput = ajv.compile(parsed.manifest.outputSchema);
const request = { problemStatement: "新成员入职首周找不到团队文档", locale: "zh-CN" };
const invoke = (input: Record<string, unknown>, fixture: unknown[] = [], permitted: string[] = []) =>
  s066ProductBrainstormingLoopback.run(input as LoopbackCaseInput, new FixtureToolbox(mergeFixtures(fixture), permitted));

it("rejects caller-authored identities, inline certainty, and output rankings", async () => {
  expect(validateInput({ ...request, author: { kind: "user", userId: "forged" } })).toBe(false);
  expect(validateInput({ ...request, groundingRefs: [{ skill: "S063", synthesisId: "source", findingId: "F2", confidence: "high" }] })).toBe(false);
  const workshop = await invoke(request);
  expect(validateOutput(workshop)).toBe(true);
  expect(validateOutput({ ...workshop, score: 95 })).toBe(false);
});

it("distinguishes a missing capability only for an already known reference", async () => {
  const fixtures = [{ brainstormContext: { actorId: "workshop-fixture-actor", knownResourceIds: ["known-source"] } }];
  const candidate = (synthesisId: string) => ({ ...request, groundingRefs: [{ skill: "S063", synthesisId }] });
  const known = await invoke(candidate("known-source"), fixtures);
  const unknown = await invoke(candidate("different-source"), fixtures);
  expect(known).toStrictEqual({ error: { code: "GROUNDING_ACCESS_DENIED" } });
  expect(unknown).toStrictEqual({ error: { code: "GROUNDING_REF_NOT_FOUND" } });
  expect(validateOutput(known)).toBe(true);
  expect(validateOutput(unknown)).toBe(true);
});

it("uses session identity for contributed ideas without embedding it in prose", async () => {
  const session = [{ brainstormContext: { actorId: "actual-synthetic-author" } }];
  const result = await invoke({ ...request, mode: "stress-test", seedIdeas: ["先整理一次入职任务案例"] }, session);
  expect(result).toMatchObject({ ideas: [{ author: { kind: "user", userId: "actual-synthetic-author" } }] });
  expect(JSON.stringify(result.shortlist)).not.toContain("actual-synthetic-author");
});
