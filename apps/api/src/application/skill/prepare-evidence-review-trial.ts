import { z } from "zod";
import { SyntheticEvidenceReviewInput } from "@repo/contracts/evidence-review-candidate";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import { verifyProjectQuote } from "../work-content/verify-project-quote";

export const PROJECT_SOURCE_BYTES = Symbol("ProjectSourceBytes");
const candidateDigest = "692ada5703a9d21c28f8dc0774e7895d6cf1ebe0174564882e01bce190cc3ab6";
const Envelope = SyntheticEvidenceReviewInput.extend({
  compatibility: z.literal("S171-project-evidence-trial-v1"),
  projectId: z.string().regex(/^[A-Za-z0-9_-]{1,160}$/),
  observations: SyntheticEvidenceReviewInput.shape.observations.min(1),
}).strict();

export function isExactEvidenceReviewCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "evidence-review" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

/** Converts user-supplied locators into runner input only after the current source is verified. */
export async function prepareEvidenceReviewTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
  expectedProjectId?: string,
): Promise<z.infer<typeof SyntheticEvidenceReviewInput> | null> {
  let raw: unknown;
  try { raw = JSON.parse(sampleInput); } catch { return null; }
  const envelope = Envelope.safeParse(raw);
  if (!envelope.success || (expectedProjectId !== undefined && envelope.data.projectId !== expectedProjectId)) return null;
  const { projectId, claims, observations } = envelope.data;
  const claimsById = new Map(claims.map(claim => [claim.claimId, claim]));
  if (claimsById.size !== claims.length || new Set(observations.map(item => item.evidenceId)).size !== observations.length) {
    return null;
  }
  const verified = [];
  for (const item of observations) {
    const claim = claimsById.get(item.claimId);
    if (!claim) return null;
    const quote = await verifyProjectQuote(sources, { ...actor, projectId }, {
      claim: { claimId: claim.claimId, text: `${claim.metric} ${claim.scope} ${claim.period} ${claim.value} ${claim.unit}` },
      evidenceId: item.evidenceId, quote: item.quote, versionId: item.source.versionId,
      expectedSha256: item.source.contentHash, anchor: item.source.anchor,
    });
    if (quote.status !== "verified-verbatim") return null;
    verified.push({ evidenceId: quote.evidenceId, claimId: quote.claimId, quote: item.quote, source: quote.source });
  }
  return { syntheticOnly: true, claims, observations: verified };
}

export function evidenceReviewTrialScript(input: z.infer<typeof SyntheticEvidenceReviewInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/review.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'comparison.json'), JSON.stringify(method.review(input)));",
    "```",
  ].join("\n");
}
