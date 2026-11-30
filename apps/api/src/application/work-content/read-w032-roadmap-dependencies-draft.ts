import { createHash } from "node:crypto";
import { z } from "zod";
import { RoadmapDependenciesCandidateOutput } from "@repo/contracts/roadmap-dependencies-candidate";
import type { OrgId } from "../../domain/org-id";
import type { ObjectStore } from "../artifact/ports";
import type { AgentRunStore } from "../agent-run/ports";
import type { SkillTrialRunStore } from "../skill/trial-run-async-ports";
import { isS069TrialDraft, prepareBoundS069Trial } from "../skill/prepare-s069-roadmap-dependencies-trial";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "../skill/synthetic-trial-project";
import type { CurrentProjectSourceBytes } from "./project-source-reader";

const id = z.string().min(1).max(160);
const receipt = z.object({
  trialRunId: id, versionId: id, expectedSha256: z.string().regex(/^[a-f0-9]{64}$/u),
}).strict();
type Deps = {
  readonly policy?: SyntheticTrialProject;
  readonly trials: Pick<SkillTrialRunStore, "findForActor">;
  readonly runs: Pick<AgentRunStore, "readPinnedSkills">;
  readonly objects: Pick<ObjectStore, "get">;
  readonly sources: CurrentProjectSourceBytes;
};

/** Reopens an existing S069 trial for an authenticated roadmap-preparation context.
 * The result is a synthetic dependency draft and grants no roadmap approval or publication authority.
 */
export async function readW032RoadmapDependenciesDraft(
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

    const prepared = await prepareBoundS069Trial({ resolveProject: async () => context.projectId },
      deps.sources, context, skill, row.sampleInput);
    const artifact = row.artifacts[0]!;
    if (!prepared || artifact.name !== prepared.outputName ||
        artifact.objectKey !== `skill-trial-runs/${row.id}/${prepared.outputName}` ||
        artifact.sizeBytes < 1 || artifact.sizeBytes > 256 * 1024) return null;

    const bytes = await deps.objects.get(artifact.objectKey);
    if (!bytes || bytes.byteLength !== artifact.sizeBytes || createHash("sha256").update(bytes).digest("hex") !== ref.expectedSha256 ||
        !isS069TrialDraft([{ name: artifact.name, contentBase64: Buffer.from(bytes).toString("base64") }], prepared.input)) return null;

    const draft = RoadmapDependenciesCandidateOutput.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    return {
      basis: "SYNTHETIC_ROADMAP_PREFLIGHT_ONLY" as const,
      receipt: { trialRunId: row.id, versionId: row.versionId, sha256: ref.expectedSha256 },
      source: prepared.origin,
      draft,
    };
  } catch {
    return null;
  }
}
