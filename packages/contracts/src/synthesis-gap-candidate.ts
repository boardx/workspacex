import { z } from "zod";

const id = z.string().regex(/^[A-Za-z0-9_-]{1,160}$/);
const sha256 = z.string().regex(/^[a-f0-9]{64}$/);

export const SynthesisGapTrialRequest = z.object({
  compatibility: z.literal("S063-saved-evidence-gap-v1"),
  projectId: id,
  reviewTrialRunId: id,
  reviewVersionId: id,
  expectedSha256: sha256,
}).strict();

export const SynthesisGapInput = z.object({
  upstream: z.object({ trialRunId: id, versionId: id, sha256 }).strict(),
  claimIds: z.array(id).min(1).max(8),
}).strict();

export const SynthesisGapOutput = z.object({
  scope: z.literal("synthetic-reviewed-evidence-gaps"),
  upstream: SynthesisGapInput.shape.upstream,
  findings: z.array(z.never()).max(0),
  unansweredQuestions: z.array(z.object({ questionId: id, why: z.literal("insufficient") }).strict()).min(1).max(8),
}).strict();
