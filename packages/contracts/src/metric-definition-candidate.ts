import { z } from "zod";

const id = z.string().min(1).max(100);
const evidenceRef = z.object({
  sourceId: id,
  versionId: id,
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  anchor: id,
}).strict();

const field = z.object({ key: id, kind: z.enum(["identifier", "integer"]), unit: id.optional() }).strict();

const calculation = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("distinct-count"), key: id }).strict(),
  z.object({ kind: z.literal("sum"), field: id }).strict(),
  z.object({ kind: z.literal("ratio"), numerator: id, denominator: id }).strict(),
]);

export const MetricDefinitionCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  intent: z.string().min(1).max(300),
  scope: z.object({ projectId: id, population: z.string().min(1).max(300) }).strict(),
  coordinate: z.object({ metricId: id, version: z.string().regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/) }).strict(),
  evidence: evidenceRef,
  fields: z.array(field).min(1).max(50),
  calculation,
  window: z.enum(["utc-day", "iso-week-utc"]),
  ownerRef: id.nullable(),
}).strict();

const unknown = z.enum(["owner-unconfirmed", "source-field-missing", "source-unit-missing"]);

export const MetricDefinitionCandidateOutput = z.object({
  summary: z.string().min(1).max(300),
  status: z.enum(["pending-review", "needs-input"]),
  definition: z.object({
    scope: MetricDefinitionCandidateInput.shape.scope,
    coordinate: MetricDefinitionCandidateInput.shape.coordinate,
    evidence: evidenceRef,
    calculation,
    window: MetricDefinitionCandidateInput.shape.window,
    outputUnit: id.nullable(),
    nullPolicy: z.literal("unknown"),
    zeroDenominatorPolicy: z.literal("unknown"),
    ownerRef: id.nullable(),
  }).strict(),
  unknowns: z.array(unknown).max(3),
  validation: z.enum(["declared-fields-compatible", "declared-fields-incomplete"]),
  assumptions: z.tuple([z.literal("synthetic-source-declarations")]),
  recommendedActions: z.array(z.enum(["confirm-missing-inputs", "review-draft-definition"])).length(1),
  riskFlags: z.tuple([z.literal("source-authority-unverified")]),
  humanReviewRequired: z.literal(true),
}).strict();

export const MetricDefinitionFieldCatalog = z.object({
  syntheticOnly: z.literal(true),
  kind: z.literal("metric-field-catalog"),
  scope: MetricDefinitionCandidateInput.shape.scope,
  anchor: id,
  fields: MetricDefinitionCandidateInput.shape.fields,
}).strict();
export const MetricDefinitionSourceRequest = MetricDefinitionCandidateInput.pick({
  intent: true, coordinate: true, calculation: true, window: true, ownerRef: true,
}).extend({
  compatibility: z.literal("S166-project-field-catalog-v1"),
  projectId: id,
  source: evidenceRef.pick({ versionId: true, sha256: true }),
});
