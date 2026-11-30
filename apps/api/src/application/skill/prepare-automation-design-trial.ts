import {
  BoundAutomationDesignInput, AutomationDesignSourceRequest, AutomationDecisionSource, AutomationOutlineSource,
} from "@repo/contracts/automation-design-candidate";
import type { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

const candidateDigest = "794c10a355672c4d18dc3d444c2a32b37e43e6ebdf154d2604699ba9d91e0db9";
type SourceRef = z.infer<typeof AutomationDesignSourceRequest>["outline"];

export function isExactAutomationDesignSourceCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "automation-design" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

export async function prepareAutomationDesignTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
): Promise<z.infer<typeof BoundAutomationDesignInput> | null> {
  try {
    const request = AutomationDesignSourceRequest.parse(JSON.parse(sampleInput));
    const { projectId } = request;
    const read = async (ref: SourceRef) => {
      const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, projectId, {
        versionId: ref.versionId, expectedSha256: ref.sha256,
      });
      if (bytes.length > 262144 || bytes.length !== metadata.sizeBytes ||
          metadata.versionId !== ref.versionId || metadata.contentHash !== ref.sha256 ||
          versionContentHash([computeContentHash(bytes)]) !== ref.sha256) throw new Error("Governance source mismatch");
      return {
        source: { ...ref, artifactId: metadata.artifactId },
        raw: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown,
      };
    };
    const [outline, ...decisions] = await Promise.all([read(request.outline), ...request.decisions.map(read)]);
    const artifactIds = [outline.source.artifactId, ...decisions.map(item => item.source.artifactId)];
    if (new Set(artifactIds).size !== artifactIds.length) return null;
    const proposal = AutomationOutlineSource.parse(outline.raw);
    const cited = new Set(proposal.steps.map(step => step.decisionId).filter(id => id !== null));
    const references = decisions.map(item => AutomationDecisionSource.parse(item.raw));
    if (references.some(item => !cited.has(item.decisionId))) return null;
    const byId = new Map(references.map(({ kind: _kind, syntheticOnly: _syntheticOnly, ...record }) => [record.decisionId, record]));
    if (byId.size !== references.length) return null;
    return BoundAutomationDesignInput.parse({
      syntheticOnly: true, scope: "human-governance-draft", proposalSha256: outline.source.sha256,
      steps: proposal.steps.map(({ decisionId, ...step }) => ({
        ...step, decision: decisionId === null ? null : byId.get(decisionId) ?? null,
      })),
      sources: { projectId, outline: outline.source, decisions: decisions.map(item => item.source) },
    });
  } catch {
    return null;
  }
}

export function automationDesignTrialScript(input: z.infer<typeof BoundAutomationDesignInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { outline } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/outline.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'automation-governance-draft.json'), JSON.stringify(outline(input)));",
    "console.log('Automation governance draft prepared for human review.');",
    "```",
  ].join("\n");
}
