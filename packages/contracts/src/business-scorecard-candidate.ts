import { z } from "zod";

const id = z.string().min(1).max(120).regex(/\S/u);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/u);
const window = z.object({ start: date, end: date }).strict();
const value = z.number().int().min(-1_000_000_000).max(1_000_000_000);
const revision = z.object({ value, revisedAt: date, evidenceRefId: id }).strict();

export const BusinessScorecardCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  period: window,
  commitments: z.array(z.object({
    commitmentId: id, metricRef: id, definitionVersion: id,
    polarity: z.enum(["higher-is-better", "lower-is-better"]),
    targetValue: value, targetSetAt: date, targetEvidenceRefId: id,
    targetRevisions: z.array(revision).max(20),
  }).strict()).min(1).max(100),
  actuals: z.array(z.object({
    commitmentId: id, metricRef: id, definitionVersion: id, window,
    value: value.nullable(), evidenceRefId: id,
  }).strict()).max(100),
  materiality: z.object({
    absThreshold: z.number().min(0).max(2_000_000_000),
    pctThreshold: z.number().min(0).max(200_000_000_000),
  }).strict().optional(),
}).strict();

export const BusinessScorecardCandidateOutput = z.object({
  mode: z.literal("synthetic-target-scorecard"),
  period: window,
  scorecard: z.array(z.object({
    commitmentId: id, comparable: z.boolean(),
    incomparableReason: z.enum(["definition-mismatch", "window-mismatch", "no-actual"]).optional(),
    basis: z.literal("target"), baseValue: value, actual: value.nullable(),
    absDelta: z.number().nullable(), pctDelta: z.number().nullable(),
    direction: z.enum(["favorable", "unfavorable", "within-band", "n/a"]),
    significance: z.enum(["significant", "not-significant", "threshold-not-configured", "n/a"]),
    targetRevisions: z.array(revision).max(20),
    evidenceRefIds: z.array(id).min(1).max(22),
  }).strict()).min(1).max(100),
  coverageGaps: z.array(z.object({ commitmentId: id, reason: z.literal("missing-actual") }).strict()).max(100),
}).strict();
