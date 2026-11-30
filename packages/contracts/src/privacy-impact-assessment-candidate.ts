import { z } from "zod";

const id = z.string().min(1).max(80);
const overlay = z.enum(["CN", "US"]);
const source = z.object({ versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const field = z.object({
  entryId: id, fieldRef: id, category: id, purposeId: id.nullable(),
  necessity: z.enum(["required", "optional", "unverified"]), anchor: id,
}).strict();
const purpose = z.object({
  purposeId: id, permittedCategories: z.array(id).max(20), allowOptional: z.boolean(), anchor: id,
}).strict();

export const PrivacyImpactAssessmentCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  intent: z.literal("check-purpose-to-field-scope"),
  scope: z.object({ projectId: id, assessmentId: id, jurisdiction: overlay }).strict(),
  inventory: z.object({ source, assessmentId: id, fields: z.array(field).max(40) }).strict(),
  checklist: z.object({ source, jurisdiction: overlay, purposes: z.array(purpose).max(20) }).strict(),
}).strict();

export const PrivacyImpactAssessmentCandidateOutput = z.object({
  scope: PrivacyImpactAssessmentCandidateInput.shape.scope,
  summary: z.enum(["pending-human-review", "blocked-overlay"]),
  evidence: z.object({ inventory: source, checklist: source }).strict(),
  matrix: z.array(z.object({
    field,
    status: z.enum(["within-supplied-scope", "purpose-unverified", "unknown-purpose", "outside-supplied-scope", "necessity-unverified", "optional-outside-supplied-scope"]),
    purposeAnchor: id.nullable(),
  }).strict()).max(40),
  assumptions: z.tuple([z.literal("synthetic-field-metadata-only"), z.literal("supplied-purpose-checklist-only")]),
  unknownFieldIds: z.array(id).max(40),
  recommendedActions: z.array(z.enum(["select-matching-checklist", "confirm-purpose-and-necessity", "review-fields-outside-scope"])).max(3),
  validation: z.object({ overlayMatches: z.boolean(), allFieldsEvaluable: z.boolean() }).strict(),
  humanDecisionRequired: z.literal(true),
}).strict();
