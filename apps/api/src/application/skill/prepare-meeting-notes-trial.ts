import { MeetingNotesInput, MeetingNotesTrialRequest } from "@repo/contracts/meeting-notes-candidate";
import type { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

const candidateDigests = new Set([
  "82beac10d1b6a0f4b0825c3cd218543efcbcf023137d027c7a1d2dc18bad88ee",
  "bff48c0accaac74ce4f214df5b0fa51caa243d07170aaa8779aae6ccf29d74bf",
]);

export function isExactMeetingNotesCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "meeting-summary" && pkg?.versionId === skill.versionId &&
    candidateDigests.has(workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) ?? "");
}

export async function prepareMeetingNotesTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
): Promise<z.infer<typeof MeetingNotesInput> | null> {
  try {
    const request = MeetingNotesTrialRequest.safeParse(JSON.parse(sampleInput));
    if (!request.success) return null;
    const { projectId, source } = request.data;
    const { metadata, bytes } = await sources.readCurrentBytes(actor.orgId, actor.userId, projectId, {
      versionId: source.versionId, expectedSha256: source.sha256,
    });
    if (metadata.versionId !== source.versionId || metadata.contentHash !== source.sha256) return null;

    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (!text.trim() || text.split(/\r?\n/).some(line => line.length > 500)) return null;
    const input = MeetingNotesInput.safeParse({
      materialKind: "notes", text,
      source: { projectId, artifactId: metadata.artifactId, versionId: metadata.versionId, sha256: metadata.contentHash },
    });
    return input.success ? input.data : null;
  } catch {
    return null;
  }
}

export function meetingNotesTrialScript(input: z.infer<typeof MeetingNotesInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/extract.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'meeting-notes-draft.json'), JSON.stringify(method.extract(input)));",
    "console.log('Meeting notes draft saved; commitments require confirmation.');",
    "```",
  ].join("\n");
}
