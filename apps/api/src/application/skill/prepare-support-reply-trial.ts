import { createHash } from "node:crypto";
import { SupportDraftReadInput, SupportReplyCandidateInput, SupportReplyCandidateOutput, SupportReplyTrialRequest } from "@repo/contracts/support-reply-candidate";
import type { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { ObjectStore } from "../artifact/ports";
import type { SkillTrialRunStore } from "./trial-run-async-ports";
import type { AgentRunStore, PinnedSkillContent } from "../agent-run/ports";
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
  expectedProjectId?: string,
): Promise<z.infer<typeof SupportReplyCandidateInput> | null> {
  let raw: unknown;
  try { raw = JSON.parse(sampleInput); } catch { return null; }
  const request = SupportReplyTrialRequest.safeParse(raw);
  if (!request.success || (expectedProjectId !== undefined && request.data.projectId !== expectedProjectId)) return null;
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

export async function readCurrentSupportDraft(deps: {
  sources: CurrentProjectSourceBytes;
  store: Pick<SkillTrialRunStore, "findForActor">;
  runs: Pick<AgentRunStore, "readPinnedSkills">;
  objects: Pick<ObjectStore, "get">;
}, actor: { orgId: OrgId; userId: string; projectId: string }, input: z.infer<typeof SupportDraftReadInput>) {
  const row = await deps.store.findForActor({ orgId: actor.orgId, actorId: actor.userId, id: input.trialRunId });
  if (row?.status !== "succeeded" || row.versionId !== input.versionId || row.artifacts.length !== 1) return null;
  const [skill] = await deps.runs.readPinnedSkills(actor.orgId, [row.versionId]);
  if (!skill || !isExactSupportReplyCandidate(skill)) return null;
  const prepared = await prepareSupportReplyTrial(deps.sources, actor, row.sampleInput, actor.projectId);
  if (!prepared) return null;
  const artifact = row.artifacts[0]!;
  if (artifact.name !== "support-draft.json" || artifact.objectKey !== `skill-trial-runs/${row.id}/support-draft.json`) return null;
  const bytes = await deps.objects.get(artifact.objectKey);
  if (!bytes || bytes.length !== artifact.sizeBytes || bytes.length > 262144 ||
      createHash("sha256").update(bytes).digest("hex") !== input.expectedSha256) return null;
  let raw: unknown;
  try { raw = JSON.parse(Buffer.from(bytes).toString("utf8")); } catch { return null; }
  const draft = SupportReplyCandidateOutput.safeParse(raw);
  if (!draft.success || draft.data.source.versionId !== prepared.source.versionId ||
      draft.data.source.sha256 !== prepared.source.sha256) return null;
  const askIds = prepared.asks.map(ask => ask.askId);
  if (JSON.stringify(draft.data.asks.map(ask => ask.askId)) !== JSON.stringify(askIds) ||
      JSON.stringify(draft.data.factSlots.map(slot => slot.slotId)) !== JSON.stringify(askIds)) return null;
  return { status: "read" as const, receipt: { trialRunId: row.id, versionId: row.versionId, sha256: input.expectedSha256 }, draft: draft.data };
}
