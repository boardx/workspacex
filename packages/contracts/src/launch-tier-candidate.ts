import { z } from "zod";

const score = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]);
const text = z.string().trim().min(1).max(300);
const id = z.string().trim().min(1).max(120);
const dimensions = z.object({ reach: score, monetization: score, migration: score, regulatory: score }).strict();

export const LaunchTierCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  launchLabel: text,
  changes: z.array(z.object({ changeId: id, refId: id, userFacing: z.boolean() }).strict()).min(1).max(30),
  dimensions: dimensions.extend({
    reasons: z.object({ reach: text, monetization: text, migration: text, regulatory: text }).strict(),
  }),
}).strict();

export const LaunchTierCandidateOutput = z.object({
  mode: z.literal("synthetic-tier-review"),
  launchLabel: text,
  tier: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  tierTrace: dimensions.extend({ total: z.number().int().min(0).max(12) }),
  tierChangeIds: z.array(id).max(30),
  excludedInternalChangeIds: z.array(id).max(30),
  unresolvedHighTierGates: z.array(z.object({
    gateId: z.enum(["G-POSITIONING", "G-SUPPORT", "G-ROLLBACK"]),
    status: z.literal("blocked"),
  }).strict()).max(3),
  readiness: z.literal("not-evaluated"),
}).strict();
