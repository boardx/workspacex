import { z } from "zod";

const id = z.string().min(1).max(120).regex(/\S/u);
const idList = z.array(id).min(1).max(100);
const screenIndex = z.number().int().nonnegative().max(999);
const draftKind = z.enum(["vertical-slice", "shared-component"]);
const draft = z.object({ draftId: id, kind: draftKind, title: id, criterionIds: idList }).strict();

export const DesignTraceabilityCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  prototypeVersionId: id,
  requirementIds: idList,
  screens: z.array(z.object({
    screenIndex,
    nodes: z.array(z.object({ nodeId: id, requirementIds: z.array(id).max(100) }).strict()).min(1).max(100),
  }).strict()).min(1).max(25),
  criteria: z.array(z.object({
    criterionId: id,
    requirementId: id,
    screenIndex,
    nodeIds: idList,
  }).strict()).min(1).max(100),
  draftSlices: z.array(draft).min(1).max(100),
}).strict();

export const DesignTraceabilityCandidateOutput = z.object({
  mode: z.literal("synthetic-draft-traceability"),
  prototypeVersionId: id,
  workItemDrafts: z.array(draft.extend({
    requirementIds: idList,
    screenIndexes: z.array(screenIndex).min(1).max(25),
    nodeIds: idList,
  })).min(1).max(100),
  uncoveredRequirements: z.array(id).max(100),
  untracedElements: z.array(z.object({ screenIndex, nodeId: id }).strict()).max(2500),
  gapsAcceptedBy: z.null(),
}).strict();
