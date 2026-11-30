import { z } from "zod";

const id = z.string().min(1).max(80);
const overlay = z.enum(["CN", "US"]);
const lane = z.enum(["contract-review", "nda-review", "vendor-review", "general-matter"]);
const severity = z.enum(["routine", "elevated", "urgent"]);
const source = z.object({ versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const rule = z.object({ ruleId: id, lane, severity, queueRef: id, anchor: id, enabled: z.boolean() }).strict();

export const EscalationRoutingCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  intent: z.literal("draft-matter-escalation-route"),
  scope: z.object({ projectId: id, matterId: id, jurisdiction: overlay }).strict(),
  classification: z.object({
    source, matterId: id, lane: lane.nullable(), severity: severity.nullable(), anchor: id,
  }).strict(),
  routeTable: z.object({ source, jurisdiction: overlay, rules: z.array(rule).max(40) }).strict(),
}).strict();

export const EscalationRoutingCandidateOutput = z.object({
  scope: EscalationRoutingCandidateInput.shape.scope,
  summary: z.enum(["proposed-for-human-review", "needs-information", "blocked-overlay"]),
  evidence: z.object({ classification: source, routeTable: source }).strict(),
  classificationAnchor: id.nullable(),
  route: z.object({
    status: z.enum(["candidate-found", "classification-unknown", "no-match", "disabled", "ambiguous", "blocked-overlay"]),
    queueRef: id.nullable(),
    matchingRuleIds: z.array(id).max(40),
    selectedRuleAnchor: id.nullable(),
  }).strict(),
  assumptions: z.tuple([z.literal("synthetic-classification-and-route-table-only")]),
  unknowns: z.array(z.enum(["lane", "severity", "routing-rule", "jurisdiction-overlay"])).max(4),
  recommendedActions: z.array(z.enum(["select-matching-table", "confirm-classification", "resolve-route-rule", "review-proposed-route"])).max(4),
  validation: z.object({ overlayMatches: z.boolean(), routeUniqueAndEnabled: z.boolean() }).strict(),
  humanDecisionRequired: z.literal(true),
}).strict();
