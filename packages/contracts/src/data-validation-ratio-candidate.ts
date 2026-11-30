import { z } from "zod";

const id = z.string().min(1).max(100);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const timestamp = z.string().datetime({ precision: 3 });
const source = z.object({ projectId: id, sourceId: id, versionId: id, sha256: digest }).strict();
const metric = z.object({
  projectId: id,
  metricId: id,
  versionId: id,
  contractSha256: digest,
  denominator: z.literal("eligible-observations"),
  numerator: z.literal("converted-eligible-observations"),
  unit: z.literal("parts-per-million"),
}).strict();
const window = z.object({ startInclusive: timestamp, endExclusive: timestamp }).strict();
const fixtureRow = z.object({ observationId: id, observedAt: timestamp, eligible: z.boolean().nullable(), converted: z.boolean().nullable() }).strict();
const figures = z.object({
  numerator: z.number().int().min(0).max(10_000),
  denominator: z.number().int().min(0).max(10_000),
  ratioPpm: z.number().int().min(0).max(1_000_000).nullable(),
}).strict();

export const DataValidationRatioCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  projectId: id,
  datasetRef: source,
  metricContract: metric,
  evaluationWindow: window,
  claim: z.object({ metricContract: metric, window, figures }).strict(),
  observations: z.array(fixtureRow).max(10_000),
}).strict();

const finding = z.enum(["no-observations-in-window", "unknown-observation", "ineligible-conversion",
  "zero-denominator", "claimed-count-mismatch", "recompute-mismatch"]);
export const DataValidationRatioCandidateOutput = z.object({
  status: z.enum(["recomputed-match", "blocked"]),
  projectId: id,
  datasetRef: source,
  metricContract: metric,
  evaluationWindow: window,
  claimed: figures,
  recomputed: figures.nullable(),
  deltaPpm: z.number().int().min(-1_000_000).max(1_000_000).nullable(),
  includedObservations: z.number().int().nonnegative(),
  excludedOutsideWindow: z.number().int().nonnegative(),
  findings: z.array(finding).max(6),
  sourceAuthorityVerified: z.literal(false),
  humanReviewRequired: z.literal(true),
}).strict();
