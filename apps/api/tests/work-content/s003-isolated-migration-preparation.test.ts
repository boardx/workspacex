import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { prepareD002S003IsolatedMigration } from "../../scripts/prepare-d002-s003-isolated-migration";
import { buildOfficialAgentRolePack } from "../../src/domain/agent/official-role-packs";
import { InvalidSkillStarterPackError } from "../../src/domain/skill/starter-pack";

const root = resolve(import.meta.dirname, "../../../..");

it("projects only the S003 binding and leaves the signed role pack untouched", () => {
  const before = buildOfficialAgentRolePack();
  const bindings = before.agents.find(agent => agent.roleRef === "D002")!.authoredSkillBindings!;
  const reviewed = prepareD002S003IsolatedMigration(root);
  const changes = reviewed.candidateBindings.filter((binding, index) =>
    JSON.stringify(binding) !== JSON.stringify(bindings[index]));
  expect(changes).toEqual([{
    ...bindings.find(binding => binding.stableId === "S003"),
    contentDigest: "7b5be5eda90cc8e90e484d57166604dd406e43a06ed570510a2b06cc36bbd7bd",
  }]);
  expect(reviewed).toMatchObject({
    kind: "d002-isolated-migration-review", roleRef: "D002", activationAvailable: false,
    testedScope: { kind: "synthetic-organization", targetOrganizationAssigned: false },
    existingOfficial: { packVersion: before.packVersion, packDigest: before.packDigest },
  });
  expect(reviewed).not.toHaveProperty("agents");
  expect(buildOfficialAgentRolePack()).toEqual(before);
});

it("refuses the real older archive even though it contains the already bound skill", () => {
  const legacy = JSON.parse(readFileSync(resolve(root, "skills/starter-packs/work-research/1.0.0.json"), "utf8"));
  expect(() => prepareD002S003IsolatedMigration(root, legacy)).toThrow(InvalidSkillStarterPackError);
});
