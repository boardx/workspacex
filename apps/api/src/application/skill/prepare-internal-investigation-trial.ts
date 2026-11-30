import { isDeepStrictEqual } from "node:util";
import { InternalInvestigationCandidateInput, InternalInvestigationCandidateOutput } from "@repo/contracts/internal-investigation-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const candidateDigest = "3d3dcc59de11647342a3cce70f90d452ac046986a31f78b624096bd8d6b88bab";
const ref = InternalInvestigationCandidateInput.shape.plan.shape.source.extend({ artifactId: z.string().min(1).max(80) });
const request = InternalInvestigationCandidateInput.omit({ plan: true, evidenceIndex: true }).extend({
  compatibility: z.literal("S118-project-investigation-evidence-v1"), plan: ref, evidenceIndex: ref,
});
const syntheticOnly = z.literal(true);
const planFile = InternalInvestigationCandidateInput.shape.plan.omit({ source: true }).extend({
  syntheticOnly, kind: z.literal("investigation-plan"),
});
const statement = InternalInvestigationCandidateInput.shape.evidenceIndex.shape.entries.element;
const entry = statement.pick({ issueId: true, anchor: true }).extend({ source: ref });
const evidenceFile = z.object({
  syntheticOnly, kind: z.literal("investigation-evidence-index"), plan: ref, entries: z.array(entry).max(60),
}).strict();
const statementFile = statement.omit({ source: true }).extend({
  syntheticOnly, kind: z.literal("investigation-evidence-statement"), investigationId: InternalInvestigationCandidateInput.shape.scope.shape.investigationId,
});
const coordinate = ({ versionId, sha256 }: z.infer<typeof ref>) => ({ versionId, sha256 });

export function isExactInternalInvestigationCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "internal-investigation" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

/** The caller supplies an authorized isolated synthetic project context. */
export async function prepareSyntheticInternalInvestigationTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string; projectId: string },
  sampleInput: string,
): Promise<z.infer<typeof InternalInvestigationCandidateInput> | null> {
  try {
    const parsed = request.parse(JSON.parse(sampleInput));
    if (parsed.scope.projectId !== actor.projectId || parsed.plan.artifactId === parsed.evidenceIndex.artifactId ||
        parsed.plan.versionId === parsed.evidenceIndex.versionId) return null;
    const read = async ({ artifactId, versionId, sha256 }: z.infer<typeof ref>): Promise<unknown> => {
      const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, actor.projectId, {
        versionId, expectedSha256: sha256,
      });
      if (metadata.artifactId !== artifactId || metadata.versionId !== versionId || metadata.contentHash !== sha256 ||
          metadata.sizeBytes !== bytes.byteLength || versionContentHash([computeContentHash(bytes)]) !== sha256) {
        throw new Error("S118_SOURCE_MISMATCH");
      }
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    };
    const [planData, evidenceData] = await Promise.all([read(parsed.plan), read(parsed.evidenceIndex)]);
    const plan = planFile.parse(planData);
    const index = evidenceFile.parse(evidenceData);
    if (plan.investigationId !== parsed.scope.investigationId || index.plan.artifactId !== parsed.plan.artifactId ||
        index.plan.versionId !== parsed.plan.versionId || index.plan.sha256 !== parsed.plan.sha256) return null;

    const statements: z.infer<typeof statement>[] = [];
    const issueIds = new Set(plan.issues.map(item => item.issueId));
    if (issueIds.size !== plan.issues.length) return null;
    const seenVersions = new Set<string>();
    for (const item of index.entries) {
      if (!issueIds.has(item.issueId) || seenVersions.has(item.source.versionId)) return null;
      seenVersions.add(item.source.versionId);
      const { kind: _kind, syntheticOnly: _synthetic, investigationId, ...fields } = statementFile.parse(await read(item.source));
      if (investigationId !== plan.investigationId || fields.issueId !== item.issueId || fields.anchor !== item.anchor) return null;
      statements.push({ ...fields, source: coordinate(item.source) });
    }
    return InternalInvestigationCandidateInput.parse({
      syntheticOnly: true, intent: parsed.intent, scope: parsed.scope,
      plan: { source: coordinate(parsed.plan), investigationId: plan.investigationId, jurisdiction: plan.jurisdiction, issues: plan.issues },
      evidenceIndex: { source: coordinate(parsed.evidenceIndex), entries: statements },
    });
  } catch {
    return null;
  }
}

