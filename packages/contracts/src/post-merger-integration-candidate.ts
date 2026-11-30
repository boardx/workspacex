import { z } from "zod";

const id = z.string().min(1).max(100);
const source = z.object({
  sourceId: id,
  versionId: id,
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  anchor: id,
}).strict();
const task = z.object({
  taskId: id,
  stream: z.enum(["records", "operations", "reporting"]),
  ownerRole: id.nullable(),
  prerequisites: z.array(id).max(20),
  expectedEvidence: source,
}).strict();
const receipt = z.object({ projectId: id, taskId: id, evidence: source }).strict();

export const PostMergerIntegrationCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  projectId: id,
  planSource: source,
  tasks: z.array(task).min(1).max(40),
  receipts: z.array(receipt).max(40),
}).strict();

export const PostMergerIntegrationCandidateOutput = z.object({
  summary: z.string().min(1).max(180),
  projectId: id,
  planSource: source,
  tasks: z.array(task.extend({
    status: z.enum(["ready-for-review", "evidence-missing", "evidence-mismatch", "owner-role-unknown", "prerequisites-held"]),
    blockedBy: z.array(id).max(20),
    observedEvidence: source.nullable(),
  })).min(1).max(40),
  validation: z.literal("exact-coordinates-and-dependency-order-checked"),
  assumptions: z.tuple([z.literal("synthetic-operational-records-only")]),
  riskFlags: z.tuple([z.literal("source-authority-unverified"), z.literal("review-draft-no-actions")]),
  recommendation: z.literal("review-gaps-before-manually-assigning-work"),
  humanReviewRequired: z.literal(true),
}).strict();
