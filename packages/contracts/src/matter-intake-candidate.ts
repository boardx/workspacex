import { z } from "zod";

const id = z.string().min(1).max(80);
const overlay = z.enum(["CN", "US"]);
const lane = z.enum(["contract-review", "nda-review", "vendor-review", "general-matter"]);
const slot = z.enum(["request-summary", "contract-draft", "counterparty-record", "business-context", "prior-review"]);
const date = z.string().date();
const source = z.object({ versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const material = z.object({ type: slot, source, anchor: id }).strict();

export const MatterIntakeCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  intent: z.literal("prepare-matter-intake"),
  scope: z.object({ projectId: id, intakeKey: id, jurisdiction: overlay, asOf: date }).strict(),
  request: z.object({
    lane: lane.nullable(),
    requestSource: source,
    requestedReviewBy: date.nullable(),
    materials: z.array(material).max(30),
  }).strict(),
  checklist: z.object({
    source,
    jurisdiction: overlay,
    lanes: z.array(z.object({ lane, requiredSlots: z.array(slot).min(1).max(5), requireRequestedReviewDate: z.boolean() }).strict()).min(1).max(4),
  }).strict(),
}).strict();

export const MatterIntakeCandidateOutput = z.object({
  scope: MatterIntakeCandidateInput.shape.scope,
  summary: z.enum(["ready-for-human-triage", "needs-information", "blocked-overlay"]),
  recommendedLane: lane.nullable(),
  requestedTiming: z.object({
    state: z.enum(["earlier-than-as-of", "on-as-of", "later-than-as-of", "unspecified", "blocked-overlay"]),
    requestedReviewBy: date.nullable(),
    requestSource: source,
  }).strict(),
  evidence: z.object({
    request: source,
    checklist: source,
    slots: z.array(z.object({ type: slot, state: z.enum(["present", "missing"]), materials: z.array(material).max(30) }).strict()).max(5),
  }).strict(),
  assumptions: z.tuple([z.literal("requested-date-is-not-a-legal-deadline")]),
  unknowns: z.array(z.enum(["lane", "requested-review-date", "required-material", "jurisdiction-overlay"])).max(4),
  recommendedActions: z.array(z.enum(["select-matching-checklist", "confirm-lane", "collect-required-materials", "confirm-requested-review-date", "review-past-requested-date"])).max(5),
  validation: z.object({ overlayMatches: z.boolean(), laneSupported: z.boolean(), materialsComplete: z.boolean() }).strict(),
  riskFlags: z.array(z.enum(["overlay-mismatch", "incomplete-intake", "requested-date-past"])).max(3),
  humanDecisionRequired: z.literal(true),
}).strict();
