import { z } from "zod";
const id = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$/);
export const AccountMilestonesInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-account-milestone-review"),
  milestones: z.array(z.object({
    id, roleRef: id.nullable(), dependsOn: z.array(id).max(24), complete: z.boolean(),
  }).strict()).min(1).max(24),
}).strict();
export const AccountMilestonesOutput = z.object({
  milestones: z.array(z.object({
    id, incompleteDependencies: z.array(id).max(24),
    status: z.enum(["ready-for-review", "missing-role", "blocked", "complete", "completion-conflict"]),
  }).strict()).min(1).max(24),
  humanReviewRequired: z.literal(true),
}).strict();
