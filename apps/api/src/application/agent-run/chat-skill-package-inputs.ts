import { createHash } from "node:crypto";
import { parseInputFiles, type SandboxInputFile } from "@repo/skill-sandbox/input-files";
import type { PinnedSkillContent } from "./ports";

const packageRoot = "skill-packages";

export function chatSkillPackageInputs(
  skills: readonly PinnedSkillContent[],
  attachments: readonly SandboxInputFile[] = [],
) {
  const packages = skills.flatMap(skill => {
    if (!skill.package) return [];
    if (skill.package.versionId !== skill.versionId) throw new Error("Skill package version mismatch");
    const key = createHash("sha256").update(skill.versionId).digest("hex");
    return [{ name: skill.stableName, directory: `${packageRoot}/${key}`, files: skill.package.files }];
  });
  if (packages.length === 0) return { files: attachments, instructions: "" };
  if (attachments.some(file => file.name === packageRoot || file.name.startsWith(`${packageRoot}/`))) {
    throw new Error("Attachment conflicts with the reserved Skill package directory");
  }
  const files = parseInputFiles([
    ...attachments,
    ...packages.flatMap(pkg => pkg.files.map(file => ({
      name: `${pkg.directory}/${file.path}`,
      contentBase64: file.contentBase64,
    }))),
  ]);
  const directories = packages.map(({ name, directory }) => ({ name, directory }));
  return {
    files,
    instructions: `Trusted Skill package directories relative to SKILL_SANDBOX_INPUT_DIR: ${JSON.stringify(directories)}. Resolve package scripts and assets within the listed directory for the selected Skill. User attachments are separate inputs.`,
  };
}
