import { z } from "zod";

const id = z.string().min(1).max(80);
const overlay = z.enum(["CN", "US"]);
const basisPoints = z.number().int().min(0).max(10000);
const days = z.number().int().min(0).max(3650);
const source = z.object({ versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const anchor = z.object({ blockId: id, quote: z.string().min(1).max(1000) }).strict();
const commitment = z.object({
  serviceId: id,
  window: z.enum(["calendar-month", "calendar-quarter"]),
  uptimeBps: basisPoints,
  anchor,
}).strict();

export const VendorAgreementReviewCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  intent: z.literal("triage-vendor-service-commitments"),
  scope: z.object({ projectId: id, jurisdiction: overlay }).strict(),
  agreement: z.object({
    source,
    commitments: z.array(commitment).max(30),
    renewal: z.object({ automatic: z.boolean().nullable(), noticeDays: days.nullable(), anchor }).strict().nullable(),
  }).strict(),
  checklist: z.object({
    source,
    jurisdiction: overlay,
    services: z.array(z.object({
      serviceId: id,
      window: commitment.shape.window,
      minUptimeBps: basisPoints,
    }).strict()).min(1).max(20),
    maxNoticeDays: days,
  }).strict(),
}).strict();

export const VendorAgreementReviewCandidateOutput = z.object({
  scope: VendorAgreementReviewCandidateInput.shape.scope,
  summary: z.enum(["pending-review", "blocked-overlay"]),
  evidence: z.object({ agreement: source, checklist: source }).strict(),
  services: z.array(z.object({
    serviceId: id,
    status: z.enum(["meets-floor", "below-floor", "missing", "window-mismatch", "conflicting", "overlay-mismatch"]),
    deltaBps: z.number().int().min(-10000).max(10000).nullable(),
    anchors: z.array(anchor).max(30),
  }).strict()).min(1).max(20),
  renewal: z.object({
    status: z.enum(["within-limit", "above-limit", "not-automatic", "unknown", "overlay-mismatch"]),
    noticeDays: days.nullable(),
    anchor: anchor.nullable(),
  }).strict(),
  assumptions: z.tuple([z.literal("synthetic-service-and-renewal-checklist")]),
  unknownServiceIds: z.array(id).max(20),
  recommendedActions: z.array(z.enum(["select-matching-checklist", "confirm-service-terms", "review-service-deviations", "confirm-renewal-terms", "review-renewal-notice"])).max(5),
  validation: z.object({ overlayMatches: z.boolean(), servicesMeetFloor: z.boolean(), renewalKnown: z.boolean() }).strict(),
  riskFlags: z.array(z.enum(["overlay-mismatch", "service-unknown", "service-deviation", "renewal-unknown", "renewal-deviation"])).max(5),
  humanDecisionRequired: z.literal(true),
}).strict();
