import { z } from "zod";

const id = z.string().min(1).max(80);
const overlay = z.enum(["CN", "US"]);
const source = z.object({ versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const stage = z.enum(["intake", "review", "awaiting-decision", "closed"]);
const blocker = z.object({ blockerId: id, state: z.enum(["open", "cleared", "unknown"]), anchor: id }).strict();
const snapshot = z.object({
  source, matterId: id, jurisdiction: overlay, observedOn: z.string().date(),
  stage: z.object({ value: stage, anchor: id }).strict().nullable(),
  blockers: z.array(blocker).max(30),
}).strict();

export const MatterUpdateCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  intent: z.literal("prepare-matter-status-update"),
  scope: z.object({ projectId: id, matterId: id, jurisdiction: overlay }).strict(),
  baseline: snapshot,
  current: snapshot,
}).strict();

export const MatterUpdateCandidateOutput = z.object({
  scope: MatterUpdateCandidateInput.shape.scope,
  summary: z.enum(["draft-for-human-review", "blocked-overlay"]),
  evidence: z.object({ baseline: source, current: source }).strict(),
  stage: z.object({
    status: z.enum(["changed", "unchanged", "current-unknown", "baseline-unknown", "blocked-overlay"]),
    baseline: snapshot.shape.stage,
    current: snapshot.shape.stage,
  }).strict(),
  blockerUpdates: z.array(z.object({
    blockerId: id,
    status: z.enum(["newly-observed", "changed", "unchanged", "no-current-evidence", "current-unknown"]),
    baseline: blocker.nullable(),
    current: blocker.nullable(),
  }).strict()).max(60),
  assumptions: z.tuple([z.literal("absence-does-not-clear-a-blocker")]),
  recommendedActions: z.array(z.enum(["select-matching-snapshots", "confirm-current-stage", "reconcile-missing-blocker-evidence", "review-open-blockers"])).max(4),
  validation: z.object({ overlayMatches: z.boolean(), currentStageEvidenced: z.boolean(), allBlockersEvidenced: z.boolean() }).strict(),
  riskFlags: z.array(z.enum(["overlay-mismatch", "stage-unverified", "blocker-evidence-gap", "open-blocker"])).max(4),
  humanDecisionRequired: z.literal(true),
}).strict();
