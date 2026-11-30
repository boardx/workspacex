import { BoundTreasuryReserveInput, TreasuryReserveInput, TreasuryReserveSourceRequest } from "@repo/contracts/treasury-reserve-candidate";
import type { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

const candidateDigest = "bda6a34d44d12c42ef0c958e7173106567db5631bac46931a7650e5753007dad";

export function isExactTreasuryReserveSourceCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "treasury-planning" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

export async function prepareTreasuryReserveTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
): Promise<z.infer<typeof BoundTreasuryReserveInput> | null> {
  try {
    const { projectId, source } = TreasuryReserveSourceRequest.parse(JSON.parse(sampleInput));
    const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, projectId, {
      versionId: source.versionId, expectedSha256: source.sha256,
    });
    if (bytes.length > 262144 || bytes.length !== metadata.sizeBytes ||
        metadata.versionId !== source.versionId || metadata.contentHash !== source.sha256 ||
        versionContentHash([computeContentHash(bytes)]) !== source.sha256) return null;
    const input = TreasuryReserveInput.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    return BoundTreasuryReserveInput.parse({ ...input, source: { ...source, projectId, artifactId: metadata.artifactId } });
  } catch {
    return null;
  }
}

export function treasuryReserveTrialScript(input: z.infer<typeof BoundTreasuryReserveInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { reserve } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/reserve.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'treasury-reserve-draft.json'), JSON.stringify(reserve(input)));",
    "console.log('Treasury reserve draft prepared for human review.');",
    "```",
  ].join("\n");
}
