import { ExecutiveBriefingCandidateInput } from "@repo/contracts/executive-briefing-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const candidateDigest = "144e200d37f50faad2c86b1f75e9e64d38c77790cd06b0b173502958b17c610c";
const Request = ExecutiveBriefingCandidateInput.pick({ question: true, audience: true, lengthBudget: true }).extend({
  compatibility: z.literal("S020-project-preliminary-brief-v1"),
  source: z.object({
    versionId: z.string().regex(/^[A-Za-z0-9_-]{1,160}$/),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
  }).strict(),
});
const FixtureClaim = ExecutiveBriefingCandidateInput.shape.items.element.omit({
  independentSupportCount: true, supportClusterIds: true, overclaimAllowed: true, partialSupportedVersion: true,
}).extend({ allowedAssertion: z.enum(["preliminary", "hypothesis-only", "omit"]) });
const SourceFixture = z.object({
  compatibility: z.literal("S020-synthetic-preliminary-source-v1"),
  items: FixtureClaim.array().min(1).max(120),
  requiredCaveats: ExecutiveBriefingCandidateInput.shape.requiredCaveats,
}).strict();

export function isExactExecutiveBriefingCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "executive-briefing" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

/** Prepares synthetic source material for a preliminary draft. It does not
 * turn versioned project bytes into independently verified evidence. */
export async function prepareExecutiveBriefingTrial(
  policy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  try {
    const parsed = Request.safeParse(JSON.parse(sampleInput));
    if (!parsed.success) return null;
    const scope = await resolveSyntheticTrialActor(policy, actor);
    if (!scope) return null;

    const { source, question, audience, lengthBudget } = parsed.data;
    const { metadata, bytes } = await sources.readCurrentBytes(scope.orgId, scope.userId, scope.projectId, {
      versionId: source.versionId, expectedSha256: source.sha256,
    });
    if (metadata.versionId !== source.versionId || metadata.contentHash !== source.sha256 ||
        metadata.sizeBytes !== bytes.byteLength || bytes.byteLength > 262_144 ||
        versionContentHash([computeContentHash(bytes)]) !== source.sha256) return null;

    const fixture = SourceFixture.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    if (new Set(fixture.items.map(item => item.claimId)).size !== fixture.items.length) return null;
    const input = ExecutiveBriefingCandidateInput.parse({
      mode: "direct-chat", sourceReportRefs: [], requireIndependentSupport: true,
      items: fixture.items.map(item => ({ ...item, independentSupportCount: 0, supportClusterIds: [] })),
      requiredCaveats: fixture.requiredCaveats,
      question, audience, lengthBudget,
    });
    return {
      input,
      source: { projectId: scope.projectId, artifactId: metadata.artifactId, versionId: metadata.versionId, sha256: metadata.contentHash },
    };
  } catch {
    return null;
  }
}
