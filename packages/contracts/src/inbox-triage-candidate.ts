import { z } from "zod";

const id = z.string().min(1).max(100);
const time = z.string().datetime({ precision: 3 });
const source = z.object({ sourceId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/), anchor: id }).strict();
const scope = z.object({
  projectId: id, inboxRef: id, intent: z.literal("triage-declared-team-inbox"),
}).strict();
const deadline = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("known"), at: time }).strict(),
  z.object({ kind: z.literal("none-declared") }).strict(),
  z.object({ kind: z.literal("unknown") }).strict(),
]);
const item = z.object({
  itemId: id, threadId: id, receivedAt: time,
  state: z.enum(["action-requested", "waiting-for-input", "reference-only", "unclear"]),
  ownerRef: id.nullable(), blockingRef: id.nullable(),
  deadline, source,
}).strict();
export const InboxTriageCandidateInput = z.object({
  syntheticOnly: z.literal(true), scope, asOf: time,
  reviewHorizonHours: z.number().int().min(1).max(168),
  items: z.array(item).min(1).max(80),
}).strict();

const queue = z.enum(["deadline-review", "needs-clarification", "action-review", "waiting-review", "reference-review"]);
export const InboxTriageCandidateOutput = z.object({
  summary: z.string().min(1).max(160),
  scope, asOf: time,
  reviewHorizonHours: InboxTriageCandidateInput.shape.reviewHorizonHours,
  items: z.array(item.extend({
    queue,
    deadlineState: z.enum(["overdue", "within-review-horizon", "future", "none-declared", "unknown"]),
    issues: z.array(z.enum(["owner-unknown", "deadline-unknown", "state-unclear", "blocking-reference-unknown", "reference-deadline-conflict"])).max(5),
  })).min(1).max(80),
  validation: z.literal("compared-declared-thread-state-and-deadline"),
  assumptions: z.tuple([z.literal("synthetic-thread-metadata-only")]),
  recommendation: z.literal("review-queues-and-resolve-unknowns"),
  riskFlags: z.tuple([z.literal("source-authority-unverified")]),
  humanReviewRequired: z.literal(true),
}).strict();
