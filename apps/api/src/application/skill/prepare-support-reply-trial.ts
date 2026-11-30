import { SupportReplyCandidateInput, SupportReplyTrialRequest } from "@repo/contracts/support-reply-candidate";
import type { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import { verifyProjectQuote } from "../work-content/verify-project-quote";

const candidateDigest = "c87f6b41675f53cccb91aad98ec6734f960f9c0b18b94039145770e2c4ff123b";

export function isExactSupportReplyCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "draft-support-response" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

export async function prepareSupportReplyTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
): Promise<z.infer<typeof SupportReplyCandidateInput> | null> {
  let raw: unknown;
  try { raw = JSON.parse(sampleInput); } catch { return null; }
  const request = SupportReplyTrialRequest.safeParse(raw);
  if (!request.success) return null;
  const { projectId, source, asks } = request.data;
  if (new Set(asks.map(ask => ask.askId)).size !== asks.length ||
      new Set(asks.map(ask => `${ask.start}:${ask.end}`)).size !== asks.length) return null;

  for (const ask of asks) {
    const receipt = await verifyProjectQuote(sources, { ...actor, projectId }, {
      claim: { claimId: ask.askId, text: ask.kind },
      evidenceId: ask.askId, quote: ask.quote, versionId: source.versionId, expectedSha256: source.sha256,
      anchor: { kind: "utf8-byte-range", start: ask.start, end: ask.end },
    });
    if (receipt.status !== "verified-verbatim") return null;
  }
  return { syntheticOnly: true, source, asks: asks.map(({ askId, kind }) => ({ askId, kind })) };
}

export function supportReplyTrialScript(input: z.infer<typeof SupportReplyCandidateInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/draft.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'support-draft.json'), JSON.stringify(method.draft(input)));",
    "```",
  ].join("\n");
}
