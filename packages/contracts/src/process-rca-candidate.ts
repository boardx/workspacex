import { z } from "zod";

const id = z.string().min(1).max(80);
const kind = z.enum(["occurrence", "escape"]);
const observation = z.object({
  evidenceId: id,
  outcome: z.enum(["deviation", "no-deviation"]),
}).strict();

export const SyntheticProcessRcaInput = z.object({
  syntheticOnly: z.literal(true),
  profile: z.literal("process-deviation"),
  processKey: id,
  baseline: observation,
  checks: z.array(z.object({ removed: kind, observation }).strict()).max(2),
}).strict();

export const SyntheticProcessRcaOutput = z.object({
  scope: z.literal("matched-counterfactual-preview"),
  processKey: id,
  status: z.enum(["inconclusive", "provisional"]),
  baselineEvidenceId: id,
  supportedChecks: z.array(z.object({ removed: kind, evidenceId: id }).strict()),
  openQuestions: z.array(z.string()).min(1),
}).strict();
