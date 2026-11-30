import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { z } from "zod";
import { AccountHealthCandidateInput, AccountHealthCandidateOutput } from "../src/account-health-candidate";

const script = new URL("../../../skills/work-account-health-candidate/customer-health/scripts/review.cjs", import.meta.url);
const pack = new URL("../../../skills/starter-packs/work-account-health/0.1.0.json", import.meta.url);
type Input = z.input<typeof AccountHealthCandidateInput>;
const { reviewAccountHealth } = createRequire(import.meta.url)(script.pathname) as { reviewAccountHealth: (input: Input) => unknown };
const accountId = "fixture-account";
const source = { accountId, sourceRef: "fixture-record" };
const support = { ...source, openPriorityOne: 0, openEscalations: 0, openPastSla: 0 };
const milestones = { ...source, assessed: 8, overdue: 0 };
const engagement = { ...source, current: 20, comparison: 20 };
function fixture(): Input {
  return { syntheticOnly: true, accountId, support, milestones, engagement };
}
function run(input: Input) {
  return AccountHealthCandidateOutput.parse(reviewAccountHealth(AccountHealthCandidateInput.parse(input)));
}
it("packs the exact version, produces green only when three dimensions support it and keeps citations", () => {
  const skill = JSON.parse(readFileSync(pack, "utf8")).skills[0];
  expect(skill.semanticVersion).toBe("1.0.1");
  expect(skill.files.find((file: { path: string }) => file.path.endsWith("scripts/review.cjs")).contentBase64)
    .toBe(readFileSync(script).toString("base64"));
  expect(run(fixture())).toMatchObject({ overall: "green", evidenceThin: false, dimensions: [
    { dimension: "support", sourceRef: support.sourceRef }, { dimension: "value" }, { dimension: "engagement" },
  ] });
  expect(run({ ...fixture(), milestones: null }).overall).toBe("insufficient-evidence");
});
it("surfaces an open escalation even with missing dimensions", () => {
  expect(run({ ...fixture(), support: { ...support, openEscalations: 1 }, milestones: null, engagement: null }))
    .toMatchObject({ overall: "red", drivers: ["support"], evidenceThin: true });
});
it("applies percentage boundaries and caps a low comparison base", () => {
  const input = fixture();
  expect(run({ ...input, engagement: { ...engagement, current: 17 } })).toMatchObject({ overall: "amber", drivers: ["engagement"] });
  expect(run({ ...input, engagement: { ...engagement, current: 12 }, milestones: { ...milestones, overdue: 4 } }))
    .toMatchObject({ overall: "red", drivers: ["value", "engagement"] });
  expect(run({ ...input, engagement: { ...engagement, current: 3, comparison: 2 } }).dimensions[2])
    .toMatchObject({ color: "amber", lowBase: true });
});
it("rejects mismatched scope and impossible inputs and keeps an empty plan invisible", () => {
  const input = fixture();
  expect(() => run({ ...input, milestones: { ...milestones, overdue: 9 } })).toThrow("S035_INVALID_MILESTONE_COUNTS");
  expect(() => run({ ...input, support: { ...support, accountId: "other" } })).toThrow("S035_ACCOUNT_SCOPE_MISMATCH");
  expect(run({ ...input, milestones: { ...milestones, assessed: 0 } }).dimensions[1]?.color).toBe("not-visible");
});
