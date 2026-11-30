import { z } from "zod";

const id = z.string().min(1).max(80);
const text = z.string().min(1).max(500);
const decision = z.object({
  decisionId: id,
  state: z.enum(["confirmed", "recorded-in-notes", "conditional", "proposed", "deferred", "rejected", "reversed"]),
  supersedes: id.optional(),
  condition: text.optional(),
}).strict();
const commitment = z.object({
  candidateId: id, evidenceId: id, deliverable: text,
  relatedDecisionId: id.optional(), dueAsStated: text.nullable(),
}).strict();

export const SyntheticTaskGatesInput = z.object({
  syntheticOnly: z.literal(true),
  mode: z.literal("meeting-commitments"),
  upstreamSchemaVersion: z.literal("S006@2"),
  decisions: z.array(decision).max(100),
  commitments: z.array(commitment).max(100),
}).strict();

export const SyntheticTaskGatesOutput = z.object({
  scope: z.literal("decision-gates-only"),
  candidates: z.array(commitment.extend({
    decisionGate: z.enum(["clear", "not-linked", "awaiting-condition", "awaiting-decision"]),
    requiresConfirmation: z.boolean(),
    precondition: text.nullable(),
    reviveWhen: text.nullable(),
  })),
  excluded: z.array(z.object({
    candidateId: id, evidenceId: id, reason: z.enum(["decision-superseded", "decision-rejected"]),
    supersededBy: id.nullable(),
  }).strict()),
}).strict();
