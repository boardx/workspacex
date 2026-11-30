import { BoundDecisionScreenInput, DecisionScreenSourceTrialRequest, SyntheticDecisionScreenInput } from "@repo/contracts/decision-screen-candidate";
import type { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

const candidateDigest = "c0e3ca4ace2df0ee367e55453a4bfe3f1e944031f6e647644be8e4ae418bf48e";

export function isExactDecisionScreenSourceCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "decision-brief" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

export async function prepareDecisionScreenTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
): Promise<z.infer<typeof BoundDecisionScreenInput> | null> {
  try {
    const request = DecisionScreenSourceTrialRequest.safeParse(JSON.parse(sampleInput));
    if (!request.success) return null;
    const { projectId, source } = request.data;
    const { metadata, bytes } = await sources.readCurrentBytes(actor.orgId, actor.userId, projectId, {
      versionId: source.versionId, expectedSha256: source.sha256,
    });
    if (metadata.versionId !== source.versionId || metadata.contentHash !== source.sha256) return null;

    const budgetFile = SyntheticDecisionScreenInput.safeParse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    if (!budgetFile.success) return null;
    const optionIds = new Set(budgetFile.data.options.map(option => option.optionId));
    if (optionIds.size !== budgetFile.data.options.length || !optionIds.has(budgetFile.data.baselineOptionId)) return null;

    const input = BoundDecisionScreenInput.safeParse({
      ...budgetFile.data,
      source: { projectId, artifactId: metadata.artifactId, versionId: metadata.versionId, sha256: metadata.contentHash },
    });
    return input.success ? input.data : null;
  } catch {
    return null;
  }
}

export function decisionScreenTrialScript(input: z.infer<typeof BoundDecisionScreenInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/screen.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'budget-screen-draft.json'), JSON.stringify(method.screen(input)));",
    "console.log('Budget screening draft saved; risk assessment remains pending.');",
    "```",
  ].join("\n");
}
