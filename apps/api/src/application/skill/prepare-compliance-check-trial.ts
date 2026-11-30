import { isDeepStrictEqual } from "node:util";
import { ComplianceCheckCandidateInput, ComplianceCheckCandidateOutput } from "@repo/contracts/compliance-check-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const candidateDigest = "daf3f4ff5c3f45d1309fcaa07604b21fb98f611bc0938c34235cf7be45282f5b";
const ref = ComplianceCheckCandidateInput.shape.checklist.shape.source.extend({ artifactId: z.string().min(1).max(80) });
const trialRequest = ComplianceCheckCandidateInput.omit({ checklist: true, evidence: true }).extend({
  compatibility: z.literal("S112-project-compliance-check-v1"),
  checklist: ref,
  evidence: ref,
});
const syntheticOnly = z.literal(true);
const checklistFile = ComplianceCheckCandidateInput.shape.checklist.omit({ source: true }).extend({
  syntheticOnly, kind: z.literal("compliance-checklist"),
});
const observation = ComplianceCheckCandidateInput.shape.evidence.shape.observations.element;
const entry = observation.pick({ metricId: true, anchor: true }).extend({ source: ref });
const indexFile = z.object({
  syntheticOnly, kind: z.literal("compliance-evidence-index"),
  checklist: ref,
  entries: z.array(entry).max(50),
}).strict();
const observationFile = observation.omit({ source: true }).extend({
  syntheticOnly, kind: z.literal("compliance-observation"),
});
const coordinate = ({ versionId, sha256 }: z.infer<typeof ref>) => ({ versionId, sha256 });

export function isExactComplianceCheckCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "compliance-check" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

/** The caller supplies an authorized isolated synthetic project context. */
export async function prepareSyntheticComplianceCheckTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string; projectId: string },
  sampleInput: string,
): Promise<z.infer<typeof ComplianceCheckCandidateInput> | null> {
  try {
    const parsed = trialRequest.parse(JSON.parse(sampleInput));
    if (parsed.scope.projectId !== actor.projectId || parsed.checklist.artifactId === parsed.evidence.artifactId ||
        parsed.checklist.versionId === parsed.evidence.versionId) return null;
    const read = async ({ artifactId, versionId, sha256 }: z.infer<typeof ref>): Promise<unknown> => {
      const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, actor.projectId, {
        versionId, expectedSha256: sha256,
      });
      if (metadata.artifactId !== artifactId || metadata.versionId !== versionId || metadata.contentHash !== sha256 ||
          metadata.sizeBytes !== bytes.byteLength || versionContentHash([computeContentHash(bytes)]) !== sha256) {
        throw new Error("S112_SOURCE_MISMATCH");
      }
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    };
    const [checklistData, indexData] = await Promise.all([read(parsed.checklist), read(parsed.evidence)]);
    const checklist = checklistFile.parse(checklistData);
    const index = indexFile.parse(indexData);
    if (index.checklist.artifactId !== parsed.checklist.artifactId ||
        index.checklist.versionId !== parsed.checklist.versionId || index.checklist.sha256 !== parsed.checklist.sha256) return null;

    const observations: z.infer<typeof observation>[] = [];
    const metrics = new Set(checklist.rules.map(item => item.metricId));
    const seenVersions = new Set<string>();
    for (const item of index.entries) {
      if (!metrics.has(item.metricId) || seenVersions.has(item.source.versionId)) return null;
      seenVersions.add(item.source.versionId);
      const { syntheticOnly: _synthetic, kind: _kind, ...fields } = observationFile.parse(await read(item.source));
      if (fields.metricId !== item.metricId || fields.anchor !== item.anchor) return null;
      observations.push({ ...fields, source: coordinate(item.source) });
    }
    return ComplianceCheckCandidateInput.parse({
      syntheticOnly: true, intent: parsed.intent, scope: parsed.scope,
      checklist: { source: coordinate(parsed.checklist), jurisdiction: checklist.jurisdiction, rules: checklist.rules },
      evidence: { source: coordinate(parsed.evidence), observations },
    });
  } catch {
    return null;
  }
}

