import { z } from "zod";

const id = z.string().min(1).max(80);
const overlay = z.enum(["CN", "US"]);
const region = z.string().regex(/^[A-Z]{2}$/);
const days = z.number().int().nonnegative().max(36500);
const source = z.object({ versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const anchor = z.object({ blockId: id, quote: z.string().min(1).max(1000) }).strict();
const flow = z.object({
  flowId: id,
  receivingRegion: region.nullable(),
  retentionDays: days.nullable(),
  deletionRecord: z.boolean().nullable(),
  anchor,
}).strict();

export const DpaReviewCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  intent: z.literal("compare-dpa-processing-controls"),
  scope: z.object({ projectId: id, jurisdiction: overlay }).strict(),
  agreement: z.object({ source, flows: z.array(flow).max(40) }).strict(),
  checklist: z.object({
    source,
    jurisdiction: overlay,
    flows: z.array(z.object({
      flowId: id, allowedReceivingRegions: z.array(region).min(1).max(15),
      maxRetentionDays: days, requireDeletionRecord: z.boolean(),
    }).strict()).min(1).max(20),
  }).strict(),
}).strict();

const checkState = z.enum(["matches", "deviation", "unknown", "not-required", "blocked"]);
export const DpaReviewCandidateOutput = z.object({
  scope: DpaReviewCandidateInput.shape.scope,
  summary: z.enum(["pending-review", "blocked-overlay"]),
  evidence: z.object({ agreement: source, checklist: source }).strict(),
  processingMatrix: z.array(z.object({
    flowId: id,
    coverage: z.enum(["declared", "missing", "conflicting", "overlay-mismatch"]),
    controls: z.object({ receivingRegion: checkState, retention: checkState, deletionRecord: checkState }).strict(),
    anchors: z.array(anchor).max(40),
  }).strict()).min(1).max(20),
  assumptions: z.tuple([z.literal("synthetic-declarations-compared-to-checklist")]),
  unknownFlowIds: z.array(id).max(20),
  outsideChecklistFlowIds: z.array(id).max(40),
  recommendedActions: z.array(z.enum(["select-matching-checklist", "confirm-processing-details", "review-checklist-deviations"])).max(3),
  validation: z.object({ overlayMatches: z.boolean(), everyFlowDeclared: z.boolean() }).strict(),
  riskFlags: z.array(z.enum(["overlay-mismatch", "processing-unknown", "checklist-deviation"])).max(3),
  humanDecisionRequired: z.literal(true),
}).strict();
