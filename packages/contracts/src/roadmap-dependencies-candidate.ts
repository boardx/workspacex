import { z } from "zod";

const id = z.string().min(1).max(100).regex(/^[a-zA-Z0-9_-]+$/u);
const horizon = z.enum(["now", "next", "later"]);
export const RoadmapDependenciesCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  outcomeIds: z.array(id).max(50),
  items: z.array(z.object({
    itemId: id, requestedHorizon: horizon, outcomeId: id.nullable(),
    dependencies: z.array(z.object({
      itemId: id, type: z.enum(["technical", "team", "external", "knowledge", "sequential"]),
      acknowledged: z.boolean(),
    }).strict()).max(25),
  }).strict()).min(1).max(100),
}).strict();

export const RoadmapDependenciesCandidateOutput = z.object({
  mode: z.literal("synthetic-roadmap-dependency-preflight"),
  placements: z.array(z.object({
    itemId: id, outcomeId: id.nullable(), requestedHorizon: horizon, effectiveHorizon: horizon,
    waitingForAcknowledgement: z.array(id).max(25),
  }).strict()).min(1).max(100),
  adjustments: z.array(z.object({
    itemId: id, from: horizon, to: horizon, reason: z.enum(["unanchored-outcome", "dependency-later"]),
    dependencyIds: z.array(id).max(25),
  }).strict()).max(200),
  planStatus: z.literal("not-committed"),
}).strict();
