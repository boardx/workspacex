import { z } from "zod";

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$/);
export const PacketCompletenessInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-materials-packet"),
  required: z.array(z.object({ slot: id, currentRevision: id }).strict()).min(1).max(24),
  materials: z.array(z.object({ slot: id, revision: id, evidenceRef: id.nullable() }).strict()).max(48),
}).strict();
export const PacketCompletenessOutput = z.object({
  findings: z.array(z.object({
    slot: id, currentRevision: id, evidenceRefs: z.array(id).max(48),
    status: z.enum(["present", "missing", "stale", "uncited", "conflicting"]),
  }).strict()).min(1).max(24),
  humanReviewRequired: z.literal(true),
}).strict();
