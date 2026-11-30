import { z } from "zod";

const id = z.string().regex(/^[A-Za-z0-9_-]{1,120}$/);
const date = z.string().date();
const source = z.object({
  artifactId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
const trigger = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("date"), value: date }).strict(),
  z.object({ kind: z.literal("event"), value: id }).strict(),
]);

export const DecisionLogReviewFixture = z.object({
  compatibility: z.literal("S197-synthetic-review-log-v1"),
  entries: z.array(z.object({
    entryId: id, status: z.enum(["active", "superseded", "reversed"]), decidedAt: date,
    reviewTrigger: trigger.optional(),
  }).strict()).max(200),
}).strict();

export const DecisionLogReviewCandidateInput = DecisionLogReviewFixture.extend({
  syntheticOnly: z.literal(true), mode: z.literal("review-due"), asOf: date, source,
});

export const DecisionLogReviewCandidateOutput = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true), mode: z.literal("review-due"), scope: z.literal("synthetic-review-list"),
    asOf: date, source, effectState: z.literal("proposed-not-applied"),
    reviewDue: z.array(z.object({
      entryId: id, dueBecause: z.literal("date-passed"), since: date,
    }).strict()).max(200),
    notEvaluated: z.array(z.object({
      entryId: id, reason: z.enum(["trigger-missing", "event-not-verified"]),
    }).strict()).max(200),
  }).strict(),
  z.object({ ok: z.literal(false), error: z.literal("DECISION_LOG_INPUT_INVALID") }).strict(),
]);
