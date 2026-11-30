import { z } from "zod";

export const SecurityReviewControlIds = ["access-governance", "change-authorization", "audit-evidence"] as const;
const control = z.enum(SecurityReviewControlIds);
const id = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$(?![\s\S])/);
const digest = z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/);
const day = z.string().length(10).date();

const subject = z.object({ scopeId: id, revisionSha256: digest }).strict();
const attestation = subject.extend({
  control,
  evidenceRef: id,
  evidenceSha256: digest,
  observedOn: day,
  validThrough: day,
  disposition: z.enum(["recorded", "gap", "not-assessed"]),
});
export const SecurityReviewEvidenceInput = z.object({
  syntheticOnly: z.literal(true),
  intent: z.literal("review-attestation-readiness"),
  subject,
  asOf: day,
  attestations: z.array(attestation).max(24),
}).strict();

export const SecurityReviewEvidenceOutput = z.object({
  scope: z.literal("synthetic-defensive-attestation-checklist"),
  subject,
  asOf: day,
  checks: z.array(z.object({
    control,
    state: z.enum([
      "evidence-ready", "missing-evidence", "scope-mismatch", "revision-mismatch",
      "outside-validity", "multiple-current-attestations", "reported-gap", "not-assessed",
    ]),
    evidence: z.array(z.object({ evidenceRef: id, evidenceSha256: digest }).strict()).max(24),
  }).strict()).length(SecurityReviewControlIds.length),
  reviewState: z.enum(["evidence-ready-for-human-review", "needs-resolution"]),
  humanDecisionRequired: z.literal(true),
}).strict();
