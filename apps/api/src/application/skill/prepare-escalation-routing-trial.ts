import { isDeepStrictEqual } from "node:util";
import { EscalationRoutingCandidateInput, EscalationRoutingCandidateOutput } from "@repo/contracts/escalation-routing-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const candidateDigest = "ee3db5209948bff453c95d2f6a71194aeb9af95efa66fd3519b57244ab25e427";
const ref = EscalationRoutingCandidateInput.shape.classification.shape.source.extend({ artifactId: z.string().min(1).max(80) });
const request = EscalationRoutingCandidateInput.omit({ classification: true, routeTable: true }).extend({
  compatibility: z.literal("S117-project-routing-draft-v1"), classification: ref, routeTable: ref,
});
const syntheticOnly = z.literal(true);
const classificationFile = EscalationRoutingCandidateInput.shape.classification.omit({ source: true }).extend({
  syntheticOnly, kind: z.literal("matter-classification"), jurisdiction: EscalationRoutingCandidateInput.shape.scope.shape.jurisdiction,
});
const tableFile = EscalationRoutingCandidateInput.shape.routeTable.omit({ source: true }).extend({
  syntheticOnly, kind: z.literal("matter-route-table"),
});

export function isExactEscalationRoutingCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "escalation-routing" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

/** The caller supplies an authorized isolated synthetic project context. */
export async function prepareSyntheticEscalationRoutingTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string; projectId: string },
  sampleInput: string,
): Promise<z.infer<typeof EscalationRoutingCandidateInput> | null> {
  try {
    const parsed = request.parse(JSON.parse(sampleInput));
    if (parsed.scope.projectId !== actor.projectId || parsed.classification.artifactId === parsed.routeTable.artifactId ||
        parsed.classification.versionId === parsed.routeTable.versionId) return null;
    const read = async ({ artifactId, versionId, sha256 }: z.infer<typeof ref>) => {
      const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, actor.projectId, {
        versionId, expectedSha256: sha256,
      });
      if (metadata.artifactId !== artifactId || metadata.versionId !== versionId || metadata.contentHash !== sha256 ||
          metadata.sizeBytes !== bytes.byteLength || versionContentHash([computeContentHash(bytes)]) !== sha256) {
        throw new Error("S117_SOURCE_MISMATCH");
      }
      return { raw: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown, source: { versionId, sha256 } };
    };
    const [classificationArtifact, tableArtifact] = await Promise.all([read(parsed.classification), read(parsed.routeTable)]);
    const { kind: _classificationKind, syntheticOnly: _classificationSynthetic, jurisdiction, ...classification } =
      classificationFile.parse(classificationArtifact.raw);
    const { kind: _tableKind, syntheticOnly: _tableSynthetic, ...routeTable } = tableFile.parse(tableArtifact.raw);
    if (classification.matterId !== parsed.scope.matterId || jurisdiction !== parsed.scope.jurisdiction) return null;
    return EscalationRoutingCandidateInput.parse({
      syntheticOnly: true, intent: parsed.intent, scope: parsed.scope,
      classification: { ...classification, source: classificationArtifact.source },
      routeTable: { ...routeTable, source: tableArtifact.source },
    });
  } catch {
    return null;
  }
}

export async function prepareEscalationRoutingTrial(
  projectPolicy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  const trusted = await resolveSyntheticTrialActor(projectPolicy, actor);
  return trusted ? await prepareSyntheticEscalationRoutingTrial(sources, trusted, sampleInput) : null;
}

type TrialInput = z.infer<typeof EscalationRoutingCandidateInput>;

export function escalationRoutingTrialScript(input: TrialInput): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { proposeRoute } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/route.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'escalation-route-draft.json'), JSON.stringify(proposeRoute(input)));",
    "console.log('Routing proposal saved for human review.');",
    "```",
  ].join("\n");
}

export function matchesEscalationRoutingDraft(
  input: TrialInput,
  files: readonly { readonly name: string; readonly sizeBytes: number; readonly contentBase64: string }[],
): boolean {
  const [file] = files;
  if (files.length !== 1 || file?.name !== "escalation-route-draft.json") return false;
  const bytes = Buffer.from(file.contentBase64, "base64");
  if (bytes.length !== file.sizeBytes) return false;
  try {
    const result = EscalationRoutingCandidateOutput.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    const { scope, classification, routeTable } = input;
    if (classification.matterId !== scope.matterId ||
        new Set(routeTable.rules.map(item => item.ruleId)).size !== routeTable.rules.length ||
        !isDeepStrictEqual(result.scope, scope) ||
        !isDeepStrictEqual(result.evidence, { classification: classification.source, routeTable: routeTable.source })) return false;
    const overlayMatches = scope.jurisdiction === routeTable.jurisdiction;
    const classified = classification.lane !== null && classification.severity !== null;
    const matching = overlayMatches && classified ? routeTable.rules.filter(rule =>
      rule.lane === classification.lane && rule.severity === classification.severity) : [];
    const single = matching.length === 1 ? matching[0] : undefined;
    const selected = single?.enabled ? single : undefined;
    const status = !overlayMatches ? "blocked-overlay" : !classified ? "classification-unknown"
      : !matching.length ? "no-match" : !single ? "ambiguous" : selected ? "candidate-found" : "disabled";
    const unresolvedRule = overlayMatches && classified && selected === undefined;
    return result.summary === (!overlayMatches ? "blocked-overlay" : selected ? "proposed-for-human-review" : "needs-information") &&
      result.classificationAnchor === (overlayMatches ? classification.anchor : null) &&
      isDeepStrictEqual(result.route, {
        status, queueRef: selected?.queueRef ?? null, matchingRuleIds: matching.map(item => item.ruleId),
        selectedRuleAnchor: selected?.anchor ?? null,
      }) &&
      isDeepStrictEqual(result.validation, { overlayMatches, routeUniqueAndEnabled: selected !== undefined }) &&
      isDeepStrictEqual(result.unknowns, [
        ...(!overlayMatches ? ["jurisdiction-overlay"] : []),
        ...(overlayMatches && classification.lane === null ? ["lane"] : []),
        ...(overlayMatches && classification.severity === null ? ["severity"] : []),
        ...(unresolvedRule ? ["routing-rule"] : []),
      ]) &&
      isDeepStrictEqual(result.recommendedActions, [
        ...(!overlayMatches ? ["select-matching-table"] : []),
        ...(overlayMatches && !classified ? ["confirm-classification"] : []),
        ...(unresolvedRule ? ["resolve-route-rule"] : []),
        ...(selected ? ["review-proposed-route"] : []),
      ]);
  } catch {
    return false;
  }
}
