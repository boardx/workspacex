import { z } from "zod";

const id = z.string().min(1).max(80);
const overlay = z.enum(["CN", "US"]);
const source = z.object({ versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const evidence = z.object({
  issueId: id, source, originRef: id, anchor: id,
  relation: z.enum(["supports", "contradicts", "context"]),
  custody: z.enum(["documented", "unverified"]),
}).strict();

export const InternalInvestigationCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  intent: z.literal("organize-investigation-evidence"),
  scope: z.object({ projectId: id, investigationId: id, jurisdiction: overlay }).strict(),
  plan: z.object({
    source, investigationId: id, jurisdiction: overlay,
    issues: z.array(z.object({ issueId: id, label: z.string().min(1).max(160) }).strict()).min(1).max(20),
  }).strict(),
  evidenceIndex: z.object({ source, entries: z.array(evidence).max(60) }).strict(),
}).strict();

export const InternalInvestigationCandidateOutput = z.object({
  scope: InternalInvestigationCandidateInput.shape.scope,
  summary: z.enum(["pending-human-review", "blocked-overlay"]),
  sourceRefs: z.object({ plan: source, evidenceIndex: source }).strict(),
  matrix: z.array(z.object({
    issueId: id, label: z.string().min(1).max(160),
    status: z.enum(["supporting-only", "contradicting-only", "mixed", "context-only", "no-eligible-evidence"]),
    eligible: z.array(evidence).max(60),
    excludedUnverified: z.array(evidence.omit({ relation: true })).max(60),
    originCounts: z.object({ supporting: z.number().int().min(0).max(60), contradicting: z.number().int().min(0).max(60) }).strict(),
  }).strict()).max(20),
  assumptions: z.tuple([z.literal("synthetic-evidence-coverage-only"), z.literal("repeat-origins-are-not-independent")]),
  recommendedActions: z.array(z.enum(["select-matching-plan", "review-missing-evidence", "verify-custody", "review-competing-evidence"])).max(4),
  validation: z.object({ overlayMatches: z.boolean(), allIssuesHaveEligibleEvidence: z.boolean() }).strict(),
  humanDecisionRequired: z.literal(true),
}).strict();
