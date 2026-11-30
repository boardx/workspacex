import { z } from "zod";

const id = z.string().regex(/^[a-zA-Z][a-zA-Z0-9._-]{0,79}$/);
const sha = z.string().regex(/^[a-f0-9]{64}$/);
const decision = z.object({
  decisionId: id, proposalSha256: sha, evidenceRef: id, reviewerRole: id,
}).strict();
const step = z.object({
  stepId: id, intent: z.enum(["observe", "prepare-draft", "request-human-review", "propose-external-effect"]),
  ownerRole: id, evidenceRef: id.nullable(), decision: decision.nullable(),
}).strict();
export const AutomationDesignInput = z.object({
  syntheticOnly: z.literal(true),
  scope: z.literal("human-governance-draft"),
  proposalSha256: sha,
  steps: z.array(step).min(1).max(20),
}).strict();

const blocker = z.enum(["step-evidence-missing", "decision-reference-missing", "stale-decision-reference", "reviewer-conflicts-with-owner"]);
export const AutomationDesignOutput = z.object({
  scope: z.literal("synthetic-automation-governance-draft"),
  proposalSha256: sha,
  steps: z.array(step.extend({
    reviewRequired: z.boolean(),
    blockers: z.array(blocker).max(4),
  })).min(1).max(20),
  status: z.enum(["ready-for-human-review", "needs-resolution"]),
  humanDecisionRequired: z.literal(true),
}).strict();
