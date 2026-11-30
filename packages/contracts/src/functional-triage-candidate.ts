import { z } from "zod";

const id = z.string().regex(/^[a-zA-Z][a-zA-Z0-9._-]{0,79}$/);
const result = z.enum(["matches-expectation", "differs-from-expectation", "unknown"]);
const observation = z.object({
  checkId: id, area: z.enum(["display", "ordering", "data-shape"]),
  baseline: result, candidate: result,
  baselineEvidence: id.nullable(), candidateEvidence: id.nullable(),
}).strict();
export const FunctionalTriageInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-functional-qa"), observations: z.array(observation).min(1).max(30),
}).strict();
export const FunctionalTriageOutput = z.object({
  scope: z.literal("synthetic-functional-triage-draft"),
  observations: z.array(observation.extend({
    disposition: z.enum(["candidate-only-difference", "both-differ", "baseline-only-difference", "both-match", "evidence-missing"]),
    gaps: z.array(z.enum(["baseline", "candidate"])).max(2),
  })).min(1).max(30),
  validation: z.enum(["observations-ready-for-review", "needs-evidence"]),
  cause: z.literal("not-determined"), requiresHumanReview: z.literal(true),
}).strict();

const coordinateId = z.string().min(1).max(160);
const sourceRef = z.object({ versionId: coordinateId, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
export const FunctionalTriageSourceRequest = z.object({
  compatibility: z.literal("S176-project-functional-observations-v1"),
  projectId: coordinateId,
  baseline: sourceRef,
  candidate: sourceRef,
}).strict();
export const FunctionalObservationSource = z.object({
  syntheticOnly: z.literal(true),
  kind: z.enum(["baseline", "candidate"]),
  caseSetId: id,
  rows: z.array(z.object({
    checkId: id, area: observation.shape.area, observed: result, evidenceRef: id.nullable(),
  }).strict()).min(1).max(30),
}).strict();
const receipt = sourceRef.extend({ artifactId: coordinateId });
const sources = z.object({ projectId: coordinateId, caseSetId: id, baseline: receipt, candidate: receipt }).strict();
export const BoundFunctionalTriageInput = FunctionalTriageInput.extend({ sources });
export const BoundFunctionalTriageOutput = FunctionalTriageOutput.extend({ sources });
