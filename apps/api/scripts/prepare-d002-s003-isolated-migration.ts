import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildOfficialAgentRolePack } from "../src/domain/agent/official-role-packs";
import { skillContentDigest, verifySkillStarterPack } from "../src/domain/skill/starter-pack";

const coordinate = {
  packId: "work-research", packVersion: "1.0.1", stableId: "S003", stableName: "enterprise-search",
  currentDigest: "180e71f8e550429926ae8aacd543de0404efdd6c76c2f3b54ff7ce34a36a0cf5",
  proposedDigest: "7b5be5eda90cc8e90e484d57166604dd406e43a06ed570510a2b06cc36bbd7bd",
} as const;
const archivePath = `skills/starter-packs/${coordinate.packId}/${coordinate.packVersion}.json`;

/** Offline review data only. The resulting document has no signed-pack shape or import credentials. */
export function prepareD002S003IsolatedMigration(repoRoot: string, rawArchive: unknown = JSON.parse(
  readFileSync(resolve(repoRoot, archivePath), "utf8"),
)) {
  const { packId, packVersion, stableId, stableName, currentDigest, proposedDigest } = coordinate;
  const archive = verifySkillStarterPack(rawArchive, { packId, packVersion });
  const upgraded = archive.skills.filter(skill => skill.stableName === stableName);
  const [skill] = upgraded;
  if (upgraded.length !== 1 || !skill || skill.semanticVersion !== packVersion ||
      skillContentDigest(skill) !== proposedDigest) throw new Error("D002_S003_UNEXPECTED_ARCHIVE");
  const official = buildOfficialAgentRolePack();
  const role = official.agents.find(agent => agent.roleRef === "D002");
  const bindings = role?.authoredSkillBindings;
  const previous = bindings?.filter(binding => binding.stableId === stableId);
  if (!role || !bindings || previous?.length !== 1 || previous[0]?.stableName !== stableName ||
      previous[0].contentDigest !== currentDigest) throw new Error("D002_S003_UNEXPECTED_CURRENT_BINDING");

  const candidate = bindings.map(binding => binding.stableId === stableId
    ? { ...binding, contentDigest: proposedDigest } : binding);
  return {
    kind: "d002-isolated-migration-review",
    roleRef: role.roleRef,
    existingOfficial: { packVersion: official.packVersion, packDigest: official.packDigest },
    testedScope: { kind: "synthetic-organization", targetOrganizationAssigned: false },
    candidateBindings: candidate,
    changedBindings: [{ stableId, previousDigest: currentDigest, proposedDigest }],
    sourceArchive: { path: archivePath, packVersion, packDigest: archive.packDigest },
    activationAvailable: false,
    required: [
      "authorized synthetic target with exact organization-local installation",
      "accepted independent equal-tool qualification for this exact version",
      "trusted tenant-scoped binding mechanism under the existing approval policy",
    ],
  } as const;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const repo = fileURLToPath(new URL("../../../", import.meta.url));
  process.stdout.write(JSON.stringify(prepareD002S003IsolatedMigration(repo), null, 2) + "\n");
}
