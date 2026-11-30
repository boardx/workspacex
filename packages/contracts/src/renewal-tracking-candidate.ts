import { z } from "zod";

const id = z.string().min(1).max(80);
const overlay = z.enum(["CN", "US"]);
const date = z.string().date();
const days = z.number().int().min(0).max(3650);
const source = z.object({ versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const notice = z.object({ sentOn: date, source, anchor: id }).strict();
const agreement = z.object({
  agreementId: id, source, termsAnchor: id,
  automatic: z.boolean().nullable(), renewalOn: date.nullable(), noticeDays: days.nullable(),
  recordedNotice: notice.nullable(),
}).strict();

export const RenewalTrackingCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  intent: z.literal("track-supplied-renewal-terms"),
  scope: z.object({ projectId: id, jurisdiction: overlay, asOf: date }).strict(),
  register: z.object({
    source, jurisdiction: overlay, reviewLeadDays: days, agreements: z.array(agreement).max(40),
  }).strict(),
}).strict();

export const RenewalTrackingCandidateOutput = z.object({
  scope: RenewalTrackingCandidateInput.shape.scope,
  summary: z.enum(["pending-human-review", "blocked-overlay"]),
  sourceRefs: z.object({ register: source }).strict(),
  renewals: z.array(z.object({
    agreementId: id,
    terms: agreement.pick({ source: true, termsAnchor: true, automatic: true, renewalOn: true, noticeDays: true }),
    notice: notice.nullable(),
    cutoff: date.nullable(),
    daysUntilCutoff: z.number().int().nullable(),
    status: z.enum(["not-automatic", "terms-unknown", "notice-date-unverified", "recorded-on-time", "recorded-after-cutoff",
      "cutoff-passed-without-record", "due-today", "within-review-window", "outside-review-window"]),
  }).strict()).max(40),
  assumptions: z.tuple([z.literal("calendar-days-from-supplied-terms-only")]),
  recommendedActions: z.array(z.enum(["select-matching-register", "confirm-missing-terms-or-notice", "review-upcoming-cutoff", "review-past-cutoff"])).max(4),
  validation: z.object({ overlayMatches: z.boolean(), termsComplete: z.boolean() }).strict(),
  humanDecisionRequired: z.literal(true),
}).strict();
