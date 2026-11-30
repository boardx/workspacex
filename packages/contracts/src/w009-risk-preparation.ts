import { z } from "zod";
import { DecisionScreenDraftReadInput } from "./decision-screen-candidate";

const id = z.string().min(1).max(80);
const sha256 = DecisionScreenDraftReadInput.shape.expectedSha256;
const locator = z.object({ versionId: id, sha256 }).strict();
const source = locator.extend({ artifactId: id });
const observation = z.object({ optionId: id, observationId: id, event: z.string().min(1).max(240) }).strict();

export const W009RiskPreparationRequest = z.object({
  compatibility: z.literal("W009-risk-evidence-preparation-v1"),
  projectId: id,
  budgetReceipt: DecisionScreenDraftReadInput,
  riskSource: locator,
}).strict();

export const SyntheticRiskObservationFile = z.object({
  syntheticOnly: z.literal(true),
  budgetArtifactSha256: sha256,
  observations: z.array(observation).max(40),
}).strict();

export const W009RiskPreparationInput = z.object({
  projectId: id,
  budgetReceipt: DecisionScreenDraftReadInput,
  budgetSource: source,
  riskSource: source,
  optionIds: z.array(id).min(2).max(3),
  observations: SyntheticRiskObservationFile.shape.observations,
}).strict();

export const W009RiskPreparationOutput = W009RiskPreparationInput.omit({ optionIds: true, observations: true }).extend({
  status: z.literal("pending-evidence-review"),
  blocker: z.literal("s171-reviewed-report-required"),
  options: z.array(z.object({
    optionId: id,
    riskStatus: z.literal("unknown"),
    evidenceStatus: z.enum(["unreviewed", "missing"]),
    observations: z.array(observation).max(40),
  }).strict()).min(2).max(3),
}).strict();
