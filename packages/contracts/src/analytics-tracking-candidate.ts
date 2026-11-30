import { z } from "zod";

const id = z.string().min(1).max(100);
const code = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/);
const event = z.enum(["campaign-view", "checkout-step", "conversion", "form-completed"]);
const field = z.enum(["campaign-code", "channel", "placement", "conversion-kind"]);
const source = z.object({ sourceId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/), anchor: id }).strict();
const scope = z.object({ projectId: id, measurementPlanRef: id, intent: z.literal("review-synthetic-event-contract") }).strict();
const propertyRule = z.object({ field, required: z.boolean(), allowedCodes: z.array(code).min(1).max(20) }).strict();
const spec = z.object({
  event, properties: z.array(propertyRule).min(1).max(4), minAcceptedFixtures: z.number().int().min(1).max(20),
}).strict();
const sample = z.object({
  sampleId: z.string().regex(/^fixture-[1-9]\d{0,7}$/),
  event,
  properties: z.array(z.object({ field, value: code }).strict()).max(4),
}).strict();

export const AnalyticsTrackingCandidateInput = z.object({
  syntheticOnly: z.literal(true), scope,
  sources: z.object({ contract: source, fixture: source }).strict(),
  plan: z.array(spec).min(1).max(4),
  samples: z.array(sample).max(80),
}).strict();

export const AnalyticsTrackingCandidateOutput = z.object({
  summary: z.string().min(1).max(160),
  scope,
  sources: AnalyticsTrackingCandidateInput.shape.sources,
  state: z.enum(["fixture-ready-for-review", "fixture-gaps-present"]),
  coverage: z.array(z.object({
    event,
    minAcceptedFixtures: spec.shape.minAcceptedFixtures,
    conformingFixtures: z.number().int().min(0).max(80),
    status: z.enum(["covered", "insufficient-conforming-fixtures"]),
  }).strict()).min(1).max(4),
  results: z.array(z.object({
    sampleId: sample.shape.sampleId,
    event,
    status: z.enum(["conforms", "violates-contract", "event-outside-plan"]),
    issues: z.array(z.object({
      field, kind: z.enum(["required-field-missing", "field-outside-plan", "code-not-allowed"]),
    }).strict()).max(8),
  }).strict()).max(80),
  validation: z.literal("checked-declared-event-fields-and-codes"),
  assumptions: z.tuple([z.literal("synthetic-enumerated-event-metadata")]),
  riskFlags: z.tuple([z.literal("source-authority-unverified"), z.literal("no-live-instrumentation-verified")]),
  recommendation: z.literal("review-fixture-coverage-and-mismatches"),
  humanReviewRequired: z.literal(true),
}).strict();
