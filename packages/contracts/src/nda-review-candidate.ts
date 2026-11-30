import { z } from "zod";

const id = z.string().min(1).max(80);
const overlay = z.enum(["CN", "US"]);
const days = z.number().int().positive().max(36500);
const source = z.object({ versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const term = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("fixed-days"), days }).strict(),
  z.object({ kind: z.literal("indefinite") }).strict(),
  z.object({ kind: z.literal("unstated") }).strict(),
]);
const anchor = z.object({ blockId: id, quote: z.string().min(1).max(1000) }).strict();
const obligation = z.object({ receivingPartyId: id, term, anchor }).strict();

export const NdaReviewCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  intent: z.literal("triage-nda-obligations"),
  scope: z.object({ projectId: id, jurisdiction: overlay }).strict(),
  nda: z.object({ source, partyIds: z.tuple([id, id]), obligations: z.array(obligation).max(30) }).strict(),
  checklist: z.object({ source, jurisdiction: overlay, requireBothDirections: z.boolean(), maxFixedDays: days }).strict(),
}).strict();

const finding = z.object({
  receivingPartyId: id,
  status: z.enum(["within-limit", "over-limit", "indefinite", "unstated", "missing", "conflicting", "overlay-mismatch"]),
  term: term.nullable(),
  anchors: z.array(anchor).max(30),
}).strict();

export const NdaReviewCandidateOutput = z.object({
  scope: NdaReviewCandidateInput.shape.scope,
  summary: z.enum(["pending-review", "blocked-overlay"]),
  obligationMatrix: z.tuple([finding, finding]),
  evidence: z.object({ nda: source, checklist: source }).strict(),
  assumptions: z.tuple([z.literal("synthetic-normalized-confidentiality-obligations")]),
  unknowns: z.array(id).max(2),
  recommendedActions: z.array(z.enum(["select-matching-checklist", "confirm-direction", "confirm-terms", "review-duration"])).max(4),
  validation: z.object({
    overlayMatches: z.boolean(),
    directionality: z.enum(["both-directions-evidenced", "one-direction-evidenced", "unknown"]),
    requiredDirectionsEvidenced: z.boolean(),
  }).strict(),
  riskFlags: z.array(z.enum(["overlay-mismatch", "direction-unverified", "terms-unresolved", "duration-check"])).max(4),
  humanDecisionRequired: z.literal(true),
}).strict();
