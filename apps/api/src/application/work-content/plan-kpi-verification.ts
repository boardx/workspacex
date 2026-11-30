import { z } from "zod";

export const KpiVerificationIntent = z.enum(["design-and-verify", "verify-existing"]);

/**
 * Internal plan for a future Chat tool. The intent selects from already authorized
 * exact versions. It conveys neither version IDs nor any additional permission.
 */
export function planKpiVerification(
  context: {
    readonly authorizedVersionIds: readonly string[];
    readonly designVersionId: string;
    readonly recomputeVersionId: string;
  },
  rawIntent: unknown,
) {
  const intent = KpiVerificationIntent.safeParse(rawIntent);
  const { authorizedVersionIds, designVersionId, recomputeVersionId } = context;
  const allowed = new Set(authorizedVersionIds);
  if (!intent.success || !designVersionId || !recomputeVersionId ||
      designVersionId === recomputeVersionId || !allowed.has(recomputeVersionId) ||
      (intent.data === "design-and-verify" && !allowed.has(designVersionId))) {
    throw new Error("KPI_PLAN_UNAVAILABLE");
  }

  const recompute = { skill: "S158", versionId: recomputeVersionId } as const;
  return {
    steps: intent.data === "design-and-verify"
      ? [{ skill: "S162", versionId: designVersionId } as const, recompute]
      : [recompute],
    designSource: intent.data === "design-and-verify" ? "new-run" as const : "saved-run" as const,
    expectedDesignVersionId: designVersionId,
  };
}
