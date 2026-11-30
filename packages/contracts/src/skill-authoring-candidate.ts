import { z } from "zod";

const coordinate = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$/);
const fields = z.array(coordinate).max(32);
const evidence = z.object({
  kind: z.enum(["normal", "missing-required-input", "denied"]),
  ref: coordinate,
}).strict();

export const SkillAuthoringInput = z.object({
  syntheticOnly: z.literal(true),
  intent: z.string().min(1).max(240),
  scope: z.literal("offline-review-draft"),
  proposedId: coordinate,
  requiredInputs: fields,
  outputs: fields,
  requiredCapabilities: fields,
  checks: z.array(evidence).max(32),
}).strict();

export const SkillAuthoringOutput = z.object({
  proposedId: coordinate,
  intent: z.string().min(1).max(240),
  status: z.enum(["ready-for-review", "needs-resolution"]),
  gaps: z.array(z.enum(["no-required-input", "no-output", "no-required-capability", "no-normal-check",
    "no-missing-input-check", "no-denial-check"])).max(6),
  specification: z.object({ requiredInputs: fields, outputs: fields, requiredCapabilities: fields }).strict(),
  checkReferences: z.array(evidence).max(32),
  humanReviewRequired: z.literal(true),
  checksExecuted: z.literal(false),
}).strict();
