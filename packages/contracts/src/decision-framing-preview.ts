import { ScenarioAnalysisCandidateOutput } from "./scenario-analysis-candidate";
import { W009RiskPreparationOutput } from "./w009-risk-preparation";
import { SynthesisGapOutput } from "./synthesis-gap-candidate";
import { z } from "zod";

const key = z.string().regex(/^[a-zA-Z0-9_-]{1,40}$/);
const option = z.object({ optionId: key, title: z.string().trim().min(1).max(80), isBaseline: z.boolean().default(false) }).strict();
const criterion = z.object({
  criterionId: key, label: z.string().trim().min(1).max(60),
  direction: z.enum(["higher-better", "lower-better"]),
}).strict();

const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const versionId = z.string().regex(/^[a-zA-Z0-9_-]{1,160}$/);
const evidenceRef = z.object({ versionId, expectedSha256: sha256 }).strict();

const comparisonCell = z.object({ optionId: key, criterionId: key, claimId: versionId }).strict();
const comparisonEvidenceRequest = z.object({
  trialRunId: versionId, versionId, expectedSha256: sha256,
  cells: z.array(comparisonCell).min(1).max(48),
}).strict();

export const DecisionFramingInput = z.object({
  request: z.string().trim().min(1).max(2000),
  options: z.array(option).max(8).default([]),
  criteria: z.array(criterion).max(6).default([]),
  evidence: z.array(evidenceRef).max(8).optional(),
  comparisonEvidence: comparisonEvidenceRequest.optional(),
  scenarioReceipt: z.object({ trialRunId: versionId, versionId, expectedSha256: sha256 }).strict().optional(),
  gapReceipt: z.object({ trialRunId: versionId, versionId, expectedSha256: sha256 }).strict().optional(),
  riskPreparationReceipt: z.object({ trialRunId: versionId, versionId, expectedSha256: sha256 }).strict().optional(),
}).strict();

export const DecisionFramingDraft = z.object({
  status: z.enum(["needs-framing", "framed-for-review"]),
  mode: z.literal("framing-first"),
  draft: z.literal(true),
  request: DecisionFramingInput.shape.request,
  options: z.array(option).max(8),
  criteria: z.array(criterion).max(6),
  framingGaps: z.array(z.enum(["options", "baseline", "criteria"])),
  ratings: z.array(z.object({ optionId: key, criterionId: key, status: z.literal("unknown") }).strict()).max(48),
  evidenceReviewed: z.literal(false),
  evidence: z.object({ status: z.literal("unreviewed"),
    refs: z.array(z.object({ versionId, sha256 }).strict()).min(1).max(8),
    bindingSha256: sha256,
  }).strict().optional(),
  evidenceGaps: z.object({ receipt: z.object({ trialRunId: versionId, versionId, sha256 }).strict(), report: SynthesisGapOutput }).strict().optional(),
  riskPreparation: z.object({
    status: z.literal("read"),
    receipt: z.object({ trialRunId: versionId, versionId, sha256 }).strict(),
    draft: W009RiskPreparationOutput,
    framingCoverage: z.discriminatedUnion("mode", [
      z.object({ mode: z.literal("receipt-only") }).strict(),
      z.object({ mode: z.literal("matched-options"), optionsWithoutRiskPreparation: z.array(key).max(8) }).strict(),
    ]).optional(),
  }).strict().optional(),
  scenarioPreparation: z.object({
    optionId: key,
    receipt: z.object({ trialRunId: versionId, versionId, sha256 }).strict(),
    draft: ScenarioAnalysisCandidateOutput.options[0],
    conditionalRange: z.object({ minimum: z.number().int(), maximum: z.number().int(),
      downsideCount: z.number().int().min(0).max(4) }).strict(),
  }).strict().optional(),
  comparisonStop: z.object({
    scope: z.literal("selected-comparison-cells-only"),
    status: z.literal("insufficient-evidence"),
    reviewedEvidenceAvailable: z.literal(false),
    receipt: z.object({ trialRunId: versionId, versionId, sha256 }).strict(),
    cells: z.array(comparisonCell.extend({ evidenceNeededToUpgrade: z.literal("independent-claim-review") }).strict()).min(1).max(48),
  }).strict().optional(),
  briefingReadiness: z.object({
    status: z.literal("insufficient-evidence"), code: z.literal("S020_BLUF_UNSUPPORTED"),
  }).strict().optional(),
  recommendation: z.literal("no-recommendation"),
  distributionAllowed: z.literal(false),
}).strict();

export const DecisionFramingOutput = z.discriminatedUnion("status", [
  z.object({ status: z.literal("unavailable") }).strict(),
  z.object({ status: z.literal("stale") }).strict(),
  z.object({ status: z.literal("draft"), draft: DecisionFramingDraft }).strict(),
]);
