import { z } from "zod";

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$/);
const proposal = z.object({ id, audience: id, benefit: id, alternative: id }).strict();
const citation = z.object({
  proposalId: id, audience: id, benefit: id, alternative: id, ref: id,
  relation: z.enum(["supports", "contradicts"]),
}).strict();

export const PositioningEvidenceInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-positioning-evidence"),
  proposals: z.array(proposal).min(1).max(24), citations: z.array(citation).max(80),
}).strict();

export const PositioningEvidenceOutput = z.object({
  findings: z.array(proposal.extend({
    state: z.enum(["needs-evidence", "contradicted", "mixed-evidence", "ready-for-review"]),
    supportingRefs: z.array(id).max(80), contradictingRefs: z.array(id).max(80),
  }).strict()).min(1).max(24),
  unalignedRefs: z.array(id).max(80),
  humanReviewRequired: z.literal(true),
}).strict();
