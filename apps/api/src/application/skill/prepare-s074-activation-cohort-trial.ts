import { z } from "zod";
import { ActivationCohortCandidateOutput } from "@repo/contracts/activation-cohort-candidate";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";
import type { PinnedSkillContent } from "../agent-run/ports";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import { prepareS074ActivationCohortSource } from "../work-content/prepare-s074-activation-cohort-source";

const exactDigest = "04c461c2ba576923667b3ab5d4c2962a6b4fe2eb614d826a0f435a6d1c1a427a";
const compatibility = "S074-project-activation-cohort-v1";
const sourceRequest = z.object({
  compatibility: z.literal(compatibility),
  source: z.unknown(),
}).strict();
const outputName = "activation-cohort-source-draft.json";
type Context = Parameters<typeof prepareS074ActivationCohortSource>[1];

interface Deps {
  readonly sources: Parameters<typeof prepareS074ActivationCohortSource>[0];
  /** Host-only boundary. Supply the existing trial authorization for this caller, project and installed version. */
  authorizeTrial(context: Context & { readonly versionId: string }): Promise<boolean>;
}

export function isExactS074ActivationCohortCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "user-activation" && !!skill.versionId && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === exactDigest;
}

/** Internal-only preparation. Actual execution remains the responsibility of the authorized trial runner. */
export async function prepareS074ActivationCohortTrial(
  deps: Deps,
  context: Context,
  skill: PinnedSkillContent,
  reference: unknown,
) {
  try {
    if (!isExactS074ActivationCohortCandidate(skill) || !await deps.authorizeTrial({ ...context, versionId: skill.versionId })) return null;

    const prepared = await prepareS074ActivationCohortSource(deps.sources, context, reference);
    if (prepared.status !== "ready") return null;

    const serialized = Buffer.from(JSON.stringify(prepared.input)).toString("base64");
    const script = [
      "```run_script",
      "const fs = require('node:fs'), path = require('node:path');",
      "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/cohort.cjs'));",
      `const input = JSON.parse(Buffer.from('${serialized}', 'base64').toString('utf8'));`,
      `fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, '${outputName}'), JSON.stringify(method.coverage(input)));`,
      "```",
    ].join("\n");
    return { versionId: skill.versionId, input: prepared.input, origin: prepared.origin, outputName, script };
  } catch {
    return null;
  }
}


/** Explicit opt-in keeps the preexisting inline synthetic trial on its normal path. */
export function isS074SourceTrial(skill: PinnedSkillContent, sampleInput: string): boolean {
  if (skill.stableName !== "user-activation") return false;
  try {
    return JSON.parse(sampleInput)?.compatibility === compatibility;
  } catch {
    return false;
  }
}

/** Resolve project binding from the host-only fixture policy, never from the sample. */
export async function prepareBoundS074Trial(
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
    return await prepareS074ActivationCohortTrial({
      sources,
      authorizeTrial: async checked => checked.orgId === context.orgId && checked.userId === context.userId &&
        checked.projectId === context.projectId && checked.versionId === skill.versionId,
    }, context, skill, request.data.source);
  } catch {
    return null;
  }
}

export function isS074TrialDraft(
  files: readonly { name: string; contentBase64: string }[],
  input: NonNullable<Awaited<ReturnType<typeof prepareBoundS074Trial>>>["input"],
): boolean {
  const file = files[0];
  if (files.length !== 1 || file?.name !== outputName) return false;
  try {
    const payload = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(file.contentBase64, "base64"));
    const parsed = ActivationCohortCandidateOutput.safeParse(JSON.parse(payload));
    if (!parsed.success) return false;
    const draft = parsed.data;
    const dayMs = 86_400_000;
    const cutoff = Date.parse(input.dataCutoff + "T00:00:00Z");
    let eligible = 0;
    let activated = 0;
    for (const subject of input.subjects) {
      if (subject.unit !== input.unit) return false;
      const signedUp = Date.parse(subject.signUpDate + "T00:00:00Z");
      const activationEnd = signedUp + input.candidate.windowDays * dayMs;
      if (activationEnd + input.retention.horizonDays * dayMs > cutoff) continue;
      eligible++;
      const reached = subject.events.filter(event =>
        event.kind === input.candidate.event && Date.parse(event.at + "T00:00:00Z") < activationEnd,
      ).length;
      if (reached >= input.candidate.threshold) activated++;
    }
    const { population } = draft;
    return draft.unit === input.unit && population.observed === input.subjects.length &&
      population.eligible === eligible && population.censored === input.subjects.length - eligible &&
      population.activated === activated && draft.activationCoverage === (eligible ? activated / eligible : null) &&
      draft.topOfFunnelBiased === (input.consentCoverage !== "complete");
  } catch {
    return false;
  }
}
