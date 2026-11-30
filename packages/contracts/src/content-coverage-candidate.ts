import { z } from "zod";

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$/);
const stage = z.enum(["awareness", "consideration", "adoption"]);
const intent = z.object({
  audience: id, stage, topic: id, priority: z.enum(["high", "standard"]), evidenceRef: id.nullable(),
}).strict();
const asset = z.object({ id, audience: id, stage, topic: id, evidenceRef: id.nullable() }).strict();

export const ContentCoverageInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-editorial-coverage"),
  needs: z.array(intent).min(1).max(40), assets: z.array(asset).max(60),
}).strict();

export const ContentCoverageOutput = z.object({
  findings: z.array(intent.extend({
    status: z.enum(["missing-demand-evidence", "gap", "unverified-asset", "covered", "overlap"]),
    citedAssetIds: z.array(id).max(60),
  }).strict()).min(1).max(40),
  humanReviewRequired: z.literal(true),
}).strict();
