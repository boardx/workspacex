import { BoundArchitectureDesignInput, ArchitectureDesignInput, ArchitectureDesignSourceRequest } from "@repo/contracts/architecture-design-candidate";
import type { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

const candidateDigest = "ab236280aea1defd7d517de2b3a9e8e64a6b6bfe417dbeec30b8644875f8973f";

export function isExactArchitectureDesignSourceCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "architecture-design" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

export async function prepareArchitectureDesignTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
): Promise<z.infer<typeof BoundArchitectureDesignInput> | null> {
  try {
    const { projectId, source } = ArchitectureDesignSourceRequest.parse(JSON.parse(sampleInput));
    const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, projectId, {
      versionId: source.versionId, expectedSha256: source.sha256,
    });
    if (bytes.length > 262144 || bytes.length !== metadata.sizeBytes ||
        metadata.versionId !== source.versionId || metadata.contentHash !== source.sha256 ||
        versionContentHash([computeContentHash(bytes)]) !== source.sha256) return null;
    const input = ArchitectureDesignInput.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    return BoundArchitectureDesignInput.parse({ ...input, source: { ...source, projectId, artifactId: metadata.artifactId } });
  } catch {
    return null;
  }
}

export function architectureDesignTrialScript(input: z.infer<typeof BoundArchitectureDesignInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { design } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/design.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'architecture-design-draft.json'), JSON.stringify(design(input)));",
    "console.log('Architecture design draft prepared for human review.');",
    "```",
  ].join("\n");
}