export async function prepareComplianceCheckTrial(
  projectPolicy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  const trusted = await resolveSyntheticTrialActor(projectPolicy, actor);
  return trusted ? await prepareSyntheticComplianceCheckTrial(sources, trusted, sampleInput) : null;
}

export function complianceCheckTrialScript(input: z.infer<typeof ComplianceCheckCandidateInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { check } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/check.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'compliance-check-draft.json'), JSON.stringify(check(input)));",
    "console.log('Checklist observations saved for human review.');",
    "```",
  ].join("\n");
}

function expectedStatus(
  rule: z.infer<typeof ComplianceCheckCandidateInput>["checklist"]["rules"][number],
  findings: readonly z.infer<typeof observation>[],
): z.infer<typeof ComplianceCheckCandidateOutput>["matrix"][number]["status"] {
  const first = findings[0];
  if (!first) return "missing";
  const firstValue = JSON.stringify(first.value);
  if (findings.some(item => JSON.stringify(item.value) !== firstValue)) return "conflicting";
  const value = first.value;
  if (value.kind === "unknown") return "unknown";
  if (rule.kind === "flag") {
    if (value.kind !== "flag") return "incomparable";
    return value.value === rule.expected ? "matches-checklist" : "deviation";
  }
  if (value.kind !== "number" || value.unit !== rule.unit) return "incomparable";
  const passes = rule.operator === "at-most" ? value.value <= rule.threshold : value.value >= rule.threshold;
  return passes ? "matches-checklist" : "deviation";
}

export function matchesComplianceCheckDraft(
  input: z.infer<typeof ComplianceCheckCandidateInput>,
  files: readonly { readonly name: string; readonly contentBase64: string; readonly sizeBytes: number }[],
): boolean {
  const [file] = files;
  if (files.length !== 1 || file?.name !== "compliance-check-draft.json") return false;
  const bytes = Buffer.from(file.contentBase64, "base64");
  if (bytes.length !== file.sizeBytes) return false;
  try {
    const output = ComplianceCheckCandidateOutput.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    const overlayMatches = input.scope.jurisdiction === input.checklist.jurisdiction;
    if (!isDeepStrictEqual(output.scope, input.scope) ||
        !isDeepStrictEqual(output.sourceRefs, { checklist: input.checklist.source, evidence: input.evidence.source }) ||
        output.validation.overlayMatches !== overlayMatches ||
        output.summary !== (overlayMatches ? "pending-human-review" : "blocked-overlay") ||
        output.matrix.length !== input.checklist.rules.length) return false;

    const ruleIds = new Set(input.checklist.rules.map(rule => rule.ruleId));
    if (ruleIds.size !== input.checklist.rules.length) return false;
    for (const [index, rule] of input.checklist.rules.entries()) {
      const row = output.matrix[index];
      if (!row || row.ruleId !== rule.ruleId || row.metricId !== rule.metricId) return false;
      const findings = overlayMatches ? input.evidence.observations.filter(item => item.metricId === rule.metricId) : [];
      if (JSON.stringify(row.findings) !== JSON.stringify(findings) ||
          row.status !== (overlayMatches ? expectedStatus(rule, findings) : "blocked-overlay")) return false;
    }

    const unresolved = output.matrix.filter(row => row.status !== "matches-checklist" && row.status !== "deviation");
    const hasUnresolved = overlayMatches && unresolved.length > 0;
    const deviation = output.matrix.some(row => row.status === "deviation");
    return isDeepStrictEqual(output.unknownRuleIds, unresolved.map(row => row.ruleId)) &&
      output.validation.allRulesObserved === (overlayMatches && unresolved.length === 0) &&
      isDeepStrictEqual(output.recommendedActions, [
        ...(!overlayMatches ? ["select-matching-checklist"] : []),
        ...(hasUnresolved ? ["collect-comparable-evidence"] : []),
        ...(deviation ? ["review-checklist-deviations"] : []),
      ]) &&
      isDeepStrictEqual(output.riskFlags, [
        ...(!overlayMatches ? ["overlay-mismatch"] : []),
        ...(hasUnresolved ? ["unresolved-rules"] : []),
        ...(deviation ? ["observed-deviation"] : []),
      ]);
  } catch {
    return false;
  }
}
