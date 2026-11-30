import { z } from "zod";

const id = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const note = z.string().trim().min(1).max(300);
const date = z.string().date();

export const InvestmentThesisCandidateInput = z.object({
  compatibility: z.literal("S094-synthetic-thesis-evidence-v1"), syntheticOnly: z.literal(true),
  mode: z.literal("review-hypothesis-evidence"), overlay: z.enum(["en-US", "zh-CN"]),
  asOf: date, evidenceValidFrom: date,
  hypotheses: z.array(z.object({ id, statement: note }).strict()).min(1).max(20),
  evidence: z.array(z.object({
    id, hypothesisId: id, sourceRef: id, date,
    relation: z.enum(["supports", "contradicts", "inconclusive"]),
  }).strict()).max(80),
}).strict();

export const InvestmentThesisCandidateOutput = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true), status: z.literal("draft-review-required"),
    asOf: date, evidenceValidFrom: date,
    hypotheses: z.array(z.object({
      id, statement: note,
      state: z.enum(["supporting-evidence-only", "contradictory-evidence-only", "conflicting", "insufficient-evidence"]),
      supporting: z.array(id).max(80), contradicting: z.array(id).max(80), inconclusive: z.array(id).max(80), stale: z.array(id).max(80),
    }).strict()).min(1).max(20),
    evidence: InvestmentThesisCandidateInput.shape.evidence,
  }).strict(),
  z.object({ ok: z.literal(false), error: z.literal("S094_INPUT_INVALID") }).strict(),
]);
