import { PolicyDraftingCandidateInput } from "@repo/contracts/policy-drafting-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const candidateDigest = "45fb45d276b92b38f6229f20b576baa8105c354d92fcc0732c25f884845fef0f";
const ref = PolicyDraftingCandidateInput.shape.baseline.shape.source.extend({ artifactId: z.string().min(1).max(80) });
const request = PolicyDraftingCandidateInput.omit({ baseline: true, changeBrief: true }).extend({
  compatibility: z.literal("S111-project-policy-draft-v1"), baseline: ref, changeBrief: ref,
});
const syntheticOnly = z.literal(true);
const baselineFile = PolicyDraftingCandidateInput.shape.baseline.omit({ source: true }).extend({
  syntheticOnly, kind: z.literal("policy-baseline"),
});
const changeBriefFile = PolicyDraftingCandidateInput.shape.changeBrief.omit({ source: true, baselineVersionId: true }).extend({
  syntheticOnly, kind: z.literal("policy-change-brief"), baseline: ref,
});

export function isExactPolicyDraftingCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "policy-drafting" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

/** The caller supplies an authorized isolated synthetic project context. */
export async function prepareSyntheticPolicyDraftingTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string; projectId: string },
  sampleInput: string,
): Promise<z.infer<typeof PolicyDraftingCandidateInput> | null> {
  try {
    const parsed = request.parse(JSON.parse(sampleInput));
    if (parsed.scope.projectId !== actor.projectId || parsed.baseline.artifactId === parsed.changeBrief.artifactId ||
        parsed.baseline.versionId === parsed.changeBrief.versionId) return null;
    const read = async ({ artifactId, versionId, sha256 }: z.infer<typeof ref>) => {
      const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, actor.projectId, {
        versionId, expectedSha256: sha256,
      });
      if (metadata.artifactId !== artifactId || metadata.versionId !== versionId || metadata.contentHash !== sha256 ||
          metadata.sizeBytes !== bytes.byteLength || versionContentHash([computeContentHash(bytes)]) !== sha256) {
        throw new Error("S111_SOURCE_MISMATCH");
      }
      return { raw: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown, source: { versionId, sha256 } };
    };
    const [baselineArtifact, briefArtifact] = await Promise.all([read(parsed.baseline), read(parsed.changeBrief)]);
    const { kind: _baselineKind, syntheticOnly: _baselineSynthetic, ...baseline } = baselineFile.parse(baselineArtifact.raw);
    const { kind: _briefKind, syntheticOnly: _briefSynthetic, baseline: target, ...changeBrief } = changeBriefFile.parse(briefArtifact.raw);
    if (baseline.policyId !== parsed.scope.policyId || changeBrief.policyId !== parsed.scope.policyId ||
        target.artifactId !== parsed.baseline.artifactId || target.versionId !== parsed.baseline.versionId ||
        target.sha256 !== parsed.baseline.sha256) return null;
    return PolicyDraftingCandidateInput.parse({
      syntheticOnly: true, intent: parsed.intent, scope: parsed.scope,
      baseline: { ...baseline, source: baselineArtifact.source },
      changeBrief: { ...changeBrief, baselineVersionId: target.versionId, source: briefArtifact.source },
    });
  } catch {
    return null;
  }
}

export async function preparePolicyDraftingTrial(
  projectPolicy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  const trusted = await resolveSyntheticTrialActor(projectPolicy, actor);
  return trusted ? await prepareSyntheticPolicyDraftingTrial(sources, trusted, sampleInput) : null;
}

export function policyDraftingTrialScript(input: z.infer<typeof PolicyDraftingCandidateInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { assemble } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/draft.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'policy-review-draft.json'), JSON.stringify(assemble(input)));",
    "console.log('Policy draft saved for human review.');",
    "```",
  ].join("\n");
}