export async function prepareInternalInvestigationTrial(
  projectPolicy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  const trusted = await resolveSyntheticTrialActor(projectPolicy, actor);
  return trusted ? await prepareSyntheticInternalInvestigationTrial(sources, trusted, sampleInput) : null;
}

type TrialInput = z.infer<typeof InternalInvestigationCandidateInput>;
type TrialOutput = z.infer<typeof InternalInvestigationCandidateOutput>;

export function internalInvestigationTrialScript(input: TrialInput): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { organize } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/organize.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'investigation-evidence-draft.json'), JSON.stringify(organize(input)));",
    "console.log('Investigation evidence saved for human review.');",
    "```",
  ].join("\n");
}

export function matchesInternalInvestigationDraft(
  input: TrialInput,
  files: readonly { readonly name: string; readonly sizeBytes: number; readonly contentBase64: string }[],
): boolean {
  const [file] = files;
  if (files.length !== 1 || file?.name !== "investigation-evidence-draft.json") return false;
  const bytes = Buffer.from(file.contentBase64, "base64");
  if (bytes.length !== file.sizeBytes) return false;
  try {
    const result = InternalInvestigationCandidateOutput.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    const { scope, plan, evidenceIndex } = input;
    if (scope.investigationId !== plan.investigationId ||
        !isDeepStrictEqual(result.scope, scope) ||
        !isDeepStrictEqual(result.sourceRefs, { plan: plan.source, evidenceIndex: evidenceIndex.source })) return false;
    const ids = new Set(plan.issues.map(item => item.issueId));
    const keys = new Set(evidenceIndex.entries.map(item => JSON.stringify([item.issueId, item.source.versionId, item.anchor])));
    if (ids.size !== plan.issues.length || keys.size !== evidenceIndex.entries.length ||
        evidenceIndex.entries.some(item => !ids.has(item.issueId))) return false;
    const overlayMatches = scope.jurisdiction === plan.jurisdiction;
    const matrix: TrialOutput["matrix"] = overlayMatches ? plan.issues.map(issue => {
      const entries = evidenceIndex.entries.filter(item => item.issueId === issue.issueId);
      const eligible = entries.filter(item => item.custody === "documented");
      const excludedUnverified = entries.filter(item => item.custody === "unverified")
        .map(({ relation: _relation, ...item }) => item);
      const supporting = new Set(eligible.flatMap(item => item.relation === "supports" ? [item.originRef] : [])).size;
      const contradicting = new Set(eligible.flatMap(item => item.relation === "contradicts" ? [item.originRef] : [])).size;
      const status = supporting > 0 && contradicting > 0 ? "mixed"
        : supporting > 0 ? "supporting-only" : contradicting > 0 ? "contradicting-only"
        : eligible.length ? "context-only" : "no-eligible-evidence";
      return { ...issue, status, eligible, excludedUnverified, originCounts: { supporting, contradicting } };
    }) : [];
    return result.summary === (overlayMatches ? "pending-human-review" : "blocked-overlay") &&
      isDeepStrictEqual(result.matrix, matrix) &&
      isDeepStrictEqual(result.validation, { overlayMatches, allIssuesHaveEligibleEvidence: overlayMatches && matrix.every(row => row.eligible.length > 0) }) &&
      isDeepStrictEqual(result.recommendedActions, [
        ...(!overlayMatches ? ["select-matching-plan"] : []),
        ...(matrix.some(row => row.status === "no-eligible-evidence" || row.status === "context-only") ? ["review-missing-evidence"] : []),
        ...(matrix.some(row => row.excludedUnverified.length > 0) ? ["verify-custody"] : []),
        ...(matrix.some(row => row.status === "mixed") ? ["review-competing-evidence"] : []),
      ]);
  } catch {
    return false;
  }
}
