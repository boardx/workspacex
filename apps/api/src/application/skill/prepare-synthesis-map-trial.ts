import { SynthesisMapCandidateInput } from "@repo/contracts/synthesis-map-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const candidateDigest = "ea787bfd7ef5698afa10e948da39c59f29d785162f3a2d44c2d2a743b01ce456";
const model = SynthesisMapCandidateInput.shape;
const provenance = model.items.element.shape.provenance.shape;
const ref = z.object({ artifactId: provenance.sourceId, versionId: provenance.versionId, sha256: provenance.sha256 }).strict();
const marker = z.object({
  syntheticOnly: model.syntheticOnly,
  projectId: model.scope.shape.projectId,
  domain: z.literal("synthetic-product-design"),
}).strict();
const request = marker.extend({
  compatibility: z.literal("S169-project-proposition-map-v1"),
  scope: ref,
  materials: z.array(ref).min(1).max(12),
});
const scopeFile = marker.extend({
  kind: z.literal("research-scope"),
  topicId: model.scope.shape.topicId,
  questionIds: model.scope.shape.questionIds,
});
const materialFile = marker.extend({
  kind: z.literal("proposition-material"),
  scope: ref,
  items: z.array(model.items.element.omit({ projectId: true, provenance: true }).extend({
    anchor: provenance.anchor, rootKey: provenance.rootKey,
  })).min(1).max(60),
});
type SourceRef = z.infer<typeof ref>;

export function isExactSynthesisMapCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "knowledge-synthesis-review" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

function sameRef(a: SourceRef, b: SourceRef): boolean {
  return a.artifactId === b.artifactId && a.versionId === b.versionId && a.sha256 === b.sha256;
}

/** Read a synthetic product design scope and its current exact proposition materials. */
export async function prepareSynthesisMapTrial(
  projectPolicy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  const scoped = await resolveSyntheticTrialActor(projectPolicy, actor);
  if (!scoped) return null;

  try {
    const parsed = request.parse(JSON.parse(sampleInput));
    const refs = [parsed.scope, ...parsed.materials];
    if (parsed.projectId !== scoped.projectId || new Set(refs.map(item => item.artifactId)).size !== refs.length ||
        new Set(refs.map(item => item.versionId)).size !== refs.length) return null;

    const read = async (source: SourceRef, maxBytes: number): Promise<unknown> => {
      const { bytes, metadata } = await sources.readCurrentBytes(scoped.orgId, scoped.userId, scoped.projectId, {
        versionId: source.versionId, expectedSha256: source.sha256,
      });
      if (bytes.byteLength > maxBytes || bytes.byteLength !== metadata.sizeBytes ||
          metadata.artifactId !== source.artifactId || metadata.versionId !== source.versionId ||
          metadata.contentHash !== source.sha256 || versionContentHash([computeContentHash(bytes)]) !== source.sha256) {
        throw new Error("S169_SOURCE_MISMATCH");
      }
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    };

    const [scopeData, ...materials] = await Promise.all([
      read(parsed.scope, 16 * 1024),
      ...parsed.materials.map(source => read(source, 256 * 1024)),
    ]);
    const scope = scopeFile.parse(scopeData);
    if (scope.projectId !== scoped.projectId) return null;

    const items = [];
    for (const [index, content] of materials.entries()) {
      const material = materialFile.parse(content);
      if (material.projectId !== scoped.projectId || !sameRef(material.scope, parsed.scope)) return null;
      const source = parsed.materials[index]!;
      for (const { anchor, rootKey, ...item } of material.items) {
        items.push({
          ...item,
          projectId: scoped.projectId,
          provenance: { sourceId: source.artifactId, versionId: source.versionId, sha256: source.sha256, anchor, rootKey },
        });
      }
    }
    if (new Set(items.map(item => item.itemId)).size !== items.length) return null;
    return {
      input: SynthesisMapCandidateInput.parse({
        syntheticOnly: true,
        scope: { projectId: scoped.projectId, topicId: scope.topicId, questionIds: scope.questionIds },
        items,
      }),
      sources: { scope: parsed.scope, materials: parsed.materials },
    };
  } catch {
    return null;
  }
}
