import { isDeepStrictEqual } from "node:util";
import { DataStoryEvidenceRequest, EvidenceGapStoryInput } from "@repo/contracts/data-storytelling-candidate";
import type { z } from "zod";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import { readCurrentSynthesisGaps } from "./prepare-synthesis-gap-trial";

const candidateDigest = "a8686017adb6c8ba3965134c2ef71151fb194e2adaed2f1a02c319eb0de19f4f";

export function isExactDataStoryEvidenceCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "data-storytelling" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

export async function prepareDataStoryEvidenceTrial(
  deps: Parameters<typeof readCurrentSynthesisGaps>[0],
  actor: Parameters<typeof readCurrentSynthesisGaps>[1],
  sampleInput: string,
): Promise<z.infer<typeof EvidenceGapStoryInput> | null> {
  try {
    const { projectId, review, synthesis, question, audience, locale, format } =
      DataStoryEvidenceRequest.parse(JSON.parse(sampleInput));
    if (review.trialRunId === synthesis.trialRunId) return null;
    const result = await readCurrentSynthesisGaps(deps, actor, projectId, {
      trialRunId: synthesis.trialRunId, versionId: synthesis.versionId, expectedSha256: synthesis.sha256,
    });
    if (!result || !isDeepStrictEqual(result.receipt, synthesis) || !isDeepStrictEqual(result.report.upstream, review)) return null;
    return EvidenceGapStoryInput.parse({
      scope: "synthetic-linked-evidence-gap", projectId, question, audience, locale, format,
      upstream: { S171: result.report.upstream, S063: result.receipt },
      unansweredQuestionIds: result.report.unansweredQuestions.map(question => question.questionId),
    });
  } catch {
    return null;
  }
}

export function dataStoryEvidenceTrialScript(input: z.infer<typeof EvidenceGapStoryInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { draft } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/story.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'data-story-evidence-gap-draft.json'), JSON.stringify(draft(input)));",
    "console.log('Evidence gaps prepared for human review.');",
    "```",
  ].join("\n");
}
