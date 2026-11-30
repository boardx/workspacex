import { z } from "zod";

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/);
const stage = z.enum(["intake", "screening", "interview", "offer"]);
const jurisdiction = z.enum(["US", "CN"]);
const source = z.object({ versionId: id, sha256: z.string().regex(/^[0-9a-f]{64}$/) }).strict();
const day = z.number().int().min(0).max(365);
const count = z.number().int().min(0).max(10_000);
const scope = z.object({ projectId: id, periodId: id, jurisdiction }).strict();

export const RecruitingPipelineCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  intent: z.literal("inspect-aggregate-pipeline"),
  scope,
  snapshot: z.object({
    source, periodId: id,
    stages: z.array(z.object({
      stage, opened: count, entered: count, exited: count, closed: count,
      medianCompletedDays: day.nullable(), anchor: id,
    }).strict()).max(4),
  }).strict(),
  policy: z.object({
    source, jurisdiction,
    targets: z.array(z.object({ stage, maxMedianCompletedDays: day, anchor: id }).strict()).min(1).max(4),
  }).strict(),
}).strict();

export const RecruitingPipelineCandidateOutput = z.object({
  summary: z.enum(["pending-operations-review", "blocked-overlay"]),
  scope,
  evidence: z.object({ snapshot: source, policy: source }).strict(),
  stages: z.array(z.object({
    stage, policyAnchor: id, snapshotAnchor: id.nullable(), observedMedianDays: day.nullable(),
    closingBacklog: count.nullable(),
    status: z.enum(["within-supplied-target", "above-supplied-target", "missing-stage", "timing-unknown", "unbalanced-counts"]),
  }).strict()).max(4),
  assumptions: z.tuple([z.literal("aggregate-synthetic-cohort-only")]),
  unknowns: z.array(stage).max(4),
  riskFlags: z.array(stage).max(4),
  recommendedActions: z.array(z.enum(["select-matching-policy", "verify-stage-totals", "collect-missing-timing", "review-stage-capacity"])),
  validation: z.object({ overlayMatches: z.boolean(), coverageComplete: z.boolean() }).strict(),
  humanDecisionRequired: z.literal(true),
}).strict();
