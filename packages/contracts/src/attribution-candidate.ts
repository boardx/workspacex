import { z } from "zod";

const id = z.string().min(1).max(100);
const fixtureJourneyId = z.string().regex(/^fixture-[1-9]\d{0,7}$/);
const time = z.string().datetime({ precision: 3 });
const channel = z.enum(["direct", "email", "search", "partner", "social", "other"]);
const count = z.number().int().min(0).max(120);
const snapshot = z.object({
  sourceId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/), anchor: id,
  touchCoverage: z.enum(["complete-fixture", "partial-fixture"]),
}).strict();
const scope = z.object({ projectId: id, intent: z.literal("account-for-declared-conversion-touchpoints") }).strict();
const event = z.object({ id, journey: fixtureJourneyId, at: time }).strict();
const attributionModel = z.enum(["last-touch", "last-non-direct-touch"]);
export const AttributionCandidateInput = z.object({
  syntheticOnly: z.literal(true), scope, snapshot, model: attributionModel,
  conversionWindow: z.object({ from: time, to: time }).strict(),
  lookbackHours: z.number().int().min(1).max(2160),
  conversions: z.array(event).max(120),
  touches: z.array(event.extend({ channel: channel.nullable() })).max(240),
}).strict();

export const AttributionCandidateOutput = z.object({
  summary: z.string().min(1).max(160),
  scope, snapshot, model: attributionModel,
  conversionWindow: AttributionCandidateInput.shape.conversionWindow,
  lookbackHours: AttributionCandidateInput.shape.lookbackHours,
  credits: z.array(z.object({ channel, conversions: count }).strict()).max(6),
  ledger: z.array(z.object({
    conversionId: id,
    status: z.enum(["credited", "no-qualifying-touch", "held-for-review"]),
    channel: channel.nullable(),
    lastTouchIds: z.array(id).max(240),
    reason: z.enum(["partial-touch-coverage", "touch-at-conversion-time", "ambiguous-latest-touch", "latest-channel-unknown"]).nullable(),
  }).strict()).max(120),
  totals: z.object({ conversions: count, credited: count, unattributed: count, held: count }).strict(),
  assumptions: z.tuple([z.literal("one-credit-per-conversion"), z.literal("declared-lookback-is-inclusive")]),
  validation: z.literal("balanced-conversion-ledger"),
  riskFlags: z.tuple([z.literal("source-authority-unverified"), z.literal("attribution-is-not-causality")]),
  recommendation: z.literal("review-unattributed-and-held-conversions"),
  humanReviewRequired: z.literal(true),
}).strict();
