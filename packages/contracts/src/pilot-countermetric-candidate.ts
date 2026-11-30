import { z } from "zod";

const key = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,79}$/);
const value = z.number().int().min(-1_000_000_000).max(1_000_000_000);
const series = z.object({
  direction: z.enum(["higher-better", "lower-better"]),
  baseline: value.nullable(),
  observed: value.nullable(),
  sourceRef: key,
}).strict();

export const PilotCountermetricInput = z.object({
  syntheticOnly: z.literal(true), mode: z.literal("review-pilot"),
  pilotId: key, primary: series, counter: series.nullable(),
}).strict();
const check = z.object({
  sourceRef: key, directionalDelta: z.number().int().min(-2_000_000_000).max(2_000_000_000).nullable(),
}).strict();
export const PilotCountermetricOutput = z.object({
  pilotId: key,
  primary: check, counter: check.nullable(),
  observation: z.enum(["insufficient-data", "counter-metric-worse", "primary-not-improved", "review-checks-met"]),
  meetsStandardizeIf: z.union([z.literal(false), z.literal("cannot-assess")]),
  humanDecisionRequired: z.literal(true),
}).strict();

const locator = z.object({
  versionId: z.string().regex(/^[A-Za-z0-9_-]{1,160}$/),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
const scopeKey = z.string().min(1).max(160);
const coordinates = {
  processKey: scopeKey, planInstanceRef: scopeKey, pilotId: key, baselineWindow: key, pilotWindow: key,
};
export const PilotCountermetricFile = z.object({
  kind: z.literal("s156-paired-observations-v1"), syntheticOnly: z.literal(true),
  ...coordinates, role: z.enum(["primary", "counter"]),
  ...series.omit({ sourceRef: true }).shape,
}).strict();
export const PilotCountermetricSourceRequest = z.object({
  compatibility: z.literal("S156-project-paired-pilot-v1"),
  projectId: scopeKey, ...coordinates, primary: locator, counter: locator.nullable(),
}).strict();

const boundLocator = locator.extend({ artifactId: scopeKey });
export const BoundPilotCountermetricInput = z.object({
  input: PilotCountermetricInput,
  binding: z.object({ projectId: scopeKey, ...coordinates, primary: boundLocator, counter: boundLocator.nullable() }).strict(),
}).strict();

export const BoundPilotCountermetricOutput = PilotCountermetricOutput.extend({
  binding: BoundPilotCountermetricInput.shape.binding,
});
