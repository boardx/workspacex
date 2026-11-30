import {
  BoundDatasetCleanupInput, DatasetCleanupSourceRequest, CleanupDatasetSource, CleanupRulesetSource,
} from "@repo/contracts/dataset-cleanup-candidate";
import type { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

const candidateDigest = "8abc0d4447175504c07cdafc53600bebf5d4b0f472a2f949fddc6a9ed37dccaa";
type SourceRef = z.infer<typeof DatasetCleanupSourceRequest>["dataset"];

export function isExactDatasetCleanupSourceCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "data-cleaning" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

export async function prepareDatasetCleanupTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
): Promise<z.infer<typeof BoundDatasetCleanupInput> | null> {
  try {
    const request = DatasetCleanupSourceRequest.parse(JSON.parse(sampleInput));
    const { projectId } = request;
    const read = async (ref: SourceRef) => {
      const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, projectId, {
        versionId: ref.versionId, expectedSha256: ref.sha256,
      });
      if (bytes.length > 262144 || bytes.length !== metadata.sizeBytes ||
          metadata.versionId !== ref.versionId || metadata.contentHash !== ref.sha256 ||
          versionContentHash([computeContentHash(bytes)]) !== ref.sha256) throw new Error("Dataset source mismatch");
      return {
        source: { ...ref, artifactId: metadata.artifactId },
        raw: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown,
      };
    };
    const [dataset, ruleset] = await Promise.all([read(request.dataset), read(request.ruleset)]);
    if (dataset.source.artifactId === ruleset.source.artifactId) return null;
    const data = CleanupDatasetSource.parse(dataset.raw);
    const config = CleanupRulesetSource.parse(ruleset.raw);
    return BoundDatasetCleanupInput.parse({
      syntheticOnly: true,
      dataset: { ...request.dataset, datasetId: data.datasetId },
      ruleset: { ...request.ruleset, rulesetId: config.rulesetId },
      rows: data.rows, rules: config.rules,
      sources: { projectId, dataset: dataset.source, ruleset: ruleset.source },
    });
  } catch {
    return null;
  }
}

export function datasetCleanupTrialScript(input: z.infer<typeof BoundDatasetCleanupInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { preview } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/preview.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'dataset-cleanup-preview.json'), JSON.stringify(preview(input)));",
    "console.log('Dataset cleanup preview prepared for human review.');",
    "```",
  ].join("\n");
}
