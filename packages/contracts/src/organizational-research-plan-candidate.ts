import { z } from "zod";

const label = z.string().trim().min(1).max(250);
const field = z.enum(["subject", "change", "baseline", "metric", "timeWindow"]);
const frame = z.object({
  subject: label.nullable(), change: label.nullable(), baseline: label.nullable(),
  metric: label.nullable(), timeWindow: label.nullable(),
}).strict();
const id = z.string().regex(/^Q(?:[1-9]|1[0-5])$/);
const item = z.object({ questionId: id, frame }).strict();
const unavailableSlots = z.array(field).max(5);
const itemOutput = z.discriminatedUnion("status", [
  item.extend({ status: z.literal("needs-context"), openSlots: unavailableSlots.min(1) }),
  item.extend({
    status: z.literal("draft-ready"), claimType: z.literal("descriptive"), minimumEvidenceDesign: z.literal("system-record"),
    answerCriteria: z.literal("matching-baseline-and-current-aggregate-records-with-identical-metric-definitions"),
  }),
]);

export const OrganizationalResearchPlanInput = z.object({
  compatibility: z.literal("S170-synthetic-organizational-frame-v1"), syntheticOnly: z.literal(true),
  mode: z.literal("plan"), planningRegime: z.literal("organizational"),
  decisionContext: z.object({ decision: label }).strict().nullable(),
  items: z.array(item).min(1).max(15),
}).strict();

export const OrganizationalResearchPlanOutput = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true), status: z.literal("draft-review-required"),
    framework: z.literal("org-frame"), decisionContext: OrganizationalResearchPlanInput.shape.decisionContext.unwrap(),
    items: z.array(itemOutput).min(1).max(15),
    limitations: z.tuple([z.literal("descriptive-only"), z.literal("evidence-not-collected")]),
  }).strict(),
  z.object({ ok: z.literal(false), error: z.enum(["PLAN_DECISION_CONTEXT_MISSING", "PLAN_INPUT_INVALID"]) }).strict(),
]);
