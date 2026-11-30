import { z } from "zod";

const id = z.string().min(1).max(100);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const subject = z.object({
  stableId: z.string().regex(/^S\d{3}$/),
  version: z.string().regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/),
  contentSha256: digest,
  suiteSha256: digest,
  fixturesSha256: digest,
  graderVersion: id,
}).strict();
const evidence = z.object({ sourceId: id, versionId: id, sha256: digest }).strict();
const outcome = z.enum(["artifact-produced", "request-declined", "no-artifact"]);
const expectedCase = z.object({
  caseId: id, kind: z.enum(["normal-input", "invalid-input", "missing-input", "regression"]),
  inputSha256: digest, expected: outcome,
}).strict();
const receiptBase = z.object({ caseId: id, subject, inputSha256: digest, evidence }).strict();
const receipt = z.discriminatedUnion("state", [
  receiptBase.extend({ state: z.literal("completed"), observed: outcome }),
  receiptBase.extend({ state: z.literal("skipped") }),
  receiptBase.extend({ state: z.literal("runner-error") }),
]);

export const SkillQaCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  scope: z.object({ projectId: id, intent: z.literal("review-development-evidence") }).strict(),
  subject,
  cases: z.array(expectedCase).min(1).max(60),
  receipts: z.array(receipt).max(60),
}).strict();

export const SkillQaCandidateOutput = z.object({
  summary: z.string().min(1).max(160),
  scope: SkillQaCandidateInput.shape.scope,
  subject,
  status: z.enum(["review-ready", "blocked"]),
  caseResults: z.array(z.object({
    caseId: id,
    expected: outcome,
    observed: outcome.nullable(),
    status: z.enum(["matched", "unexpected-outcome", "missing-receipt", "mismatched-evidence", "skipped", "runner-error"]),
    evidence: evidence.nullable(),
  }).strict()).min(1).max(60),
  unexpectedCaseIds: z.array(id).max(60),
  missingCoverage: z.array(z.enum(["normal-input", "invalid-input", "missing-input"])).max(3),
  recommendation: z.enum(["submit-development-evidence-for-review", "resolve-evidence-gaps"]),
  assumptions: z.tuple([z.literal("synthetic-receipts-only")]),
  validation: z.literal("compared-declared-evidence"),
  riskFlags: z.tuple([z.literal("receipt-authority-unverified")]),
  humanReviewRequired: z.literal(true),
}).strict();
