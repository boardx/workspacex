import { z } from "zod";

const id = z.string().min(1).max(100);
const source = z.object({ sourceId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/), anchor: id }).strict();
const topic = z.enum(["training-use", "retention-window", "model-change-notice", "data-export"]);
const value = z.enum(["asserted-present", "asserted-absent"]);
const criterion = z.object({ topic, expected: value, expectedSource: source }).strict();
const observation = z.object({ observationId: id, projectId: id, vendorRef: id, topic, declared: value, source }).strict();
const scope = z.object({ projectId: id, vendorRef: id }).strict();

export const AiVendorReviewCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  scope,
  fixturePolicy: source,
  criteria: z.array(criterion).min(1).max(4),
  observations: z.array(observation).max(30),
}).strict();
export const AiVendorReviewCandidateOutput = z.object({
  summary: z.string().min(1).max(180),
  scope,
  fixturePolicy: source,
  findings: z.array(criterion.extend({
    status: z.enum(["declared-match", "declared-deviation", "unknown", "conflicting-declarations"]),
    exactObservations: z.array(observation).max(30),
    mismatchedObservationIds: z.array(id).max(30),
  })).min(1).max(4),
  assumptions: z.tuple([z.literal("fixture-assertions-are-unverified")]),
  riskFlags: z.tuple([z.literal("manual-document-review-needed"), z.literal("vendor-approval-unassessed")]),
  recommendation: z.literal("inspect-original-terms-and-reconcile-documentary-gaps"),
  validation: z.literal("checked-scope-source-and-declared-value"),
  humanReviewRequired: z.literal(true),
}).strict();
