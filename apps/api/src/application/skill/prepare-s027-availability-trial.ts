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

function matchesCandidate(skill: PinnedSkillContent): boolean {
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
    if (!matchesCandidate(skill) || !await deps.authorizeTrial({ ...context, versionId: skill.versionId })) return null;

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
