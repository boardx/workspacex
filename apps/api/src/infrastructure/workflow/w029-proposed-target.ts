import { z } from "zod";

const id = z.string().min(1).max(160);
const target = z.object({
  oppId: id,
  statement: z.string().trim().min(1).max(120),
  grounding: z.unknown().optional(),
  retired: z.unknown().optional(),
});
const grounded = z.object({ kind: z.literal("evidence"), findingIds: z.array(id).min(1) });
const proposedMap = z.object({
  mapId: id,
  version: z.number().int().positive(),
  root: z.object({ status: z.literal("anchored") }),
  decision: z.object({ status: z.literal("proposed"), proposedTarget: id }),
  opportunities: z.array(target).min(1).max(150),
});

export const W029ProposedTarget = z.object({
  mapId: id,
  mapVersion: z.number().int().positive(),
  opportunityId: id,
  statement: z.string().trim().min(1).max(120),
}).strict();

/** A binary G2 approval can accept the explicit proposed target displayed
 * by the gate. It cannot choose among alternatives or revive a retired target.
 */
export function w029ProposedTarget(raw: unknown): z.infer<typeof W029ProposedTarget> | undefined {
  const parsed = proposedMap.safeParse(raw);
  if (!parsed.success) return undefined;
  const { mapId, version, opportunities, decision } = parsed.data;
  if (new Set(opportunities.map(item => item.oppId)).size !== opportunities.length) return undefined;
  const opportunity = opportunities.find(item => item.oppId === decision.proposedTarget);
  if (!opportunity || opportunity.retired !== undefined || !grounded.safeParse(opportunity.grounding).success) return undefined;
  return { mapId, mapVersion: version, opportunityId: opportunity.oppId, statement: opportunity.statement };
}

const frontierMap = proposedMap.omit({ decision: true, root: true }).extend({
  decision: z.object({ status: z.enum(["needs-choice", "insufficient-evidence"]), proposedTarget: z.null() }),
  comparisons: z.array(z.object({ frontier: z.array(id).max(150) })).max(150),
});

export function w029FrontierTargets(raw: unknown): z.infer<typeof W029ProposedTarget>[] {
  const parsed = frontierMap.safeParse(raw);
  if (!parsed.success) return [];
  const { mapId, version, opportunities, comparisons } = parsed.data;
  if (new Set(opportunities.map(item => item.oppId)).size !== opportunities.length) return [];
  const frontier = new Set(comparisons.flatMap(item => item.frontier));
  return opportunities
    .filter(item => frontier.has(item.oppId) && item.retired === undefined)
    .map(item => ({ mapId, mapVersion: version, opportunityId: item.oppId, statement: item.statement }));
}
