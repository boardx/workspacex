import {
  BoundDeployChecklistInput, DeployChecklistSourceRequest, DeployEvidenceSource, DeployReleaseSource,
} from "@repo/contracts/deploy-checklist-candidate";
import type { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

const candidateDigest = "8b4552184ba81226d95a0c5fdf1a6440ce420ce103479f501880ae3d1e4b8924";
type SourceRef = z.infer<typeof DeployChecklistSourceRequest>["release"];

export function isExactDeployChecklistSourceCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "deploy-checklist" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

export async function prepareDeployChecklistTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
): Promise<z.infer<typeof BoundDeployChecklistInput> | null> {
  try {
    const request = DeployChecklistSourceRequest.parse(JSON.parse(sampleInput));
    const { projectId } = request;
    const read = async (ref: SourceRef) => {
      const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, projectId, {
        versionId: ref.versionId, expectedSha256: ref.sha256,
      });
      if (bytes.length > 262144 || bytes.length !== metadata.sizeBytes ||
          metadata.versionId !== ref.versionId || metadata.contentHash !== ref.sha256 ||
          versionContentHash([computeContentHash(bytes)]) !== ref.sha256) throw new Error("Release evidence source mismatch");
      return {
        source: { ...ref, artifactId: metadata.artifactId },
        raw: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown,
      };
    };
    const [release, ...materials] = await Promise.all([read(request.release), ...request.materials.map(read)]);
    const sourceIds = [release.source.artifactId, ...materials.map(item => item.source.artifactId)];
    if (new Set(sourceIds).size !== sourceIds.length) return null;
    const plan = DeployReleaseSource.parse(release.raw);
    const evidence = materials.map(item => {
      const record = DeployEvidenceSource.parse(item.raw);
      if (record.releaseId !== plan.releaseId) throw Error("Evidence refers to another release");
      return { item: record.item, state: record.state, releaseSha256: record.releaseSha256, evidenceSha256: item.source.sha256 };
    });
    return BoundDeployChecklistInput.parse({
      syntheticOnly: true, releaseId: plan.releaseId, releaseSha256: plan.releaseSha256, materials: evidence,
      sources: { projectId, release: release.source, materials: materials.map(item => item.source) },
    });
  } catch {
    return null;
  }
}

export function deployChecklistTrialScript(input: z.infer<typeof BoundDeployChecklistInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { checklist } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/checklist.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'release-evidence-draft.json'), JSON.stringify(checklist(input)));",
    "console.log('Release evidence draft prepared for human review.');",
    "```",
  ].join("\n");
}
