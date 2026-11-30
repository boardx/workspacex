import {
  BoundCodeReviewEvidenceInput, CodeReviewSourceRequest, CodeReviewReceiptSource, CodeReviewRevisionSource,
} from "@repo/contracts/code-review-evidence-candidate";
import type { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

const candidateDigest = "7a3e4564899aae20914772127ff152def8290d86675cfe8842a7fa928ed95e84";
type SourceRef = z.infer<typeof CodeReviewSourceRequest>["revision"];

export function isExactCodeReviewEvidenceSourceCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "code-review" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

export async function prepareCodeReviewEvidenceTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
): Promise<z.infer<typeof BoundCodeReviewEvidenceInput> | null> {
  try {
    const request = CodeReviewSourceRequest.parse(JSON.parse(sampleInput));
    const { projectId } = request;
    const read = async (ref: SourceRef) => {
      const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, projectId, {
        versionId: ref.versionId, expectedSha256: ref.sha256,
      });
      if (bytes.length > 262144 || bytes.length !== metadata.sizeBytes ||
          metadata.versionId !== ref.versionId || metadata.contentHash !== ref.sha256 ||
          versionContentHash([computeContentHash(bytes)]) !== ref.sha256) throw new Error("Code review source mismatch");
      return {
        source: { ...ref, artifactId: metadata.artifactId },
        raw: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown,
      };
    };
    const [revision, ...checks] = await Promise.all([read(request.revision), ...request.receipts.map(read)]);
    const sourceIds = [revision.source.artifactId, ...checks.map(item => item.source.artifactId)];
    if (new Set(sourceIds).size !== sourceIds.length) return null;
    const plan = CodeReviewRevisionSource.parse(revision.raw);
    const receipts = checks.map(item => {
      const receipt = CodeReviewReceiptSource.parse(item.raw);
      if (receipt.changeId !== plan.changeId) throw Error("Check receipt does not belong to this change");
      return { checkId: receipt.checkId, revisionSha256: receipt.revisionSha256,
        outcome: receipt.outcome, receiptSha256: item.source.sha256 };
    });
    return BoundCodeReviewEvidenceInput.parse({
      syntheticOnly: true, changeId: plan.changeId, revisionSha256: plan.revisionSha256,
      requiredChecks: plan.requiredChecks, receipts,
      sources: { projectId, revision: revision.source, receipts: checks.map(item => item.source) },
    });
  } catch {
    return null;
  }
}

export function codeReviewEvidenceTrialScript(input: z.infer<typeof BoundCodeReviewEvidenceInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { trace } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/trace.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'functional-code-review-draft.json'), JSON.stringify(trace(input)));",
    "console.log('Code review evidence draft prepared for human review.');",
    "```",
  ].join("\n");
}
