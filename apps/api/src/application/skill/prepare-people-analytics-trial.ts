import { isDeepStrictEqual } from "node:util";
import { PeopleAnalyticsCandidateInput, PeopleAnalyticsCandidateOutput } from "@repo/contracts/people-analytics-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const candidateDigest = "d930c9bf60ae74bb74b8b6d08f795d3cec1daec4dd871b61a18e70ed6c2ec8e2";
const ref = PeopleAnalyticsCandidateInput.shape.snapshot.shape.source.extend({ artifactId: z.string().min(1).max(80) });
const request = PeopleAnalyticsCandidateInput.omit({ snapshot: true, policy: true }).extend({
  compatibility: z.literal("S136-project-people-analytics-v1"), snapshot: ref, policy: ref,
});
const syntheticOnly = z.literal(true);
const projectId = PeopleAnalyticsCandidateInput.shape.scope.shape.projectId;
const snapshotFile = PeopleAnalyticsCandidateInput.shape.snapshot.omit({ source: true }).extend({
  syntheticOnly, projectId, kind: z.literal("people-analytics-aggregate-snapshot"), jurisdiction: PeopleAnalyticsCandidateInput.shape.scope.shape.jurisdiction,
});
const policyFile = PeopleAnalyticsCandidateInput.shape.policy.omit({ source: true }).extend({
  syntheticOnly, projectId, kind: z.literal("people-analytics-metric-policy"),
});

export function isExactPeopleAnalyticsCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "people-analytics" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

/** The caller supplies an authorized isolated synthetic project context. */
export async function prepareSyntheticPeopleAnalyticsTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string; projectId: string },
  sampleInput: string,
): Promise<z.infer<typeof PeopleAnalyticsCandidateInput> | null> {
  try {
    const parsed = request.parse(JSON.parse(sampleInput));
    if (parsed.scope.projectId !== actor.projectId || parsed.snapshot.artifactId === parsed.policy.artifactId ||
        parsed.snapshot.versionId === parsed.policy.versionId) return null;
    const read = async ({ artifactId, versionId, sha256 }: z.infer<typeof ref>) => {
      const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, actor.projectId, {
        versionId, expectedSha256: sha256,
      });
      if (metadata.artifactId !== artifactId || metadata.versionId !== versionId || metadata.contentHash !== sha256 ||
          metadata.sizeBytes !== bytes.byteLength || versionContentHash([computeContentHash(bytes)]) !== sha256) {
        throw new Error("S136_SOURCE_MISMATCH");
      }
      return { raw: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown, source: { versionId, sha256 } };
    };
    const [snapshotArtifact, policyArtifact] = await Promise.all([read(parsed.snapshot), read(parsed.policy)]);
    const { kind: _snapshotKind, syntheticOnly: _snapshotSynthetic, projectId: snapshotProject, jurisdiction, ...snapshot } =
      snapshotFile.parse(snapshotArtifact.raw);
    const { kind: _policyKind, syntheticOnly: _policySynthetic, projectId: policyProject, ...policy } = policyFile.parse(policyArtifact.raw);
    if (snapshotProject !== actor.projectId || policyProject !== actor.projectId ||
        snapshot.periodId !== parsed.scope.periodId || jurisdiction !== parsed.scope.jurisdiction) return null;
    return PeopleAnalyticsCandidateInput.parse({
      syntheticOnly: true, intent: parsed.intent, scope: parsed.scope,
      snapshot: { ...snapshot, source: snapshotArtifact.source },
      policy: { ...policy, source: policyArtifact.source },
    });
  } catch {
    return null;
  }
}

export async function preparePeopleAnalyticsTrial(
  projectPolicy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  const trusted = await resolveSyntheticTrialActor(projectPolicy, actor);
  return trusted ? await prepareSyntheticPeopleAnalyticsTrial(sources, trusted, sampleInput) : null;
}

type TrialInput = z.infer<typeof PeopleAnalyticsCandidateInput>;
type TrialOutput = z.infer<typeof PeopleAnalyticsCandidateOutput>;

