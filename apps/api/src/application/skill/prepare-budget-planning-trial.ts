import {
  BoundBudgetPlanningInput, BudgetPlanningSourceRequest, BudgetCapSource, BudgetAllocationSource,
} from "@repo/contracts/budget-planning-candidate";
import type { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

const candidateDigest = "a2a41d0adb7b89e0c9c2bef39f4ea19d5468f5e51dc5909b19c464872106bd12";
type SourceRef = z.infer<typeof BudgetPlanningSourceRequest>["caps"];

export function isExactBudgetPlanningSourceCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "budget-planning" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

export async function prepareBudgetPlanningTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
): Promise<z.infer<typeof BoundBudgetPlanningInput> | null> {
  try {
    const request = BudgetPlanningSourceRequest.parse(JSON.parse(sampleInput));
    const { projectId } = request;
    const read = async (ref: SourceRef) => {
      const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, projectId, {
        versionId: ref.versionId, expectedSha256: ref.sha256,
      });
      if (bytes.length > 262144 || bytes.length !== metadata.sizeBytes ||
          metadata.versionId !== ref.versionId || metadata.contentHash !== ref.sha256 ||
          versionContentHash([computeContentHash(bytes)]) !== ref.sha256) throw new Error("Budget source mismatch");
      return {
        source: { ...ref, artifactId: metadata.artifactId },
        raw: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown,
      };
    };
    const [caps, allocations] = await Promise.all([read(request.caps), read(request.allocations)]);
    if (caps.source.artifactId === allocations.source.artifactId) return null;
    const capData = BudgetCapSource.parse(caps.raw);
    const allocationData = BudgetAllocationSource.parse(allocations.raw);
    const { month, currency, planCap, centers } = capData;
    if (allocationData.currency !== currency || allocationData.month !== month) return null;
    return BoundBudgetPlanningInput.parse({
      syntheticOnly: true, month, currency, planCap, centers, allocations: allocationData.allocations,
      sources: { projectId, caps: caps.source, allocations: allocations.source },
    });
  } catch {
    return null;
  }
}

export function budgetPlanningTrialScript(input: z.infer<typeof BoundBudgetPlanningInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { plan } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/plan.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'budget-allocation-draft.json'), JSON.stringify(plan(input)));",
    "console.log('Budget allocation draft prepared for human review.');",
    "```",
  ].join("\n");
}
