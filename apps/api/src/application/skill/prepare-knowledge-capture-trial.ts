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

export function matchesKnowledgeCaptureDraft(
  input: z.infer<typeof KnowledgeCaptureCandidateInput>,
  files: readonly { name: string; contentBase64: string }[],
): boolean {
  if (files.length !== 1 || files[0]?.name !== draftFile) return false;
  try {
    const output = KnowledgeCaptureCandidateOutput.parse(JSON.parse(Buffer.from(files[0].contentBase64, "base64").toString("utf8")));
    if (!output.ok || output.generatedAt !== input.generatedAt || output.maxLayer !== input.source.sourceLayer ||
        output.records.length > input.maxRecords) return false;
    const lines = input.source.content.split(/\r?\n/u);
    return output.records.every(record =>
      record.sourceId === input.source.sourceId && record.sourceVersionId === input.source.sourceVersionId &&
      record.proposedLayer === input.source.sourceLayer && record.observedAt === input.source.observedAt &&
      record.evidence.every(({ quote, anchor }) => lines[Number(anchor.slice(1)) - 1]?.includes(quote)));
  } catch {
    return false;
  }
}
