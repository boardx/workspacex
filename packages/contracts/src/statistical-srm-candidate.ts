import { z } from "zod";

const id = z.string().min(1).max(100);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const source = z.object({ projectId: id, sourceId: id, versionId: id, sha256: digest, anchor: id }).strict();
const plannedArm = z.object({ armId: id, weightBasisPoints: z.number().int().min(1).max(9999) }).strict();
const observedArm = z.object({ armId: id, units: z.number().int().min(0).max(100_000_000) }).strict();

export const StatisticalSrmCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  projectId: id,
  design: z.object({
    evidence: source,
    randomizationUnit: z.enum(["participant", "account", "device"]),
    arms: z.tuple([plannedArm, plannedArm]),
  }).strict(),
  observation: z.object({
    evidence: source,
    countingUnit: z.enum(["participant", "account", "device"]),
    arms: z.tuple([observedArm, observedArm]),
  }).strict(),
}).strict();

export const StatisticalSrmCandidateOutput = z.object({
  mode: z.literal("experiment-srm-preflight"),
  projectId: id,
  designRef: source,
  observationRef: source,
  inputSnapshotSha256: digest,
  codeSha256: digest,
  srm: z.union([
    z.object({
      status: z.literal("evaluated"),
      threshold: z.literal(0.001),
      method: z.literal("pearson-chi-square-df1"),
      chiSquare: z.number().nonnegative().finite(),
      pValue: z.number().min(0).max(1),
      detected: z.boolean(),
      arms: z.tuple([
        observedArm.extend({ expectedUnits: z.number().min(5) }),
        observedArm.extend({ expectedUnits: z.number().min(5) }),
      ]),
    }).strict(),
    z.object({ status: z.literal("not-run"), reason: z.enum(["empty-sample", "expected-count-too-small", "unit-mismatch"]) }).strict(),
  ]),
  verdict: z.enum(["invalid-design", "inconclusive", "allocation-screen-passed"]),
  effectsAnalyzed: z.literal(false),
  sourcesVerified: z.literal(false),
  humanReviewRequired: z.literal(true),
}).strict();
