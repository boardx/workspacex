import { z } from "zod";

const id = z.string().min(1).max(100);
const day = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/);
const sha256 = z.string().regex(/^[0-9a-f]{64}$/);
const decimal = z.string().regex(/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$|^-(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/).max(40);
const point = z.object({ x: day, y: decimal.nullable(), series: id }).strict();
const gate = z.object({
  gate: z.enum(["pass", "pass-with-caveats", "block"]),
  ruleSetDigest: sha256,
  requiredCaveats: z.array(z.object({ ruleId: id, text: z.string().min(1).max(300) }).strict()).max(20),
}).strict();
const dataset = z.object({
  datasetId: id, sha256,
  timeWindow: z.object({ from: day, to: day }).strict(),
  timezone: id,
  unit: id,
  metric: z.enum(["number", "currency", "ratio"]),
  currency: z.enum(["CNY", "USD"]).optional(),
  taxTreatment: z.enum(["included", "excluded"]).optional(),
  denominator: id.optional(),
  rows: z.array(point).min(1).max(200),
}).strict();
export const DashboardVisualizationInput = z.object({
  question: z.string().min(1).max(140),
  intent: z.literal("trend"),
  audience: z.literal("dashboard"),
  mode: z.literal("spec"),
  locale: z.enum(["zh-CN", "en-US"]),
  dataset,
  validationGate: gate.optional(),
}).strict();
const pointCheck = z.object({ seriesKey: id, xKey: day, plotted: decimal.nullable(), source: decimal.nullable() }).strict();
const chart = z.object({
  chartId: z.literal("C1"), status: z.literal("ok"),
  spec: z.object({
    chartType: z.enum(["line", "bar-vertical"]),
    title: z.string(), subtitle: z.string(),
    x: z.object({ field: z.literal("x"), label: z.string(), scale: z.enum(["time", "band"]) }).strict(),
    y: z.object({ field: z.literal("y"), label: z.string(), unit: id, scale: z.literal("linear"), zero: z.literal(true) }).strict(),
    series: z.object({ field: z.literal("series"), palette: z.literal("okabe-ito"), order: z.array(id).min(1).max(8) }).strict(),
    missing: z.literal("gap"),
  }).strict(),
  reconciliation: z.object({
    pointsChecked: z.number().int().positive(), mismatches: z.array(z.never()).max(0), points: z.array(pointCheck).min(1).max(200),
  }).strict(),
  dataTable: z.array(point).min(1).max(200),
  visualCheck: z.literal("not-performed"),
  visualIssues: z.array(z.never()).max(0),
  annotations: z.array(z.object({ source: z.enum(["caveat", "method"]), ruleId: id.optional(), text: z.string() }).strict()),
  altText: z.string().max(200),
  rejectedAlternatives: z.array(z.object({ chartType: z.literal("dual-axis"), reason: z.string() }).strict()).length(1),
}).strict();
const refused = z.discriminatedUnion("code", [
  z.object({ code: z.literal("UPSTREAM_GATE_BLOCKED"), blockingRuleIds: z.array(id) }).strict(),
  z.object({ code: z.literal("INPUT_HASH_MISMATCH"), expected: sha256, actual: sha256 }).strict(),
  z.object({ code: z.literal("DENOMINATOR_MISSING") }).strict(),
  z.object({ code: z.literal("UNIT_MISSING"), columns: z.array(id) }).strict(),
  z.object({ code: z.literal("OUTPUT_INVARIANT_VIOLATION"), invariant: id }).strict(),
]);
const baseOutput = z.object({
  intentResolved: z.literal("trend"), intentInferred: z.literal(false), inputSha256Recomputed: sha256,
  runtime: z.object({ engine: z.literal("spec-only"), fontFamily: z.literal("not-rendered"), libVersions: z.object({}).strict() }).strict(),
}).strict();
export const DashboardVisualizationOutput = z.discriminatedUnion("status", [
  baseOutput.extend({ status: z.literal("partial"), charts: z.array(chart).length(1) }),
  baseOutput.extend({ status: z.literal("refused"), charts: z.array(z.never()).max(0), error: refused }),
]);
