import { z } from "zod";

const id = z.string().regex(/^[A-Za-z0-9_-]{1,120}$/);
const text = z.string().trim().min(1).max(160);
const date = z.string().regex(/^20\d{2}-\d{2}-\d{2}$/);
const amount = z.number().int().min(-1_000_000_000).max(1_000_000_000);
const source = z.object({
  artifactId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
const signpost = z.object({ signal: text, threshold: text, observeVia: text }).strict();
const axis = z.object({
  driverId: id, impact: z.number().int().min(1).max(5), uncertainty: z.number().int().min(1).max(5),
  values: z.array(z.object({ valueId: id, delta: amount, signpost }).strict()).length(2),
}).strict();

export const ScenarioAnalysisFixture = z.object({
  compatibility: z.literal("S013-synthetic-two-axis-v1"),
  focalQuestion: text, decisionObject: text, horizonUntil: date,
  baseline: z.object({
    metricId: id, value: amount, asOf: date, unit: text, direction: z.enum(["higher-better", "lower-better"]),
  }).strict(),
  axes: z.array(axis).length(2),
  independentAxes: z.boolean(),
}).strict();

export const ScenarioAnalysisCandidateInput = ScenarioAnalysisFixture.extend({
  syntheticOnly: z.literal(true), source,
});

const scenario = z.object({
  assignment: z.array(z.object({ driverId: id, valueId: id }).strict()).length(2),
  metric: z.object({ metricId: id, unit: text, baseline: amount, deltas: z.array(amount).length(2), result: z.number().int() }).strict(),
  signposts: z.array(signpost).length(2),
  isDownside: z.boolean(),
  probability: z.null(),
}).strict();

export const ScenarioAnalysisCandidateOutput = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true), scope: z.literal("two-axis-provisional"), method: z.literal("axes-2x2"),
    focalQuestion: text, decisionObject: text, horizonUntil: date, source,
    scenarios: z.array(scenario).length(4),
    warnings: z.array(z.enum(["W_NO_DOWNSIDE", "W_PROBABILITY_OMITTED"])).min(1).max(2),
  }).strict(),
  z.object({
    ok: z.literal(false),
    error: z.object({
      code: z.enum(["E_INVALID_INPUT", "E_AXES_NOT_INDEPENDENT", "E_INSUFFICIENT_UNCERTAINTY"]),
    }).strict(),
  }).strict(),
]);
