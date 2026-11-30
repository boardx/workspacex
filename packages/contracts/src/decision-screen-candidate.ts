import { z } from "zod";

const id = z.string().min(1).max(80);
const amount = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const currency = z.enum(["CNY", "USD"]);

export const SyntheticDecisionScreenInput = z.object({
  syntheticOnly: z.literal(true),
  mode: z.literal("evidence-backed"),
  baselineOptionId: id,
  budget: z.object({ constraintId: id, source: z.literal("input"), currency, maxMinorUnits: amount }).strict(),
  options: z.array(z.object({
    optionId: id,
    estimate: z.object({ currency, minorUnits: amount, claimRef: id }).strict().nullable(),
  }).strict()).min(2).max(20),
}).strict();

export const SyntheticDecisionScreenOutput = z.object({
  scope: z.literal("budget-screen-only"),
  status: z.enum(["needs-framing", "provisional-pending-risk"]),
  budget: SyntheticDecisionScreenInput.shape.budget,
  survivors: z.array(z.object({
    optionId: id, constraintSatisfied: z.union([z.literal(true), z.literal("unknown")]),
    claimRef: id.nullable(),
  }).strict()),
  screenedOut: z.array(z.object({
    optionId: id, reason: z.literal("violates-constraint"), constraintId: id,
    claimRef: id, minorUnits: amount,
  }).strict()),
  openQuestions: z.array(z.string()),
  riskHandoff: z.object({ pending: z.literal(true) }).strict(),
}).strict();

const DecisionSourceLocator = z.object({
  versionId: id, sha256: z.string().regex(/^[0-9a-f]{64}$/),
}).strict();

export const DecisionScreenSourceTrialRequest = z.object({
  compatibility: z.literal("S012-project-budget-v1"),
  projectId: id,
  source: DecisionSourceLocator,
}).strict();

const BoundDecisionSource = DecisionSourceLocator.extend({ projectId: id, artifactId: id });

export const BoundDecisionScreenInput = SyntheticDecisionScreenInput.extend({ source: BoundDecisionSource });
export const BoundDecisionScreenOutput = SyntheticDecisionScreenOutput.extend({ source: BoundDecisionSource });

export const DecisionScreenDraftReadInput = z.object({
  trialRunId: id, versionId: id, expectedSha256: DecisionSourceLocator.shape.sha256,
}).strict();

const BudgetSensitivity = z.object({
  scope: z.literal("budget-threshold-only"),
  constraintId: id,
  currency,
  options: z.array(z.discriminatedUnion("status", [
    z.object({ optionId: id, claimRef: id.nullable(), status: z.literal("unknown"),
      reason: z.enum(["missing-estimate", "currency-mismatch"]) }).strict(),
    z.object({ optionId: id, claimRef: id, status: z.literal("within-limit"),
      headroomMinorUnits: amount, increaseToExclusionMinorUnits: amount.nullable() }).strict(),
    z.object({ optionId: id, claimRef: id, status: z.literal("above-limit"),
      reductionToReenterMinorUnits: amount }).strict(),
  ])).min(2).max(20),
}).strict();

export const DecisionScreenDraftReadOutput = z.discriminatedUnion("status", [
  z.object({ status: z.literal("unavailable") }).strict(),
  z.object({
    status: z.literal("read"),
    receipt: z.object({ trialRunId: id, versionId: id, sha256: DecisionSourceLocator.shape.sha256 }).strict(),
    draft: BoundDecisionScreenOutput,
    budgetSensitivity: BudgetSensitivity.optional(),
  }).strict(),
]);
