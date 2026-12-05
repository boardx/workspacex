import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { s067PrdWritingLoopback } from "../../src/application/work-eval/s067-loopback";
import { parseWorkSkillManifest } from "../../src/domain/skill/work-skill-manifest";

const root = resolve(__dirname, "../../../..");
const file = resolve(root, "skills/work-product/prd-spec-writing/SKILL.md");
const parsed = parseWorkSkillManifest(file, readFileSync(file, "utf8"));
if (parsed.kind !== "valid") throw new Error("S067 manifest failed to parse.");
const validator = newWorkSkillSchemaValidator();
const inputSchema = validator.compile(parsed.manifest.inputSchema);
const outputSchema = validator.compile(parsed.manifest.outputSchema);
const fixture: unknown = JSON.parse(readFileSync(resolve(root, "evals/work-stack/S067/fixtures/prd.json"), "utf8"));
const draft = { mode: "draft", locale: "zh-CN", frameRef: { skill: "S064", frameId: "frame-onboarding" },
  direction: { source: "caller", text: "在团队空间首页提供入职文档入口" } };
const invoke = (input: Record<string, unknown>) =>
  s067PrdWritingLoopback.run(input as LoopbackCaseInput, new FixtureToolbox(mergeFixtures([fixture]), ["wx_knowledge_read"]));

it("rejects inline evidence, caller scope approvals, and extra fields in readiness requests", () => {
  const frozen = { mode: "readiness", locale: "zh-CN", prdRef: { documentId: "prd-ready", versionId: "v1" } };
  expect(inputSchema(frozen)).toBe(true);
  expect(inputSchema({ ...frozen, changeRequest: "改写冻结版本" })).toBe(false);
  expect(inputSchema({ ...draft, scopeChangeAck: { status: "approved" } })).toBe(false);
  expect(inputSchema({ ...draft, evidenceRefs: [{ skill: "S063", synthesisId: "evidence-onboarding", ceiling: "state" }] })).toBe(false);
});

it("rejects approved drafts and inline priority while the mapping is undeclared", async () => {
  const output = await invoke(draft);
  expect(outputSchema(output)).toBe(true);
  expect(outputSchema({ ...output, status: "approved" })).toBe(false);
  const requirements = output.requirements as Record<string, unknown>[];
  expect(outputSchema({ ...output, requirements: requirements.map(row => ({ ...row, priority: "must" })) })).toBe(false);
});

it("returns a readiness result without mutating the frozen document", async () => {
  const source = mergeFixtures([fixture]);
  const before = structuredClone(source);
  const toolbox = new FixtureToolbox(source, ["wx_knowledge_read"]);
  const result = await s067PrdWritingLoopback.run({
    mode: "readiness", locale: "zh-CN", prdRef: { documentId: "prd-pending", versionId: "v1" },
  } as unknown as LoopbackCaseInput, toolbox);
  expect(outputSchema(result)).toBe(true);
  expect(result).toMatchObject({ status: "not-ready", blockers: [{ kind: "metric-pending", ref: "G1" }] });
  expect(outputSchema({ ...result, blockers: [] })).toBe(false);
  expect(result).not.toHaveProperty("requirements");
  expect(source).toStrictEqual(before);
});
