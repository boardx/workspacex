import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { WorkSkillManifest } from "@repo/contracts/work-skill-meta";
import { buildOfficialAgentRolePack } from "../../src/domain/agent/official-role-packs";
import type { StarterPackGateJudge } from "../../src/application/skill-import/ports";
import { skillContentDigest, verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import { FsStarterPackGateJudge } from "../../src/infrastructure/work-eval/fs-starter-pack-gate-judge";

const root = resolve(import.meta.dirname, "../../../..");
const packId = "work-research";
const stableName = "enterprise-search";
function inputVersion(packVersion: string): Parameters<StarterPackGateJudge["judge"]>[0]["skills"][number] {
  const archive = resolve(root, "skills/starter-packs", packId, packVersion + ".json");
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(archive, "utf8")), { packId, packVersion });
  const skill = pack.skills.find(candidate => candidate.stableName === stableName);
  if (!skill?.manifest.work || skill.semanticVersion !== packVersion) throw new Error("Exact S003 archive unavailable");
  return { stableName, work: WorkSkillManifest.parse(skill.manifest.work), versionDigest: "sha256:" + skillContentDigest(skill) };
}

it("reads the archived exact S003 report through the real starter-pack import judge without writing qualification", () => {
  const judge = new FsStarterPackGateJudge({ repoRoot: root });
  const current = inputVersion("1.0.1");
  const bound = inputVersion("1.0.0");
  const exact = judge.judge({ packId, skills: [current] }).get(stableName);
  const legacy = judge.judge({ packId, skills: [bound] }).get(stableName);
  expect(exact?.subjectVersionDigest).toBe(current.versionDigest);
  expect(exact?.evidenceReportPath).toMatch(/S003-20261001T071444-f3e91b\.json$/u);
  expect(exact?.gates).toHaveLength(6);
  expect(exact?.gates.every(gate => gate.outcome === "pass")).toBe(true);
  expect(legacy?.subjectVersionDigest).toBe(bound.versionDigest);
  expect(legacy?.gates.find(gate => gate.gate === "G4")).toMatchObject({ outcome: "fail", reasonCode: "REPORT_STALE" });

  const rolePack = buildOfficialAgentRolePack();
  const role = rolePack.agents.find(record => record.roleRef === "D002");
  const binding = role?.authoredSkillBindings?.find(record => record.stableId === "S003");
  expect(binding).toMatchObject({ stableName, contentDigest: bound.versionDigest.slice("sha256:".length) });
  expect(binding?.contentDigest).not.toBe(current.versionDigest.slice("sha256:".length));
  const proposalPath = resolve(root, "docs/proposals/PROP-S003-EXACT-PIN-001.md");
  const proposal = readFileSync(proposalPath, "utf8");
  expect(proposal).toContain("状态：D002 隔离迁移获批");
  expect(proposal).toContain("生产与发布不在本次批准范围");
  const priorIsolatedCheck = resolve(root, "docs/testing/work-stack-effects-2026-10-01/cloud-20261130/round104/s003-target-http.exit");
  expect(readFileSync(priorIsolatedCheck, "utf8").trim()).toBe("0");

  if (process.env.WORK_STACK_S003_IMPORT_QUALIFICATION_EVIDENCE) {
    writeFileSync(process.env.WORK_STACK_S003_IMPORT_QUALIFICATION_EVIDENCE, JSON.stringify({
      scope: "Read-only exact archive through real FsStarterPackGateJudge, with historical isolated target HTTP exit cross-reference",
      exact, legacy, role: { ref: role?.roleRef, packVersion: rolePack.packVersion, packDigest: rolePack.packDigest },
      activeRoleDigest: bound.versionDigest, bindingMatchesProposedArchive: false,
      targetIsolation: "R104 observed candidate, no gate records; its cases tear down the synthetic organizations",
      authorizedScope: "PROP-S003-EXACT-PIN-001 records approval for D002 isolated acceptance only",
      remaining: ["Independent equivalent-tool comparison for exact version", "Trusted exact D002 role binding and qualified installation in the isolated organization"],
      gateWriteback: false, approvalsCreated: false, roleBindingChanged: false,
    }, null, 2) + "\n");
  }
}, 30_000);
