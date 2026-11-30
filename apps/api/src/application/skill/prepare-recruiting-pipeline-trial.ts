import { isDeepStrictEqual } from "node:util";
import { RecruitingPipelineCandidateInput, RecruitingPipelineCandidateOutput } from "@repo/contracts/recruiting-pipeline-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const candidateDigest = "4b5b8c7b02832476cd12003e2321af234ed2346df84dad5173fe32b54e16576b";
const ref = RecruitingPipelineCandidateInput.shape.snapshot.shape.source.extend({ artifactId: z.string().min(1).max(80) });
const request = RecruitingPipelineCandidateInput.omit({ snapshot: true, policy: true }).extend({
  compatibility: z.literal("S131-project-recruiting-pipeline-v1"), snapshot: ref, policy: ref,
});
const syntheticOnly = z.literal(true);
const projectId = RecruitingPipelineCandidateInput.shape.scope.shape.projectId;
const snapshotFile = RecruitingPipelineCandidateInput.shape.snapshot.omit({ source: true }).extend({
  syntheticOnly, projectId, kind: z.literal("recruiting-aggregate-snapshot"), jurisdiction: RecruitingPipelineCandidateInput.shape.scope.shape.jurisdiction,
});
const policyFile = RecruitingPipelineCandidateInput.shape.policy.omit({ source: true }).extend({
  syntheticOnly, projectId, kind: z.literal("recruiting-operations-policy"),
});

export function isExactRecruitingPipelineCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "recruiting-pipeline" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

/** The caller supplies an authorized isolated synthetic project context. */
export async function prepareSyntheticRecruitingPipelineTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string; projectId: string },
  sampleInput: string,
): Promise<z.infer<typeof RecruitingPipelineCandidateInput> | null> {
  try {
    const parsed = request.parse(JSON.parse(sampleInput));
    if (parsed.scope.projectId !== actor.projectId || parsed.snapshot.artifactId === parsed.policy.artifactId ||
        parsed.snapshot.versionId === parsed.policy.versionId) return null;
    const read = async ({ artifactId, versionId, sha256 }: z.infer<typeof ref>) => {
      const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, actor.projectId, {
        versionId, expectedSha256: sha256,
      });
      if (metadata.artifactId !== artifactId || metadata.versionId !== versionId || metadata.contentHash !== sha256 ||
          metadata.sizeBytes !== bytes.byteLength || versionContentHash([computeContentHash(bytes)]) !== sha256) {
        throw new Error("S131_SOURCE_MISMATCH");
      }
      return { raw: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown, source: { versionId, sha256 } };
    };
    const [snapshotArtifact, policyArtifact] = await Promise.all([read(parsed.snapshot), read(parsed.policy)]);
    const { kind: _snapshotKind, syntheticOnly: _snapshotSynthetic, projectId: snapshotProject, jurisdiction, ...snapshot } =
      snapshotFile.parse(snapshotArtifact.raw);
    const { kind: _policyKind, syntheticOnly: _policySynthetic, projectId: policyProject, ...policy } = policyFile.parse(policyArtifact.raw);
    if (snapshotProject !== actor.projectId || policyProject !== actor.projectId ||
        snapshot.periodId !== parsed.scope.periodId || jurisdiction !== parsed.scope.jurisdiction) return null;
    return RecruitingPipelineCandidateInput.parse({
      syntheticOnly: true, intent: parsed.intent, scope: parsed.scope,
      snapshot: { ...snapshot, source: snapshotArtifact.source },
      policy: { ...policy, source: policyArtifact.source },
    });
  } catch {
    return null;
  }
}

export async function prepareRecruitingPipelineTrial(
  projectPolicy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  const trusted = await resolveSyntheticTrialActor(projectPolicy, actor);
  return trusted ? await prepareSyntheticRecruitingPipelineTrial(sources, trusted, sampleInput) : null;
}

type TrialInput = z.infer<typeof RecruitingPipelineCandidateInput>;
type TrialOutput = z.infer<typeof RecruitingPipelineCandidateOutput>;

export function recruitingPipelineTrialScript(input: TrialInput): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { inspect } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/inspect.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'recruiting-pipeline-draft.json'), JSON.stringify(inspect(input)));",
    "console.log('Aggregate recruiting pipeline results saved for operations review.');",
    "```",
  ].join("\n");
}

export function matchesRecruitingPipelineDraft(
  input: TrialInput,
  files: readonly { readonly name: string; readonly sizeBytes: number; readonly contentBase64: string }[],
): boolean {
  const [file] = files;
  if (files.length !== 1 || file?.name !== "recruiting-pipeline-draft.json") return false;
  const bytes = Buffer.from(file.contentBase64, "base64");
  if (bytes.length !== file.sizeBytes) return false;
  try {
    const result = RecruitingPipelineCandidateOutput.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    const { scope, snapshot, policy } = input;
    if (scope.periodId !== snapshot.periodId || snapshot.source.versionId === policy.source.versionId ||
        !isDeepStrictEqual(result.scope, scope) ||
        !isDeepStrictEqual(result.evidence, { snapshot: snapshot.source, policy: policy.source })) return false;

    const overlayMatches = scope.jurisdiction === policy.jurisdiction;
    if (!overlayMatches) {
      return result.summary === "blocked-overlay" && result.stages.length === 0 && result.unknowns.length === 0 &&
        result.riskFlags.length === 0 && isDeepStrictEqual(result.recommendedActions, ["select-matching-policy"]) &&
        isDeepStrictEqual(result.validation, { overlayMatches: false, coverageComplete: false });
    }

    const byStage = new Map(snapshot.stages.map(row => [row.stage, row]));
    if (byStage.size !== snapshot.stages.length || new Set(policy.targets.map(row => row.stage)).size !== policy.targets.length) return false;
    const stages: TrialOutput["stages"] = policy.targets.map(target => {
      const observation = byStage.get(target.stage);
      const balanced = observation !== undefined && observation.opened + observation.entered - observation.exited === observation.closed;
      const measured = balanced && observation.exited > 0 ? observation.medianCompletedDays : null;
      let status: TrialOutput["stages"][number]["status"];
      if (!observation) status = "missing-stage";
      else if (!balanced) status = "unbalanced-counts";
      else if (measured === null) status = "timing-unknown";
      else if (measured > target.maxMedianCompletedDays) status = "above-supplied-target";
      else status = "within-supplied-target";
      return {
        stage: target.stage, policyAnchor: target.anchor, snapshotAnchor: observation?.anchor ?? null,
        observedMedianDays: measured, closingBacklog: balanced ? observation.closed : null, status,
      };
    });

    const actionByStatus = {
      "unbalanced-counts": "verify-stage-totals",
      "missing-stage": "collect-missing-timing",
      "timing-unknown": "collect-missing-timing",
      "above-supplied-target": "review-stage-capacity",
      "within-supplied-target": null,
    } as const;
    const actions = [...new Set(stages.map(row => actionByStatus[row.status]).filter(action => action !== null))];
    const unknowns = stages.filter(row => row.observedMedianDays === null).map(row => row.stage);
    const riskFlags = stages.filter(row => row.status === "unbalanced-counts" || row.status === "above-supplied-target").map(row => row.stage);
    return result.summary === "pending-operations-review" && isDeepStrictEqual(result.stages, stages) &&
      isDeepStrictEqual(result.recommendedActions, actions) && isDeepStrictEqual(result.unknowns, unknowns) &&
      isDeepStrictEqual(result.riskFlags, riskFlags) &&
      isDeepStrictEqual(result.validation, { overlayMatches, coverageComplete: unknowns.length === 0 });
  } catch {
    return false;
  }
}
