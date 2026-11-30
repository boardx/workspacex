import { isDeepStrictEqual } from "node:util";
import { MatterUpdateCandidateInput, MatterUpdateCandidateOutput } from "@repo/contracts/matter-update-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const candidateDigest = "eaf8fab95fc5aee6c50d8dee644becddd4873ad4183c6787089c94e66bd9fcd6";
const ref = MatterUpdateCandidateInput.shape.baseline.shape.source.extend({ artifactId: z.string().min(1).max(80) });
const request = MatterUpdateCandidateInput.omit({ baseline: true, current: true }).extend({
  compatibility: z.literal("S115-project-matter-update-v1"),
  baseline: ref,
  current: ref,
});
const snapshotFile = MatterUpdateCandidateInput.shape.baseline.omit({ source: true }).extend({
  syntheticOnly: z.literal(true),
  kind: z.literal("matter-status-snapshot"),
});

export function isExactMatterUpdateCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "matter-update" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

/** The caller supplies an already scoped isolated synthetic project. */
export async function prepareSyntheticMatterUpdateTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string; projectId: string },
  sampleInput: string,
): Promise<z.infer<typeof MatterUpdateCandidateInput> | null> {
  try {
    const parsed = request.parse(JSON.parse(sampleInput));
    if (parsed.scope.projectId !== actor.projectId || parsed.baseline.artifactId === parsed.current.artifactId ||
        parsed.baseline.versionId === parsed.current.versionId) return null;
    const read = async ({ artifactId, versionId, sha256 }: z.infer<typeof ref>) => {
      const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, actor.projectId, {
        versionId, expectedSha256: sha256,
      });
      if (metadata.artifactId !== artifactId || metadata.versionId !== versionId || metadata.contentHash !== sha256 ||
          metadata.sizeBytes !== bytes.byteLength || versionContentHash([computeContentHash(bytes)]) !== sha256) {
        throw new Error("S115_SOURCE_MISMATCH");
      }
      const { kind: _kind, syntheticOnly: _synthetic, ...snapshot } =
        snapshotFile.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
      return { ...snapshot, source: { versionId, sha256 } };
    };
    const [baseline, current] = await Promise.all([read(parsed.baseline), read(parsed.current)]);
    if (baseline.matterId !== parsed.scope.matterId || current.matterId !== parsed.scope.matterId ||
        baseline.observedOn >= current.observedOn) return null;
    return MatterUpdateCandidateInput.parse({
      syntheticOnly: true, intent: parsed.intent, scope: parsed.scope, baseline, current,
    });
  } catch {
    return null;
  }
}

export async function prepareMatterUpdateTrial(
  projectPolicy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  const trusted = await resolveSyntheticTrialActor(projectPolicy, actor);
  return trusted ? await prepareSyntheticMatterUpdateTrial(sources, trusted, sampleInput) : null;
}

type TrialInput = z.infer<typeof MatterUpdateCandidateInput>;
type TrialOutput = z.infer<typeof MatterUpdateCandidateOutput>;

export function matterUpdateTrialScript(input: TrialInput): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { draftUpdate } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/update.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'matter-status-update.json'), JSON.stringify(draftUpdate(input)));",
    "console.log('Matter status draft saved for human review.');",
    "```",
  ].join("\n");
}

export function matchesMatterUpdateDraft(
  input: TrialInput,
  files: readonly { readonly name: string; readonly sizeBytes: number; readonly contentBase64: string }[],
): boolean {
  const [file] = files;
  if (files.length !== 1 || file?.name !== "matter-status-update.json") return false;
  const bytes = Buffer.from(file.contentBase64, "base64");
  if (bytes.length !== file.sizeBytes) return false;
  try {
    const result = MatterUpdateCandidateOutput.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    const { scope, baseline, current } = input;
    if (baseline.matterId !== scope.matterId || current.matterId !== scope.matterId ||
        baseline.source.versionId === current.source.versionId || baseline.observedOn >= current.observedOn ||
        !isDeepStrictEqual(result.scope, scope) ||
        !isDeepStrictEqual(result.evidence, { baseline: baseline.source, current: current.source })) return false;
    const previous = new Map(baseline.blockers.map(item => [item.blockerId, item]));
    const latest = new Map(current.blockers.map(item => [item.blockerId, item]));
    if (previous.size !== baseline.blockers.length || latest.size !== current.blockers.length) return false;
    const overlayMatches = scope.jurisdiction === baseline.jurisdiction && scope.jurisdiction === current.jurisdiction;
    const blockerIds = overlayMatches ? [...new Set([...previous.keys(), ...latest.keys()])].sort() : [];
    const blockers: TrialOutput["blockerUpdates"] = blockerIds.map(blockerId => {
      const before = previous.get(blockerId) ?? null;
      const after = latest.get(blockerId) ?? null;
      const status = after === null ? "no-current-evidence" : after.state === "unknown" ? "current-unknown"
        : before === null ? "newly-observed" : before.state === after.state ? "unchanged" : "changed";
      return { blockerId, status, baseline: before, current: after };
    });
    const priorStage = overlayMatches ? baseline.stage : null;
    const latestStage = overlayMatches ? current.stage : null;
    const stageStatus = !overlayMatches ? "blocked-overlay"
      : latestStage === null ? "current-unknown" : priorStage === null ? "baseline-unknown"
      : priorStage.value === latestStage.value ? "unchanged" : "changed";
    const allBlockersEvidenced = overlayMatches && blockerIds.every(id => {
      const currentBlocker = latest.get(id);
      return currentBlocker !== undefined && currentBlocker.state !== "unknown";
    });
    const openBlocker = overlayMatches && current.blockers.some(item => item.state === "open");
    return result.summary === (overlayMatches ? "draft-for-human-review" : "blocked-overlay") &&
      isDeepStrictEqual(result.stage, { status: stageStatus, baseline: priorStage, current: latestStage }) &&
      isDeepStrictEqual(result.blockerUpdates, blockers) &&
      isDeepStrictEqual(result.validation, { overlayMatches, currentStageEvidenced: latestStage !== null, allBlockersEvidenced }) &&
      isDeepStrictEqual(result.recommendedActions, [
        ...(!overlayMatches ? ["select-matching-snapshots"] : []),
        ...(overlayMatches && latestStage === null ? ["confirm-current-stage"] : []),
        ...(overlayMatches && !allBlockersEvidenced ? ["reconcile-missing-blocker-evidence"] : []),
        ...(openBlocker ? ["review-open-blockers"] : []),
      ]) &&
      isDeepStrictEqual(result.riskFlags, [
        ...(!overlayMatches ? ["overlay-mismatch"] : []),
        ...(overlayMatches && latestStage === null ? ["stage-unverified"] : []),
        ...(overlayMatches && !allBlockersEvidenced ? ["blocker-evidence-gap"] : []),
        ...(openBlocker ? ["open-blocker"] : []),
      ]);
  } catch {
    return false;
  }
}
