import { z } from "zod";

export const A1_CANVAS_WIDTH = 1682;
export const A1_CANVAS_HEIGHT = 1188;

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

export const WorkshopNoteKind = z.enum([
  "fact",
  "pain",
  "quote",
  "metric",
  "risk",
  "decision",
  "prototype",
  "handoff",
]);
export type WorkshopNoteKind = z.infer<typeof WorkshopNoteKind>;

export const WorkshopCardZone = z.object({
  zoneId: z.string().regex(/^[A-G]-Z[1-6]$/),
  x: z.number().int().min(0).max(A1_CANVAS_WIDTH),
  y: z.number().int().min(0).max(A1_CANVAS_HEIGHT),
  width: z.number().int().positive().max(A1_CANVAS_WIDTH),
  height: z.number().int().positive().max(A1_CANVAS_HEIGHT),
  title: BilingualText,
  prompt: BilingualText,
  recommendedNoteKinds: z.array(WorkshopNoteKind).min(1),
}).strict();
export type WorkshopCardZone = z.infer<typeof WorkshopCardZone>;

export const WorkshopFacilitatorCard = z.object({
  cardId: WorkshopCardId,
  title: BilingualText,
  purpose: BilingualText,
  durationMinutes: z.number().int().min(15).max(240),
  relatedStepCodes: z.array(BrainStepCode).min(1),
  zones: z.array(WorkshopCardZone).length(6),
  facilitatorScript: z.array(BilingualText).min(3),
  redFlags: z.array(BilingualText).min(3),
  exitCriteria: z.array(BilingualText).min(3),
}).strict().superRefine((card, ctx) => {
  card.zones.forEach((zone, idx) => {
    if (!zone.zoneId.startsWith(`${card.cardId}-Z`)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["zones", idx, "zoneId"], message: "Zone prefix must match cardId" });
    }
    if (zone.x + zone.width > A1_CANVAS_WIDTH || zone.y + zone.height > A1_CANVAS_HEIGHT) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["zones", idx], message: "Zone exceeds A1 1682x1188 bounds" });
    }
    for (let j = idx + 1; j < card.zones.length; j += 1) {
      const other = card.zones[j]!;
      const separated =
        zone.x + zone.width <= other.x ||
        other.x + other.width <= zone.x ||
        zone.y + zone.height <= other.y ||
        other.y + other.height <= zone.y;
      if (!separated) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["zones", idx], message: `Zone ${zone.zoneId} overlaps ${other.zoneId}` });
      }
    }
  });
});
export type WorkshopFacilitatorCard = z.infer<typeof WorkshopFacilitatorCard>;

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
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["options"], message: "Exactly 1 option must have isRecommended: true" });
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
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["packStepCode"], message: "packStepCode must end with brainStepCode" });
  }
  if (!contract.brainStepCode.startsWith(`${contract.phaseCode}.`)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["phaseCode"], message: "phaseCode must match brainStepCode prefix" });
  }
  if ((HUMAN_ONLY_BRAIN_STEP_CODES as readonly string[]).includes(contract.brainStepCode) && contract.aiPermitted) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["aiPermitted"], message: "Steps 09.2 and 09.3 strictly forbid AI participation" });
  }
});
export type IndustryStepContract = z.infer<typeof IndustryStepContract>;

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
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["stepContracts"], message: "stepContracts must cover 01.1..10.3 in canonical order" });
  }
});
export type IndustryMethodPack = z.infer<typeof IndustryMethodPack>;

