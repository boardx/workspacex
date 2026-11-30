import { z } from "zod";

const ref = z.string().regex(/^[a-zA-Z][a-zA-Z0-9._-]{0,79}$/);
const value = z.string().regex(/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/).max(32);
const denominator = z.string().regex(/^[1-9][0-9]{0,17}$/);
const unit = z.enum(["count", "percent", "USD", "CNY", "hours"]);
const result = z.object({
  resultId: ref,
  source: ref,
  value: value.nullable(),
  unit,
  denominator: denominator.optional(),
}).strict();
export const DataStorytellingInput = z.object({
  syntheticOnly: z.literal(true),
  mode: z.literal("ad-hoc"),
  audience: z.object({
    level: z.enum(["exec", "manager", "practitioner"]),
    numeracy: z.enum(["low", "high"]),
    timeBudget: z.enum(["60s", "5min", "deep"]),
  }).strict(),
  question: z.string().min(1).max(500),
  locale: z.enum(["zh-CN", "en-US"]),
  format: z.literal("narrative-md"),
  inlineResults: z.array(result).min(1).max(20),
}).strict();

export const DataStorytellingOutput = z.object({
  scope: z.literal("synthetic-unverified-observation-draft"),
  mode: z.literal("ad-hoc"),
  locale: DataStorytellingInput.shape.locale,
  governingMessage: z.object({
    text: z.string(), messageKind: z.literal("no-conclusion"), assertionStrength: z.literal("hypothesis"),
  }).strict(),
  beats: z.array(z.object({
    anchor: z.object({ kind: z.literal("inline"), id: ref, source: ref }).strict(),
    body: z.string(), sourceValue: value, unit, denominator: denominator.optional(),
    assertionStrength: z.literal("preliminary"), causalLanguage: z.literal(false),
  }).strict()).max(5),
  omissions: z.array(z.object({
    resultId: ref, reason: z.enum(["unknown-value", "missing-denominator", "time-budget"]),
  }).strict()).max(20),
  claimsLedger: z.array(z.object({ beatIndex: z.number().int().min(1).max(5), anchorRef: ref,
    assertionStrength: z.literal("preliminary") }).strict()).max(5),
  rendered: z.string(),
  requiresHumanReview: z.literal(true),
}).strict();

const id = z.string().regex(/^[A-Za-z0-9_-]{1,160}$/);
const linkedReceipt = z.object({
  trialRunId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();

export const DataStoryEvidenceRequest = DataStorytellingInput.pick({ question: true, audience: true, locale: true, format: true }).extend({
  compatibility: z.literal("S172-current-evidence-gap-v1"),
  projectId: id,
  review: linkedReceipt,
  synthesis: linkedReceipt,
});

export const EvidenceGapStoryInput = DataStorytellingInput.pick({ question: true, audience: true, locale: true, format: true }).extend({
  scope: z.literal("synthetic-linked-evidence-gap"),
  projectId: id,
  upstream: z.object({ S171: linkedReceipt, S063: linkedReceipt }).strict(),
  unansweredQuestionIds: z.array(id).min(1).max(8),
});
export const EvidenceGapStoryOutput = EvidenceGapStoryInput.pick({
  scope: true, projectId: true, upstream: true, unansweredQuestionIds: true, locale: true,
}).extend({
  mode: z.literal("evidence-readout"),
  governingMessage: DataStorytellingOutput.shape.governingMessage,
  beats: z.array(z.never()).max(0),
  rendered: z.string(),
  requiresHumanReview: z.literal(true),
});
