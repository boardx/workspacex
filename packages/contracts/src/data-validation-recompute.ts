import { z } from "zod";

const id = z.string().min(1).max(120);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const window = z.tuple([z.string().datetime(), z.string().datetime()]);
const integer = z.number().int().safe();

export const DataValidationRecomputeInput = z.object({
  syntheticOnly: z.literal(true),
  claim: z.object({
    definitionRef: id, value: integer, unit: id, window,
  }).strict(),
  definition: z.discriminatedUnion("status", [
    z.object({ status: z.literal("missing") }).strict(),
    z.object({ status: z.literal("unreadable") }).strict(),
    z.object({
      status: z.literal("synthetic-fixture"), ref: id, unit: id, window,
      groups: z.array(id).min(2).max(50),
    }).strict(),
  ]),
  snapshot: z.object({
    ref: id, sha256: digest, unit: id, window,
    rows: z.array(z.tuple([id, integer])).max(50),
  }).strict().nullable(),
}).strict();

export const DataValidationRecomputeOutput = z.object({
  status: z.enum(["match", "mismatch", "unverifiable"]),
  reason: z.enum([
    "definition-missing", "definition-unreadable", "definition-mismatch",
    "observation-missing", "snapshot-mismatch", "unit-mismatch", "window-mismatch",
    "group-coverage-mismatch", "integer-overflow",
  ]).nullable(),
  definitionRef: id,
  snapshotRef: id.nullable(),
  snapshotSha256: digest.nullable(),
  claimedValue: integer,
  recomputedValue: integer.nullable(),
  difference: integer.nullable(),
}).strict();
