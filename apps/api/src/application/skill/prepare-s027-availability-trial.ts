import { MeetingAvailabilityCandidateOutput } from "@repo/contracts/meeting-availability-candidate";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";
import type { PinnedSkillContent } from "../agent-run/ports";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import { prepareS027AvailabilitySource } from "../work-content/prepare-s027-availability-source";

const exactDigest = "3a307484306aaa9e69aab33bd865ee097c976a1f103c5054ac2caffb45e6a552";
const outputName = "meeting-availability-draft.json";
type Context = Parameters<typeof prepareS027AvailabilitySource>[1];

interface Deps {
  readonly sources: Parameters<typeof prepareS027AvailabilitySource>[0];
  /** Host-only boundary. Supply the existing trial authorization for this caller, project and installed version. */
  authorizeTrial(context: Context & { readonly versionId: string }): Promise<boolean>;
}

export function isExactS027AvailabilityCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "meeting-scheduling" && !!skill.versionId && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === exactDigest;
}

/** Internal-only preparation. Actual execution remains the responsibility of the authorized trial runner. */
export async function prepareS027AvailabilityTrial(
  deps: Deps,
  context: Context,
  skill: PinnedSkillContent,
  reference: unknown,
) {
  try {
    if (!isExactS027AvailabilityCandidate(skill) || !await deps.authorizeTrial({ ...context, versionId: skill.versionId })) return null;

    const prepared = await prepareS027AvailabilitySource(deps.sources, context, reference);
    if (prepared.status !== "ready") return null;

    const serialized = Buffer.from(JSON.stringify(prepared.input)).toString("base64");
    const script = [
      "```run_script",
      "const fs = require('node:fs'), path = require('node:path');",
      "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/availability.cjs'));",
      `const input = JSON.parse(Buffer.from('${serialized}', 'base64').toString('utf8'));`,
      `fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, '${outputName}'), JSON.stringify(method.availability(input)));`,
      "```",
    ].join("\n");
    return { versionId: skill.versionId, input: prepared.input, origin: prepared.origin, outputName, script };
  } catch {
    return null;
  }
}


/** Resolve project binding from the host-only fixture policy, never from the sample. */
export async function prepareBoundS027Trial(
  policy: SyntheticTrialProject | undefined,
  sources: Deps["sources"],
  actor: Pick<Context, "orgId" | "userId">,
  skill: PinnedSkillContent,
  sampleInput: string,
) {
  try {
    const context = await resolveSyntheticTrialActor(policy, actor);
    if (!context) return null;
    return await prepareS027AvailabilityTrial({
      sources,
      authorizeTrial: async checked => checked.orgId === context.orgId && checked.userId === context.userId &&
        checked.projectId === context.projectId && checked.versionId === skill.versionId,
    }, context, skill, JSON.parse(sampleInput));
  } catch {
    return null;
  }
}

export function isS027TrialDraft(files: readonly { name: string; contentBase64: string }[]): boolean {
  const file = files[0];
  if (files.length !== 1 || file?.name !== outputName) return false;
  try {
    const payload = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(file.contentBase64, "base64"));
    return MeetingAvailabilityCandidateOutput.safeParse(JSON.parse(payload)).success;
  } catch {
    return false;
  }
}
