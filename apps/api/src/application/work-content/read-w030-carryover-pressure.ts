import { createHash } from "node:crypto";
import { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import type { ObjectStore } from "../artifact/ports";
import type { AgentRunStore } from "../agent-run/ports";
import type { SkillTrialRunStore } from "../skill/trial-run-async-ports";
import { prepareBoundS070CarryoverTrial } from "../skill/prepare-s070-carryover-trial";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "../skill/synthetic-trial-project";
import type { CurrentProjectSourceBytes } from "./project-source-reader";

const id = z.string().min(1).max(160);
const receipt = z.object({
  trialRunId: id, versionId: id, expectedSha256: z.string().regex(/^[0-9a-f]{64}$/u),
}).strict();
const report = z.object({
  capacity: z.object({ committedLoadLimit: z.number().finite().nonnegative() }),
  carryover: z.object({
    status: z.enum(["carryover-alone-exceeds-limit", "within-carryover-only-limit"]),
    remainingLoad: z.number().finite().nonnegative(),
    deprioritized: z.array(id),
    chronicCarryover: z.array(z.object({ candidateId: id })),
  }),
});
type Deps = {
  readonly policy?: SyntheticTrialProject;
  readonly trials: Pick<SkillTrialRunStore, "findForActor">;
  readonly runs: Pick<AgentRunStore, "readPinnedSkills">;
  readonly objects: Pick<ObjectStore, "get">;
  readonly sources: CurrentProjectSourceBytes;
};

/** Reopens an existing S070 trial for an already authenticated controlled Sprint context.
 * Its result is restricted to synthetic carryover pressure and supplies no approved team estimates.
 */
export async function readW030CarryoverPressure(
  deps: Deps,
  actor: { orgId: OrgId; userId: string; projectId: string },
  rawReceipt: unknown,
) {
  const parsed = receipt.safeParse(rawReceipt);
  if (!parsed.success) return null;
  const ref = parsed.data;
  try {
    const context = await resolveSyntheticTrialActor(deps.policy, actor);
    if (!context || context.projectId !== actor.projectId) return null;
    const row = await deps.trials.findForActor({ orgId: actor.orgId, actorId: actor.userId, id: ref.trialRunId });
    if (row?.status !== "succeeded" || row.id !== ref.trialRunId || row.actorId !== actor.userId ||
        row.versionId !== ref.versionId || row.artifacts.length !== 1) return null;
    const [skill, ...extra] = await deps.runs.readPinnedSkills(actor.orgId, [ref.versionId]);
    if (!skill || extra.length || skill.versionId !== ref.versionId) return null;

    const prepared = await prepareBoundS070CarryoverTrial({ resolveProject: async () => context.projectId },
      deps.sources, context, skill, row.sampleInput);
    const artifact = row.artifacts[0]!;
    if (!prepared || artifact.name !== prepared.outputName ||
        artifact.objectKey !== `skill-trial-runs/${row.id}/${prepared.outputName}` ||
        artifact.sizeBytes < 1 || artifact.sizeBytes > 256 * 1024) return null;

    const bytes = await deps.objects.get(artifact.objectKey);
    if (!bytes || bytes.byteLength !== artifact.sizeBytes || createHash("sha256").update(bytes).digest("hex") !== ref.expectedSha256 ||
        !prepared.matchesOutput([{ name: artifact.name, contentBase64: Buffer.from(bytes).toString("base64") }])) return null;

    const draft = report.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    return {
      basis: "SYNTHETIC_CARRYOVER_ONLY" as const,
      receipt: { trialRunId: row.id, versionId: row.versionId, sha256: ref.expectedSha256 },
      source: prepared.origin,
      status: draft.carryover.status,
      remainingPersonDays: draft.carryover.remainingLoad,
      committedLoadLimitPersonDays: draft.capacity.committedLoadLimit,
      deprioritizedIds: draft.carryover.deprioritized,
      chronicCarryoverIds: draft.carryover.chronicCarryover.map(item => item.candidateId),
    };
  } catch {
    return null;
  }
}
