import { SyntheticRiskObservationFile, W009RiskPreparationInput, W009RiskPreparationRequest } from "@repo/contracts/w009-risk-preparation";
import type { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import { readCurrentDecisionScreenDraft } from "./prepare-decision-screen-trial";

const candidateDigest = "0c305c0f034dc9cd06bcee9b70e3813faf417490b2d3608539822db0c48c79a3";

export function isExactW009RiskPreparation(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "risk-assessment" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

export async function prepareW009RiskTrial(
  deps: Parameters<typeof readCurrentDecisionScreenDraft>[0],
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
): Promise<z.infer<typeof W009RiskPreparationInput> | null> {
  try {
    const request = W009RiskPreparationRequest.safeParse(JSON.parse(sampleInput));
    if (!request.success) return null;
    const { projectId, budgetReceipt, riskSource } = request.data;
    const budget = await readCurrentDecisionScreenDraft(deps, { ...actor, projectId }, budgetReceipt);
    if (budget?.draft.status !== "provisional-pending-risk" ||
        budget.draft.survivors.some(option => option.constraintSatisfied !== true)) return null;

    const { metadata, bytes } = await deps.sources.readCurrentBytes(actor.orgId, actor.userId, projectId, {
      versionId: riskSource.versionId, expectedSha256: riskSource.sha256,
    });
    if (metadata.versionId !== riskSource.versionId || metadata.contentHash !== riskSource.sha256) return null;
    const evidence = SyntheticRiskObservationFile.safeParse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    if (!evidence.success || evidence.data.budgetArtifactSha256 !== budgetReceipt.expectedSha256) return null;

    const optionIds = budget.draft.survivors.map(option => option.optionId);
    const survivors = new Set(optionIds);
    const observations = evidence.data.observations;
    if (survivors.size !== optionIds.length ||
        observations.some(item => !survivors.has(item.optionId)) ||
        new Set(observations.map(item => item.observationId)).size !== observations.length) return null;

    const input = W009RiskPreparationInput.safeParse({
      projectId, budgetReceipt,
      budgetSource: {
        artifactId: budget.draft.source.artifactId, versionId: budget.draft.source.versionId, sha256: budget.draft.source.sha256,
      },
      riskSource: { artifactId: metadata.artifactId, versionId: metadata.versionId, sha256: metadata.contentHash },
      optionIds, observations,
    });
    return input.success ? input.data : null;
  } catch {
    return null;
  }
}

export function w009RiskTrialScript(input: z.infer<typeof W009RiskPreparationInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/prepare.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'risk-evidence-preparation.json'), JSON.stringify(method.prepare(input)));",
    "console.log('Risk evidence prepared; reviewed S171 report required.');",
    "```",
  ].join("\n");
}
