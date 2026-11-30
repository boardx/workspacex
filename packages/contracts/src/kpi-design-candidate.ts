import { z } from "zod";

const identifier = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/);
const label = z.string().trim().min(1).max(200);
const node = z.object({
  kpiId: identifier,
  name: label,
  unit: label,
  grain: label,
  intent: label,
}).strict();

export const KpiDesignCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  mode: z.literal("design-new"),
  objective: z.string().trim().min(1).max(2000),
  reviewCadence: z.enum(["daily", "weekly", "monthly", "quarterly"]),
  parent: node,
  children: z.array(node).min(2).max(10),
  tolerance: z.number().finite().nonnegative(),
}).strict();

export const KpiDesignCandidateOutput = z.object({
  mode: z.literal("design-new"),
  objective: z.string(),
  reviewCadence: z.enum(["daily", "weekly", "monthly", "quarterly"]),
  nodes: z.array(node).min(3).max(11),
  decompositionChecks: z.array(z.object({
    checkId: identifier,
    parent: identifier,
    children: z.array(identifier).min(2).max(10),
    relation: z.literal("sum"),
    tolerance: z.number().finite().nonnegative(),
  }).strict()).length(1),
  definitionRequests: z.array(z.object({
    kpiId: identifier,
    intent: label,
    grain: label,
    ambiguities: z.array(label).min(1),
  }).strict()).min(3).max(11),
  handoff: z.literal("definitions-and-observations-required"),
}).strict();
