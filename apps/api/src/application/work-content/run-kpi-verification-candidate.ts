import { z } from "zod";
import { KpiDesignCandidateInput, KpiDesignCandidateOutput } from "@repo/contracts/kpi-design-candidate";
import { DataValidationRecomputeOutput } from "@repo/contracts/data-validation-recompute";
import { planKpiVerification } from "./plan-kpi-verification";
import { KpiAttachmentLocator, prepareKpiRecompute, type KpiRecomputePreparationDeps } from "./prepare-kpi-recompute";

const id = z.string().min(1).max(160);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const sources = {
  definition: KpiAttachmentLocator,
  observations: KpiAttachmentLocator,
  claimedValue: z.number().int().safe(),
};
const request = z.discriminatedUnion("intent", [
  z.object({ intent: z.literal("design-and-verify"), designInput: KpiDesignCandidateInput, ...sources }).strict(),
  z.object({ intent: z.literal("verify-existing"), designRunId: id, designSha256: digest, checkId: id, designAttachment: KpiAttachmentLocator, ...sources }).strict(),
]);
const receipt = z.object({ runId: id, versionId: id, sha256: digest });

type Actor = Parameters<typeof prepareKpiRecompute>[1];
type TrialExecutor = (
  actor: Actor,
  invocation: { readonly versionId: string; readonly input: unknown },
) => Promise<{ readonly runId: string; readonly versionId: string; readonly sha256: string; readonly output: unknown }>;

interface CandidateDeps extends KpiRecomputePreparationDeps {
  readonly recomputeVersionId: string;
  readonly executeTrial: TrialExecutor;
}

/** Internal candidate composition. Its caller supplies the already-authorized version set and normal trial executor.
 * This function cannot grant a pin, start an agent run, or enable a model tool.
 */
export async function runKpiVerificationCandidate(
  deps: CandidateDeps,
  actor: Actor,
  authorizedVersionIds: readonly string[],
  raw: unknown,
) {
  const input = request.parse(raw);
  const plan = planKpiVerification({
    authorizedVersionIds, designVersionId: deps.designVersionId, recomputeVersionId: deps.recomputeVersionId,
  }, input.intent);

  let designRunId: string;
  let designSha256: string;
  let checkId: string;
  if (input.intent === "design-and-verify") {
    const completed = await deps.executeTrial(actor, { versionId: deps.designVersionId, input: input.designInput });
    const design = receipt.parse(completed);
    if (design.versionId !== deps.designVersionId) throw new Error("KPI_PLAN_UNAVAILABLE");
    const { decompositionChecks } = KpiDesignCandidateOutput.parse(completed.output);
    if (decompositionChecks.length !== 1) throw new Error("KPI_PLAN_UNAVAILABLE");
    designRunId = design.runId;
    designSha256 = design.sha256;
    checkId = decompositionChecks[0]!.checkId;
  } else {
    ({ designRunId, designSha256, checkId } = input);
  }
  const prepared = await prepareKpiRecompute(deps, actor, {
    designRunId, designSha256,
    checkId, definition: input.definition, observations: input.observations, claimedValue: input.claimedValue,
    ...(input.intent === "verify-existing" ? { designAttachment: input.designAttachment } : {}),
  });
  const recompute = await deps.executeTrial(actor, { versionId: deps.recomputeVersionId, input: prepared.input });
  const execution = receipt.parse(recompute);
  if (execution.versionId !== deps.recomputeVersionId) throw new Error("KPI_PLAN_UNAVAILABLE");
  return { plan, checkId: prepared.checkId, sources: prepared.sources, execution, output: DataValidationRecomputeOutput.parse(recompute.output) };
}
