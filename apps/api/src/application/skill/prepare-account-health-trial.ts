import { AccountHealthCandidateInput } from "@repo/contracts/account-health-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const candidateDigest = "07c902f5d9e77da0ac82abd608160c567adf7e98b51c94ddc25c253e66c1d19e";
const { syntheticOnly, accountId, engagement, milestones, support } = AccountHealthCandidateInput.shape;
const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/);
const anchor = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,18}$/);
const request = z.object({
  syntheticOnly, compatibility: z.literal("S035-project-account-health-v1"), projectId: id, accountId,
  artifactId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
const snapshot = z.object({
  syntheticOnly, kind: z.literal("account-health-aggregate-snapshot"), projectId: id, accountId,
  engagement: engagement.unwrap().omit({ accountId: true, sourceRef: true }).extend({ anchor }).nullable(),
  milestones: milestones.unwrap().omit({ accountId: true, sourceRef: true }).extend({ anchor }).nullable(),
  support: support.unwrap().omit({ accountId: true, sourceRef: true }).extend({ anchor }).nullable(),
}).strict();

export function isExactAccountHealthCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "customer-health" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

export async function prepareAccountHealthTrial(
  policy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  const trusted = await resolveSyntheticTrialActor(policy, actor);
  if (!trusted) return null;
  try {
    const ref = request.parse(JSON.parse(sampleInput));
    if (ref.projectId !== trusted.projectId) return null;
    const { bytes, metadata } = await sources.readCurrentBytes(trusted.orgId, trusted.userId, trusted.projectId, {
      versionId: ref.versionId, expectedSha256: ref.sha256,
    });
    if (metadata.artifactId !== ref.artifactId || metadata.versionId !== ref.versionId || metadata.contentHash !== ref.sha256 ||
        metadata.sizeBytes !== bytes.byteLength || versionContentHash([computeContentHash(bytes)]) !== ref.sha256) return null;

    const source = snapshot.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    if (source.projectId !== trusted.projectId || source.accountId !== ref.accountId ||
        (source.milestones && source.milestones.overdue > source.milestones.assessed)) return null;

    const bind = <T extends { readonly anchor: string }>(item: T | null) => {
      if (item === null) return null;
      const { anchor, ...fields } = item;
      return { ...fields, accountId: source.accountId, sourceRef: `${ref.versionId}#${anchor}` };
    };
    return AccountHealthCandidateInput.parse({
      syntheticOnly: true, accountId: source.accountId,
      engagement: bind(source.engagement), milestones: bind(source.milestones), support: bind(source.support),
    });
  } catch {
    return null;
  }
}
