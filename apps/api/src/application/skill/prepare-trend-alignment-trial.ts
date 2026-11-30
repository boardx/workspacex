import { TrendAlignmentCandidateInput } from "@repo/contracts/trend-alignment-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const candidateDigest = "7150cb1ff6c9069c13fc4c6215163236ffbeefb2488ee4391ddc33401bdf03a3";
const model = TrendAlignmentCandidateInput.shape;
const evidence = model.series.shape.evidence.shape;
const physicalRef = z.object({ artifactId: evidence.sourceId, versionId: evidence.versionId, sha256: evidence.sha256 }).strict();
const marker = TrendAlignmentCandidateInput.pick({ syntheticOnly: true, projectId: true });
const request = marker.extend({
  compatibility: z.literal("S168-project-monthly-alignment-v1"),
  observations: physicalRef,
  definitionLedger: physicalRef,
});
const observationFile = marker.extend({
  kind: z.literal("monthly-observations"),
  question: model.question,
  series: model.series.omit({ evidence: true }).extend({ anchor: evidence.anchor }),
  window: model.window,
  monthly: model.monthly,
});
const definitionLedger = marker.extend({
  kind: z.literal("definition-break-ledger"),
  observations: physicalRef,
  seriesId: model.series.shape.seriesId,
  breaks: z.array(model.definitionBreaks.element.omit({ evidence: true }).extend({ anchor: evidence.anchor })).max(10),
});
type PhysicalRef = z.infer<typeof physicalRef>;

export function isExactTrendAlignmentCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "trend-analysis" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

function sameRef(a: PhysicalRef, b: PhysicalRef): boolean {
  return a.artifactId === b.artifactId && a.versionId === b.versionId && a.sha256 === b.sha256;
}

function bindEvidence(ref: PhysicalRef, anchor: string) {
  return { sourceId: ref.artifactId, versionId: ref.versionId, sha256: ref.sha256, anchor };
}

/** Read the current exact snapshot and definition-break ledger in the selected synthetic project. */
export async function prepareTrendAlignmentTrial(
  projectPolicy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  const scoped = await resolveSyntheticTrialActor(projectPolicy, actor);
  if (!scoped) return null;
  try {
    const parsed = request.parse(JSON.parse(sampleInput));
    if (parsed.projectId !== scoped.projectId || parsed.observations.artifactId === parsed.definitionLedger.artifactId ||
        parsed.observations.versionId === parsed.definitionLedger.versionId) return null;

    const read = async (ref: PhysicalRef): Promise<unknown> => {
      const { bytes, metadata } = await sources.readCurrentBytes(scoped.orgId, scoped.userId, scoped.projectId, {
        versionId: ref.versionId, expectedSha256: ref.sha256,
      });
      if (bytes.byteLength > 64 * 1024 || bytes.byteLength !== metadata.sizeBytes ||
          metadata.artifactId !== ref.artifactId || metadata.versionId !== ref.versionId ||
          metadata.contentHash !== ref.sha256 || versionContentHash([computeContentHash(bytes)]) !== ref.sha256) {
        throw new Error("S168_SOURCE_MISMATCH");
      }
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    };

    const [observationData, ledgerData] = await Promise.all([read(parsed.observations), read(parsed.definitionLedger)]);
    const observations = observationFile.parse(observationData);
    const ledger = definitionLedger.parse(ledgerData);
    const { anchor, ...series } = observations.series;
    if (observations.projectId !== scoped.projectId || ledger.projectId !== scoped.projectId ||
        ledger.seriesId !== series.seriesId || !sameRef(ledger.observations, parsed.observations)) return null;

    const input = TrendAlignmentCandidateInput.parse({
      syntheticOnly: true,
      projectId: scoped.projectId,
      question: observations.question,
      series: { ...series, evidence: bindEvidence(parsed.observations, anchor) },
      window: observations.window,
      monthly: observations.monthly,
      definitionBreaks: ledger.breaks.map(({ anchor: ledgerAnchor, ...item }) => ({
        ...item,
        evidence: bindEvidence(parsed.definitionLedger, ledgerAnchor),
      })),
    });
    return { input, sources: { observations: parsed.observations, definitionLedger: parsed.definitionLedger } };
  } catch {
    return null;
  }
}
