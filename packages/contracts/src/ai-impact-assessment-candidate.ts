import { z } from "zod";

const key = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/);
const source = z.object({ versionId: key, sha256: z.string().regex(/^[0-9a-f]{64}$/) }).strict();
const jurisdiction = z.enum(["CN", "US"]);
const check = z.enum(["human-review", "appeal-path", "decision-monitoring", "data-review"]);
const trait = z.enum(["automatedDecision", "affectsPeople", "usesPersonalData"]);
const scope = z.object({ projectId: key, systemId: key, jurisdiction }).strict();
const observed = z.object({ check, finding: z.enum(["documented", "gap"]), anchor: key }).strict();

export const AiImpactAssessmentCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  intent: z.literal("review-ai-impact-evidence"),
  scope,
  inventory: z.object({
    source,
    systemId: key,
    traits: z.object({
      automatedDecision: z.boolean().nullable(),
      affectsPeople: z.boolean().nullable(),
      usesPersonalData: z.boolean().nullable(),
    }).strict(),
    observations: z.array(observed).max(20),
  }).strict(),
  checklist: z.object({
    source,
    jurisdiction,
    rules: z.array(z.object({ check, when: z.array(trait).min(1).max(3), anchor: key }).strict()).min(1).max(4),
  }).strict(),
}).strict();

export const AiImpactAssessmentCandidateOutput = z.object({
  summary: z.enum(["pending-human-review", "blocked-overlay"]),
  scope,
  evidence: z.object({ inventory: source, checklist: source }).strict(),
  matrix: z.array(z.object({
    check,
    ruleAnchor: key,
    status: z.enum(["out-of-supplied-scope", "applicability-unknown", "evidence-missing", "documented-gap", "documented-control", "conflicting-evidence"]),
    evidenceAnchors: z.array(key).max(20),
  }).strict()).max(4),
  assumptions: z.tuple([z.literal("synthetic-checklist-only")]),
  unknowns: z.array(check).max(4),
  riskFlags: z.array(check).max(4),
  recommendedActions: z.array(z.enum(["select-matching-checklist", "resolve-missing-or-conflicting-evidence", "review-documented-gaps"])),
  validation: z.object({ overlayMatches: z.boolean(), allApplicableChecksEvaluable: z.boolean() }).strict(),
  humanDecisionRequired: z.literal(true),
}).strict();
