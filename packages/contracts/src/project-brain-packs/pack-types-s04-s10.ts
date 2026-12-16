import { z } from "zod";

export const ALL_BRAIN_PHASE_CODES = [
  "01", "02", "03", "04", "05", "06", "07", "08", "09", "10",
] as const;

export const ALL_BRAIN_STEP_CODES = [
  "01.1", "01.2", "01.3",
  "02.1", "02.2", "02.3",
  "03.1", "03.2", "03.3",
  "04.1", "04.2", "04.3",
  "05.1", "05.2", "05.3",
  "06.1", "06.2", "06.3",
  "07.1", "07.2", "07.3",
  "08.1", "08.2", "08.3",
  "09.1", "09.2", "09.3",
  "10.1", "10.2", "10.3",
] as const;

export const HUMAN_ONLY_BRAIN_STEP_CODES = ["09.2", "09.3"] as const;

export const BrainPhaseCode = z.enum(ALL_BRAIN_PHASE_CODES);
export type BrainPhaseCode = z.infer<typeof BrainPhaseCode>;

export const BrainStepCode = z.enum(ALL_BRAIN_STEP_CODES);
export type BrainStepCode = z.infer<typeof BrainStepCode>;

export const BilingualText = z.object({
  zh: z.string().trim().min(1),
  en: z.string().trim().min(1),
}).strict();
export type BilingualText = z.infer<typeof BilingualText>;

export const WorkshopCardId = z.enum(["A", "B", "C", "D", "E", "F", "G"]);
export type WorkshopCardId = z.infer<typeof WorkshopCardId>;

export const IndustryPackCode = z.string().regex(/^S\d{2}$/);
export type IndustryPackCode = z.infer<typeof IndustryPackCode>;

export const IndustryHardProhibition = z.object({
  prohibitionId: z.string().regex(/^S\d{2}-PROHIBIT-\d{2}$/),
  actionSlug: z.string().regex(/^[a-z0-9_]+$/),
  title: BilingualText,
  rationale: BilingualText,
  guardrailMechanism: BilingualText,
}).strict();
export type IndustryHardProhibition = z.infer<typeof IndustryHardProhibition>;

export const IndustryChallengeOption = z.object({
  optionId: z.enum(["A", "B", "C", "D"]),
  text: BilingualText,
  isRecommended: z.boolean(),
}).strict();
export type IndustryChallengeOption = z.infer<typeof IndustryChallengeOption>;

export const IndustryRoleChallenge = z.object({
  challengeId: z.string().regex(/^S\d{2}-RC(0[1-9]|10)$/),
  role: BilingualText,
  situation: BilingualText,
  options: z.array(IndustryChallengeOption).min(3),
  expertReveal: BilingualText,
  linkedStepCode: BrainStepCode,
}).strict().superRefine((challenge, ctx) => {
  const recommendedCount = challenge.options.filter((opt) => opt.isRecommended).length;
  if (recommendedCount !== 1) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["options"],
      message: "Exactly 1 option must have isRecommended: true",
    });
  }
});
export type IndustryRoleChallenge = z.infer<typeof IndustryRoleChallenge>;

export const IndustryStepContract = z.object({
  packStepCode: z.string().regex(/^S\d{2}-(0[1-9]|10)\.[1-3]$/),
  brainStepCode: BrainStepCode,
  phaseCode: BrainPhaseCode,
  title: BilingualText,
  objective: BilingualText,
  deliverableArtifact: BilingualText,
  evidenceRequired: BilingualText,
  gateCriterion: BilingualText,
  aiPermitted: z.boolean(),
  aiBoundaryNote: BilingualText,
  upstreamStepCodes: z.array(BrainStepCode),
  relatedWorkshopCardIds: z.array(WorkshopCardId),
}).strict().superRefine((contract, ctx) => {
  if (!contract.packStepCode.endsWith(`-${contract.brainStepCode}`)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["packStepCode"],
      message: "packStepCode must end with brainStepCode",
    });
  }
  if (!contract.brainStepCode.startsWith(`${contract.phaseCode}.`)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["phaseCode"],
      message: "phaseCode must match brainStepCode prefix",
    });
  }
  if ((HUMAN_ONLY_BRAIN_STEP_CODES as readonly string[]).includes(contract.brainStepCode) && contract.aiPermitted) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["aiPermitted"],
      message: "Steps 09.2 and 09.3 strictly forbid AI participation",
    });
  }
});
export type IndustryStepContract = z.infer<typeof IndustryStepContract>;

export const IndustryStepSpec = IndustryStepContract;
export type IndustryStepSpec = IndustryStepContract;

export const IndustryMetricBenchmark = z.object({
  metricKey: z.string().regex(/^[a-z0-9_]+$/),
  label: BilingualText,
  baselineValue: BilingualText,
  targetRule: BilingualText,
}).strict();
export type IndustryMetricBenchmark = z.infer<typeof IndustryMetricBenchmark>;

export const IndustryScenarioProfile = z.object({
  anchorOrgName: BilingualText,
  scenarioTitle: BilingualText,
  conflictSummary: BilingualText,
  nonAiCleanupRule: BilingualText,
  benchmarks: z.array(IndustryMetricBenchmark).min(3),
}).strict();
export type IndustryScenarioProfile = z.infer<typeof IndustryScenarioProfile>;

export const IndustryMethodPack = z.object({
  packCode: IndustryPackCode,
  industryName: BilingualText,
  scenarioProfile: IndustryScenarioProfile,
  prohibitedActions: z.array(IndustryHardProhibition).min(3),
  roleChallenges: z.array(IndustryRoleChallenge).length(10),
  stepContracts: z.array(IndustryStepContract).length(30),
}).strict().superRefine((pack, ctx) => {
  const seenCodes = pack.stepContracts.map((item) => item.brainStepCode);
  if (seenCodes.join(",") !== ALL_BRAIN_STEP_CODES.join(",")) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["stepContracts"],
      message: "stepContracts must cover 01.1..10.3 in canonical order",
    });
  }
  pack.prohibitedActions.forEach((item, idx) => {
    if (!item.prohibitionId.startsWith(`${pack.packCode}-`)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["prohibitedActions", idx, "prohibitionId"],
        message: "prohibitionId prefix must match packCode",
      });
    }
  });
  pack.roleChallenges.forEach((item, idx) => {
    if (!item.challengeId.startsWith(`${pack.packCode}-`)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["roleChallenges", idx, "challengeId"],
        message: "challengeId prefix must match packCode",
      });
    }
  });
  pack.stepContracts.forEach((item, idx) => {
    if (!item.packStepCode.startsWith(`${pack.packCode}-`)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["stepContracts", idx, "packStepCode"],
        message: "packStepCode prefix must match packCode",
      });
    }
  });
});
export type IndustryMethodPack = z.infer<typeof IndustryMethodPack>;

export const IndustryPackSpec = IndustryMethodPack;
export type IndustryPackSpec = IndustryMethodPack;
