import { DpaReviewCandidateInput } from "@repo/contracts/dpa-review-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const candidateDigest = "11416c529c1087c6ad32669f37c5291befc327592a8bca2ee79e7bbc226917b4";
const ref = DpaReviewCandidateInput.shape.agreement.shape.source.extend({
  artifactId: z.string().min(1).max(80),
});
const request = DpaReviewCandidateInput.omit({ agreement: true, checklist: true }).extend({
  compatibility: z.literal("S106-project-dpa-review-v1"),
  agreement: ref,
  checklist: ref,
});
const synthetic = { syntheticOnly: z.literal(true) };
const agreementFile = DpaReviewCandidateInput.shape.agreement.omit({ source: true }).extend({
  ...synthetic, kind: z.literal("dpa-agreement"),
  jurisdiction: DpaReviewCandidateInput.shape.scope.shape.jurisdiction,
});
const checklistFile = DpaReviewCandidateInput.shape.checklist.omit({ source: true }).extend({
  ...synthetic, kind: z.literal("dpa-checklist"),
});

export function isExactDpaReviewCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "dpa-review" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

/** The caller supplies a project already scoped to its isolated synthetic context. */
export async function prepareSyntheticDpaReviewTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string; projectId: string },
  sampleInput: string,
): Promise<z.infer<typeof DpaReviewCandidateInput> | null> {
  try {
    const parsed = request.parse(JSON.parse(sampleInput));
    if (parsed.scope.projectId !== actor.projectId || parsed.agreement.artifactId === parsed.checklist.artifactId ||
        parsed.agreement.versionId === parsed.checklist.versionId) return null;

    const read = async ({ artifactId, versionId, sha256 }: z.infer<typeof ref>): Promise<unknown> => {
      const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, actor.projectId, {
        versionId, expectedSha256: sha256,
      });
      if (metadata.artifactId !== artifactId || metadata.versionId !== versionId || metadata.contentHash !== sha256 ||
          metadata.sizeBytes !== bytes.byteLength || versionContentHash([computeContentHash(bytes)]) !== sha256) {
        throw new Error("S106_SOURCE_MISMATCH");
      }
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    };
    const [documentData, checklistData] = await Promise.all([read(parsed.agreement), read(parsed.checklist)]);
    const agreement = agreementFile.parse(documentData);
    const checklist = checklistFile.parse(checklistData);
    if (agreement.jurisdiction !== parsed.scope.jurisdiction) return null;
    return DpaReviewCandidateInput.parse({
      syntheticOnly: true,
      intent: parsed.intent,
      scope: parsed.scope,
      agreement: { source: { versionId: parsed.agreement.versionId, sha256: parsed.agreement.sha256 }, flows: agreement.flows },
      checklist: { source: { versionId: parsed.checklist.versionId, sha256: parsed.checklist.sha256 }, jurisdiction: checklist.jurisdiction, flows: checklist.flows },
    });
  } catch {
    return null;
  }
}

export async function prepareDpaReviewTrial(
  projectPolicy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  const trusted = await resolveSyntheticTrialActor(projectPolicy, actor);
  return trusted ? await prepareSyntheticDpaReviewTrial(sources, trusted, sampleInput) : null;
}

export function dpaReviewTrialScript(input: z.infer<typeof DpaReviewCandidateInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { compare } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/compare.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'dpa-review-draft.json'), JSON.stringify(compare(input)));",
    "console.log('DPA comparison saved for human review.');",
    "```",
  ].join("\n");
}