export function peopleAnalyticsTrialScript(input: TrialInput): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { calculate } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/calculate.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'people-analytics-draft.json'), JSON.stringify(calculate(input)));",
    "console.log('Synthetic aggregate metrics saved for review.');",
    "```",
  ].join("\n");
}

export function matchesPeopleAnalyticsDraft(
  input: TrialInput,
  files: readonly { readonly name: string; readonly sizeBytes: number; readonly contentBase64: string }[],
): boolean {
  const [file] = files;
  if (files.length !== 1 || file?.name !== "people-analytics-draft.json") return false;
  const bytes = Buffer.from(file.contentBase64, "base64");
  if (bytes.length !== file.sizeBytes) return false;

  try {
    const result = PeopleAnalyticsCandidateOutput.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    const { scope, snapshot, policy } = input;
    if (scope.periodId !== snapshot.periodId || snapshot.source.versionId === policy.source.versionId ||
        !isDeepStrictEqual(result.scope, scope) ||
        !isDeepStrictEqual(result.evidence, { snapshot: snapshot.source, policy: policy.source })) return false;

    const overlayMatches = scope.jurisdiction === policy.jurisdiction;
    if (!overlayMatches) {
      return result.summary === "blocked-overlay" && result.rates.length === 0 && result.unknowns.length === 0 &&
        result.riskFlags.length === 0 && isDeepStrictEqual(result.recommendedActions, ["select-matching-policy"]) &&
        isDeepStrictEqual(result.validation, { overlayMatches: false, allRatesAvailable: false });
    }

    const byMetric = new Map(snapshot.measures.map(row => [row.metric, row]));
    if (byMetric.size !== snapshot.measures.length ||
        new Set(policy.definitions.map(row => row.metric)).size !== policy.definitions.length) return false;

    const rates: TrialOutput["rates"] = policy.definitions.map(definition => {
      const measure = byMetric.get(definition.metric);
      const row: TrialOutput["rates"][number] = {
        metric: definition.metric, policyAnchor: definition.anchor, sourceAnchor: null,
        rateBasisPoints: null, status: "missing-measure",
      };
      if (!measure) return row;
      const { eligible, observed } = measure;
      if (eligible !== null && eligible < policy.minimumCohort) return { ...row, status: "suppressed-cohort" };
      row.sourceAnchor = measure.anchor;
      if (eligible === null || observed === null) return { ...row, status: "incomplete-counts" };
      if (observed > eligible) return { ...row, status: "inconsistent-counts" };

      const scaled = observed * 10_000;
      return {
        ...row, rateBasisPoints: Math.round(scaled / eligible),
        status: scaled >= eligible * definition.targetBasisPoints ? "at-or-above-target" : "below-target",
      };
    });

    const actionByStatus = {
      "missing-measure": "check-missing-or-inconsistent-counts",
      "incomplete-counts": "check-missing-or-inconsistent-counts",
      "inconsistent-counts": "check-missing-or-inconsistent-counts",
      "below-target": "review-low-aggregate-coverage",
      "suppressed-cohort": null,
      "at-or-above-target": null,
    } as const;
    const actions = [...new Set(rates.map(row => actionByStatus[row.status]).filter(action => action !== null))];
    const unknowns = rates.filter(row => row.rateBasisPoints === null).map(row => row.metric);
    const riskFlags = rates.filter(row => row.status === "below-target" || row.status === "inconsistent-counts").map(row => row.metric);
    return result.summary === "pending-aggregate-review" && isDeepStrictEqual(result.rates, rates) &&
      isDeepStrictEqual(result.recommendedActions, actions) && isDeepStrictEqual(result.unknowns, unknowns) &&
      isDeepStrictEqual(result.riskFlags, riskFlags) &&
      isDeepStrictEqual(result.validation, { overlayMatches, allRatesAvailable: unknowns.length === 0 });
  } catch {
    return false;
  }
}
