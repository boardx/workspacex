import { z } from "zod";

const id = z.string().min(1).max(100);
const timestamp = z.string().datetime({ precision: 3 });
const count = z.number().int().min(0).max(500);
const source = z.object({ sourceId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/), anchor: id }).strict();
const window = z.object({ from: timestamp, to: timestamp }).strict();
const snapshot = z.object({
  source, populationRef: id,
  window,
  coverage: z.enum(["complete", "partial", "unknown"]),
  deliveryItems: z.array(z.object({ itemId: id, startedAt: timestamp.nullable(), deliveredAt: timestamp }).strict()).max(500),
}).strict();
const scope = z.object({
  projectId: id, teamId: id, populationRef: id, intent: z.literal("compare-team-delivery-flow"),
}).strict();

export const EngineeringEffectivenessCandidateInput = z.object({
  syntheticOnly: z.literal(true), scope, baseline: snapshot, current: snapshot,
}).strict();

const summary = z.object({
  source, populationRef: id,
  window,
  coverage: snapshot.shape.coverage,
  observedDeliveries: count,
  deliveries: count.nullable(),
  timedDeliveries: count,
  missingStartTimes: count,
  medianCycleMs: z.number().finite().min(0).nullable(),
}).strict();
export const EngineeringEffectivenessCandidateOutput = z.object({
  summary: z.string().min(1).max(240),
  scope,
  baseline: summary,
  current: summary,
  comparison: z.object({
    deliveryDelta: z.number().int().min(-500).max(500).nullable(),
    medianCycleDeltaMs: z.number().finite().nullable(),
    status: z.enum(["comparable", "partial-comparison", "not-comparable"]),
  }).strict(),
  unknowns: z.array(z.enum(["delivery-coverage-not-established", "cycle-time-not-established"])).max(2),
  validation: z.literal("equal-duration-declared-team-population"),
  riskFlags: z.tuple([z.literal("source-authority-unverified"), z.literal("no-productivity-attribution")]),
  assumptions: z.tuple([z.literal("synthetic-team-snapshots-only")]),
  recommendation: z.enum(["review-team-flow-metrics", "resolve-source-gaps"]),
  humanReviewRequired: z.literal(true),
}).strict();
