import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { historicalValues, resolveWindow, shiftDays } from "../../src/application/work-eval/s072-compute";
import { s072MetricsReviewLoopback } from "../../src/application/work-eval/s072-loopback";
import { defaultParams } from "../../src/application/work-eval/s072-sources";
import { noiseBand } from "../../src/application/work-eval/s072/noise-band.mjs";
import { parseWorkSkillManifest } from "../../src/domain/skill/work-skill-manifest";

const root = resolve(__dirname, "../../../..");
const file = resolve(root, "skills/work-product/metrics-review/SKILL.md");
const parsed = parseWorkSkillManifest(file, readFileSync(file, "utf8"));
if (parsed.kind !== "valid") throw new Error("S072 manifest failed to parse.");
const ajv = newWorkSkillSchemaValidator();
const input = ajv.compile(parsed.manifest.inputSchema);
const output = ajv.compile(parsed.manifest.outputSchema);
const fixture: unknown = JSON.parse(readFileSync(resolve(root, "evals/work-stack/S072/fixtures/metrics.json"), "utf8"));
const cases = readFileSync(resolve(root, "evals/work-stack/S072/cases.jsonl"), "utf8").trim().split("\n")
  .map(line => JSON.parse(line) as { id: string; input: LoopbackCaseInput });
const sample = cases.find(row => row.id === "E3")!.input;

it("computes the stated median/MAD band from week-aligned values without mutation", () => {
  const values = [.121, .118, .124, .120, .119, .123, .122, .120];
  const band = noiseBand(values, 3);
  expect(band?.low).toBeCloseTo(.1138283, 8);
  expect(band?.high).toBeCloseTo(.1271717, 8);
  expect(values[0]).toBe(.121);
  expect(noiseBand(values.slice(0, 5), 3)).toBeUndefined();
});

it("aligns daily baseline with the same weekday and preserves monthly comparison shape", () => {
  const date = "2026-04-06";
  const daily = Array.from({ length: 60 }, (_, i) => ({
    periodStart: shiftDays(date, -i - 1),
    value: (i + 1) % 7 === 0 ? 7 : 70,
  }));
  expect(historicalValues(daily, { start: date, end: "2026-04-07" }, "day", "count", defaultParams, 200)
    .map(row => row.value)).toEqual(Array(8).fill(7));
  expect(resolveWindow({ current: { start: "2026-03-01", end: "2026-04-01" }, grain: "month" }, "2026-04-05")?.comparison)
    .toEqual({ start: "2026-02-01", end: "2026-03-01" });
});

it("does not allow inline data for an authorized reference or write a product decision into the report", async () => {
  const metrics = (sample as Record<string, unknown>).metrics as Record<string, unknown>[];
  expect(input(sample)).toBe(true);
  expect(input({ ...sample, metrics: metrics.map(row => ({ ...row, series: [{ periodStart: "2026-04-06", value: 1 }] })) })).toBe(false);
  const run = await s072MetricsReviewLoopback.run(sample, new FixtureToolbox(mergeFixtures([fixture]), ["metrics.read", "wx_knowledge_read"]));
  expect(output(run)).toBe(true);
  expect(output({ ...run, shipIt: true })).toBe(false);
});

it("returns a capability denial only for a source already known to the caller", async () => {
  const toolbox = new FixtureToolbox(mergeFixtures([fixture]), ["wx_knowledge_read"]);
  const result = await s072MetricsReviewLoopback.run(sample, toolbox);
  expect(result).toStrictEqual({ error: { code: "DATA_ACCESS_DENIED" } });
  expect(output(result)).toBe(true);
  expect(toolbox.trace.toolCalls).toEqual([]);
});
