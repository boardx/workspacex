import { createHash } from "node:crypto";
import { KnowledgeCaptureCandidateInput, KnowledgeCaptureCandidateOutput, KnowledgeCaptureSourceRequest } from "@repo/contracts/knowledge-capture-candidate";
import type { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { ArtifactRepository } from "../artifact/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const candidateDigest = "6fa3988e0453daebed53b487bfb7d30392a277453b55c259962797eabf9e9cfd";

export function isExactKnowledgeCaptureCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "knowledge-capture" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

export async function prepareKnowledgeCaptureTrial(deps: {
  sources: CurrentProjectSourceBytes;
  artifacts: Pick<ArtifactRepository, "findVersion">;
  now: () => Date;
}, actor: { orgId: OrgId; userId: string; projectId: string }, sampleInput: string):
Promise<z.infer<typeof KnowledgeCaptureCandidateInput> | null> {
  try {
    const request = KnowledgeCaptureSourceRequest.safeParse(JSON.parse(sampleInput));
    if (!request.success) return null;
    const { locale, maxRecords, source } = request.data;
    const { metadata, bytes } = await deps.sources.readCurrentBytes(actor.orgId, actor.userId, actor.projectId, {
      versionId: source.versionId, expectedSha256: source.sha256,
    });
    if (metadata.versionId !== source.versionId || metadata.contentHash !== source.sha256 ||
        metadata.sizeBytes !== bytes.byteLength || bytes.byteLength > 48_000) return null;

    const byteDigest = computeContentHash(bytes);
    if (versionContentHash([byteDigest]) !== source.sha256) return null;
    // Fetch version metadata only after the existing project reader has authorized these exact bytes.
    const version = await deps.artifacts.findVersion(actor.orgId, metadata.versionId);
    if (!version || version.artifactId !== metadata.artifactId || version.id !== metadata.versionId ||
        version.contentHash !== metadata.contentHash || version.sizeBytes !== bytes.byteLength ||
        version.mime.split(";")[0]?.trim().toLowerCase() !== "text/plain") return null;

    const content = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(content)) return null;

    const prepared = KnowledgeCaptureCandidateInput.safeParse({
      syntheticOnly: true, captureContext: "sweep", domainProfile: "general", locale, maxRecords,
      generatedAt: deps.now().toISOString(),
      source: {
        sourceId: version.artifactId, sourceVersionId: version.id, sourceKind: "document",
        // Use the source snapshot time; the version does not assert when the documented event occurred.
        observedAt: version.pinnedAt, sourceLayer: "project", content, sha256: byteDigest,
      },
    });
    return prepared.success ? prepared.data : null;
  } catch {
    return null;
  }
}

export async function prepareSyntheticKnowledgeCaptureTrial(
  policy: SyntheticTrialProject | undefined,
  deps: Parameters<typeof prepareKnowledgeCaptureTrial>[0],
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  const scoped = await resolveSyntheticTrialActor(policy, actor);
  return scoped ? prepareKnowledgeCaptureTrial(deps, scoped, sampleInput) : null;
}

/** Safe run-state polling remains available; successful source-backed drafts
 * require their original read authorization on every response. */
export async function mayReadKnowledgeCaptureTrial(
  deps: Partial<Parameters<typeof prepareKnowledgeCaptureTrial>[0]> & {
    policy?: SyntheticTrialProject;
    readPinnedSkills: (orgId: OrgId, versionIds: string[]) => Promise<readonly PinnedSkillContent[]>;
  },
  actor: { orgId: OrgId; userId: string },
  row: { status: string; versionId: string; sampleInput: string; artifacts: readonly { name: string }[] },
): Promise<boolean> {
  if (row.status !== "succeeded") return true;
  // The compatibility marker alone is caller input. Limit the special read
  // policy to results that declare this exact source-backed output as well.
  if (!row.artifacts.some(artifact => artifact.name === draftFile)) return true;
  let request: unknown;
  try { request = JSON.parse(row.sampleInput); } catch { return true; }
  if (!KnowledgeCaptureSourceRequest.safeParse(request).success) return true;

  try {
    const [skill, ...extra] = await deps.readPinnedSkills(actor.orgId, [row.versionId]);
    if (!skill || extra.length || skill.versionId !== row.versionId || !isExactKnowledgeCaptureCandidate(skill) ||
        !deps.sources || !deps.artifacts || !deps.now) return false;
    return (await prepareSyntheticKnowledgeCaptureTrial(deps.policy,
      { sources: deps.sources, artifacts: deps.artifacts, now: deps.now }, actor, row.sampleInput)) !== null;
  } catch {
    return false;
  }
}

