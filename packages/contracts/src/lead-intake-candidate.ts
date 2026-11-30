import { z } from "zod";
const id = z.string().min(1).max(100);
const evidence = z.object({ recordId: id, organizationId: id }).strict();
const strengths = z.enum(["low", "medium", "high"]);
const signal = z.discriminatedUnion("state", [
  z.object({ state: z.literal("observed"), strength: strengths, evidence }).strict(),
  z.object({ state: z.enum(["blank", "not-queried"]) }).strict(),
]);
const fit = z.discriminatedUnion("state", [
  z.object({ state: z.literal("observed"), tier: z.enum(["A", "B", "C", "fit-only", "unscorable", "deprioritize"]), evidence }).strict(),
  z.object({ state: z.literal("not-queried") }).strict(),
]);
export const LeadIntakeCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  organizationId: id,
  accountMatch: z.enum(["unique", "ambiguous", "not-queried"]),
  fit,
  signals: z.object({ sourceQuality: signal, messageSpecificity: signal, priorEngagement: signal, timingTrigger: signal }).strict(),
}).strict();
export const LeadIntakeCandidateOutput = z.object({
  summary: z.string().min(1).max(180),
  organizationId: id,
  accountMatch: LeadIntakeCandidateInput.shape.accountMatch,
  fit,
  signals: LeadIntakeCandidateInput.shape.signals,
  intent: z.object({ base: strengths, boostApplied: z.boolean(), level: strengths }).strict(),
  priority: z.enum(["P0", "P1", "P2", "hold"]),
  reason: z.enum(["matrix", "account-ambiguous", "account-not-queried"]),
  route: z.literal("unassigned"),
  assumptions: z.tuple([z.literal("synthetic-organization-records-only")]),
  riskFlags: z.tuple([z.literal("human-review-and-routing-required")]),
  validation: z.literal("checked-source-scope-and-separated-fit-from-intent"),
  recommendation: z.literal("review-triage-and-resolve-unconfirmed-account"),
  humanReviewRequired: z.literal(true),
}).strict();
