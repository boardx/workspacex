import { z } from "zod";

const id = z.string().min(1).max(120).regex(/\S/u);
const text = z.string().min(1).max(400).regex(/\S/u);
const need = z.object({ kind: z.literal("need"), id, text }).strict();
const solution = z.object({ kind: z.literal("solution"), id, text, addressesNeedId: id }).strict();
const root = z.object({ actor: text, behavior: text, direction: z.enum(["increase", "decrease"]) }).strict();
export const OpportunityMapCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  outcome: root.nullable(),
  seeds: z.array(z.discriminatedUnion("kind", [need, solution])).max(15),
}).strict();

export const OpportunityMapCandidateOutput = z.object({
  mode: z.literal("assumption-seed-review"),
  root: z.discriminatedUnion("status", [
    z.object({ status: z.literal("anchored"), source: z.literal("caller-outcome"), outcome: root }).strict(),
    z.object({ status: z.literal("unanchored") }).strict(),
  ]),
  opportunities: z.array(need.omit({ kind: true }).extend({ origin: z.literal("assumption") })).max(15),
  solutions: z.array(solution.omit({ kind: true }).extend({
    origin: z.literal("reclassified-from-opportunity"),
  })).max(15),
  decision: z.object({ status: z.literal("insufficient-evidence"), proposedTarget: z.null() }).strict(),
  handoff: z.object({}).strict(),
}).strict();
