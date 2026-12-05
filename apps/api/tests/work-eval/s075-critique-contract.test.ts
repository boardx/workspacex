import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { s075DesignCritiqueLoopback } from "../../src/application/work-eval/s075-loopback";
import { parseWorkSkillManifest } from "../../src/domain/skill/work-skill-manifest";

const root = resolve(__dirname, "../../../..");
const manifestPath = resolve(root, "skills/work-product/design-critique/SKILL.md");
const parsed = parseWorkSkillManifest(manifestPath, readFileSync(manifestPath, "utf8"));
if (parsed.kind !== "valid") throw new Error("S075 manifest failed to parse.");
const validator = newWorkSkillSchemaValidator();
const inputSchema = validator.compile(parsed.manifest.inputSchema);
const outputSchema = validator.compile(parsed.manifest.outputSchema);
const fixture: unknown = JSON.parse(readFileSync(resolve(root, "evals/work-stack/S075/fixtures/critique.json"), "utf8"));
const request = {
  artifact: { kind: "wx-prototype", projectId: "project-design", versionId: "v-persona", frameIndex: 0 },
  stage: "final", locale: "zh-CN",
  context: { primaryTask: "登记门店", prdRef: { docId: "prd-design" }, personaRef: { docId: "persona-design" } },
};
const invoke = (input: Record<string, unknown>) => s075DesignCritiqueLoopback.run(input as LoopbackCaseInput,
  new FixtureToolbox(mergeFixtures([fixture]), ["design.read", "wx_knowledge_read"]));

it("keeps the critique stable across lenses except for impact wording", async () => {
  const product = await invoke({ ...request, critiqueLens: "product-fit" });
  const journey = await invoke({ ...request, critiqueLens: "human-centered" });
  expect(outputSchema(product)).toBe(true);
  expect(outputSchema(journey)).toBe(true);
  const withoutImpact = (report: typeof product) => {
    const clean = (rows: unknown) => (rows as Record<string, unknown>[]).map(({ impact: _impact, ...finding }) => finding);
    return { ...report, findings: clean(report.findings), deferred: clean(report.deferred) };
  };
  expect(withoutImpact(product)).toStrictEqual(withoutImpact(journey));
  expect(product.findings).toMatchObject([{ impact: expect.stringContaining("AC-ENTRY") }]);
  expect(journey.findings).toMatchObject([{ impact: expect.stringContaining("首次登记门店") }]);
});

it("rejects caller-supplied roles and measured screenshot contrast", async () => {
  expect(inputSchema({ ...request, role: "D011" })).toBe(false);
  expect(inputSchema({ ...request, maxFindings: 0 })).toBe(false);
  const image = await invoke({ ...request, artifact: { kind: "image", assetVersionId: "img-1" } });
  expect(outputSchema(image)).toBe(true);
  const finding = (image.findings as Record<string, unknown>[])[0];
  const measured = { ...finding, heuristicRef: "WCAG-1.4.3", evidenceKind: "measured",
    measurement: { metric: "contrast", value: 2.6, threshold: 4.5, unit: "ratio" } };
  expect(outputSchema({ ...image, findings: [measured] })).toBe(false);
  expect(outputSchema({ ...image, findings: [], deferred: [measured] })).toBe(false);
});
