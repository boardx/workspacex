import { z } from "zod";

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,79}$/);
const family = z.enum(["color", "space", "type-scale"]);
const token = z.object({
  id, family, evidenceRef: id.nullable(),
  value: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("literal"), text: z.string().min(1).max(40) }).strict(),
    z.object({ kind: z.literal("alias"), target: id }).strict(),
  ]),
}).strict();

export const TokenReviewInput = z.object({
  syntheticOnly: z.literal(true),
  scope: z.literal("declared-design-tokens"),
  tokens: z.array(token).min(1).max(32),
}).strict();

export const TokenReviewOutput = z.object({
  tokens: z.array(z.object({
    id, family, path: z.array(id).min(1).max(33), evidenceRefs: z.array(id).max(32),
    resolved: z.string().min(1).max(40).nullable(),
    state: z.enum(["resolved", "missing-target", "type-mismatch", "cyclic", "invalid-literal", "missing-evidence"]),
  }).strict()).min(1).max(32),
  humanReviewRequired: z.literal(true),
}).strict();
