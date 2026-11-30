import { KnowledgeCaptureCandidateInput, KnowledgeCaptureSourceRequest } from "@repo/contracts/knowledge-capture-candidate";
import type { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { ArtifactRepository } from "../artifact/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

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
