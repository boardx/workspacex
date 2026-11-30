import { createHash } from "node:crypto";
import { DecisionScreenDraftReadInput } from "@repo/contracts/decision-screen-candidate";
import { W009RiskPreparationOutput, W009RiskPreparationRequest } from "@repo/contracts/w009-risk-preparation";
import type { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import { isExactW009RiskPreparation, prepareW009RiskTrial } from "./prepare-w009-risk-trial";

const draftFile = "risk-evidence-preparation.json";

export async function readCurrentW009RiskPreparation(
  deps: Parameters<typeof prepareW009RiskTrial>[0],
  actor: { orgId: OrgId; userId: string; projectId: string },
  raw: z.infer<typeof DecisionScreenDraftReadInput>,
) {
  const locator = DecisionScreenDraftReadInput.safeParse(raw);
  if (!locator.success) return null;
  const { trialRunId, versionId, expectedSha256 } = locator.data;

  try {
    const row = await deps.store.findForActor({ orgId: actor.orgId, actorId: actor.userId, id: trialRunId });
    if (row?.id !== trialRunId || row.actorId !== actor.userId || row.status !== "succeeded" ||
        row.versionId !== versionId || row.artifacts.length !== 1) return null;
    const [skill, ...extra] = await deps.runs.readPinnedSkills(actor.orgId, [versionId]);
    if (!skill || extra.length || skill.versionId !== versionId || !isExactW009RiskPreparation(skill)) return null;

    const request = W009RiskPreparationRequest.safeParse(JSON.parse(row.sampleInput));
    if (!request.success || request.data.projectId !== actor.projectId) return null;
    // Reuse the existing live budget and risk-source access checks. A receipt only
    // locates the result; it cannot provide permission or substitute source facts.
    const prepared = await prepareW009RiskTrial(deps, actor, row.sampleInput);
    if (!prepared) return null;

    const artifact = row.artifacts[0]!;
    if (artifact.name !== draftFile || artifact.objectKey !== `skill-trial-runs/${trialRunId}/${draftFile}` ||
        artifact.sizeBytes < 1 || artifact.sizeBytes > 262_144) return null;
    const bytes = await deps.objects.get(artifact.objectKey);
    if (!bytes || bytes.byteLength !== artifact.sizeBytes ||
        createHash("sha256").update(bytes).digest("hex") !== expectedSha256) return null;

    const draft = W009RiskPreparationOutput.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    const { riskSource, budgetSource, budgetReceipt, projectId, optionIds, observations } = prepared;
    const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
    if (draft.projectId !== projectId || !same(draft.riskSource, riskSource) || !same(draft.budgetSource, budgetSource) ||
        !same(draft.budgetReceipt, budgetReceipt) || draft.options.length !== optionIds.length ||
        !draft.options.every((option, index) => {
          const assigned = observations.filter(observation => observation.optionId === optionIds[index]);
          return option.optionId === optionIds[index] && option.evidenceStatus === (assigned.length ? "unreviewed" : "missing") &&
            same(option.observations, assigned);
        })) return null;

    return { status: "read" as const, receipt: { trialRunId, versionId, sha256: expectedSha256 }, draft };
  } catch {
    return null;
  }
}
