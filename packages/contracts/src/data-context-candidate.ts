import { z } from "zod";

const id = z.string().min(1).max(100);
const scope = z.object({ projectId: id, datasetId: id }).strict();
const evidence = z.object({
  sourceId: id,
  versionId: id,
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  anchor: id,
}).strict();

const field = z.object({
  key: id,
  kind: z.enum(["identifier", "integer", "decimal", "timestamp", "category"]),
  unit: id.nullable(),
  nullable: z.boolean().nullable(),
}).strict();

const fieldDefinition = field.omit({ key: true });

const source = z.object({
  scope,
  evidence,
  rowGrain: z.enum(["event", "entity", "daily-total", "weekly-total"]).nullable(),
  timeBasis: z.enum(["event-time-utc", "load-time-utc", "period-end-utc"]).nullable(),
  fields: z.array(field).max(80),
}).strict();

function claim<Value extends z.ZodTypeAny>(value: Value) {
  const alternative = z.object({ value, evidence: z.array(evidence).min(1).max(12) }).strict();
  return z.union([
    z.object({ status: z.literal("unknown"), alternatives: z.tuple([]) }).strict(),
    z.object({ status: z.literal("declared"), alternatives: z.tuple([alternative]) }).strict(),
    z.object({ status: z.literal("conflicting"), alternatives: z.array(alternative).min(2).max(12) }).strict(),
  ]);
}

export const DataContextCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  intent: z.string().min(1).max(300),
  scope,
  requestedFields: z.array(id).min(1).max(20),
  sources: z.array(source).min(1).max(12),
}).strict();

export const DataContextCandidateOutput = z.object({
  scope,
  summary: z.string().min(1).max(300),
  status: z.enum(["needs-evidence", "conflicting-evidence", "pending-review"]),
  sourceRefs: z.array(evidence).min(1).max(12),
  artifact: z.object({
    rowGrain: claim(source.shape.rowGrain.unwrap()),
    timeBasis: claim(source.shape.timeBasis.unwrap()),
    fields: z.array(z.object({ key: id, definition: claim(fieldDefinition) }).strict()).min(1).max(20),
  }).strict(),
  validation: z.literal("declared-metadata-compared"),
  assumptions: z.tuple([z.literal("synthetic-metadata-only")]),
  riskFlags: z.tuple([z.literal("source-authority-unverified")]),
  recommendedAction: z.enum(["add-missing-metadata", "resolve-source-conflict", "review-context"]),
  humanReviewRequired: z.literal(true),
}).strict();

function machineClaim<Value extends z.ZodTypeAny>(value: Value) {
  const [unknown, declared, conflicting] = claim(value).options;
  return z.union([unknown.extend({ alternatives: z.array(z.never()).max(0) }), declared, conflicting]);
}

// Preserve the evidence cardinality of all three claim states in Draft-07.
export const DataContextMachineCandidateOutput = DataContextCandidateOutput.extend({
  artifact: z.object({
    rowGrain: machineClaim(source.shape.rowGrain.unwrap()),
    timeBasis: machineClaim(source.shape.timeBasis.unwrap()),
    fields: z.array(z.object({ key: id, definition: machineClaim(fieldDefinition) }).strict()).min(1).max(20),
  }).strict(),
});
