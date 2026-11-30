import { z } from "zod";

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,79}$/);
const estimate = z.object({
  hours: z.number().int().min(1).max(10000),
  basis: z.enum(["owner-stated", "s154"]),
  ref: id,
}).strict();
export const PilotPriorityInput = z.object({
  syntheticOnly: z.literal(true), mode: z.literal("plan-from-rca"),
  rootCauseIds: z.array(id).min(1).max(24), maxConcurrentPilots: z.number().int().min(1).max(12),
  activePilots: z.number().int().min(0).max(12),
  candidates: z.array(z.object({
    id, rootCauseId: id.nullable(), disposition: z.enum(["accepted-fixture", "rejected-fixture", "not-screened"]),
    impact: z.number().int().min(1).max(1000).nullable(),
    confidence: z.enum(["confirmed", "provisional", "low"]).nullable(),
    effort: estimate.nullable(),
  }).strict()).min(1).max(24),
}).strict();
export const PilotPriorityOutput = z.object({
  availableSlots: z.number().int().min(0).max(12),
  ranked: z.array(z.object({
    id, rootCauseId: id, numerator: z.number().int().min(1).max(3000), denominator: z.number().int().min(1).max(10000),
    effortRef: id, disposition: z.enum(["proposed-pilot", "queued"]),
  }).strict()).max(24),
  held: z.array(z.object({
    id, reason: z.enum(["ungrounded", "not-accepted", "missing-priority-input"]),
  }).strict()).max(24),
  humanDecisionRequired: z.literal(true),
}).strict();
