import { z } from "zod";
const id = z.string().min(1).max(160).regex(/\S/u);
const field = z.enum(["closeDate", "nextStep"]);
const value = z.string().max(400);
const proposal = z.object({
  proposalId: id, field, to: value, proposedFrom: value.nullable().optional(),
  source: z.object({
    origin: z.enum(["call-summary", "user-instruction", "skill-proposal", "content-derived"]),
    evidenceRefId: id,
  }).strict(),
}).strict();
export const OpportunityDraftCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  opportunityRef: id,
  baselineSource: z.literal("caller-supplied"),
  baseline: z.object({ closeDate: value.nullable(), nextStep: value.nullable() }).strict(),
  proposals: z.array(proposal).min(1).max(50),
}).strict();

export const OpportunityDraftCandidateOutput = z.object({
  mode: z.literal("offline-draft"),
  opportunityRef: id,
  baselineSource: z.literal("caller-supplied"),
  fields: z.array(z.object({
    field, before: value.nullable(), proposals: z.array(proposal).min(1).max(50),
    status: z.enum(["invalid-value", "stale-proposal", "conflict", "no-op", "field-not-writable"]),
    approval: z.object({ requires: z.literal("per-field"), unattendedAllowed: z.literal(false) }).strict(),
  }).strict()).min(1).max(2),
  writableCount: z.literal(0),
  effectState: z.literal("proposed-not-applied"),
}).strict();
