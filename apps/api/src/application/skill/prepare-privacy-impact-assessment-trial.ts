import { isDeepStrictEqual } from "node:util";
import { PrivacyImpactAssessmentCandidateInput, PrivacyImpactAssessmentCandidateOutput } from "@repo/contracts/privacy-impact-assessment-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const candidateDigest = "4a3b4b45b5981d55210311471674e1cb759396aa4f16484bef76c2abd36a5741";
const ref = PrivacyImpactAssessmentCandidateInput.shape.inventory.shape.source.extend({ artifactId: z.string().min(1).max(80) });
const request = PrivacyImpactAssessmentCandidateInput.omit({ inventory: true, checklist: true }).extend({
  compatibility: z.literal("S124-project-privacy-impact-v1"), inventory: ref, checklist: ref,
});
const syntheticOnly = z.literal(true);
const inventoryFile = PrivacyImpactAssessmentCandidateInput.shape.inventory.omit({ source: true }).extend({
  syntheticOnly, kind: z.literal("privacy-field-inventory"), jurisdiction: PrivacyImpactAssessmentCandidateInput.shape.scope.shape.jurisdiction,
});
const checklistFile = PrivacyImpactAssessmentCandidateInput.shape.checklist.omit({ source: true }).extend({
  syntheticOnly, kind: z.literal("privacy-purpose-checklist"),
});

export function isExactPrivacyImpactAssessmentCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "privacy-impact-assessment" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

/** The caller supplies an authorized isolated synthetic project context. */
export async function prepareSyntheticPrivacyImpactAssessmentTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string; projectId: string },
  sampleInput: string,
): Promise<z.infer<typeof PrivacyImpactAssessmentCandidateInput> | null> {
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
        throw new Error("S124_SOURCE_MISMATCH");
      }
      return { raw: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown, source: { versionId, sha256 } };
    };
    const [inventoryArtifact, checklistArtifact] = await Promise.all([read(parsed.inventory), read(parsed.checklist)]);
    const { kind: _inventoryKind, syntheticOnly: _inventorySynthetic, jurisdiction, ...inventory } =
      inventoryFile.parse(inventoryArtifact.raw);
    const { kind: _checklistKind, syntheticOnly: _checklistSynthetic, ...checklist } = checklistFile.parse(checklistArtifact.raw);
    if (inventory.assessmentId !== parsed.scope.assessmentId || jurisdiction !== parsed.scope.jurisdiction) return null;
    return PrivacyImpactAssessmentCandidateInput.parse({
      syntheticOnly: true, intent: parsed.intent, scope: parsed.scope,
      inventory: { ...inventory, source: inventoryArtifact.source },
      checklist: { ...checklist, source: checklistArtifact.source },
    });
  } catch {
    return null;
  }
}

export async function preparePrivacyImpactAssessmentTrial(
  projectPolicy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  const trusted = await resolveSyntheticTrialActor(projectPolicy, actor);
  return trusted ? await prepareSyntheticPrivacyImpactAssessmentTrial(sources, trusted, sampleInput) : null;
}

type TrialInput = z.infer<typeof PrivacyImpactAssessmentCandidateInput>;
type TrialOutput = z.infer<typeof PrivacyImpactAssessmentCandidateOutput>;

export function privacyImpactAssessmentTrialScript(input: TrialInput): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { compare } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/compare.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'privacy-impact-draft.json'), JSON.stringify(compare(input)));",
    "console.log('Privacy scope evidence saved for human review.');",
    "```",
  ].join("\n");
}

export function matchesPrivacyImpactAssessmentDraft(
  input: TrialInput,
  files: readonly { readonly name: string; readonly sizeBytes: number; readonly contentBase64: string }[],
): boolean {
  const [file] = files;
  if (files.length !== 1 || file?.name !== "privacy-impact-draft.json") return false;
  const bytes = Buffer.from(file.contentBase64, "base64");
  if (bytes.length !== file.sizeBytes) return false;
  try {
    const result = PrivacyImpactAssessmentCandidateOutput.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    const { scope, inventory, checklist } = input;
    if (scope.assessmentId !== inventory.assessmentId ||
        !isDeepStrictEqual(result.scope, scope) ||
        !isDeepStrictEqual(result.evidence, { inventory: inventory.source, checklist: checklist.source })) return false;
    const purposes = new Map(checklist.purposes.map(item => [item.purposeId, item]));
    if (purposes.size !== checklist.purposes.length ||
        new Set(inventory.fields.map(item => item.entryId)).size !== inventory.fields.length) return false;
    const overlayMatches = scope.jurisdiction === checklist.jurisdiction;
    const matrix: TrialOutput["matrix"] = overlayMatches ? inventory.fields.map(field => {
      const purpose = field.purposeId !== null ? purposes.get(field.purposeId) : undefined;
      let status: TrialOutput["matrix"][number]["status"];
      if (field.purposeId === null) status = "purpose-unverified";
      else if (!purpose) status = "unknown-purpose";
      else if (!purpose.permittedCategories.includes(field.category)) status = "outside-supplied-scope";
      else if (field.necessity === "unverified") status = "necessity-unverified";
      else if (field.necessity === "optional" && !purpose.allowOptional) status = "optional-outside-supplied-scope";
      else status = "within-supplied-scope";
      return { field, status, purposeAnchor: purpose?.anchor ?? null };
    }) : [];
    const unknownStates = new Set(["purpose-unverified", "unknown-purpose", "necessity-unverified"]);
    const unknownFieldIds = matrix.filter(row => unknownStates.has(row.status)).map(row => row.field.entryId);
    const outside = matrix.some(row => row.status === "outside-supplied-scope" || row.status === "optional-outside-supplied-scope");
    return result.summary === (overlayMatches ? "pending-human-review" : "blocked-overlay") &&
      isDeepStrictEqual(result.matrix, matrix) && isDeepStrictEqual(result.unknownFieldIds, unknownFieldIds) &&
      isDeepStrictEqual(result.validation, { overlayMatches, allFieldsEvaluable: overlayMatches && unknownFieldIds.length === 0 }) &&
      isDeepStrictEqual(result.recommendedActions, [
        ...(!overlayMatches ? ["select-matching-checklist"] : []),
        ...(unknownFieldIds.length ? ["confirm-purpose-and-necessity"] : []),
        ...(outside ? ["review-fields-outside-scope"] : []),
      ]);
  } catch {
    return false;
  }
}
