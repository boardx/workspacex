import { z } from "zod";

const id = z.string().min(1).max(120).regex(/\S/u);
const sourceRef = z.object({
  kind: z.enum(["s017-task", "s154-step", "s141-request", "s068-backlog", "chat-turn"]),
  id,
}).strict();
const candidate = z.object({
  candidateId: id,
  title: z.string().max(80),
  ownerHint: z.object({
    principalId: id.optional(),
    side: z.enum(["us", "them", "unknown"]).optional(),
  }).strict().nullable(),
  sourceRefs: z.array(sourceRef).min(1).max(50),
}).strict();
const existing = z.object({
  taskId: id,
  projectId: id,
  title: z.string().min(1).max(120),
  ownerUserId: id,
  status: z.enum(["inbox", "todo", "in_progress", "review", "done"]),
  originRefs: z.array(id).max(50),
}).strict();

export const WorkItemProposalsCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  projectId: id,
  reviewContextId: id,
  locale: z.enum(["zh-CN", "en-US"]),
  declaredMemberIds: z.array(id).max(100),
  candidates: z.array(candidate).max(100),
  existingItems: z.array(existing).max(100),
}).strict();

const common = { candidateId: id, proposalId: id, sourceRefs: candidate.shape.sourceRefs };
export const WorkItemProposalsCandidateOutput = z.object({
  projectId: id,
  changeSetId: id,
  mode: z.literal("materialize-review"),
  effectState: z.literal("proposed-not-applied"),
  proposals: z.array(z.discriminatedUnion("kind", [
    z.object({ ...common, kind: z.literal("noop-duplicate"), taskId: id, matchBasis: z.literal("origin-ref") }).strict(),
    z.object({ ...common, kind: z.literal("merge-suggestion"), taskId: id, matchBasis: z.literal("title-similarity"),
      similarity: z.number().min(0.6).max(1) }).strict(),
    z.object({ ...common, kind: z.literal("draft-create"), title: id, ownerUserId: id, targetStatus: z.literal("todo"),
      possibleDuplicateOf: z.array(id).max(100) }).strict(),
  ])).max(100),
  needsTitle: z.array(id).max(100),
  needsOwner: z.array(z.object({
    candidateId: id,
    reason: z.enum(["external-party", "agent-as-owner", "not-in-org", "missing"]),
  }).strict()).max(100),
  humanReviewRequired: z.literal(true),
}).strict();

const workDate = z.string().regex(/^20\d{2}-\d{2}-\d{2}$/);
const dueCandidate = candidate.extend({ dueAsStated: z.string().min(1).max(160).nullable() });

export const WorkItemDeadlineCandidateInput = WorkItemProposalsCandidateInput.extend({
  candidates: z.array(dueCandidate).max(100),
  anchorAt: z.string().datetime({ offset: true }),
  timeZone: z.enum(["Asia/Shanghai", "America/New_York"]),
  workCalendar: z.object({
    ref: id, entries: z.array(z.object({ date: workDate, working: z.boolean() }).strict()).min(1).max(90),
  }).strict().optional(),
});

const [noop, merge, create] = WorkItemProposalsCandidateOutput.shape.proposals.element.options;
export const WorkItemDeadlineCandidateOutput = WorkItemProposalsCandidateOutput.extend({
  proposals: z.array(z.discriminatedUnion("kind", [noop, merge, create.extend({
    dueAt: z.string().datetime({ offset: true }).nullable(),
    dueDerivation: z.object({
      stated: dueCandidate.shape.dueAsStated,
      kind: z.enum(["none", "absolute", "relative-resolved", "unresolvable"]),
      calendar: id.optional(),
    }).strict(),
  })])).max(100),
  deadlineQuestions: z.array(z.object({
    candidateId: id,
    code: z.enum(["S142_CALENDAR_MISSING", "S142_CALENDAR_INCOMPLETE", "S142_DEADLINE_UNRESOLVED"]),
    stated: z.string(),
  }).strict()).max(100),
});
