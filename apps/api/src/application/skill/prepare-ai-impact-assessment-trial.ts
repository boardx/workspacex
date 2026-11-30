import { isDeepStrictEqual } from "node:util";
import { AiImpactAssessmentCandidateInput, AiImpactAssessmentCandidateOutput } from "@repo/contracts/ai-impact-assessment-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const candidateDigest = "c891e0dbcd84ab3aa379b779634bb07cccdeace8e683929004ce09846e4ee5e2";
const ref = AiImpactAssessmentCandidateInput.shape.inventory.shape.source.extend({ artifactId: z.string().min(1).max(80) });
const request = AiImpactAssessmentCandidateInput.omit({ inventory: true, checklist: true }).extend({
  compatibility: z.literal("S125-project-ai-impact-v1"), inventory: ref, checklist: ref,
});
const syntheticOnly = z.literal(true);
const inventoryFile = AiImpactAssessmentCandidateInput.shape.inventory.omit({ source: true }).extend({
  syntheticOnly, kind: z.literal("ai-system-inventory"), jurisdiction: AiImpactAssessmentCandidateInput.shape.scope.shape.jurisdiction,
});
const checklistFile = AiImpactAssessmentCandidateInput.shape.checklist.omit({ source: true }).extend({
  syntheticOnly, kind: z.literal("ai-impact-checklist"),
});

export function isExactAiImpactAssessmentCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "ai-impact-assessment" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

/** The caller supplies an authorized isolated synthetic project context. */
export async function prepareSyntheticAiImpactAssessmentTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string; projectId: string },
  sampleInput: string,
): Promise<z.infer<typeof AiImpactAssessmentCandidateInput> | null> {
  try {
    const parsed = request.parse(JSON.parse(sampleInput));
    if (parsed.scope.projectId !== actor.projectId || parsed.inventory.artifactId === parsed.checklist.artifactId ||
        parsed.inventory.versionId === parsed.checklist.versionId) return null;
    const read = async ({ artifactId, versionId, sha256 }: z.infer<typeof ref>) => {
      const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, actor.projectId, {
        versionId, expectedSha256: sha256,
      });
      if (metadata.artifactId !== artifactId || metadata.versionId !== versionId || metadata.contentHash !== sha256 ||
          metadata.sizeBytes !== bytes.byteLength || versionContentHash([computeContentHash(bytes)]) !== sha256) {
        throw new Error("S125_SOURCE_MISMATCH");
      }
      return { raw: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown, source: { versionId, sha256 } };
    };
    const [inventoryArtifact, checklistArtifact] = await Promise.all([read(parsed.inventory), read(parsed.checklist)]);
    const { kind: _inventoryKind, syntheticOnly: _inventorySynthetic, jurisdiction, ...inventory } =
      inventoryFile.parse(inventoryArtifact.raw);
    const { kind: _checklistKind, syntheticOnly: _checklistSynthetic, ...checklist } = checklistFile.parse(checklistArtifact.raw);
    if (inventory.systemId !== parsed.scope.systemId || jurisdiction !== parsed.scope.jurisdiction) return null;
    return AiImpactAssessmentCandidateInput.parse({
      syntheticOnly: true, intent: parsed.intent, scope: parsed.scope,
      inventory: { ...inventory, source: inventoryArtifact.source },
      checklist: { ...checklist, source: checklistArtifact.source },
    });
  } catch {
    return null;
  }
}

export async function prepareAiImpactAssessmentTrial(
  projectPolicy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  const trusted = await resolveSyntheticTrialActor(projectPolicy, actor);
  return trusted ? await prepareSyntheticAiImpactAssessmentTrial(sources, trusted, sampleInput) : null;
}

type TrialInput = z.infer<typeof AiImpactAssessmentCandidateInput>;
type TrialOutput = z.infer<typeof AiImpactAssessmentCandidateOutput>;

export function aiImpactAssessmentTrialScript(input: TrialInput): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { assess } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/assess.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'ai-impact-draft.json'), JSON.stringify(assess(input)));",
    "console.log('AI impact evidence saved for human review.');",
    "```",
  ].join("\n");
}

export function matchesAiImpactAssessmentDraft(
  input: TrialInput,
  files: readonly { readonly name: string; readonly sizeBytes: number; readonly contentBase64: string }[],
): boolean {
  const [file] = files;
  if (files.length !== 1 || file?.name !== "ai-impact-draft.json") return false;
  const bytes = Buffer.from(file.contentBase64, "base64");
  if (bytes.length !== file.sizeBytes) return false;
  try {
    const result = AiImpactAssessmentCandidateOutput.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    const { scope, inventory, checklist } = input;
    if (scope.systemId !== inventory.systemId || inventory.source.versionId === checklist.source.versionId ||
        !isDeepStrictEqual(result.scope, scope) ||
        !isDeepStrictEqual(result.evidence, { inventory: inventory.source, checklist: checklist.source })) return false;

    const overlayMatches = scope.jurisdiction === checklist.jurisdiction;
    if (overlayMatches && (
      new Set(inventory.observations.map(item => item.anchor)).size !== inventory.observations.length ||
      new Set(checklist.rules.map(rule => rule.check)).size !== checklist.rules.length ||
      checklist.rules.some(rule => new Set(rule.when).size !== rule.when.length)
    )) return false;

    const matrix: TrialOutput["matrix"] = overlayMatches ? checklist.rules.map(rule => {
      const traits = rule.when.map(trait => inventory.traits[trait]);
      const applicable = traits.every(value => value === true);
      const evidence = applicable ? inventory.observations.filter(item => item.check === rule.check) : [];
      const hasControl = evidence.some(item => item.finding === "documented");
      const hasGap = evidence.some(item => item.finding === "gap");
      let status: TrialOutput["matrix"][number]["status"];
      if (traits.includes(false)) status = "out-of-supplied-scope";
      else if (!applicable) status = "applicability-unknown";
      else if (hasControl && hasGap) status = "conflicting-evidence";
      else if (hasControl) status = "documented-control";
      else if (hasGap) status = "documented-gap";
      else status = "evidence-missing";
      return { check: rule.check, ruleAnchor: rule.anchor, status, evidenceAnchors: evidence.map(item => item.anchor) };
    }) : [];
    const unknownStates = new Set(["applicability-unknown", "evidence-missing", "conflicting-evidence"]);
    const unknowns = matrix.filter(row => unknownStates.has(row.status)).map(row => row.check);
    const gaps = matrix.filter(row => row.status === "documented-gap" || row.status === "conflicting-evidence");
    return result.summary === (overlayMatches ? "pending-human-review" : "blocked-overlay") &&
      isDeepStrictEqual(result.matrix, matrix) && isDeepStrictEqual(result.unknowns, unknowns) &&
      isDeepStrictEqual(result.riskFlags, gaps.map(row => row.check)) &&
      isDeepStrictEqual(result.validation, { overlayMatches, allApplicableChecksEvaluable: overlayMatches && !unknowns.length }) &&
      isDeepStrictEqual(result.recommendedActions, [
        ...(!overlayMatches ? ["select-matching-checklist"] : []),
        ...(unknowns.length ? ["resolve-missing-or-conflicting-evidence"] : []),
        ...(matrix.some(row => row.status === "documented-gap") ? ["review-documented-gaps"] : []),
      ]);
  } catch {
    return false;
  }
}
