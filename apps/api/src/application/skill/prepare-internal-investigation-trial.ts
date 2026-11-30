import { InternalInvestigationCandidateInput } from "@repo/contracts/internal-investigation-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

const candidateDigest = "3d3dcc59de11647342a3cce70f90d452ac046986a31f78b624096bd8d6b88bab";
const ref = InternalInvestigationCandidateInput.shape.plan.shape.source.extend({ artifactId: z.string().min(1).max(80) });
const request = InternalInvestigationCandidateInput.omit({ plan: true, evidenceIndex: true }).extend({
  compatibility: z.literal("S118-project-investigation-evidence-v1"), plan: ref, evidenceIndex: ref,
});
const syntheticOnly = z.literal(true);
const planFile = InternalInvestigationCandidateInput.shape.plan.omit({ source: true }).extend({
  syntheticOnly, kind: z.literal("investigation-plan"),
});
const statement = InternalInvestigationCandidateInput.shape.evidenceIndex.shape.entries.element;
const entry = statement.pick({ issueId: true, anchor: true }).extend({ source: ref });
const evidenceFile = z.object({
  syntheticOnly, kind: z.literal("investigation-evidence-index"), plan: ref, entries: z.array(entry).max(60),
}).strict();
const statementFile = statement.omit({ source: true }).extend({
  syntheticOnly, kind: z.literal("investigation-evidence-statement"), investigationId: InternalInvestigationCandidateInput.shape.scope.shape.investigationId,
});
const coordinate = ({ versionId, sha256 }: z.infer<typeof ref>) => ({ versionId, sha256 });

export function isExactInternalInvestigationCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "internal-investigation" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

/** The caller supplies an authorized isolated synthetic project context. */
export async function prepareSyntheticInternalInvestigationTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string; projectId: string },
  sampleInput: string,
): Promise<z.infer<typeof InternalInvestigationCandidateInput> | null> {
  try {
    const parsed = request.parse(JSON.parse(sampleInput));
    if (parsed.scope.projectId !== actor.projectId || parsed.plan.artifactId === parsed.evidenceIndex.artifactId ||
        parsed.plan.versionId === parsed.evidenceIndex.versionId) return null;
    const read = async ({ artifactId, versionId, sha256 }: z.infer<typeof ref>): Promise<unknown> => {
      const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, actor.projectId, {
        versionId, expectedSha256: sha256,
      });
      if (metadata.artifactId !== artifactId || metadata.versionId !== versionId || metadata.contentHash !== sha256 ||
          metadata.sizeBytes !== bytes.byteLength || versionContentHash([computeContentHash(bytes)]) !== sha256) {
        throw new Error("S118_SOURCE_MISMATCH");
      }
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    };
    const [planData, evidenceData] = await Promise.all([read(parsed.plan), read(parsed.evidenceIndex)]);
    const plan = planFile.parse(planData);
    const index = evidenceFile.parse(evidenceData);
    if (plan.investigationId !== parsed.scope.investigationId || index.plan.artifactId !== parsed.plan.artifactId ||
        index.plan.versionId !== parsed.plan.versionId || index.plan.sha256 !== parsed.plan.sha256) return null;

    const statements: z.infer<typeof statement>[] = [];
    const issueIds = new Set(plan.issues.map(item => item.issueId));
    if (issueIds.size !== plan.issues.length) return null;
    const seenVersions = new Set<string>();
    for (const item of index.entries) {
      if (!issueIds.has(item.issueId) || seenVersions.has(item.source.versionId)) return null;
      seenVersions.add(item.source.versionId);
      const { kind: _kind, syntheticOnly: _synthetic, investigationId, ...fields } = statementFile.parse(await read(item.source));
      if (investigationId !== plan.investigationId || fields.issueId !== item.issueId || fields.anchor !== item.anchor) return null;
      statements.push({ ...fields, source: coordinate(item.source) });
    }
    return InternalInvestigationCandidateInput.parse({
      syntheticOnly: true, intent: parsed.intent, scope: parsed.scope,
      plan: { source: coordinate(parsed.plan), investigationId: plan.investigationId, jurisdiction: plan.jurisdiction, issues: plan.issues },
      evidenceIndex: { source: coordinate(parsed.evidenceIndex), entries: statements },
    });
  } catch {
    return null;
  }
}
