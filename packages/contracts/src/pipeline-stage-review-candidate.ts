import { z } from "zod";
const id = z.string().min(1).max(120).regex(/\S/u);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/u);
const evidence = z.object({ ref: id, date }).strict();

export const PipelineStageReviewCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  asOf: date,
  evidenceFreshDays: z.number().int().min(1).max(365).optional(),
  stages: z.array(z.object({ id, exitCriteria: z.array(id).max(20) }).strict()).min(1).max(20),
  opportunities: z.array(z.object({
    id, startStage: id.nullable(), currentStage: id,
    observations: z.array(z.object({ criterionId: id, valuePresent: z.boolean(), evidence: evidence.optional() }).strict()).max(100),
  }).strict()).max(100),
}).strict();

export const PipelineStageReviewCandidateOutput = z.object({
  mode: z.literal("synthetic-stage-evidence"),
  opportunities: z.array(z.object({
    id, startStage: id.nullable(), currentStage: id,
    movement: z.enum(["advancing", "steady", "stalled", "regressed", "insufficient-data"]),
    movementBasis: z.enum(["confirmed-exit", "stage-unchanged", "stage-claim-unsupported", "stage-receded", "start-stage-unknown"]),
    criteria: z.array(z.object({
      stageId: id, criterionId: id, state: z.enum(["confirmed", "assumed", "unknown"]), evidenceRef: id.nullable(),
    }).strict()).max(400),
    evidenceGap: z.array(id).max(400),
  }).strict()).max(100),
  evidenceAuthority: z.literal("fixture-declared"),
}).strict();
