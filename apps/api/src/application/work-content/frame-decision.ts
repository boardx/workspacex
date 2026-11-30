import { DecisionFramingDraft, DecisionFramingInput, type DecisionFramingOutput } from "@repo/contracts/decision-framing-preview";
import type { z } from "zod";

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
