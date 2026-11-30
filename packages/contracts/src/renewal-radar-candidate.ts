import { z } from "zod";

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/);
const source = z.object({ versionId: id, sha256: z.string().regex(/^[0-9a-f]{64}$/) }).strict();
const day = z.string().date();
const scope = z.object({ projectId: id, asOf: day, windowDays: z.number().int().min(1).max(365) }).strict();

export const RenewalRadarCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  mode: z.literal("radar"),
  scope,
  snapshot: z.object({
    source, contracts: z.array(z.object({
      contractId: id, expiresOn: day.nullable(), autoRenews: z.boolean().nullable(),
      noticeDays: z.number().int().min(0).max(365).nullable(),
      signal: z.enum(["non-renewal-notice-received", "health-red", "open-escalation", "recent-activity"]).nullable(),
      anchor: id,
    }).strict()).max(50),
  }).strict(),
  policy: z.object({ source, internalLeadDays: z.number().int().min(0).max(120), procurementLeadDays: z.number().int().min(0).max(120) }).strict(),
}).strict();

export const RenewalRadarCandidateOutput = z.object({
  summary: z.literal("pending-renewal-review"),
  scope,
  evidence: z.object({ snapshot: source, policy: source }).strict(),
  calendar: z.array(z.object({
    contractId: id, anchor: id, expiresOn: day.nullable(), noticeDeadline: day.nullable(), actionBy: day.nullable(),
    verdict: z.enum(["at-risk", "needs-attention", "on-track", "insufficient-evidence"]),
    reason: z.enum(["non-renewal-notice-received", "health-red", "open-escalation", "recent-activity", "terms-unverified", "signals-unverified"]),
  }).strict()).max(50),
  unknowns: z.array(id).max(50),
  riskFlags: z.array(id).max(50),
  assumptions: z.tuple([z.literal("synthetic-utc-calendar-days")]),
  recommendedActions: z.array(z.enum(["verify-missing-terms-or-signals", "review-flagged-renewals"])).max(2),
  validation: z.object({ completeWithinWindow: z.boolean() }).strict(),
  humanDecisionRequired: z.literal(true),
}).strict();
