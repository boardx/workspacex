import { z } from "zod";

const id = z.string().min(1).max(100);
const day = z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/);
const quantity = z.number().int().min(0).max(1_000_000);
const unit = z.enum(["calendar-days", "hours", "document-count"]);
const source = z.object({ sourceId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/), anchor: id }).strict();
const scope = z.object({ projectId: id, evaluationId: id, intent: z.literal("compare-declared-vendor-evidence") }).strict();

const rule = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("affirmative") }).strict(),
  z.object({ kind: z.literal("at-most"), threshold: quantity, unit }).strict(),
  z.object({ kind: z.literal("at-least"), threshold: quantity, unit }).strict(),
]);
const criterion = z.object({
  criterionId: id, required: z.boolean(), maxAgeDays: z.number().int().min(0).max(365), rule, source,
}).strict();
const declaredValue = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("statement"), value: z.boolean() }).strict(),
  z.object({ kind: z.literal("quantity"), value: quantity, unit }).strict(),
]);
const observation = z.object({
  observationId: id, criterionId: id, observedOn: day.nullable(), reading: declaredValue.nullable(), source,
}).strict();
const vendor = z.object({ vendorRef: id, ownerRef: id.nullable(), observations: z.array(observation).max(90) }).strict();

export const VendorReviewCandidateInput = z.object({
  syntheticOnly: z.literal(true), scope, asOf: day,
  criteria: z.array(criterion).min(1).max(20),
  vendors: z.array(vendor).min(2).max(10),
}).strict();

const finding = z.enum(["met", "not-met", "conflicting-evidence", "insufficient-evidence"]);
export const VendorReviewCandidateOutput = z.object({
  summary: z.string().min(1).max(160),
  scope,
  asOf: day,
  criteria: VendorReviewCandidateInput.shape.criteria,
  vendors: z.array(z.object({
    vendorRef: id, ownerRef: id.nullable(),
    readiness: z.enum(["ready-for-human-review", "required-gaps-or-discrepancies"]),
    assessments: z.array(z.object({
      criterionId: id,
      finding,
      observations: z.array(observation.extend({
        disposition: z.enum(["assessed", "stale", "missing-date-or-value", "incompatible-reading"]),
      })).max(90),
    }).strict()).min(1).max(20),
  }).strict()).min(2).max(10),
  recommendation: z.literal("review-requirements-and-evidence"),
  assumptions: z.tuple([z.literal("synthetic-criteria-and-observations")]),
  validation: z.literal("checked-reading-type-unit-and-freshness"),
  riskFlags: z.tuple([z.literal("source-authority-unverified")]),
  humanReviewRequired: z.literal(true),
}).strict();
