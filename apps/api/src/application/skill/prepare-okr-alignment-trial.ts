import { OkrAlignmentCandidateInput, OkrAlignmentCandidateOutput, OkrAlignmentFixture } from "@repo/contracts/okr-alignment-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const Request = z.object({
  compatibility: z.literal("S198-project-okr-setup-v1"),
  source: OkrAlignmentCandidateInput.shape.source.omit({ artifactId: true }),
}).strict();

export function isExactOkrAlignmentCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "okr-alignment" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === "17b16ec20ca5cca0bbfd2c08f0316f6fa7323c94d9760abdc9b76f21660caa67";
}

/** Prepare only a source-verified synthetic worksheet for the cycle setup check. */
export async function prepareOkrAlignmentTrial(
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

    const { source } = request.data;
    const { bytes, metadata } = await sources.readCurrentBytes(scope.orgId, scope.userId, scope.projectId, {
      versionId: source.versionId, expectedSha256: source.sha256,
    });
    if (metadata.versionId !== source.versionId || metadata.contentHash !== source.sha256 ||
        metadata.sizeBytes !== bytes.byteLength || bytes.byteLength > 262_144 ||
        versionContentHash([computeContentHash(bytes)]) !== source.sha256) return null;

    const fixture = OkrAlignmentFixture.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    return OkrAlignmentCandidateInput.parse({
      ...fixture, syntheticOnly: true, mode: "cycle-setup-check",
      source: { ...source, artifactId: metadata.artifactId },
    });
  } catch {
    return null;
  }
}

type Prepared = NonNullable<Awaited<ReturnType<typeof prepareOkrAlignmentTrial>>>;
const draftFile = "okr-alignment-draft.json";

export function okrAlignmentTrialScript(prepared: Prepared): string {
  const payload = Buffer.from(JSON.stringify(prepared)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { check } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/check.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    `fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, '${draftFile}'), JSON.stringify(check(input)));`,
    "console.log('OKR cycle setup draft saved for review.');",
    "```",
  ].join("\n");
}

type TrialFile = { name: string; contentBase64: string };
const levels = { company: 0, division: 1, team: 2 } as const;

function readOkrAlignmentOutput(files: readonly TrialFile[]) {
  if (files.length !== 1 || files[0]?.name !== draftFile) return null;
  try {
    return OkrAlignmentCandidateOutput.parse(
      JSON.parse(Buffer.from(files[0].contentBase64, "base64").toString("utf8")),
    );
  } catch {
    return null;
  }
}

/** Only disclose a fixed code when the worker result agrees with the authorized input. */
export function okrAlignmentRefusalDiagnostic(prepared: Prepared, files: readonly TrialFile[]) {
  const output = readOkrAlignmentOutput(files);
  if (!output || output.ok) return null;
  const { cycle, config, objectives, keyResults } = prepared;
  if (cycle.start >= cycle.end) {
    return output.error === "OKR_CYCLE_MISMATCH" ? "S198_METHOD_REFUSAL: OKR_CYCLE_MISMATCH" : null;
  }

  const limits = config?.krPerObjective ?? { min: 2, max: 5 };
  const byId = new Map(objectives.map(item => [item.objectiveId, item]));
  if (limits.min > limits.max || byId.size !== objectives.length ||
      new Set(keyResults.map(item => item.krId)).size !== keyResults.length) return null;
  for (const objective of objectives) {
    const links = objective.alignsTo ?? [];
    if (new Set(links).size !== links.length) return null;
    for (const link of links) {
      const parent = byId.get(link);
      if (!parent) return null;
      if (levels[parent.level] >= levels[objective.level]) {
        return output.error === "OKR_ALIGNS_TO_LOWER_LEVEL" ? "S198_METHOD_REFUSAL: OKR_ALIGNS_TO_LOWER_LEVEL" : null;
      }
    }
  }
  return null;
}

export function matchesOkrAlignmentDraft(
  prepared: Prepared,
  files: readonly TrialFile[],
): boolean {
  try {
    const output = readOkrAlignmentOutput(files);
    const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
    const { objectives, keyResults, cycle, config, source } = prepared;
    if (!output?.ok || !same(output.source, source) || !same(output.cycle, cycle) || cycle.start >= cycle.end) return false;

    const objectivesById = new Map(objectives.map(objective => [objective.objectiveId, objective]));
    const krRange = config?.krPerObjective ?? { min: 2, max: 5 };
    if (objectivesById.size !== objectives.length || krRange.min > krRange.max ||
        new Set(keyResults.map(item => item.krId)).size !== keyResults.length ||
        objectives.some(item => {
          const links = item.alignsTo ?? [];
          return new Set(links).size !== links.length || links.some(link => {
            const parent = objectivesById.get(link);
            return !parent || levels[parent.level] >= levels[item.level];
          });
        })) return false;

    const edges = objectives.flatMap(item => (item.alignsTo ?? []).map(to => ({ from: item.objectiveId, to })));
    const orphans = objectives.filter(item => item.level !== "company" && !item.alignsTo?.length).map(item => item.objectiveId);
    const levelsCoverage = {
      company: objectives.filter(item => item.level === "company").length,
      division: objectives.filter(item => item.level === "division").length,
      team: objectives.filter(item => item.level === "team").length,
    };
    const counts = objectives.map(item => ({
      id: item.objectiveId, count: keyResults.filter(kr => kr.objectiveId === item.objectiveId).length,
    }));
    const outputShare = keyResults.length ? keyResults.filter(item => item.type === "output").length / keyResults.length : null;
    const coverage = {
      objectivesWithoutKr: counts.filter(item => item.count === 0).map(item => item.id),
      krCountOutOfRange: counts.filter(item => item.count < krRange.min || item.count > krRange.max).map(item => item.id),
      krWithoutObjective: keyResults.filter(item => !objectivesById.has(item.objectiveId)).map(item => item.krId),
      outputShare,
      outputShareAboveThreshold: outputShare === null ? null : outputShare > (config?.outputShareThreshold ?? 0.5),
    };
    const krQuality = keyResults.map(item => ({
      krId: item.krId,
      flags: [
        ...(item.baseline == null ? ["no-baseline"] : []),
        ...(item.target == null ? ["no-target"] : []),
        ...(!item.ownerRef ? ["no-owner"] : []),
        ...(!item.metricRef ? ["no-metric-source"] : []),
        ...(item.type === "output" ? ["output-type"] : []),
      ],
    }));
    const definitionRequests = keyResults.flatMap(item => [
      ...(item.baseline == null ? [{ krId: item.krId, need: "baseline" }] : []),
      ...(!item.metricRef ? [{ krId: item.krId, need: "metric-definition" }] : []),
    ]);
    return same(output.alignment, { orphans, edges, levelsCoverage }) && same(output.coverage, coverage) &&
      same(output.krQuality, krQuality) && same(output.definitionRequests, definitionRequests);
  } catch {
    return false;
  }
}
