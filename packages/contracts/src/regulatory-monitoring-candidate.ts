import { z } from "zod";

const id = z.string().min(1).max(80);
const overlay = z.enum(["CN", "US"]);
const date = z.string().date();
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const source = z.object({ versionId: id, sha256: digest }).strict();
const notice = z.object({
  noticeId: id,
  topic: id,
  phase: z.enum(["draft", "final", "withdrawn", "unknown"]),
  statedEffectiveDate: date.nullable(),
  textSha256: digest,
  anchor: id,
}).strict();
const snapshot = z.object({
  source,
  observedOn: date,
  jurisdiction: overlay,
  collectionComplete: z.boolean(),
  notices: z.array(notice).max(50),
}).strict();

export const RegulatoryMonitoringCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  intent: z.literal("compare-regulatory-notice-snapshots"),
  scope: z.object({ projectId: id, jurisdiction: overlay, topics: z.array(id).min(1).max(20) }).strict(),
  baseline: snapshot,
  current: snapshot,
}).strict();

export const RegulatoryMonitoringCandidateOutput = z.object({
  scope: RegulatoryMonitoringCandidateInput.shape.scope,
  summary: z.enum(["pending-human-review", "blocked-overlay"]),
  evidence: z.object({ baseline: source, current: source }).strict(),
  changes: z.array(z.object({
    noticeId: id,
    status: z.enum(["added-to-snapshot", "absent-from-snapshot", "changed", "presence-unknown"]),
    fields: z.array(z.enum(["topic", "phase", "statedEffectiveDate", "textSha256"])).max(4),
    before: notice.nullable(),
    after: notice.nullable(),
  }).strict()).max(100),
  unchangedCount: z.number().int().min(0).max(50),
  assumptions: z.tuple([z.literal("synthetic-snapshot-diff-only"), z.literal("snapshot-absence-does-not-establish-legal-status")]),
  recommendedActions: z.array(z.enum(["select-matching-snapshots", "verify-collection-coverage", "review-observed-changes"])).max(3),
  validation: z.object({ overlayMatches: z.boolean(), completeCollections: z.boolean() }).strict(),
  riskFlags: z.array(z.enum(["overlay-mismatch", "incomplete-collection", "stated-effective-date-unknown"])).max(3),
  humanDecisionRequired: z.literal(true),
}).strict();
