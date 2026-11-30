import { z } from "zod";
import { ExperimentSizeCandidateOutput } from "@repo/contracts/experiment-size-candidate";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";
import type { PinnedSkillContent } from "../agent-run/ports";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import { prepareS071ExperimentSizeSource } from "../work-content/prepare-s071-experiment-size-source";

const exactDigest = "e7fe2bb20d798333139358743def5182706e393e4b12ea97a50fdda45e5ee30f";
const compatibility = "S071-project-experiment-size-v1";
const sourceRequest = z.object({
  compatibility: z.literal(compatibility),
  source: z.unknown(),
}).strict();
const outputName = "experiment-size-source-draft.json";
type Context = Parameters<typeof prepareS071ExperimentSizeSource>[1];

interface Deps {
  readonly sources: Parameters<typeof prepareS071ExperimentSizeSource>[0];
  /** Host-only boundary. Supply the existing trial authorization for this caller, project and installed version. */
  authorizeTrial(context: Context & { readonly versionId: string }): Promise<boolean>;
}

export function isExactS071ExperimentSizeCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "experiment-design" && !!skill.versionId && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === exactDigest;
}

/** Internal-only preparation. Actual execution remains the responsibility of the authorized trial runner. */
export async function prepareS071ExperimentSizeTrial(
  deps: Deps,
  context: Context,
  skill: PinnedSkillContent,
  reference: unknown,
) {
  try {
    if (!isExactS071ExperimentSizeCandidate(skill) || !await deps.authorizeTrial({ ...context, versionId: skill.versionId })) return null;

    const prepared = await prepareS071ExperimentSizeSource(deps.sources, context, reference);
    if (prepared.status !== "ready") return null;

    const serialized = Buffer.from(JSON.stringify(prepared.input)).toString("base64");
    const script = [
      "```run_script",
      "const fs = require('node:fs'), path = require('node:path');",
      "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/size.cjs'));",
      `const input = JSON.parse(Buffer.from('${serialized}', 'base64').toString('utf8'));`,
      `fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, '${outputName}'), JSON.stringify(method.size(input)));`,
      "```",
    ].join("\n");
    return { versionId: skill.versionId, input: prepared.input, origin: prepared.origin, outputName, script };
  } catch {
    return null;
  }
}


/** Explicit opt-in keeps the preexisting inline synthetic trial on its normal path. */
export function isS071SourceTrial(skill: PinnedSkillContent, sampleInput: string): boolean {
  if (skill.stableName !== "experiment-design") return false;
  try {
    return JSON.parse(sampleInput)?.compatibility === compatibility;
  } catch {
    return false;
  }
}

/** Resolve project binding from the host-only fixture policy, never from the sample. */
export async function prepareBoundS071Trial(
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
    return await prepareS071ExperimentSizeTrial({
      sources,
      authorizeTrial: async checked => checked.orgId === context.orgId && checked.userId === context.userId &&
        checked.projectId === context.projectId && checked.versionId === skill.versionId,
    }, context, skill, request.data.source);
  } catch {
    return null;
  }
}

export function isS071TrialDraft(
  files: readonly { name: string; contentBase64: string }[],
  input: NonNullable<Awaited<ReturnType<typeof prepareBoundS071Trial>>>["input"],
): boolean {
  const file = files[0];
  if (files.length !== 1 || file?.name !== outputName) return false;
  try {
    const payload = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(file.contentBase64, "base64"));
    const parsed = ExperimentSizeCandidateOutput.safeParse(JSON.parse(payload));
    if (!parsed.success) return false;
    const draft = parsed.data;
    const baseline = input.baseline;
    const sign = input.direction === "increase" ? 1 : -1;
    const undiluted = baseline + sign * input.practicalMde;
    const factor = input.analysisPopulation === "all-assigned" ? input.triggerRate : 1;
    const mde = input.practicalMde * factor;
    if (mde < 0.000001 || undiluted <= 0 || undiluted >= 1 || input.minDurationDays > input.maxDurationDays) return false;

    const other = baseline + sign * mde;
    const twoSidedCritical = 1.959963984540054;
    const powerCritical = 0.8416212335729143;
    const perArm = Math.ceil((twoSidedCritical + powerCritical) ** 2 *
      (baseline * (1 - baseline) + other * (1 - other)) / mde ** 2);
    const days = Math.ceil(2 * perArm / (input.eligibleUnitsPerDay * input.trafficFraction));
    const weeks = Math.ceil(Math.max(input.minDurationDays, days) / 7);
    const duration = weeks * 7;
    const status = duration > input.maxDurationDays ? "infeasible-within-duration" : "sizing-preview";
    return draft.dilutionFactor === factor && draft.effectiveMde === mde && draft.samplePerArm === perArm &&
      draft.requiredDurationDays === duration && draft.status === status;
  } catch {
    return false;
  }
}
