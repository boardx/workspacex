import { z } from "zod";

const id = z.string().min(1).max(80);
const overlay = z.enum(["CN", "US"]);
const date = z.string().date();
const source = z.object({ versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const requirement = z.object({ requirementId: id, controlId: id, effectiveFrom: date }).strict();
const observation = z.object({
  controlId: id, observedOn: date, state: z.enum(["implemented", "not-implemented", "unknown"]),
  source, anchor: id,
}).strict();

export const RegulatoryGapAnalysisCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  intent: z.literal("compare-controls-to-supplied-requirements"),
  scope: z.object({ projectId: id, jurisdiction: overlay, asOf: date }).strict(),
  checklist: z.object({ source, jurisdiction: overlay, requirements: z.array(requirement).min(1).max(40) }).strict(),
  controlRegister: z.object({ source, observations: z.array(observation).max(60) }).strict(),
}).strict();

export const RegulatoryGapAnalysisCandidateOutput = z.object({
  scope: RegulatoryGapAnalysisCandidateInput.shape.scope,
  summary: z.enum(["pending-human-review", "blocked-overlay"]),
  evidence: z.object({ checklist: source, controlRegister: source }).strict(),
  matrix: z.array(z.object({
    requirementId: id, controlId: id, effectiveFrom: date,
    status: z.enum(["documented-control", "identified-gap", "missing-evidence", "conflicting-evidence", "scheduled-requirement", "blocked-overlay"]),
    observedOn: date.nullable(),
    findings: z.array(observation).max(60),
  }).strict()).min(1).max(40),
  assumptions: z.tuple([z.literal("scope-and-requirements-supplied-by-checklist")]),
  unknownRequirementIds: z.array(id).max(40),
  recommendedActions: z.array(z.enum(["select-matching-checklist", "collect-current-evidence", "review-identified-control-gaps", "review-upcoming-requirements"])).max(4),
  validation: z.object({ overlayMatches: z.boolean(), currentRequirementsDocumented: z.boolean() }).strict(),
  humanDecisionRequired: z.literal(true),
}).strict();
