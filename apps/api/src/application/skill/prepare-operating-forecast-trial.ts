import { BoundOperatingForecastInput, OperatingForecastInput, OperatingForecastSourceRequest } from "@repo/contracts/operating-forecast-candidate";
import type { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

const candidateDigest = "093ced806f2165e5366328b028068f7a3cb525a2e827e7bfb112b71ba4028c89";

export function isExactOperatingForecastSourceCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "fp-and-a-forecast" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

export async function prepareOperatingForecastTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
): Promise<z.infer<typeof BoundOperatingForecastInput> | null> {
  try {
    const { projectId, source } = OperatingForecastSourceRequest.parse(JSON.parse(sampleInput));
    const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, projectId, {
      versionId: source.versionId, expectedSha256: source.sha256,
    });
    if (bytes.length > 262144 || bytes.length !== metadata.sizeBytes ||
        metadata.versionId !== source.versionId || metadata.contentHash !== source.sha256 ||
        versionContentHash([computeContentHash(bytes)]) !== source.sha256) return null;
    const input = OperatingForecastInput.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    return BoundOperatingForecastInput.parse({ ...input, source: { ...source, projectId, artifactId: metadata.artifactId } });
  } catch {
    return null;
  }
}

export function operatingForecastTrialScript(input: z.infer<typeof BoundOperatingForecastInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { forecast } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/forecast.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'operating-forecast-draft.json'), JSON.stringify(forecast(input)));",
    "console.log('Operating forecast draft prepared for human review.');",
    "```",
  ].join("\n");
}
