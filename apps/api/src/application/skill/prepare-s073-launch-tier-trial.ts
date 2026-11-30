import { z } from "zod";
import { LaunchTierCandidateOutput } from "@repo/contracts/launch-tier-candidate";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";
import type { PinnedSkillContent } from "../agent-run/ports";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import { prepareS073LaunchTierSource } from "../work-content/prepare-s073-launch-tier-source";

const exactDigest = "f47fe086a81094be4dbf347dccbf03e980b682e393c2c5e13c9aa4210b241dcd";
const compatibility = "S073-project-launch-tier-v1";
const sourceRequest = z.object({
  compatibility: z.literal(compatibility),
  source: z.unknown(),
}).strict();
const outputName = "launch-tier-source-draft.json";
type Context = Parameters<typeof prepareS073LaunchTierSource>[1];

interface Deps {
  readonly sources: Parameters<typeof prepareS073LaunchTierSource>[0];
  /** Host-only boundary. Supply the existing trial authorization for this caller, project and installed version. */
  authorizeTrial(context: Context & { readonly versionId: string }): Promise<boolean>;
}

export function isExactS073LaunchTierCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "product-launch" && !!skill.versionId && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === exactDigest;
}

/** Internal-only preparation. Actual execution remains the responsibility of the authorized trial runner. */
export async function prepareS073LaunchTierTrial(
  deps: Deps,
  context: Context,
  skill: PinnedSkillContent,
  reference: unknown,
) {
  try {
    if (!isExactS073LaunchTierCandidate(skill) || !await deps.authorizeTrial({ ...context, versionId: skill.versionId })) return null;

    const prepared = await prepareS073LaunchTierSource(deps.sources, context, reference);
    if (prepared.status !== "ready") return null;

    const serialized = Buffer.from(JSON.stringify(prepared.input)).toString("base64");
    const script = [
      "```run_script",
      "const fs = require('node:fs'), path = require('node:path');",
      "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/tier.cjs'));",
      `const input = JSON.parse(Buffer.from('${serialized}', 'base64').toString('utf8'));`,
      `fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, '${outputName}'), JSON.stringify(method.classify(input)));`,
      "```",
    ].join("\n");
    return { versionId: skill.versionId, input: prepared.input, origin: prepared.origin, outputName, script };
  } catch {
    return null;
  }
}


/** Explicit opt-in keeps the preexisting inline synthetic trial on its normal path. */
export function isS073SourceTrial(skill: PinnedSkillContent, sampleInput: string): boolean {
  if (skill.stableName !== "product-launch") return false;
  try {
    return JSON.parse(sampleInput)?.compatibility === compatibility;
  } catch {
    return false;
  }
}

/** Resolve project binding from the host-only fixture policy, never from the sample. */
export async function prepareBoundS073Trial(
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
    return await prepareS073LaunchTierTrial({
      sources,
      authorizeTrial: async checked => checked.orgId === context.orgId && checked.userId === context.userId &&
        checked.projectId === context.projectId && checked.versionId === skill.versionId,
    }, context, skill, request.data.source);
  } catch {
    return null;
  }
}

export function isS073TrialDraft(
  files: readonly { name: string; contentBase64: string }[],
  input: NonNullable<Awaited<ReturnType<typeof prepareBoundS073Trial>>>["input"],
): boolean {
  const file = files[0];
  if (files.length !== 1 || file?.name !== outputName) return false;
  try {
    const payload = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(file.contentBase64, "base64"));
    const parsed = LaunchTierCandidateOutput.safeParse(JSON.parse(payload));
    if (!parsed.success) return false;
    const draft = parsed.data;
    const { reach, monetization, migration, regulatory } = input.dimensions;
    const total = reach + monetization + migration + regulatory;
    const tier = total >= 9 ? 1 : total >= 6 ? 2 : total >= 3 ? 3 : 4;
    const visible = input.changes.filter(change => change.userFacing).map(change => change.changeId);
    const internal = input.changes.filter(change => !change.userFacing).map(change => change.changeId);
    const gates = tier <= 2 ? ["G-POSITIONING", "G-SUPPORT", "G-ROLLBACK"] : [];
    return draft.launchLabel === input.launchLabel && draft.tier === tier &&
      JSON.stringify(draft.tierTrace) === JSON.stringify({ reach, monetization, migration, regulatory, total }) &&
      JSON.stringify(draft.tierChangeIds) === JSON.stringify(visible) &&
      JSON.stringify(draft.excludedInternalChangeIds) === JSON.stringify(internal) &&
      JSON.stringify(draft.unresolvedHighTierGates.map(gate => gate.gateId)) === JSON.stringify(gates);
  } catch {
    return false;
  }
}
