import { DataPackBuilderInput } from "@repo/contracts/data-pack-builder-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

const candidateDigest = "16a59741176be02d0eb8e4b8536a54f20a2baa34f0f641edc812d08e0c3c90be";
const ref = DataPackBuilderInput.shape.requested.element.extend({
  versionSha256: z.string().regex(/^[a-f0-9]{64}$/),
});
const request = DataPackBuilderInput.omit({ supplied: true }).extend({
  compatibility: z.literal("S102-project-data-pack-v1"),
  requested: z.array(ref).min(1).max(20),
});

export function isExactDataPackBuilderCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "data-pack-builder" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

/** For an isolated candidate caller whose project context is already known to be synthetic. */
export async function prepareSyntheticDataPackBuilderTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string; projectId: string },
  sampleInput: string,
): Promise<z.infer<typeof DataPackBuilderInput> | null> {
  try {
    const parsed = request.parse(JSON.parse(sampleInput));
    if (parsed.scope.projectId !== actor.projectId) return null;
    const keys = parsed.requested.map(({ artifactId, versionId }) => JSON.stringify([artifactId, versionId]));
    if (new Set(keys).size !== keys.length) return null;

    const verified = await Promise.all(parsed.requested.map(async ({ versionId, versionSha256, artifactId, sha256, sizeBytes }) => {
      try {
        const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, actor.projectId, {
          versionId,
          expectedSha256: versionSha256,
        });
        if (metadata.versionId !== versionId || metadata.artifactId !== artifactId || metadata.contentHash !== versionSha256 ||
            metadata.sizeBytes !== sizeBytes || bytes.byteLength !== sizeBytes) return null;
        const rawDigest = computeContentHash(bytes);
        if (rawDigest !== sha256 || versionContentHash([rawDigest]) !== versionSha256) return null;
        return { artifactId, versionId, contentBase64: Buffer.from(bytes).toString("base64") };
      } catch {
        return null;
      }
    }));
    if (parsed.requested.some((item, index) => item.required && !verified[index])) return null;
    return DataPackBuilderInput.parse({
      syntheticOnly: parsed.syntheticOnly,
      scope: parsed.scope,
      intent: parsed.intent,
      requested: parsed.requested.map(({ versionSha256, ...coordinate }) => coordinate),
      supplied: verified.filter(item => item !== null),
      budgetBytes: parsed.budgetBytes,
    });
  } catch {
    return null;
  }
}

export const SYNTHETIC_DATA_PACK_PROJECT = Symbol("SyntheticDataPackProject");

export interface SyntheticDataPackProject {
  resolveProject(actor: { orgId: OrgId; userId: string }): Promise<string | null>;
}

export async function prepareDataPackBuilderTrial(
  projectPolicy: SyntheticDataPackProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  try {
    const projectId = await projectPolicy?.resolveProject(actor);
    return projectId ? await prepareSyntheticDataPackBuilderTrial(sources, { ...actor, projectId }, sampleInput) : null;
  } catch {
    return null;
  }
}

export function dataPackBuilderTrialScript(input: z.infer<typeof DataPackBuilderInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { buildManifest } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/manifest.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'data-pack-manifest.json'), JSON.stringify(buildManifest(input)));",
    "console.log('Data pack manifest saved for review.');",
    "```",
  ].join("\n");
}
