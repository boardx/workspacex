import { z } from "zod";

const id = z.string().min(1).max(80);
const source = z.object({ versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const overlay = z.enum(["US", "CN"]);
const clause = z.object({ topic: id, blockId: id, text: z.string().min(1).max(1500) }).strict();
const check = z.object({
  criterionId: id,
  topic: id,
  expectedExactText: z.string().min(1).max(1500),
  priority: z.enum(["required", "optional"]),
}).strict();

export const ContractReviewCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  intent: z.literal("compare-contract-playbook"),
  scope: z.object({ projectId: id, jurisdiction: overlay }).strict(),
  contract: z.object({ source, clauses: z.array(clause).max(40) }).strict(),
  playbook: z.object({ source, jurisdiction: overlay, criteria: z.array(check).min(1).max(20) }).strict(),
}).strict();

const finding = z.object({
  criterionId: id,
  topic: id,
  priority: check.shape.priority,
  status: z.enum(["exact-match", "deviation", "missing", "conflicting", "overlay-mismatch"]),
  anchors: z.array(clause.omit({ topic: true })).max(40),
}).strict();
export const ContractReviewCandidateOutput = z.object({
  scope: ContractReviewCandidateInput.shape.scope,
  summary: z.enum(["pending-review", "blocked-overlay"]),
  issueMatrix: z.array(finding).min(1).max(20),
  evidence: z.object({ contract: source, playbook: source }).strict(),
  unknowns: z.array(id).max(20),
  assumptions: z.tuple([z.literal("synthetic-exact-playbook-comparison")]),
  recommendedActions: z.array(z.enum(["select-matching-playbook", "provide-missing-clauses", "review-deviations", "resolve-conflicting-clauses"])).max(4),
  validation: z.object({ overlayMatches: z.boolean(), allRequiredExact: z.boolean() }).strict(),
  riskFlags: z.array(z.enum(["overlay-mismatch", "missing-clause", "exact-text-deviation", "conflicting-clause"])).max(4),
  humanDecisionRequired: z.literal(true),
}).strict();
