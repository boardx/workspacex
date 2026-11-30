import { BoundJournalEntryInput, JournalEntryInput, JournalEntrySourceRequest } from "@repo/contracts/journal-entry-candidate";
import type { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

const candidateDigest = "46f0ad5df6516836797801c67b42022eac4d9cd6ac191a67e4ae6fd43efef982";

export function isExactJournalEntrySourceCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "journal-entry" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

export async function prepareJournalEntryTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
): Promise<z.infer<typeof BoundJournalEntryInput> | null> {
  try {
    const { projectId, source } = JournalEntrySourceRequest.parse(JSON.parse(sampleInput));
    const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, projectId, {
      versionId: source.versionId, expectedSha256: source.sha256,
    });
    if (bytes.length > 262144 || bytes.length !== metadata.sizeBytes ||
        metadata.versionId !== source.versionId || metadata.contentHash !== source.sha256 ||
        versionContentHash([computeContentHash(bytes)]) !== source.sha256) return null;
    const input = JournalEntryInput.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    return BoundJournalEntryInput.parse({ ...input, source: { ...source, projectId, artifactId: metadata.artifactId } });
  } catch {
    return null;
  }
}

export function journalEntryTrialScript(input: z.infer<typeof BoundJournalEntryInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { draft } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/draft.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'journal-entry-draft.json'), JSON.stringify(draft(input)));",
    "console.log('Journal draft prepared for human review.');",
    "```",
  ].join("\n");
}
