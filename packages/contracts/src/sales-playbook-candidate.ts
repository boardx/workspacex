import { z } from "zod";

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$/);
const objection = z.object({ id, segment: id, topic: id, rationaleRef: id.nullable() }).strict();
const play = z.object({
  id, segment: id, topics: z.array(id).min(1).max(12), materialRef: id.nullable(),
}).strict();

export const SalesPlaybookInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-sales-playbook-coverage"),
  objections: z.array(objection).min(1).max(32), plays: z.array(play).max(32),
}).strict();

export const SalesPlaybookOutput = z.object({
  findings: z.array(objection.extend({
    readyPlayIds: z.array(id).max(32), missingMaterialPlayIds: z.array(id).max(32),
    status: z.enum(["missing-objection-context", "needs-play", "needs-material", "ready-for-review"]),
  }).strict()).min(1).max(32),
  humanReviewRequired: z.literal(true),
}).strict();
