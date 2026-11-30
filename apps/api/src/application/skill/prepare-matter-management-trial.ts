import { MatterManagementCandidateInput } from "@repo/contracts/matter-management-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

const candidateDigest = "2ac5c21ea839f74ee3b699fa413cb00619e01ec1f8f20d5488e257365c1f1635";
const ref = MatterManagementCandidateInput.shape.checklist.shape.source.extend({ artifactId: z.string().min(1).max(80) });
const trialRequest = MatterManagementCandidateInput.omit({ checklist: true, history: true }).extend({
  compatibility: z.literal("S113-project-matter-history-v1"),
  checklist: ref,
  history: ref,
});
const syntheticOnly = z.literal(true);
const checklistFile = MatterManagementCandidateInput.shape.checklist.omit({ source: true }).extend({
  syntheticOnly, kind: z.literal("matter-stage-checklist"),
});
const history = MatterManagementCandidateInput.shape.history;
const event = history.shape.events.element;
const entry = event.pick({ sequence: true, anchor: true }).extend({ source: ref });
const indexFile = history.omit({ source: true, events: true }).extend({
  syntheticOnly, kind: z.literal("matter-history"), checklist: ref, entries: z.array(entry).max(50),
});
const eventFile = event.omit({ source: true }).extend({
  syntheticOnly, kind: z.literal("matter-stage-event"), matterId: history.shape.matterId,
});
const coordinate = ({ versionId, sha256 }: z.infer<typeof ref>) => ({ versionId, sha256 });

export function isExactMatterManagementCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "matter-management" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

/** The caller supplies an authorized isolated synthetic project context. */
export async function prepareSyntheticMatterManagementTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string; projectId: string },
  sampleInput: string,
): Promise<z.infer<typeof MatterManagementCandidateInput> | null> {
  try {
    const parsed = trialRequest.parse(JSON.parse(sampleInput));
    if (parsed.scope.projectId !== actor.projectId || parsed.checklist.artifactId === parsed.history.artifactId ||
        parsed.checklist.versionId === parsed.history.versionId) return null;
    const read = async ({ artifactId, versionId, sha256 }: z.infer<typeof ref>): Promise<unknown> => {
      const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, actor.projectId, {
        versionId, expectedSha256: sha256,
      });
      if (metadata.artifactId !== artifactId || metadata.versionId !== versionId || metadata.contentHash !== sha256 ||
          metadata.sizeBytes !== bytes.byteLength || versionContentHash([computeContentHash(bytes)]) !== sha256) {
        throw new Error("S113_SOURCE_MISMATCH");
      }
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    };
    const [checklistData, indexData] = await Promise.all([read(parsed.checklist), read(parsed.history)]);
    const checklist = checklistFile.parse(checklistData);
    const index = indexFile.parse(indexData);
    if (index.matterId !== parsed.scope.matterId || index.checklist.artifactId !== parsed.checklist.artifactId ||
        index.checklist.versionId !== parsed.checklist.versionId || index.checklist.sha256 !== parsed.checklist.sha256) return null;

    const events: z.infer<typeof event>[] = [];
    const seenVersions = new Set<string>();
    for (const item of index.entries) {
      if (seenVersions.has(item.source.versionId)) return null;
      seenVersions.add(item.source.versionId);
      const { syntheticOnly: _synthetic, kind: _kind, matterId, ...fields } = eventFile.parse(await read(item.source));
      if (matterId !== index.matterId || fields.sequence !== item.sequence || fields.anchor !== item.anchor) return null;
      events.push({ ...fields, source: coordinate(item.source) });
    }
    return MatterManagementCandidateInput.parse({
      syntheticOnly: true, intent: parsed.intent, scope: parsed.scope,
      checklist: {
        source: coordinate(parsed.checklist), jurisdiction: checklist.jurisdiction,
        initialStage: checklist.initialStage, allowedTransitions: checklist.allowedTransitions,
      },
      history: { source: coordinate(parsed.history), matterId: index.matterId, reportedStage: index.reportedStage, events },
    });
  } catch {
    return null;
  }
}
