import { z } from "zod";

const id = z.string().regex(/^[a-zA-Z][a-zA-Z0-9._-]{0,79}$/);
const result = z.enum(["matches-expectation", "differs-from-expectation", "unknown"]);
const observation = z.object({
  checkId: id, area: z.enum(["display", "ordering", "data-shape"]),
  baseline: result, candidate: result,
  baselineEvidence: id.nullable(), candidateEvidence: id.nullable(),
}).strict();
export const FunctionalTriageInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-functional-qa"), observations: z.array(observation).min(1).max(30),
}).strict();
export const FunctionalTriageOutput = z.object({
  scope: z.literal("synthetic-functional-triage-draft"),
  observations: z.array(observation.extend({
    disposition: z.enum(["candidate-only-difference", "both-differ", "baseline-only-difference", "both-match", "evidence-missing"]),
    gaps: z.array(z.enum(["baseline", "candidate"])).max(2),
  })).min(1).max(30),
  validation: z.enum(["observations-ready-for-review", "needs-evidence"]),
  cause: z.literal("not-determined"), requiresHumanReview: z.literal(true),
}).strict();