const draftFile = "knowledge-capture-draft.json";

export function knowledgeCaptureTrialScript(input: z.infer<typeof KnowledgeCaptureCandidateInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { capture } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/capture.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    `fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, '${draftFile}'), JSON.stringify(capture(input)));`,
    "console.log('Knowledge capture draft saved for review.');",
    "```",
  ].join("\n");
}

const captureKinds = {
  "en-US": new Map([
    ["Decision", "decision"], ["Fact", "fact"], ["Definition", "definition"], ["Procedure", "procedure"],
    ["Open question", "open-question"], ["Commitment", "commitment-pointer"], ["Opinion", "opinion"],
  ]),
  "zh-CN": new Map([
    ["决定", "decision"], ["事实", "fact"], ["定义", "definition"], ["步骤", "procedure"],
    ["待回答", "open-question"], ["承诺", "commitment-pointer"], ["意见", "opinion"],
  ]),
};

const digestCapture = (identity: readonly string[]) => createHash("sha256").update(JSON.stringify(identity)).digest("hex");

export function matchesKnowledgeCaptureDraft(
  input: z.infer<typeof KnowledgeCaptureCandidateInput>,
  files: readonly { name: string; contentBase64: string }[],
): boolean {
  if (files.length !== 1 || files[0]?.name !== draftFile) return false;
  try {
    const output = KnowledgeCaptureCandidateOutput.parse(JSON.parse(Buffer.from(files[0].contentBase64, "base64").toString("utf8")));
    if (!output.ok || output.generatedAt !== input.generatedAt || output.maxLayer !== input.source.sourceLayer ||
        output.records.length > input.maxRecords) return false;
    const { source } = input;
    if (output.proposalId !== digestCapture([source.sourceId, source.sourceVersionId, source.sha256])) return false;
    const lines = source.content.split(/\r?\n/u);
    const ids = new Set<string>();
    const usedAnchors = new Set<string>();
    const gaps = new Map<string, string>();
    const blockers = new Set<string>();
    for (const record of output.records) {
      const { anchor, quote } = record.evidence[0]!;
      const expectedQuote = lines[Number(anchor.slice(1)) - 1]?.trim();
      const match = /^([^:：]{1,20})\s*[:：]\s*(.\S|\S)(.*)$/u.exec(quote);
      if (record.sourceId !== source.sourceId || record.sourceVersionId !== source.sourceVersionId ||
          record.proposedLayer !== source.sourceLayer || record.observedAt !== source.observedAt ||
          record.validFrom !== source.observedAt || quote !== expectedQuote || !match ||
          captureKinds[input.locale].get(match[1]!.trim()) !== record.captureKind ||
          quote.slice(quote.search(/[:：]/u) + 1).trim() !== record.statement ||
          record.recordId !== digestCapture([source.sourceId, source.sourceVersionId, anchor]) || ids.has(record.recordId)) return false;
      ids.add(record.recordId);
      usedAnchors.add(anchor);
      if (record.captureKind === "open-question") gaps.set(anchor, record.statement);
      else if (record.captureKind !== "commitment-pointer") blockers.add(record.recordId);
    }
    for (const dropped of output.dropped) {
      if (!/^L[1-9][0-9]*$/u.test(dropped.unitRef) || usedAnchors.has(dropped.unitRef)) return false;
      const quote = lines[Number(dropped.unitRef.slice(1)) - 1]?.trim();
      if (!quote) return false;
      const match = /^([^:：]{1,20})\s*[:：]\s*(.\S|\S)(.*)$/u.exec(quote);
      const kind = match && captureKinds[input.locale].get(match[1]!.trim());
      const reason = !kind || quote.length > 280 ? "no-verbatim-support" : kind === "opinion" ? "opinion-only" : null;
      if (dropped.reason !== reason) return false;
      usedAnchors.add(dropped.unitRef);
    }
    if (output.gaps.length !== gaps.size || output.blockers.length !== blockers.size) return false;
    for (const gap of output.gaps) {
      if (gap.askedIn.sourceId !== source.sourceId || gaps.get(gap.askedIn.anchor) !== gap.question) return false;
      gaps.delete(gap.askedIn.anchor);
    }
    return output.blockers.every(blocker => blocker.detail === "This candidate never writes knowledge." && blockers.delete(blocker.recordId));
  } catch {
    return false;
  }
}
