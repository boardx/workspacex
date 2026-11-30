import { z } from "zod";

const id = z.string().min(1).max(100).regex(/^[a-zA-Z0-9_-]+$/u);
const description = z.string().min(1).max(500).regex(/\S/u);
const constraint = z.object({ constraintId: id, kind: z.enum(["hard", "soft"]), description }).strict();
const idea = z.object({ ideaId: id, text: description, conflictIds: z.array(id).max(20) }).strict();
export const BrainstormConstraintCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  mode: z.literal("diverge-only"),
  constraints: z.array(constraint).max(20),
  ideas: z.array(idea).min(1).max(40),
}).strict();

export const BrainstormConstraintCandidateOutput = z.object({
  mode: z.literal("diverge-only"),
  pool: z.array(z.object({ ideaId: id, text: description, grounding: z.literal("speculative") }).strict()).max(40),
  parked: z.array(z.object({ ideaId: id, reason: z.literal("hard-constraint"), hardConstraintIds: z.array(id).min(1).max(20) }).strict()).max(40),
  deferredSoftChecks: z.array(z.object({ ideaId: id, constraintIds: z.array(id).min(1).max(20) }).strict()).max(40),
  shortlist: z.array(z.never()).max(0),
}).strict();
