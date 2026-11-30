import { createHash } from "node:crypto";
import { SyntheticEvidenceReviewInput, SyntheticEvidenceReviewOutput } from "@repo/contracts/evidence-review-candidate";
import { SynthesisGapInput, SynthesisGapOutput, SynthesisGapTrialRequest } from "@repo/contracts/synthesis-gap-candidate";
import type { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { AgentRunStore, PinnedSkillContent } from "../agent-run/ports";
import type { ObjectStore } from "../artifact/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import { isExactEvidenceReviewCandidate, prepareEvidenceReviewTrial } from "./prepare-evidence-review-trial";
import type { SkillTrialRunStore } from "./trial-run-async-ports";

const candidateDigest = "191cf54df6fb02b1299926e485b4c0119a1c34edfcf7659c915843b79a25965f";

export function isExactSynthesisGapCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "research-synthesis" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

function descriptiveRelation(claim: z.infer<typeof SyntheticEvidenceReviewInput>["claims"][number], quote: string) {
  const record = /^metric=([a-zA-Z0-9_-]{1,80}); scope=([a-zA-Z0-9_-]{1,80}); period=([a-zA-Z0-9_-]{1,80}); unit=([a-zA-Z0-9_-]{1,80}); value=(-?(?:0|[1-9][0-9]*))$/u.exec(quote);
  if (!record || record[0] !== quote || !Number.isSafeInteger(Number(record[5]))) return null;
  const [, metric, scope, period, unit, value] = record;
  if (metric !== claim.metric || scope !== claim.scope || period !== claim.period || unit !== claim.unit) return "irrelevant";
  return Number(value) === claim.value ? "supports" : "contradicts";
}

export async function prepareSynthesisGapTrial(deps: {
  sources: CurrentProjectSourceBytes;
  store: Pick<SkillTrialRunStore, "findForActor">;
  runs: Pick<AgentRunStore, "readPinnedSkills">;
  objects: Pick<ObjectStore, "get">;
}, actor: { orgId: OrgId; userId: string }, sampleInput: string): Promise<z.infer<typeof SynthesisGapInput> | null> {
  let raw: unknown;
  try { raw = JSON.parse(sampleInput); } catch { return null; }
  const request = SynthesisGapTrialRequest.safeParse(raw);
  if (!request.success) return null;
  const { projectId, reviewTrialRunId, reviewVersionId, expectedSha256 } = request.data;
  const row = await deps.store.findForActor({ orgId: actor.orgId, actorId: actor.userId, id: reviewTrialRunId });
  if (row?.status !== "succeeded" || row.id !== reviewTrialRunId || row.actorId !== actor.userId ||
      row.versionId !== reviewVersionId || row.artifacts.length !== 1) return null;
  const [review, ...extra] = await deps.runs.readPinnedSkills(actor.orgId, [row.versionId]);
  if (!review || extra.length || review.versionId !== row.versionId || !isExactEvidenceReviewCandidate(review)) return null;
  const prepared = await prepareEvidenceReviewTrial(deps.sources, actor, row.sampleInput, projectId);
  if (!prepared) return null;
  const file = row.artifacts[0]!;
  if (file.name !== "comparison.json" || file.objectKey !== `skill-trial-runs/${row.id}/comparison.json` ||
      file.sizeBytes < 1 || file.sizeBytes > 262144) return null;
  const bytes = await deps.objects.get(file.objectKey);
  if (!bytes || bytes.length !== file.sizeBytes || bytes.length > 262144 ||
      createHash("sha256").update(bytes).digest("hex") !== expectedSha256) return null;
  let report: unknown;
  try { report = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); } catch { return null; }
  const parsed = SyntheticEvidenceReviewOutput.safeParse(report);
  if (!parsed.success) return null;
  const claimIds = prepared.claims.map(claim => claim.claimId);
  if (parsed.data.claims.length !== claimIds.length || parsed.data.claims.some((claim, index) => {
    if (claim.claimId !== claimIds[index]) return true;
    const observations = prepared.observations.filter(observation => observation.claimId === claim.claimId);
    return claim.links.length !== observations.length || claim.links.some((link, linkIndex) => {
      const expected = observations[linkIndex]!;
      return link.evidenceId !== expected.evidenceId || link.quote !== expected.quote ||
        link.relation !== descriptiveRelation(prepared.claims[index]!, expected.quote) ||
        JSON.stringify(link.source) !== JSON.stringify(expected.source);
    });
  })) return null;

  return { upstream: { trialRunId: row.id, versionId: row.versionId, sha256: expectedSha256 }, claimIds };
}

export function synthesisGapTrialScript(input: z.infer<typeof SynthesisGapInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/gaps.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'evidence-gaps.json'), JSON.stringify(method.gaps(input)));",
    "```",
  ].join("\n");
}

export async function readCurrentSynthesisGaps(
  deps: Parameters<typeof prepareSynthesisGapTrial>[0],
  actor: Parameters<typeof prepareSynthesisGapTrial>[1],
  projectId: string,
  locator: { trialRunId: string; versionId: string; expectedSha256: string },
) {
  const row = await deps.store.findForActor({ orgId: actor.orgId, actorId: actor.userId, id: locator.trialRunId });
  if (row?.status !== "succeeded" || row.id !== locator.trialRunId || row.actorId !== actor.userId ||
      row.versionId !== locator.versionId || row.artifacts.length !== 1) return null;
  const [skill, ...extra] = await deps.runs.readPinnedSkills(actor.orgId, [row.versionId]);
  if (!skill || extra.length || skill.versionId !== row.versionId || !isExactSynthesisGapCandidate(skill)) return null;
  let request: unknown;
  try { request = JSON.parse(row.sampleInput); } catch { return null; }
  const gapRequest = SynthesisGapTrialRequest.safeParse(request);
  if (!gapRequest.success || gapRequest.data.projectId !== projectId) return null;
  const binding = await prepareSynthesisGapTrial(deps, actor, row.sampleInput);
  if (!binding) return null;
  const artifact = row.artifacts[0]!;
  if (artifact.name !== "evidence-gaps.json" || artifact.objectKey !== `skill-trial-runs/${row.id}/evidence-gaps.json`) return null;
  const bytes = await deps.objects.get(artifact.objectKey);
  if (!bytes || bytes.length !== artifact.sizeBytes || bytes.length > 262144 ||
      createHash("sha256").update(bytes).digest("hex") !== locator.expectedSha256) return null;
  let raw: unknown;
  try { raw = JSON.parse(Buffer.from(bytes).toString("utf8")); } catch { return null; }
  const output = SynthesisGapOutput.safeParse(raw);
  if (!output.success ||
      JSON.stringify(output.data.upstream) !== JSON.stringify(binding.upstream) ||
      JSON.stringify(output.data.unansweredQuestions.map(question => question.questionId)) !== JSON.stringify(binding.claimIds)) {
    return null;
  }
  return {
    receipt: { trialRunId: row.id, versionId: row.versionId, sha256: locator.expectedSha256 },
    report: output.data,
  };
}
