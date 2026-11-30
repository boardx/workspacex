import { z } from "zod";

const id = z.string().min(1).max(100);
const text = z.string().min(1).max(200);
const source = z.object({ sourceId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/), anchor: id }).strict();
const scope = z.object({
  projectId: id, procedureId: id, intent: z.literal("author-internal-document-handoff-runbook"),
}).strict();
const check = z.object({
  stepId: id,
  kind: z.enum(["locate-prepared-file", "verify-required-fields", "confirm-reviewer", "final-review"]),
  ownerRef: id.nullable(),
  dependsOn: z.array(id).max(12),
  source: source.nullable(),
}).strict();

export const RunbookAuthoringCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  scope,
  title: text,
  entryCondition: text.nullable(),
  prerequisites: z.array(z.object({ prerequisiteId: id, label: text, source: source.nullable() }).strict()).max(12),
  checks: z.array(check).min(2).max(40),
}).strict();

export const RunbookAuthoringCandidateOutput = z.object({
  summary: z.string().min(1).max(160),
  scope,
  title: RunbookAuthoringCandidateInput.shape.title,
  state: z.enum(["draft-ready-for-review", "draft-needs-author-input"]),
  entryCondition: RunbookAuthoringCandidateInput.shape.entryCondition,
  prerequisites: RunbookAuthoringCandidateInput.shape.prerequisites,
  orderedChecks: z.array(check.extend({
    verification: z.enum(["file-version-matches", "required-fields-present", "named-reviewer-confirmed", "human-review-recorded"]),
  })).min(2).max(40),
  gaps: z.array(z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("entry-condition-unknown") }).strict(),
    z.object({ kind: z.literal("prerequisite-source-unknown"), prerequisiteId: id }).strict(),
    z.object({ kind: z.literal("check-owner-unknown"), stepId: id }).strict(),
    z.object({ kind: z.literal("check-source-unknown"), stepId: id }).strict(),
  ])).max(93),
  assumptions: z.tuple([z.literal("synthetic-document-handoff-only")]),
  validation: z.literal("validated-step-dependencies-and-final-review"),
  recommendation: z.enum(["resolve-author-input-gaps", "submit-draft-for-human-review"]),
  riskFlags: z.tuple([z.literal("source-authority-unverified")]),
  humanReviewRequired: z.literal(true),
}).strict();
