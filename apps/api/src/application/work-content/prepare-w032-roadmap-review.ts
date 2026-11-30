import { readW032RoadmapDependenciesDraft } from "./read-w032-roadmap-dependencies-draft";

/** Mechanical pre-review of authorized S069 evidence. W032 stage 8 still needs
 * an approved base plan, ranking changes, and linked outcome evidence to reaffirm a plan.
 */
export async function prepareW032RoadmapReview(
  deps: Parameters<typeof readW032RoadmapDependenciesDraft>[0],
  actor: Parameters<typeof readW032RoadmapDependenciesDraft>[1],
  receipt: unknown,
) {
  const current = await readW032RoadmapDependenciesDraft(deps, actor, receipt);
  return current ? projectRoadmapDependencyReview(current) : null;
}

export function projectRoadmapDependencyReview(current: NonNullable<Awaited<ReturnType<typeof readW032RoadmapDependenciesDraft>>>) {
  const moves = current.draft.adjustments.filter(adjustment => adjustment.reason === "dependency-later");
  const unanchoredItemIds = current.draft.placements.filter(item => item.outcomeId === null).map(item => item.itemId);
  const unresolvedPrerequisites = current.draft.placements.flatMap(item =>
    item.waitingForAcknowledgement.map(prerequisiteId => ({ itemId: item.itemId, prerequisiteId })),
  );
  const status = unresolvedPrerequisites.length > 0 ? "awaiting-dependency-acknowledgement"
    : moves.length > 0 || unanchoredItemIds.length > 0 ? "dependency-changes-to-review"
      : "no-dependency-changes-detected";

  return {
    basis: "W032_SYNTHETIC_DEPENDENCY_REVIEW_ONLY" as const,
    receipt: current.receipt,
    source: current.source,
    status,
    dependencyMoves: moves,
    unanchoredItemIds,
    unresolvedPrerequisites,
    reaffirmation: "NOT_EVALUATED_WITHOUT_APPROVED_BASE_AND_RANKING" as const,
    planStatus: current.draft.planStatus,
  };
}
