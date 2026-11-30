import type { PinnedSkillContent } from "../agent-run/ports";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import { prepareS028TranscriptSource } from "../work-content/prepare-s028-transcript-source";

const exactDigest = "79d79e0453046bc034683f9315c04ec81c69253276510e13ff5c1ec02d5dd75a";
const outputName = "sales-next-step-draft.json";
type Context = Parameters<typeof prepareS028TranscriptSource>[1];

interface Deps {
  readonly sources: Parameters<typeof prepareS028TranscriptSource>[0];
  /** Host-only boundary. Supply the existing trial authorization for this caller, project and installed version. */
  authorizeTrial(context: Context & { readonly versionId: string }): Promise<boolean>;
}

function matchesCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "sales-call-summary" && !!skill.versionId && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === exactDigest;
}

/** Internal-only preparation. Actual execution remains the responsibility of the authorized trial runner. */
export async function prepareS028TranscriptTrial(
  deps: Deps,
  context: Context,
  skill: PinnedSkillContent,
  reference: unknown,
) {
  try {
    if (!matchesCandidate(skill) || !await deps.authorizeTrial({ ...context, versionId: skill.versionId })) return null;

    const prepared = await prepareS028TranscriptSource(deps.sources, context, reference);
    if (prepared.status !== "ready") return null;

    const serialized = Buffer.from(JSON.stringify(prepared.input)).toString("base64");
    const script = [
      "```run_script",
      "const fs = require('node:fs'), path = require('node:path');",
      "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/next-step.cjs'));",
      `const input = JSON.parse(Buffer.from('${serialized}', 'base64').toString('utf8'));`,
      `fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, '${outputName}'), JSON.stringify(method.adjudicate(input)));`,
      "```",
    ].join("\n");
    return { versionId: skill.versionId, input: prepared.input, origin: prepared.origin, outputName, script };
  } catch {
    return null;
  }
}
