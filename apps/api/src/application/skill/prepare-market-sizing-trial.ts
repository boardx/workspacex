import { MarketSizingCandidateInput } from "@repo/contracts/market-sizing-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const candidateDigest = "0abf25caddd2fe78c7b4becf4f78cb6ee96a45ee0a9e1ae6b89a1def816f31f2";
const model = MarketSizingCandidateInput.shape;
const evidence = model.topDown.element.shape.evidence.shape;
const sourceRef = z.object({ artifactId: evidence.sourceId, versionId: evidence.versionId, sha256: evidence.sha256 }).strict();
const marker = z.object({ syntheticOnly: model.syntheticOnly, projectId: z.string().min(1).max(100) }).strict();
const request = marker.extend({
  compatibility: z.literal("S167-project-market-sizing-v1"),
  definition: sourceRef,
  topDown: sourceRef,
  bottomUp: sourceRef,
});
const definitionFile = marker.extend({
  kind: z.literal("market-definition"),
  marketKind: model.marketKind,
  marketDefinition: model.marketDefinition,
  tolerancePct: model.tolerancePct,
  scopeDifferences: model.scopeDifferences,
  scenarios: model.scenarios,
});
const evidenceFields = { anchor: evidence.anchor, asOfYear: evidence.asOfYear };
const topDownFile = marker.extend({
  kind: z.literal("customer-spend"),
  definition: sourceRef,
  rows: z.array(model.topDown.element.omit({ evidence: true }).extend(evidenceFields)).min(1).max(30),
});
const bottomUpFile = marker.extend({
  kind: z.literal("account-drivers"),
  definition: sourceRef,
  rows: z.array(model.bottomUp.element.omit({ evidence: true }).extend(evidenceFields)).min(1).max(30),
});
type SourceRef = z.infer<typeof sourceRef>;

export function isExactMarketSizingCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "market-sizing" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

function sameRef(a: SourceRef, b: SourceRef): boolean {
  return a.artifactId === b.artifactId && a.versionId === b.versionId && a.sha256 === b.sha256;
}

function bindEvidence<Row extends { anchor: string; asOfYear: number }>(
  rows: Row[],
  source: SourceRef,
) {
  return rows.map(({ anchor, asOfYear, ...row }) => ({
    ...row,
    evidence: { sourceId: source.artifactId, versionId: source.versionId, sha256: source.sha256, anchor, asOfYear },
  }));
}

/** Produce an unchanged S167 1.0.1 input only in a server-selected synthetic test project. */
export async function prepareMarketSizingTrial(
  projectPolicy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  const scoped = await resolveSyntheticTrialActor(projectPolicy, actor);
  if (!scoped) return null;
  try {
    const parsed = request.parse(JSON.parse(sampleInput));
    const refs = [parsed.definition, parsed.topDown, parsed.bottomUp];
    if (parsed.projectId !== scoped.projectId || new Set(refs.map(ref => ref.artifactId)).size !== refs.length ||
        new Set(refs.map(ref => ref.versionId)).size !== refs.length || parsed.topDown.sha256 === parsed.bottomUp.sha256) return null;

    const read = async (ref: SourceRef): Promise<unknown> => {
      const { bytes, metadata } = await sources.readCurrentBytes(scoped.orgId, scoped.userId, scoped.projectId, {
        versionId: ref.versionId, expectedSha256: ref.sha256,
      });
      if (bytes.byteLength > 128 * 1024 || bytes.byteLength !== metadata.sizeBytes ||
          metadata.artifactId !== ref.artifactId || metadata.versionId !== ref.versionId ||
          metadata.contentHash !== ref.sha256 || versionContentHash([computeContentHash(bytes)]) !== ref.sha256) {
        throw new Error("S167_SOURCE_MISMATCH");
      }
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    };

    const [definitionData, topData, bottomData] = await Promise.all(refs.map(read));
    const definition = definitionFile.parse(definitionData);
    const top = topDownFile.parse(topData);
    const bottom = bottomUpFile.parse(bottomData);
    if ([definition, top, bottom].some(file => file.projectId !== scoped.projectId) ||
        !sameRef(top.definition, parsed.definition) || !sameRef(bottom.definition, parsed.definition)) return null;

    const input = MarketSizingCandidateInput.parse({
      syntheticOnly: true,
      marketKind: definition.marketKind,
      marketDefinition: definition.marketDefinition,
      topDown: bindEvidence(top.rows, parsed.topDown),
      bottomUp: bindEvidence(bottom.rows, parsed.bottomUp),
      tolerancePct: definition.tolerancePct,
      scopeDifferences: definition.scopeDifferences,
      scenarios: definition.scenarios,
    });
    return { input, sources: { definition: parsed.definition, topDown: parsed.topDown, bottomUp: parsed.bottomUp } };
  } catch {
    return null;
  }
}
