/** Local-only mapping from S003 source qualification to an exact archive and the unchanged D002 binding. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { judgeWorkStackGates } from "../src/application/work-eval/work-stack-gates";
import { buildOfficialAgentRolePack } from "../src/domain/agent/official-role-packs";
import { OFFICIAL_ROLE_SKILL_COORDINATES } from "../src/domain/agent/official-role-skill-coordinates.generated";
import { skillContentDigest, verifySkillStarterPack } from "../src/domain/skill/starter-pack";
import { collectGateSubjects } from "../src/infrastructure/work-eval/fs-work-stack-gates";

export function auditD002S003RoleInstall(repoRoot: string) {
  const binding = OFFICIAL_ROLE_SKILL_COORDINATES.D002.find(row => row.stableId === "S003");
  if (!binding) throw new Error("D002 exact S003 coordinate missing");
  const signedPack = buildOfficialAgentRolePack();
  const role = signedPack.agents.find(row => row.roleRef === "D002");
  if (!role?.authoredSkillBindings?.some(row => row.stableId === binding.stableId &&
    row.stableName === binding.stableName && row.contentDigest === binding.digest)) {
    throw new Error("D002 signed role pack does not match its S003 coordinate");
  }

  function readArchive(packVersion: string, semanticVersion: string) {
    const path = `skills/starter-packs/${binding.packId}/${packVersion}.json`;
    const raw = JSON.parse(readFileSync(resolve(repoRoot, path), "utf8"));
    const pack = verifySkillStarterPack(raw, { packId: binding.packId, packVersion });
    const skill = pack.skills.find(row => row.stableName === binding.stableName &&
      row.semanticVersion === semanticVersion && row.manifest.work?.stableId === binding.stableId);
    if (!skill) throw new Error(`S003 archive ${packVersion} does not contain ${semanticVersion}`);
    return { path, packId: pack.packId, packVersion, packDigest: pack.packDigest, semanticVersion, contentDigest: skillContentDigest(skill) };
  }

  const authoredArchive = readArchive(binding.packVersion, "1.0.0");
  if (authoredArchive.contentDigest !== binding.digest) throw new Error("Archived S003 does not match signed D002 binding");
  const proposedArchive = readArchive("1.0.1", "1.0.1");
  const subject = collectGateSubjects(repoRoot).find(row => row.kind === "skill" &&
    row.stableId === binding.stableId && row.versionDigest === `sha256:${proposedArchive.contentDigest}`);
  if (!subject) throw new Error("Proposed S003 archive has no exact source evidence subject");
  const { gates, status } = judgeWorkStackGates(subject);

  return {
    scope: "local-archive-and-source-evidence-only",
    role: { ref: role.roleRef, stableName: role.stableName, packVersion: signedPack.packVersion, packDigest: signedPack.packDigest },
    authoredArchive,
    proposedArchive,
    gateSource: {
      path: subject.sourcePath,
      contentDigest: subject.versionDigest,
      allGatesPass: gates.length === 6 && gates.every(gate => gate.outcome === "pass"),
      evidenceReportPath: status?.evidenceReportPath ?? null,
      gates,
    },
    bindingMatchesProposedArchive: binding.digest === proposedArchive.contentDigest,
    tenantInstallationChecked: false,
    activationApprovalChecked: false,
    roleBindingChanged: false,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.stdout.write(JSON.stringify(auditD002S003RoleInstall(fileURLToPath(new URL("../../../", import.meta.url))), null, 2) + "\n");
}