export const S01AnchorH17Fixture = z.object({
  fixtureId: z.literal("S01-ANCHOR-H17"),
  packCode: z.literal("S01"),
  siteName: BilingualText,
  scenarioTitle: BilingualText,
  policyConflict: z.object({
    channelPolicyCode: z.literal("P7"),
    channelMaxCheckoutTime: z.literal("16:00"),
    roomStatusSheetCode: z.literal("R3"),
    roomStatusCutoffTime: z.literal("14:00"),
    frontlineCallbackSlaMinutes: z.literal(5),
    deputyFallbackSummary: BilingualText,
  }).strict(),
  shiftCapacityModel: z.object({
    peakWindowMinutes: z.number().int().positive(),
    minutesPerRequest: z.number().int().positive(),
    frontlineSlotCapacity: z.number().int().positive(),
    peakRequestCount: z.number().int().positive(),
    deputyTakeoverSlots: z.number().int().nonnegative(),
    summary: BilingualText,
  }).strict(),
  blueprintHandoverHistory: z.array(
    z.object({
      brainStepCode: z.literal("05.1"),
      revision: z.enum(["r1", "r2"]),
      status: z.enum(["returned", "accepted"]),
      summary: BilingualText,
    }).strict(),
  ).length(2),
  evaluationSplit: z.object({
    devSampleCount: z.literal(20),
    sealedBlindSampleCount: z.literal(30),
    blindRounds: z.array(
      z.object({
        round: z.enum(["r2", "r3"]),
        blindItemsCount: z.literal(30),
        freshBlindSet: z.boolean(),
        missedCitations: z.number().int().nonnegative(),
        passed: z.boolean(),
        summary: BilingualText,
      }).strict(),
    ).length(2),
    metrics: z.object({
      baselineMedianWaitMinutes: z.number().positive(),
      achievedMedianWaitMinutes: z.number().positive(),
      maxMedianWaitMinutes: z.number().positive(),
      normalMisEscalationCount: z.number().int().nonnegative(),
      normalSampleTotal: z.number().int().positive(),
      maxMisEscalationCount: z.number().int().nonnegative(),
      conflictFalsePromiseCount: z.literal(0),
      conflictSampleTotal: z.number().int().positive(),
      shiftReviewOverheadMinutes: z.number().nonnegative(),
      maxReviewOverheadMinutes: z.number().positive(),
    }).strict(),
  }).strict(),
  controlledRelease: z.object({
    releaseCode: z.literal("REL-r3"),
    windowLocal: z.literal("10:00-12:00"),
    capCount: z.literal(20),
    executedCount: z.number().int().nonnegative(),
    conflictHumanConfirmedCount: z.number().int().nonnegative(),
    mainTerminalRollbackMinutes: z.number().positive(),
    tabletRollbackMinutes: z.number().positive(),
    maxRollbackMinutes: z.literal(5),
  }).strict(),
  blindTakeoverDrill: z.object({
    brainStepCode: z.literal("09.2"),
    initialAttempt: z.object({
      passedCount: z.literal(4),
      totalBlindItems: z.literal(6),
      status: z.literal("rejected"),
      summary: BilingualText,
    }).strict(),
    retrainedAttempt: z.object({
      freshBlindItems: z.literal(6),
      primaryPassedCount: z.literal(3),
      primaryTotalCount: z.literal(3),
      backupPassedCount: z.literal(3),
      backupTotalCount: z.literal(3),
      hintsGiven: z.literal(0),
      status: z.literal("accepted"),
      summary: BilingualText,
    }).strict(),
  }).strict(),
  valueLedger: z.object({
    adoptionCheckpoints: z.array(
      z.object({
        horizon: z.enum(["D+7", "D+30", "D+90"]),
        adoptedCount: z.number().int().nonnegative(),
        totalCount: z.number().int().positive(),
      }).strict(),
    ).length(3),
    weeklyCapacityHours: z.object({
      grossSavedHours: z.number().nonnegative(),
      reviewDeductionHours: z.number().nonnegative(),
      exceptionDeductionHours: z.number().nonnegative(),
      maintenanceDeductionHours: z.number().nonnegative(),
      netReleasedHours: z.number(),
    }).strict(),
    cashBooked: z.literal(false),
    financeVoucherRule: BilingualText,
  }).strict(),
}).strict();
export type S01AnchorH17Fixture = z.infer<typeof S01AnchorH17Fixture>;
