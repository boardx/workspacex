import { createHash } from "node:crypto";
import { ScenarioAnalysisCandidateInput, ScenarioAnalysisCandidateOutput, ScenarioAnalysisFixture } from "@repo/contracts/scenario-analysis-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { AgentRunStore, PinnedSkillContent } from "../agent-run/ports";
import type { ObjectStore } from "../artifact/ports";
import type { SkillTrialRunStore } from "./trial-run-async-ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const Request = z.object({
  compatibility: z.literal("S013-project-scenario-v1"),
  source: ScenarioAnalysisCandidateInput.shape.source.omit({ artifactId: true }),
}).strict();

export function isExactScenarioAnalysisCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "scenario-analysis" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === "ff762e8da4204cd13551576a2144445e24d33de97fbbfb051ffefc59707a82d5";
}

/** Only a pre-authorized synthetic project can provide the provisional assumptions. */
export async function prepareScenarioAnalysisTrial(
  policy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  try {
    const envelope = Request.safeParse(JSON.parse(sampleInput));
    if (!envelope.success) return null;
    const scope = await resolveSyntheticTrialActor(policy, actor);
    if (!scope) return null;

    const { source } = envelope.data;
    const { metadata, bytes } = await sources.readCurrentBytes(scope.orgId, scope.userId, scope.projectId, {
      versionId: source.versionId, expectedSha256: source.sha256,
    });
    if (metadata.versionId !== source.versionId || metadata.contentHash !== source.sha256 ||
        metadata.sizeBytes !== bytes.byteLength || bytes.byteLength > 262_144 ||
        versionContentHash([computeContentHash(bytes)]) !== source.sha256) return null;
    const fixture = ScenarioAnalysisFixture.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    return ScenarioAnalysisCandidateInput.parse({
      ...fixture, syntheticOnly: true, source: { ...source, artifactId: metadata.artifactId },
    });
  } catch {
    return null;
  }
}

type Prepared = NonNullable<Awaited<ReturnType<typeof prepareScenarioAnalysisTrial>>>;
const draftFile = "scenario-analysis-draft.json";

export function scenarioAnalysisTrialScript(prepared: Prepared): string {
  const payload = Buffer.from(JSON.stringify(prepared)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { scenarios } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/scenarios.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    `fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, '${draftFile}'), JSON.stringify(scenarios(input)));`,
    "console.log('Provisional scenario analysis saved for review.');",
    "```",
  ].join("\n");
}

export function matchesScenarioAnalysisDraft(
  prepared: Prepared,
  files: readonly { name: string; contentBase64: string }[],
): boolean {
  if (files.length !== 1 || files[0]?.name !== draftFile) return false;
  try {
    const output = ScenarioAnalysisCandidateOutput.parse(
      JSON.parse(Buffer.from(files[0].contentBase64, "base64").toString("utf8")),
    );
    const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
    const isDate = (value: string) => {
      const parsed = new Date(value + "T00:00:00Z");
      return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
    };
    if (!output.ok || !same(output.source, prepared.source) || output.focalQuestion !== prepared.focalQuestion ||
        output.decisionObject !== prepared.decisionObject || output.horizonUntil !== prepared.horizonUntil ||
        !isDate(prepared.horizonUntil) || !isDate(prepared.baseline.asOf) || prepared.horizonUntil <= prepared.baseline.asOf ||
        !prepared.independentAxes || prepared.axes.some(axis => axis.impact < 3 || axis.uncertainty < 3)) return false;

    const [first, second] = prepared.axes;
    if (!first || !second || first.driverId === second.driverId ||
        prepared.axes.some(axis => new Set(axis.values.map(value => value.valueId)).size !== 2)) return false;
    const baseline = prepared.baseline;
    const expected = first.values.flatMap(left => second.values.map(right => {
      const result = baseline.value + left.delta + right.delta;
      return {
        assignment: [{ driverId: first.driverId, valueId: left.valueId }, { driverId: second.driverId, valueId: right.valueId }],
        metric: {
          metricId: baseline.metricId, unit: baseline.unit, baseline: baseline.value, deltas: [left.delta, right.delta], result,
        },
        signposts: [left.signpost, right.signpost],
        isDownside: baseline.direction === "higher-better" ? result < baseline.value : result > baseline.value,
        probability: null,
      };
    }));
    const warnings = expected.some(item => item.isDownside)
      ? ["W_PROBABILITY_OMITTED"] : ["W_PROBABILITY_OMITTED", "W_NO_DOWNSIDE"];
    return same(output.scenarios, expected) && same(output.warnings, warnings);
  } catch {
    return false;
  }
}

export async function readCurrentScenarioAnalysisDraft(
  deps: { sources: CurrentProjectSourceBytes; scenarioPolicy?: SyntheticTrialProject;
    store: Pick<SkillTrialRunStore, "findForActor">; runs: Pick<AgentRunStore, "readPinnedSkills">; objects: Pick<ObjectStore, "get"> },
  actor: { orgId: OrgId; userId: string; projectId: string },
  locator: { trialRunId: string; versionId: string; expectedSha256: string },
) {
  try {
    const scope = await resolveSyntheticTrialActor(deps.scenarioPolicy, actor);
    if (!scope || scope.projectId !== actor.projectId) return null;
    const row = await deps.store.findForActor({ orgId: actor.orgId, actorId: actor.userId, id: locator.trialRunId });
    if (row?.status !== "succeeded" || row.id !== locator.trialRunId || row.actorId !== actor.userId ||
        row.versionId !== locator.versionId || row.artifacts.length !== 1) return null;
    const [skill, ...extra] = await deps.runs.readPinnedSkills(actor.orgId, [row.versionId]);
    if (!skill || extra.length || skill.versionId !== row.versionId || !isExactScenarioAnalysisCandidate(skill)) return null;
    const file = row.artifacts[0]!;
    if (file.name !== draftFile || file.objectKey !== `skill-trial-runs/${row.id}/${draftFile}` ||
        file.sizeBytes < 1 || file.sizeBytes > 262144) return null;
    const prepared = await prepareScenarioAnalysisTrial({ resolveProject: async () => scope.projectId }, deps.sources, scope, row.sampleInput);
    if (!prepared) return null;
    const bytes = await deps.objects.get(file.objectKey);
    if (!bytes || bytes.byteLength !== file.sizeBytes ||
        createHash("sha256").update(bytes).digest("hex") !== locator.expectedSha256) return null;
    if (!matchesScenarioAnalysisDraft(prepared, [{ name: draftFile, contentBase64: Buffer.from(bytes).toString("base64") }])) return null;
    const draft = ScenarioAnalysisCandidateOutput.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    if (!draft.ok) return null;
    const values = draft.scenarios.map(scenario => scenario.metric.result);
    return {
      receipt: { trialRunId: row.id, versionId: row.versionId, sha256: locator.expectedSha256 },
      draft,
      conditionalRange: { minimum: Math.min(...values), maximum: Math.max(...values),
        downsideCount: draft.scenarios.filter(scenario => scenario.isDownside).length },
    };
  } catch {
    return null;
  }
}
