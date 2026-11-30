import { z } from "zod";

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const coordinates = {
  metric: id, scope: id, period: id, unit: id,
  value: z.number().int().safe(),
};
const locator = z.object({
  versionId: z.string().min(1).max(160), contentHash: digest,
  anchor: z.object({ kind: z.literal("utf8-byte-range"), start: z.number().int().nonnegative(), end: z.number().int().positive() }).strict(),
}).strict();
const observation = z.object({
  evidenceId: id, claimId: id, quote: z.string().min(1).max(2000), source: locator,
}).strict();

export const SyntheticEvidenceReviewInput = z.object({
  syntheticOnly: z.literal(true),
  claims: z.array(z.object({ claimId: id, ...coordinates }).strict()).min(1).max(8),
  observations: z.array(observation).max(16),
}).strict();

export const SyntheticEvidenceReviewOutput = z.object({
  scope: z.literal("synthetic-descriptive-comparison"),
  appraisal: z.literal("pending-independent-review"),
  claims: z.array(z.object({
    claimId: id,
    links: z.array(observation.omit({ claimId: true }).extend({
      relation: z.enum(["supports", "contradicts", "irrelevant"]),
    }).strict()),
    certainty: z.literal("insufficient"),
    allowedAssertion: z.literal("omit"),
  }).strict()),
}).strict();
