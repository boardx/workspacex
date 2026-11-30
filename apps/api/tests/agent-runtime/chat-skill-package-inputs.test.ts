import { expect, it } from "vitest";
import { chatSkillPackageInputs } from "../../src/application/agent-run/chat-skill-package-inputs";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";

function skill(versionId: string): PinnedSkillContent {
  return {
    name: "Synthetic", stableName: "synthetic", content: "",
    versionId,
    package: { skillId: "synthetic", versionId, files: [
      { path: "scripts/run.cjs", contentBase64: "YQ==", mediaType: "text/javascript", digest: "a".repeat(64) },
    ] },
  };
}

it("keeps same-named files in independent version directories and preserves attachment identity", () => {
  const attachment = { name: "scripts/run.cjs", contentBase64: "Yg==" };
  const inputs = chatSkillPackageInputs([skill("first"), skill("second")], [attachment]);
  expect(inputs.files[0]).toEqual(attachment);
  expect(new Set(inputs.files.map(file => file.name)).size).toBe(3);
  for (const file of inputs.files.slice(1)) expect(file.name).toMatch(/^skill-packages\/[a-f0-9]{64}\/scripts\/run\.cjs$/);
});

it("rejects reserved attachment names and mismatched package versions", () => {
  expect(() => chatSkillPackageInputs([skill("first")], [{ name: "skill-packages", contentBase64: "YQ==" }]))
    .toThrow("reserved Skill package directory");
  expect(() => chatSkillPackageInputs([{ ...skill("first"), versionId: "wrong" }]))
    .toThrow("Skill package version mismatch");
});
