import { z } from "zod";

const id = z.string().regex(/^[a-zA-Z][a-zA-Z0-9._-]{0,79}$/);
const facets = ["baseline", "accountability", "evaluation", "rollback"] as const;
const observation = z.object({
  workstreamId: id, facet: z.enum(facets), evidenceRef: id, outcome: z.enum(["present", "gap"]),
}).strict();
const workstreamIds = z.array(id).min(1).max(20);
export const TransformationReadinessInput = z.object({
  syntheticOnly: z.literal(true),
  scope: z.literal("offline-transformation-evidence"),
  workstreamIds,
  observations: z.array(observation).max(160),
}).strict();
export const TransformationReadinessOutput = z.object({
  workstreams: z.array(z.object({
    id,
    readiness: z.enum(["needs-evidence", "has-gaps", "ready-for-review"]),
    checks: z.array(z.object({
      facet: z.enum(facets), state: z.enum(["missing", "present", "gap", "conflicting"]),
      evidenceRefs: z.array(id).max(160),
    }).strict()).length(facets.length),
  }).strict()).min(1).max(20),
  humanReviewRequired: z.literal(true),
}).strict();
