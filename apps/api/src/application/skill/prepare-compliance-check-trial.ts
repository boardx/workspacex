import { ComplianceCheckCandidateInput } from "@repo/contracts/compliance-check-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

const candidateDigest = "daf3f4ff5c3f45d1309fcaa07604b21fb98f611bc0938c34235cf7be45282f5b";
const ref = ComplianceCheckCandidateInput.shape.checklist.shape.source.extend({ artifactId: z.string().min(1).max(80) });
const trialRequest = ComplianceCheckCandidateInput.omit({ checklist: true, evidence: true }).extend({
  compatibility: z.literal("S112-project-compliance-check-v1"),
  checklist: ref,
  evidence: ref,
});
const syntheticOnly = z.literal(true);
const checklistFile = ComplianceCheckCandidateInput.shape.checklist.omit({ source: true }).extend({
  syntheticOnly, kind: z.literal("compliance-checklist"),
});
const observation = ComplianceCheckCandidateInput.shape.evidence.shape.observations.element;
const entry = observation.pick({ metricId: true, anchor: true }).extend({ source: ref });
const indexFile = z.object({
  syntheticOnly, kind: z.literal("compliance-evidence-index"),
  checklist: ref,
  entries: z.array(entry).max(60),
}).strict();
const observationFile = observation.omit({ source: true }).extend({
  syntheticOnly, kind: z.literal("compliance-observation"),
});
const coordinate = ({ versionId, sha256 }: z.infer<typeof ref>) => ({ versionId, sha256 });

export function isExactComplianceCheckCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "compliance-check" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

/** The caller supplies an authorized isolated synthetic project context. */
export async function prepareSyntheticComplianceCheckTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string; projectId: string },
  sampleInput: string,
): Promise<z.infer<typeof ComplianceCheckCandidateInput> | null> {
  try {
    const parsed = trialRequest.parse(JSON.parse(sampleInput));
    if (parsed.scope.projectId !== actor.projectId || parsed.checklist.artifactId === parsed.evidence.artifactId ||
        parsed.checklist.versionId === parsed.evidence.versionId) return null;
    const read = async ({ artifactId, versionId, sha256 }: z.infer<typeof ref>): Promise<unknown> => {
      const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, actor.projectId, {
        versionId, expectedSha256: sha256,
      });
      if (metadata.artifactId !== artifactId || metadata.versionId !== versionId || metadata.contentHash !== sha256 ||
          metadata.sizeBytes !== bytes.byteLength || versionContentHash([computeContentHash(bytes)]) !== sha256) {
        throw new Error("S112_SOURCE_MISMATCH");
      }
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    };
    const [checklistData, indexData] = await Promise.all([read(parsed.checklist), read(parsed.evidence)]);
    const checklist = checklistFile.parse(checklistData);
    const index = indexFile.parse(indexData);
    if (index.checklist.artifactId !== parsed.checklist.artifactId ||
        index.checklist.versionId !== parsed.checklist.versionId || index.checklist.sha256 !== parsed.checklist.sha256) return null;

    const observations: z.infer<typeof observation>[] = [];
    const metrics = new Set(checklist.rules.map(item => item.metricId));
    const seenVersions = new Set<string>();
    for (const item of index.entries) {
      if (!metrics.has(item.metricId) || seenVersions.has(item.source.versionId)) return null;
      seenVersions.add(item.source.versionId);
      const { syntheticOnly: _synthetic, kind: _kind, ...fields } = observationFile.parse(await read(item.source));
      if (fields.metricId !== item.metricId || fields.anchor !== item.anchor) return null;
      observations.push({ ...fields, source: coordinate(item.source) });
    }
    return ComplianceCheckCandidateInput.parse({
      syntheticOnly: true, intent: parsed.intent, scope: parsed.scope,
      checklist: { source: coordinate(parsed.checklist), jurisdiction: checklist.jurisdiction, rules: checklist.rules },
      evidence: { source: coordinate(parsed.evidence), observations },
    });
  } catch {
    return null;
  }
}
