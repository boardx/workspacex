import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import type { TenantSession } from "../../src/application/ports/database.port";
import { buildOfficialAgentRolePack } from "../../src/domain/agent/official-role-packs";
import { skillContentDigest, verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import { resolveOfficialRoleSkillRefs } from "../../src/infrastructure/agent/resolve-official-role-skill-refs";

function loadSearch(version: string) {
  const path = new URL(`../../../../skills/starter-packs/work-research/${version}.json`, import.meta.url);
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(path, "utf8")), {
    packId: "work-research",
    packVersion: version,
  });
  const skill = pack.skills.find((item) => item.stableName === "enterprise-search");
  if (!skill) throw new Error(`missing S003 in ${version}`);
  expect(skill.semanticVersion).toBe(version);
  return skillContentDigest(skill);
}

it("keeps the exact official S003 pin independent from a different source-qualified package", async () => {
  const legacy = loadSearch("1.0.0");
  const qualified = loadSearch("1.0.1");
  const gate = JSON.parse(readFileSync(new URL(
    "../../../../docs/testing/work-stack-effects-2026-10-01/cloud-20261130/round102/gate003.json",
    import.meta.url,
  ), "utf8")).statuses[0];
  expect(gate.stableId).toBe("S003");
  expect(gate.subjectVersionDigest).toBe(`sha256:${qualified}`);
  expect(gate.gates.map((item: { gate: string; outcome: string }) => [item.gate, item.outcome]))
    .toEqual(["G0", "G1", "G2", "G3", "G4", "G5"].map((gateId) => [gateId, "pass"]));
  expect(legacy).not.toBe(qualified);

  const officialPack = buildOfficialAgentRolePack();
  const role = officialPack.agents.find((item) =>
    item.authoredSkillBindings?.some((binding) => binding.stableId === "S003"),
  );
  expect(role).toBeDefined();
  expect(role!.authoredSkillBindings!.find((binding) => binding.stableId === "S003")?.contentDigest).toBe(legacy);

  const orgId = "synthetic-s003-target";
  const exactRow = { skill_id: "s003", version_id: "v1", name: "Enterprise search", channel: "verified", published: true };
  const rows = [
    { orgId, digest: qualified, row: { ...exactRow, version_id: "v2" } },
    { orgId: "synthetic-s003-other", digest: legacy, row: exactRow },
  ];
  const query = vi.fn(async (_sql: string, args: readonly string[]) => ({
    rows: args[1] === "S003"
      ? rows.filter((entry) => entry.orgId === args[0] && entry.digest === args[3]).map((entry) => entry.row)
      : [],
  }));
  const session = { query } as unknown as TenantSession;
  const resolve = async () => (await resolveOfficialRoleSkillRefs(session, orgId, officialPack)).get(role!.stableName)!;

  const missing = await resolve();
  expect(query.mock.calls.some(([, args]) => JSON.stringify(args) === JSON.stringify([orgId, "S003", "enterprise-search", legacy]))).toBe(true);
  expect(missing.pins).toEqual([]);
  expect(missing.pending).toContainEqual(expect.objectContaining({ stableId: "S003", reason: "missing_version" }));

  rows.push({ orgId, digest: legacy, row: { ...exactRow, channel: "candidate" } });
  const pending = await resolve();
  expect(pending.pins).toEqual([]);
  expect(pending.pending).toContainEqual(expect.objectContaining({ stableId: "S003", reason: "awaiting_verification" }));

  rows[2]!.row = exactRow;
  const resolved = await resolve();
  expect(resolved.pins).toEqual(["v1"]);
  expect(resolved.pending.some((binding) => binding.stableId === "S003")).toBe(false);
});
