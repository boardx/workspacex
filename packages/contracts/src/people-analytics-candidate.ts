import { z } from "zod";

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/);
const jurisdiction = z.enum(["US", "CN"]);
const metric = z.enum(["training-participation", "survey-response", "onboarding-completion"]);
const source = z.object({ versionId: id, sha256: z.string().regex(/^[0-9a-f]{64}$/) }).strict();
const count = z.number().int().min(0).max(1_000_000);
const basisPoints = z.number().int().min(0).max(10_000);
const scope = z.object({ projectId: id, periodId: id, jurisdiction }).strict();

export const PeopleAnalyticsCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  intent: z.literal("compare-aggregate-coverage"),
  scope,
  snapshot: z.object({
    source, periodId: id,
    measures: z.array(z.object({ metric, eligible: count.nullable(), observed: count.nullable(), anchor: id }).strict()).max(3),
  }).strict(),
  policy: z.object({
    source, jurisdiction, minimumCohort: count.min(10),
    definitions: z.array(z.object({ metric, targetBasisPoints: basisPoints, anchor: id }).strict()).min(1).max(3),
  }).strict(),
}).strict();

export const PeopleAnalyticsCandidateOutput = z.object({
  summary: z.enum(["pending-aggregate-review", "blocked-overlay"]),
  scope,
  evidence: z.object({ snapshot: source, policy: source }).strict(),
  rates: z.array(z.object({
    metric, status: z.enum(["at-or-above-target", "below-target", "missing-measure", "incomplete-counts", "suppressed-cohort", "inconsistent-counts"]),
    rateBasisPoints: basisPoints.nullable(), sourceAnchor: id.nullable(), policyAnchor: id,
  }).strict()).max(3),
  assumptions: z.tuple([z.literal("synthetic-aggregate-counts-only")]),
  unknowns: z.array(metric).max(3),
  riskFlags: z.array(metric).max(3),
  recommendedActions: z.array(z.enum(["select-matching-policy", "check-missing-or-inconsistent-counts", "review-low-aggregate-coverage"])),
  validation: z.object({ overlayMatches: z.boolean(), allRatesAvailable: z.boolean() }).strict(),
  humanDecisionRequired: z.literal(true),
}).strict();
