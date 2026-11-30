import { DecisionFramingDraft, DecisionFramingInput, type DecisionFramingOutput } from "@repo/contracts/decision-framing-preview";
import type { z } from "zod";
import { prepareSynthesisGapTrial } from "../skill/prepare-synthesis-gap-trial";

export function frameDecision(input: z.infer<typeof DecisionFramingInput>, evidence?: z.infer<typeof DecisionFramingDraft>["evidence"]): z.infer<typeof DecisionFramingOutput> {
  const { request, options, criteria } = input;
  const baselines = options.filter(option => option.isBaseline);
  if (baselines.length > 1 ||
      new Set(options.map(option => option.optionId)).size !== options.length ||
      new Set(criteria.map(criterion => criterion.criterionId)).size !== criteria.length) {
    return { status: "unavailable" };
  }

  const framingGaps: z.infer<typeof DecisionFramingDraft>["framingGaps"] = [];
  if (options.length < 2) framingGaps.push("options");
  if (baselines.length === 0) framingGaps.push("baseline");
  if (!criteria.length) framingGaps.push("criteria");

  return {
    status: "draft",
    draft: DecisionFramingDraft.parse({
      status: framingGaps.length ? "needs-framing" : "framed-for-review",
      mode: "framing-first",
      draft: true,
      request,
      options,
      criteria,
      framingGaps,
      ratings: options.flatMap(option => criteria.map(criterion => ({
        optionId: option.optionId, criterionId: criterion.criterionId, status: "unknown",
      }))),
      evidenceReviewed: false,
      ...(evidence ? { evidence } : {}),
      recommendation: "no-recommendation",
      distributionAllowed: false,
    }),
  };
}

export async function assessDecisionComparisonEvidence(
  deps: Parameters<typeof prepareSynthesisGapTrial>[0],
  actor: Parameters<typeof prepareSynthesisGapTrial>[1] & { projectId: string },
  framing: Pick<z.infer<typeof DecisionFramingInput>, "options" | "criteria">,
  request: NonNullable<z.infer<typeof DecisionFramingInput>["comparisonEvidence"]>,
): Promise<z.infer<typeof DecisionFramingDraft>["comparisonStop"]> {
  const options = new Set(framing.options.map(option => option.optionId));
  const criteria = new Set(framing.criteria.map(criterion => criterion.criterionId));
  const uniqueCells = new Set(request.cells.map(cell => JSON.stringify([cell.optionId, cell.criterionId])));
  if (uniqueCells.size !== request.cells.length ||
      request.cells.some(cell => !options.has(cell.optionId) || !criteria.has(cell.criterionId))) return undefined;

  // Only read and verify the provisional S171 receipt; no S063/S012/S010 stage is executed.
  const reviewed = await prepareSynthesisGapTrial(deps, actor, JSON.stringify({
    compatibility: "S063-saved-evidence-gap-v1", projectId: actor.projectId,
    reviewTrialRunId: request.trialRunId, reviewVersionId: request.versionId, expectedSha256: request.expectedSha256,
  }));
  if (!reviewed) return undefined;
  const claimIds = new Set(reviewed.claimIds);
  if (request.cells.some(cell => !claimIds.has(cell.claimId))) return undefined;
  return {
    scope: "selected-comparison-cells-only", status: "insufficient-evidence", reviewedEvidenceAvailable: false,
    receipt: reviewed.upstream,
    cells: request.cells.map(cell => ({ ...cell, evidenceNeededToUpgrade: "independent-claim-review" })),
  };
}
