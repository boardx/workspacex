import { z } from "zod";
import { RoadmapDependenciesCandidateOutput } from "@repo/contracts/roadmap-dependencies-candidate";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";
import type { PinnedSkillContent } from "../agent-run/ports";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import { prepareS069RoadmapDependenciesSource } from "../work-content/prepare-s069-roadmap-dependencies-source";

const exactDigest = "06af531d2c366e350f50ab11bfeeced8b4bb8f213d2a5a729bf5ca7631591b70";
const compatibility = "S069-project-roadmap-dependencies-v1";
const sourceRequest = z.object({
  compatibility: z.literal(compatibility),
  source: z.unknown(),
}).strict();
const outputName = "roadmap-dependencies-source-draft.json";
type Context = Parameters<typeof prepareS069RoadmapDependenciesSource>[1];

interface Deps {
  readonly sources: Parameters<typeof prepareS069RoadmapDependenciesSource>[0];
  /** Host-only boundary. Supply the existing trial authorization for this caller, project and installed version. */
  authorizeTrial(context: Context & { readonly versionId: string }): Promise<boolean>;
}

export function isExactS069RoadmapDependenciesCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "roadmap-planning" && !!skill.versionId && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === exactDigest;
}

/** Internal-only preparation. Actual execution remains the responsibility of the authorized trial runner. */
export async function prepareS069RoadmapDependenciesTrial(
  deps: Deps,
  context: Context,
  skill: PinnedSkillContent,
  reference: unknown,
) {
  try {
    if (!isExactS069RoadmapDependenciesCandidate(skill) || !await deps.authorizeTrial({ ...context, versionId: skill.versionId })) return null;

    const prepared = await prepareS069RoadmapDependenciesSource(deps.sources, context, reference);
    if (prepared.status !== "ready") return null;

    const serialized = Buffer.from(JSON.stringify(prepared.input)).toString("base64");
    const script = [
      "```run_script",
      "const fs = require('node:fs'), path = require('node:path');",
      "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/preflight.cjs'));",
      `const input = JSON.parse(Buffer.from('${serialized}', 'base64').toString('utf8'));`,
      `fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, '${outputName}'), JSON.stringify(method.preflight(input)));`,
      "```",
    ].join("\n");
    return { versionId: skill.versionId, input: prepared.input, origin: prepared.origin, outputName, script };
  } catch {
    return null;
  }
}


/** Explicit opt-in keeps the preexisting inline synthetic trial on its normal path. */
export function isS069SourceTrial(skill: PinnedSkillContent, sampleInput: string): boolean {
  return skill.stableName === "roadmap-planning" && requestsS069SourceTrial(sampleInput);
}

export function requestsS069SourceTrial(sampleInput: string): boolean {
  try {
    return JSON.parse(sampleInput)?.compatibility === compatibility;
  } catch {
    return false;
  }
}

/** Resolve project binding from the host-only fixture policy, never from the sample. */
export async function prepareBoundS069Trial(
  policy: SyntheticTrialProject | undefined,
  sources: Deps["sources"],
  actor: Pick<Context, "orgId" | "userId">,
  skill: PinnedSkillContent,
  sampleInput: string,
) {
  try {
    const request = sourceRequest.safeParse(JSON.parse(sampleInput));
    if (!request.success || request.data.source === undefined) return null;
    const context = await resolveSyntheticTrialActor(policy, actor);
    if (!context) return null;
    return await prepareS069RoadmapDependenciesTrial({
      sources,
      authorizeTrial: async checked => checked.orgId === context.orgId && checked.userId === context.userId &&
        checked.projectId === context.projectId && checked.versionId === skill.versionId,
    }, context, skill, request.data.source);
  } catch {
    return null;
  }
}

export function isS069TrialDraft(
  files: readonly { name: string; contentBase64: string }[],
  input: NonNullable<Awaited<ReturnType<typeof prepareBoundS069Trial>>>["input"],
): boolean {
  const file = files[0];
  if (files.length !== 1 || file?.name !== outputName) return false;
  try {
    const payload = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(file.contentBase64, "base64"));
    const parsed = RoadmapDependenciesCandidateOutput.safeParse(JSON.parse(payload));
    if (!parsed.success) return false;
    const draft = parsed.data;
    const horizons = ["now", "next", "later"] as const;
    if (draft.placements.length !== input.items.length || !hasValidDependencies(input)) return false;
    const byId = new Map(draft.placements.map(item => [item.itemId, item]));
    const expectedAdjustments: typeof draft.adjustments = [];
    for (const [index, item] of input.items.entries()) {
      const placement = draft.placements[index];
      if (!placement || placement.itemId !== item.itemId || placement.outcomeId !== item.outcomeId ||
          placement.requestedHorizon !== item.requestedHorizon) return false;
      const base = item.outcomeId === null ? "later" : item.requestedHorizon;
      let latest = horizons.indexOf(base);
      for (const dep of item.dependencies) {
        const prerequisite = byId.get(dep.itemId);
        if (!prerequisite) return false;
        latest = Math.max(latest, horizons.indexOf(prerequisite.effectiveHorizon));
      }
      const expected = horizons[latest];
      if (!expected || placement.effectiveHorizon !== expected) return false;
      const waiting = expected === "now"
        ? item.dependencies.filter(dep => (dep.type === "external" || dep.type === "team") && !dep.acknowledged)
          .map(dep => dep.itemId)
        : [];
      if (JSON.stringify(placement.waitingForAcknowledgement) !== JSON.stringify(waiting)) return false;
      if (base !== item.requestedHorizon) {
        expectedAdjustments.push({ itemId: item.itemId, from: item.requestedHorizon, to: base, reason: "unanchored-outcome", dependencyIds: [] });
      }
      if (expected !== base) {
        expectedAdjustments.push({ itemId: item.itemId, from: base, to: expected, reason: "dependency-later",
          dependencyIds: item.dependencies.filter(dep => byId.get(dep.itemId)?.effectiveHorizon === expected).map(dep => dep.itemId) });
      }
    }
    return JSON.stringify(draft.adjustments.map(item => JSON.stringify(item)).sort()) ===
      JSON.stringify(expectedAdjustments.map(item => JSON.stringify(item)).sort());
  } catch {
    return false;
  }
}


function hasValidDependencies(input: NonNullable<Awaited<ReturnType<typeof prepareBoundS069Trial>>>["input"]): boolean {
  const outcomes = new Set(input.outcomeIds);
  const items = new Map(input.items.map(item => [item.itemId, item]));
  if (outcomes.size !== input.outcomeIds.length || items.size !== input.items.length) return false;
  const visiting = new Set<string>();
  const verified = new Set<string>();
  function visit(id: string): boolean {
    if (verified.has(id)) return true;
    const item = items.get(id);
    if (!item || visiting.has(id) || (item.outcomeId !== null && !outcomes.has(item.outcomeId))) return false;
    const dependencies = item.dependencies.map(dep => dep.itemId);
    if (new Set(dependencies).size !== dependencies.length) return false;
    visiting.add(id);
    if (!dependencies.every(visit)) return false;
    visiting.delete(id);
    verified.add(id);
    return true;
  }
  return [...items.keys()].every(visit);
}
