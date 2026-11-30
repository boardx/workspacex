import {
  MetricDefinitionCandidateInput, MetricDefinitionFieldCatalog, MetricDefinitionSourceRequest,
} from "@repo/contracts/metric-definition-candidate";
import type { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

const candidateDigest = "a3a26e916dbc1aef584db5842098e0ff8246514c3d2e0adfa85568d03a008322";

export function isExactMetricDefinitionSourceCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "metric-definition" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

export async function prepareMetricDefinitionTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
): Promise<z.infer<typeof MetricDefinitionCandidateInput> | null> {
  try {
    const { projectId, source, intent, coordinate, window, calculation, ownerRef } = MetricDefinitionSourceRequest.parse(JSON.parse(sampleInput));
    const { metadata, bytes } = await sources.readCurrentBytes(actor.orgId, actor.userId, projectId, {
      versionId: source.versionId, expectedSha256: source.sha256,
    });
    if (bytes.length > 262144 || bytes.length !== metadata.sizeBytes ||
        metadata.versionId !== source.versionId || metadata.contentHash !== source.sha256 ||
        versionContentHash([computeContentHash(bytes)]) !== source.sha256) return null;
    const catalog = MetricDefinitionFieldCatalog.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    if (catalog.scope.projectId !== projectId) return null;
    return MetricDefinitionCandidateInput.parse({
      syntheticOnly: true, intent, coordinate, window, calculation, ownerRef, scope: catalog.scope,
      fields: catalog.fields,
      evidence: { ...source, sourceId: metadata.artifactId, anchor: catalog.anchor },
    });
  } catch {
    return null;
  }
}

export function metricDefinitionTrialScript(input: z.infer<typeof MetricDefinitionCandidateInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { defineMetric } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/define.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'metric-definition-draft.json'), JSON.stringify(defineMetric(input)));",
    "console.log('Metric definition draft prepared for human review.');",
    "```",
  ].join("\n");
}
