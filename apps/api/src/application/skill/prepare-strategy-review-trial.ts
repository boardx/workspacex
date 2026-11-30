import {
  StrategyBudgetFixture, StrategyHeadcountFixture, StrategyReviewCandidateInput, StrategyReviewFixture,
} from "@repo/contracts/strategy-review-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const locator = StrategyReviewCandidateInput.shape.source.omit({ artifactId: true });
const Request = z.object({
  compatibility: z.literal("S195-project-strategy-review-v1"),
  strategy: locator, budget: locator.optional(), headcount: locator.optional(),
}).strict();

export function isExactStrategyReviewCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "strategy-review" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === "7cc7cd1c28c75c3de3b2e8f80ff1d5b6790f3600b05bca81fdfcc4b0653fa8ac";
}

/** Fixture allocations retain the original dimension-specific access check.
 * Missing or inaccessible allocations do not establish a quantitative gap. */
export async function prepareStrategyReviewTrial(
  policy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  try {
    const request = Request.safeParse(JSON.parse(sampleInput));
    if (!request.success) return null;
    const scope = await resolveSyntheticTrialActor(policy, actor);
    if (!scope) return null;

    const read = async (ref: z.infer<typeof locator>) => {
      const { metadata, bytes } = await sources.readCurrentBytes(scope.orgId, scope.userId, scope.projectId, {
        versionId: ref.versionId, expectedSha256: ref.sha256,
      });
      if (metadata.versionId !== ref.versionId || metadata.contentHash !== ref.sha256 ||
          metadata.sizeBytes !== bytes.byteLength || bytes.byteLength > 262_144 ||
          versionContentHash([computeContentHash(bytes)]) !== ref.sha256) throw new Error("invalid strategy source");
      return {
        raw: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown,
        source: { artifactId: metadata.artifactId, versionId: metadata.versionId, sha256: metadata.contentHash },
      };
    };

    const strategy = await read(request.data.strategy);
    const material = StrategyReviewFixture.parse(strategy.raw);
    const optional = async <Output extends object>(ref: z.infer<typeof locator> | undefined, schema: z.ZodType<Output>) => {
      if (!ref) return undefined;
      try {
        const snapshot = await read(ref);
        if (snapshot.source.artifactId === strategy.source.artifactId) return undefined;
        return { ...schema.parse(snapshot.raw), source: snapshot.source };
      } catch {
        return undefined;
      }
    };
    const [budget, headcount] = await Promise.all([
      optional(request.data.budget, StrategyBudgetFixture),
      optional(request.data.headcount, StrategyHeadcountFixture),
    ]);
    if (budget && headcount && budget.source.artifactId === headcount.source.artifactId) return null;
    return StrategyReviewCandidateInput.parse({
      syntheticOnly: true, strategy: material, source: strategy.source,
      ...(budget ? { budget } : {}), ...(headcount ? { headcount } : {}),
    });
  } catch {
    return null;
  }
}
