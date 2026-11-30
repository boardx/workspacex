import { ProblemFramingCandidateOutput } from "@repo/contracts/problem-framing-candidate";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";
import type { PinnedSkillContent } from "../agent-run/ports";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import { prepareS064ProblemFramingSource } from "../work-content/prepare-s064-problem-framing-source";

const exactDigest = "fa297650d539fa4b342ca20a971a91c643c02ea53b34b25e47ee16d5af939a6a";
const outputName = "problem-frame.json";
type Context = Parameters<typeof prepareS064ProblemFramingSource>[1];

interface Deps {
  readonly sources: Parameters<typeof prepareS064ProblemFramingSource>[0];
  /** Host-only boundary. Supply the existing trial authorization for this caller, project and installed version. */
  authorizeTrial(context: Context & { readonly versionId: string }): Promise<boolean>;
}

export function isExactS064ProblemFramingCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "problem-framing" && !!skill.versionId && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === exactDigest;
}

/** Internal-only preparation. Actual execution remains the responsibility of the authorized trial runner. */
export async function prepareS064ProblemFramingTrial(
  deps: Deps,
  context: Context,
  skill: PinnedSkillContent,
  reference: unknown,
) {
  try {
    if (!isExactS064ProblemFramingCandidate(skill) || !await deps.authorizeTrial({ ...context, versionId: skill.versionId })) return null;

    const prepared = await prepareS064ProblemFramingSource(deps.sources, context, reference);
    if (prepared.status !== "ready") return null;

    const serialized = Buffer.from(JSON.stringify(prepared.input)).toString("base64");
    const script = [
      "```run_script",
      "const fs = require('node:fs'), path = require('node:path');",
      "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/frame.cjs'));",
      `const input = JSON.parse(Buffer.from('${serialized}', 'base64').toString('utf8'));`,
      `fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, '${outputName}'), JSON.stringify(method.frame(input)));`,
      "```",
    ].join("\n");
    return { versionId: skill.versionId, input: prepared.input, origin: prepared.origin, outputName, script };
  } catch {
    return null;
  }
}


/** Resolve project binding from the host-only fixture policy, never from the sample. */
export async function prepareBoundS064Trial(
  policy: SyntheticTrialProject | undefined,
  sources: Deps["sources"],
  actor: Pick<Context, "orgId" | "userId">,
  skill: PinnedSkillContent,
  sampleInput: string,
) {
  try {
    const context = await resolveSyntheticTrialActor(policy, actor);
    if (!context) return null;
    return await prepareS064ProblemFramingTrial({
      sources,
      authorizeTrial: async checked => checked.orgId === context.orgId && checked.userId === context.userId &&
        checked.projectId === context.projectId && checked.versionId === skill.versionId,
    }, context, skill, JSON.parse(sampleInput));
  } catch {
    return null;
  }
}

export function isS064TrialDraft(files: readonly { name: string; contentBase64: string }[]): boolean {
  const file = files[0];
  if (files.length !== 1 || file?.name !== outputName) return false;
  try {
    const payload = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(file.contentBase64, "base64"));
    return ProblemFramingCandidateOutput.safeParse(JSON.parse(payload)).success;
  } catch {
    return false;
  }
}
