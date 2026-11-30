import { RegulatoryMonitoringCandidateInput } from "@repo/contracts/regulatory-monitoring-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const candidateDigest = "6408f238aca2d7d965b41d46225e66dac0cf858f3f0606f002dac5ba2b652e8d";
const ref = RegulatoryMonitoringCandidateInput.shape.baseline.shape.source.extend({ artifactId: z.string().min(1).max(80) });
const request = RegulatoryMonitoringCandidateInput.omit({ baseline: true, current: true }).extend({
  compatibility: z.literal("S108-project-notice-snapshots-v1"),
  baseline: ref,
  current: ref,
});
const snapshotFile = RegulatoryMonitoringCandidateInput.shape.baseline.omit({ source: true }).extend({
  syntheticOnly: z.literal(true),
  kind: z.literal("regulatory-notice-snapshot"),
  coveredTopics: RegulatoryMonitoringCandidateInput.shape.scope.shape.topics,
});

export function isExactRegulatoryMonitoringCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "regulatory-monitoring" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

/** The caller supplies an already scoped isolated synthetic project. */
export async function prepareSyntheticRegulatoryMonitoringTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string; projectId: string },
  sampleInput: string,
): Promise<z.infer<typeof RegulatoryMonitoringCandidateInput> | null> {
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
        throw new Error("S108_SOURCE_MISMATCH");
      }
      const { coveredTopics, kind: _kind, syntheticOnly: _synthetic, ...snapshot } =
        snapshotFile.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
      if (parsed.scope.topics.some(topic => !coveredTopics.includes(topic))) throw new Error("S108_TOPIC_OUTSIDE_SNAPSHOT");
      return { ...snapshot, source: { versionId, sha256 } };
    };
    const [baseline, current] = await Promise.all([read(parsed.baseline), read(parsed.current)]);
    if (baseline.observedOn >= current.observedOn) return null;
    return RegulatoryMonitoringCandidateInput.parse({
      syntheticOnly: true, intent: parsed.intent, scope: parsed.scope, baseline, current,
    });
  } catch {
    return null;
  }
}

export async function prepareRegulatoryMonitoringTrial(
  projectPolicy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  const trusted = await resolveSyntheticTrialActor(projectPolicy, actor);
  return trusted ? await prepareSyntheticRegulatoryMonitoringTrial(sources, trusted, sampleInput) : null;
}

export function regulatoryMonitoringTrialScript(input: z.infer<typeof RegulatoryMonitoringCandidateInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { compare } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/compare.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'regulatory-snapshot-diff.json'), JSON.stringify(compare(input)));",
    "console.log('Snapshot comparison saved for human review.');",
    "```",
  ].join("\n");
}
