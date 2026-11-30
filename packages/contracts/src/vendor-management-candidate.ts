import { z } from "zod";

const id = z.string().min(1).max(100);
const date = z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/);
const source = z.object({ sourceId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/), anchor: id }).strict();
const scope = z.object({
  projectId: id, vendorRef: id, contractRef: id, intent: z.literal("review-existing-contract-milestones"),
}).strict();
const milestone = z.object({
  milestoneId: id, ownerRef: id.nullable(), dueOn: date.nullable(), dependencies: z.array(id).max(12), source,
}).strict();
const review = z.object({
  reviewId: id, milestoneId: id, reviewedOn: date, outcome: z.enum(["accepted", "rejected"]), source,
}).strict();

export const VendorManagementCandidateInput = z.object({
  syntheticOnly: z.literal(true), scope, asOf: date,
  milestones: z.array(milestone).min(1).max(60),
  reviews: z.array(review).max(120),
}).strict();

export const VendorManagementCandidateOutput = z.object({
  summary: z.string().min(1).max(160),
  scope,
  asOf: date,
  milestones: z.array(milestone.extend({
    reviews: z.array(review).max(120),
    blockingDependencies: z.array(id).max(12),
    finding: z.enum(["reported-accepted", "reported-rejected", "conflicting-reviews", "dependency-unresolved", "awaiting-review"]),
    dueStatus: z.enum(["due-in-future", "due-today", "past-due", "due-date-unknown", "closed-for-fixture"]),
    unknowns: z.array(z.enum(["owner-unconfirmed", "deadline-unknown", "acceptance-evidence-missing"])).max(3),
  })).min(1).max(60),
  recommendedAction: z.literal("review-milestones-and-source-evidence"),
  assumptions: z.tuple([z.literal("synthetic-contract-and-review-records")]),
  validation: z.literal("matched-review-and-dependency-identities"),
  riskFlags: z.tuple([z.literal("source-authority-unverified")]),
  humanReviewRequired: z.literal(true),
}).strict();
