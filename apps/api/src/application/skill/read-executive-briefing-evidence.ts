import { prepareSynthesisGapTrial } from "./prepare-synthesis-gap-trial";

/**
 * Read the current, owner-scoped S171 1.0.1 candidate through the established
 * saved-evidence checks. The candidate only emits insufficient/omit claims.
 */
export async function readExecutiveBriefingEvidence(
  deps: Parameters<typeof prepareSynthesisGapTrial>[0],
  context: Parameters<typeof prepareSynthesisGapTrial>[1] & { readonly projectId: string },
  locator: { readonly trialRunId: string; readonly versionId: string; readonly sha256: string },
) {
  const evidence = await prepareSynthesisGapTrial(deps, context, JSON.stringify({
    compatibility: "S063-saved-evidence-gap-v1",
    projectId: context.projectId,
    reviewTrialRunId: locator.trialRunId,
    reviewVersionId: locator.versionId,
    expectedSha256: locator.sha256,
  }));
  if (!evidence) {
    return { status: "unavailable", errorCode: "S020_SOURCE_REPORT_FORBIDDEN" } as const;
  }

  return {
    status: "current-insufficient",
    upstream: evidence.upstream,
    claims: evidence.claimIds.map(claimId => ({
      claimId, certainty: "insufficient" as const, allowedAssertion: "omit" as const,
    })),
    errorCode: "S020_BLUF_UNSUPPORTED",
  } as const;
}
