/** Read-only D002/W001 exact source gate census. Does not inspect tenant installation or assert role eligibility. */
import { readFileSync, writeFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { judgeWorkStackGates } from "../src/application/work-eval/work-stack-gates";
import { buildOfficialAgentRolePack } from "../src/domain/agent/official-role-packs";
import { OFFICIAL_ROLE_SKILL_COORDINATES } from "../src/domain/agent/official-role-skill-coordinates.generated";
import { parseSkillFrontmatter } from "../src/domain/skill/skill-frontmatter";
import { skillContentDigest, verifySkillStarterPack } from "../src/domain/skill/starter-pack";
import { W001 } from "../src/domain/work-content/definitions/W001";
import { skillPackageVersion } from "../src/infrastructure/work-eval/fs-eval-suite";
import { collectGateSubjects } from "../src/infrastructure/work-eval/fs-work-stack-gates";

export function auditD002SkillReadiness(repoRoot: string) {
  const pack = buildOfficialAgentRolePack();
  const role = pack.agents.find(agent => agent.roleRef === "D002");
  if (!role || !role.authoredSkillBindings || !role.role?.workflowAllowlist.includes(W001.id)) {
    throw new Error("D002 or W001 source binding missing");
  }
  const authored = role.authoredSkillBindings;
  const tracked = new Set([...authored.map(binding => binding.stableId), ...Object.keys(W001.skillVersions)]);
  const sources = collectGateSubjects(repoRoot).filter(subject => subject.kind === "skill" && tracked.has(subject.stableId));
  const assessed = sources.map(subject => {
    const path = resolve(repoRoot, subject.sourcePath);
    const version = skillPackageVersion(path);
    let stableName: string | null = null;
    try {
      stableName = parseSkillFrontmatter(readFileSync(path, "utf8")).stableName;
    } catch {
      // Invalid frontmatter stays visible in the gate result, without eligible name matching.
    }
    const gates = judgeWorkStackGates(subject).gates;
    return {
      stableId: subject.stableId,
      stableName,
      version: version.label.replace(/^skill@/, ""),
      digest: version.digest.replace(/^sha256:/, ""),
      source: subject.sourcePath,
      firstUnmetGate: gates.find(gate => gate.outcome === "fail") ?? null,
      suite: subject.suite.state === "ok" ? {
        state: subject.suite.state,
        ...subject.suite.evidenceDigests,
        graderVersion: subject.suite.suite.graderVersion,
      } : subject.suite,
      gates,
    };
  });

  const archives = new Map<string, ReturnType<typeof verifySkillStarterPack>>();
  function archivedCoordinates(binding: typeof authored[number]) {
    const coordinate = OFFICIAL_ROLE_SKILL_COORDINATES.D002.find(row =>
      row.stableId === binding.stableId && row.stableName === binding.stableName && row.digest === binding.contentDigest);
    if (!coordinate) throw new Error("Missing generated D002 starter pack coordinate");
    const { packId, packVersion } = coordinate;
    const path = `skills/starter-packs/${packId}/${packVersion}.json`;
    let archive = archives.get(path);
    if (!archive) {
      archive = verifySkillStarterPack(JSON.parse(readFileSync(resolve(repoRoot, path), "utf8")), { packId, packVersion });
      archives.set(path, archive);
    }
    return archive.skills.filter(skill => skill.stableName === binding.stableName &&
      skill.manifest.work?.stableId === binding.stableId && skillContentDigest(skill) === binding.contentDigest)
      .map(skill => ({ path, packDigest: archive.packDigest, version: skill.semanticVersion }));
  }

  return {
    scope: "repository-sources-and-verified-starter-pack-archives",
    roleRef: role.roleRef,
    rolePack: { id: pack.packId, version: pack.packVersion, digest: pack.packDigest },
    workflowRef: W001.id,
    roleBindings: authored.map(binding => ({
      ...binding,
      exactArchives: archivedCoordinates(binding),
      exactSources: assessed.filter(row => row.stableId === binding.stableId && row.digest === binding.contentDigest),
      otherSameIdentitySources: assessed.filter(row => row.stableId === binding.stableId &&
        row.stableName === binding.stableName && row.digest !== binding.contentDigest),
    })),
    workflowVersionReferences: Object.entries(W001.skillVersions).map(([stableId, version]) => {
      const matchingVersionSources = assessed.filter(row => row.stableId === stableId && row.version === version);
      return {
        stableId,
        version,
        sourceDigestCount: new Set(matchingVersionSources.map(source => source.digest)).size,
        matchingVersionSources,
      };
    }),
    tenantInstallationChecked: false,
    runtimeExecutionChecked: false,
    roleAcceptanceChecked: false,
  };
}

if (process.argv[1] && relative(resolve(process.argv[1]), fileURLToPath(import.meta.url)) === "") {
  const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
  const report = JSON.stringify(auditD002SkillReadiness(repoRoot), null, 2) + "\n";
  if (process.argv[2]) writeFileSync(process.argv[2], report);
  else process.stdout.write(report);
}
