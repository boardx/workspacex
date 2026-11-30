import { ContractReviewCandidateInput } from "@repo/contracts/contract-review-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const candidateDigest = "ed5636a836bb995fd74a66cceeb638cb00fc5e4ed45dd5529ab6159dc55de9dd";
const ref = ContractReviewCandidateInput.shape.contract.shape.source.extend({
  artifactId: z.string().min(1).max(80),
});
const request = ContractReviewCandidateInput.omit({ contract: true, playbook: true }).extend({
  compatibility: z.literal("S103-project-contract-review-v1"),
  contract: ref,
  playbook: ref,
});
const synthetic = { syntheticOnly: z.literal(true) };
const contractFile = ContractReviewCandidateInput.shape.contract.omit({ source: true }).extend({
  ...synthetic, kind: z.literal("contract"),
  jurisdiction: ContractReviewCandidateInput.shape.scope.shape.jurisdiction,
});
const playbookFile = ContractReviewCandidateInput.shape.playbook.omit({ source: true }).extend({
  ...synthetic, kind: z.literal("playbook"),
});

export function isExactContractReviewCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "contract-review" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

/** The caller supplies a project already scoped to its isolated synthetic context. */
export async function prepareSyntheticContractReviewTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string; projectId: string },
  sampleInput: string,
): Promise<z.infer<typeof ContractReviewCandidateInput> | null> {
  try {
    const parsed = request.parse(JSON.parse(sampleInput));
    if (parsed.scope.projectId !== actor.projectId || parsed.contract.artifactId === parsed.playbook.artifactId ||
        parsed.contract.versionId === parsed.playbook.versionId) return null;

    const read = async ({ artifactId, versionId, sha256 }: z.infer<typeof ref>): Promise<unknown> => {
      const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, actor.projectId, {
        versionId, expectedSha256: sha256,
      });
      if (metadata.artifactId !== artifactId || metadata.versionId !== versionId || metadata.contentHash !== sha256 ||
          metadata.sizeBytes !== bytes.byteLength || versionContentHash([computeContentHash(bytes)]) !== sha256) {
        throw new Error("S103_SOURCE_MISMATCH");
      }
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    };
    const [documentData, playbookData] = await Promise.all([read(parsed.contract), read(parsed.playbook)]);
    const contract = contractFile.parse(documentData);
    const playbook = playbookFile.parse(playbookData);
    if (contract.jurisdiction !== parsed.scope.jurisdiction) return null;
    return ContractReviewCandidateInput.parse({
      syntheticOnly: true,
      intent: parsed.intent,
      scope: parsed.scope,
      contract: { source: { versionId: parsed.contract.versionId, sha256: parsed.contract.sha256 }, clauses: contract.clauses },
      playbook: { source: { versionId: parsed.playbook.versionId, sha256: parsed.playbook.sha256 }, jurisdiction: playbook.jurisdiction, criteria: playbook.criteria },
    });
  } catch {
    return null;
  }
}

export async function prepareContractReviewTrial(
  projectPolicy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  const trusted = await resolveSyntheticTrialActor(projectPolicy, actor);
  return trusted ? await prepareSyntheticContractReviewTrial(sources, trusted, sampleInput) : null;
}

export function contractReviewTrialScript(input: z.infer<typeof ContractReviewCandidateInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { compare } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/compare.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'contract-review-draft.json'), JSON.stringify(compare(input)));",
    "console.log('Contract comparison saved for human review.');",
    "```",
  ].join("\n");
}
