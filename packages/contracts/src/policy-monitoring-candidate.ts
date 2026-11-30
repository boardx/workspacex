import { z } from "zod";

const id = z.string().min(1).max(80);
const overlay = z.enum(["CN", "US"]);
const date = z.string().date();
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const source = z.object({ versionId: id, sha256: digest }).strict();
const section = z.object({
  sectionId: id, textSha256: digest, anchor: id,
  controlIds: z.array(id).max(10).nullable(),
}).strict();
const revision = z.object({
  source, policyId: id, jurisdiction: overlay, revisedOn: date, inventoryComplete: z.boolean(),
  sections: z.array(section).max(40),
}).strict();

export const PolicyMonitoringCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  intent: z.literal("compare-internal-policy-revisions"),
  scope: z.object({ projectId: id, policyId: id, jurisdiction: overlay }).strict(),
  baseline: revision,
  current: revision,
}).strict();

export const PolicyMonitoringCandidateOutput = z.object({
  scope: PolicyMonitoringCandidateInput.shape.scope,
  summary: z.enum(["pending-human-review", "blocked-overlay"]),
  evidence: z.object({ baseline: source, current: source }).strict(),
  changes: z.array(z.object({
    sectionId: id,
    status: z.enum(["added-to-revision", "absent-from-revision", "changed", "presence-unknown"]),
    changedFields: z.array(z.enum(["text", "control-links"])).max(2),
    before: section.nullable(),
    after: section.nullable(),
  }).strict()).max(80),
  controlsToReview: z.array(id).max(800),
  unknownControlLinkSectionIds: z.array(id).max(80),
  assumptions: z.tuple([z.literal("internal-synthetic-revision-diff"), z.literal("control-links-come-from-supplied-records")]),
  recommendedActions: z.array(z.enum(["select-matching-revisions", "verify-section-inventory", "confirm-control-links", "review-observed-policy-changes"])).max(4),
  validation: z.object({ overlayMatches: z.boolean(), inventoryComplete: z.boolean() }).strict(),
  humanDecisionRequired: z.literal(true),
}).strict();
