import { z } from "zod";

const id = z.string().min(1).max(80);
const overlay = z.enum(["CN", "US"]);
const source = z.object({ versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const integer = z.number().int().min(-1000000000).max(1000000000);
const unit = z.enum(["count", "calendar-days", "basis-points"]);
const value = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("flag"), value: z.boolean() }).strict(),
  z.object({ kind: z.literal("number"), value: integer, unit }).strict(),
  z.object({ kind: z.literal("unknown") }).strict(),
]);
const base = { ruleId: id, metricId: id };
const rule = z.discriminatedUnion("kind", [
  z.object({ ...base, kind: z.literal("flag"), expected: z.boolean() }).strict(),
  z.object({ ...base, kind: z.literal("limit"), operator: z.enum(["at-most", "at-least"]), unit, threshold: integer }).strict(),
]);
const observation = z.object({ metricId: id, value, source, anchor: id }).strict();

export const ComplianceCheckCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  intent: z.literal("check-supplied-evidence-rules"),
  scope: z.object({ projectId: id, jurisdiction: overlay }).strict(),
  checklist: z.object({ source, jurisdiction: overlay, rules: z.array(rule).min(1).max(30) }).strict(),
  evidence: z.object({ source, observations: z.array(observation).max(50) }).strict(),
}).strict();

export const ComplianceCheckCandidateOutput = z.object({
  scope: ComplianceCheckCandidateInput.shape.scope,
  summary: z.enum(["pending-human-review", "blocked-overlay"]),
  sourceRefs: z.object({ checklist: source, evidence: source }).strict(),
  matrix: z.array(z.object({
    ruleId: id,
    metricId: id,
    status: z.enum(["matches-checklist", "deviation", "missing", "unknown", "conflicting", "incomparable", "blocked-overlay"]),
    findings: z.array(observation).max(50),
  }).strict()).min(1).max(30),
  assumptions: z.tuple([z.literal("synthetic-supplied-checklist-only")]),
  unknownRuleIds: z.array(id).max(30),
  recommendedActions: z.array(z.enum(["select-matching-checklist", "collect-comparable-evidence", "review-checklist-deviations"])).max(3),
  validation: z.object({ overlayMatches: z.boolean(), allRulesObserved: z.boolean() }).strict(),
  riskFlags: z.array(z.enum(["overlay-mismatch", "unresolved-rules", "observed-deviation"])).max(3),
  humanDecisionRequired: z.literal(true),
}).strict();
