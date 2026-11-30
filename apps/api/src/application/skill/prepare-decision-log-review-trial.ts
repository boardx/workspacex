import { DecisionLogReviewCandidateInput, DecisionLogReviewCandidateOutput, DecisionLogReviewFixture } from "@repo/contracts/decision-log-review-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const Request = z.object({
  compatibility: z.literal("S197-project-decision-review-v1"),
  source: DecisionLogReviewCandidateInput.shape.source.omit({ artifactId: true }),
}).strict();

export function isExactDecisionLogReviewCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "decision-logging" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === "679db66358d4f27a137ba995d36bbd054e55a73f8b4a45f7dcbd787c4c4bc12f";
}

/** Read a current synthetic decision-log index without interpreting any event as having occurred. */
export async function prepareDecisionLogReviewTrial(
  policy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
  now: () => Date,
) {
  try {
    const parsed = Request.safeParse(JSON.parse(sampleInput));
    if (!parsed.success) return null;
    const scope = await resolveSyntheticTrialActor(policy, actor);
    if (!scope) return null;

    const { source } = parsed.data;
    const { bytes, metadata } = await sources.readCurrentBytes(scope.orgId, scope.userId, scope.projectId, {
      versionId: source.versionId, expectedSha256: source.sha256,
    });
    if (metadata.versionId !== source.versionId || metadata.contentHash !== source.sha256 ||
        metadata.sizeBytes !== bytes.byteLength || bytes.byteLength > 262_144 ||
        versionContentHash([computeContentHash(bytes)]) !== source.sha256) return null;

    const fixture = DecisionLogReviewFixture.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    return DecisionLogReviewCandidateInput.parse({
      ...fixture, syntheticOnly: true, mode: "review-due", asOf: now().toISOString().slice(0, 10),
      source: { ...source, artifactId: metadata.artifactId },
    });
  } catch {
    return null;
  }
}

type Prepared = NonNullable<Awaited<ReturnType<typeof prepareDecisionLogReviewTrial>>>;
const draftFile = "decision-log-review-draft.json";

export function decisionLogReviewTrialScript(prepared: Prepared): string {
  const payload = Buffer.from(JSON.stringify(prepared)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { review } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/review.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    `fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, '${draftFile}'), JSON.stringify(review(input)));`,
    "console.log('Decision log review list saved for review.');",
    "```",
  ].join("\n");
}

export function matchesDecisionLogReviewDraft(
  prepared: Prepared,
  files: readonly { name: string; contentBase64: string }[],
): boolean {
  if (files.length !== 1 || files[0]?.name !== draftFile) return false;
  try {
    const output = DecisionLogReviewCandidateOutput.parse(
      JSON.parse(Buffer.from(files[0].contentBase64, "base64").toString("utf8")),
    );
    const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
    const { entries, asOf, source } = prepared;
    if (!output.ok || output.asOf !== asOf || !same(output.source, source) ||
        new Set(entries.map(entry => entry.entryId)).size !== entries.length ||
        entries.some(entry => entry.decidedAt > asOf ||
          (entry.reviewTrigger?.kind === "date" && entry.reviewTrigger.value < entry.decidedAt))) return false;

    const active = entries.filter(entry => entry.status === "active");
    const expectedDue = active.flatMap(({ entryId, reviewTrigger }) =>
      reviewTrigger?.kind === "date" && reviewTrigger.value <= asOf
        ? [{ entryId, dueBecause: "date-passed", since: reviewTrigger.value }] : [],
    );
    const expectedUnknown = active.flatMap(({ entryId, reviewTrigger }) =>
      reviewTrigger?.kind === "date" ? [] : [{ entryId, reason: reviewTrigger ? "event-not-verified" : "trigger-missing" }],
    );
    return same(output.reviewDue, expectedDue) && same(output.notEvaluated, expectedUnknown);
  } catch {
    return false;
  }
}
