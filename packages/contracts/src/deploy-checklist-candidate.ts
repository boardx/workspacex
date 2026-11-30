import { z } from "zod";

const id = z.string().regex(/^[a-zA-Z][a-zA-Z0-9._-]{0,79}$/);
const sha = z.string().regex(/^[a-f0-9]{64}$/);
const item = z.enum(["artifact-provenance", "validation-summary", "observability-plan", "recovery-plan", "handoff-owner"]);
const evidence = z.object({
  item, releaseSha256: sha, evidenceSha256: sha, state: z.enum(["documented", "open", "unknown"]),
}).strict();
export const DeployChecklistInput = z.object({
  syntheticOnly: z.literal(true),
  releaseId: id,
  releaseSha256: sha,
  materials: z.array(evidence).max(5),
}).strict();
export const DeployChecklistOutput = z.object({
  scope: z.literal("offline-synthetic-release-evidence"),
  releaseId: id,
  releaseSha256: sha,
  checklist: z.array(z.object({
    item,
    status: z.enum(["documented", "open", "unknown", "stale-release", "missing"]),
    evidence: evidence.nullable(),
  }).strict()).length(5),
  reviewState: z.enum(["evidence-ready-for-review", "needs-resolution"]),
  humanDecisionRequired: z.literal(true),
}).strict();
