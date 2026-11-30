import { BoundSystemDesignInput, SystemDesignInput, SystemDesignSourceRequest } from "@repo/contracts/system-design-candidate";
import type { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

const candidateDigest = "b946bcb442688e91909e0397617bbbedd90782410f43e87ed66d627f94c97865";

export function isExactSystemDesignSourceCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "system-design" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

export async function prepareSystemDesignTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
): Promise<z.infer<typeof BoundSystemDesignInput> | null> {
  try {
    const { projectId, source } = SystemDesignSourceRequest.parse(JSON.parse(sampleInput));
    const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, projectId, {
      versionId: source.versionId, expectedSha256: source.sha256,
    });
    if (bytes.length > 262144 || bytes.length !== metadata.sizeBytes ||
        metadata.versionId !== source.versionId || metadata.contentHash !== source.sha256 ||
        versionContentHash([computeContentHash(bytes)]) !== source.sha256) return null;
    const input = SystemDesignInput.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    return BoundSystemDesignInput.parse({ ...input, source: { ...source, projectId, artifactId: metadata.artifactId } });
  } catch {
    return null;
  }
}

export function systemDesignTrialScript(input: z.infer<typeof BoundSystemDesignInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { document } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/document.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'system-design-draft.json'), JSON.stringify(document(input)));",
    "console.log('System design draft prepared for human review.');",
    "```",
  ].join("\n");
}
