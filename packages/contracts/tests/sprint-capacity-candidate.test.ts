import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { SprintCapacityCandidateInput, SprintCapacityCandidateOutput } from "../src/sprint-capacity-candidate";

const require = createRequire(import.meta.url);
const scriptPath = "../../../skills/work-sprint-capacity-candidate/sprint-planning/scripts/capacity.cjs";
const { preflight } = require(scriptPath) as { preflight: (input: unknown) => unknown };
const member = { principalId: "part-time", allocation: 0.5, ptoDates: ["2026-06-02", "2026-06-02", "2026-06-06"],
  onCallDates: ["2026-06-02", "2026-06-03", "2026-06-03"], recurringMeetingHoursPerWeek: 5 };
const fixture = {
  syntheticOnly: true, market: "US", startDate: "2026-06-01", endDate: "2026-06-05",
  ceremonyHours: 3, loadCeiling: 0.85, members: [member],
  mustItems: [
    { candidateId: "team-estimated", estimateSource: "team" },
    { candidateId: "needs-team", estimateSource: "skill-proposed" },
    { candidateId: "missing", estimateSource: "missing" },
  ],
};
const run = (changes = {}) => SprintCapacityCandidateOutput.parse(preflight(SprintCapacityCandidateInput.parse({ ...fixture, ...changes })));

it("checks the exact bundled method bytes", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../skills/starter-packs/work-sprint-capacity/0.1.0.json", import.meta.url), "utf8"));
  expect(pack.skills[0].semanticVersion).toBe("1.0.1");
  const method = pack.skills[0].files.find(({ path }: { path: string }) => path === "scripts/capacity.cjs");
  expect(Buffer.from(method.contentBase64, "base64")).toEqual(readFileSync(require.resolve(scriptPath)));
});

it("deducts weekday PTO, meeting time and on-call once, then applies allocation and the cold-start ceiling", () => {
  const result = run();
  expect(result.capacity.people).toEqual([{
    principalId: "part-time", workingDays: 5, ptoDays: 1, meetingDays: 1,
    onCallDaysLost: 0.5, allocation: 0.5, availablePersonDays: 1.25, source: "declared-by-caller",
  }]);
  expect(result.capacity).toMatchObject({ basis: "cold-start", unit: "person-days", capacity: 1.25,
    loadCeiling: 0.6, committedLoadLimit: 0.75 });
  expect(result.assumptions).toContain("undeclared-us-holidays-not-deducted");
  expect(result.risks).toEqual(["no-velocity-baseline"]);
  expect(result.needsEstimate).toEqual(["needs-team", "missing"]);
});

it("prorates recurring meetings for a partial week and never reports negative capacity", () => {
  expect(run({ endDate: "2026-06-03" }).capacity.people[0]?.meetingDays).toBe(0.75);
  expect(run({ ceremonyHours: 80 }).capacity).toMatchObject({ capacity: 0, committedLoadLimit: 0 });
});

it("fails closed when no authoritative CN calendar can be resolved", () => {
  expect(() => run({ market: "CN" })).toThrow("CALENDAR_UNRESOLVED");
});

it.each([
  { startDate: "2026-02-30" },
  { endDate: "2026-05-31" },
  { members: [member, member] },
  { mustItems: [fixture.mustItems[0], fixture.mustItems[0]] },
  { members: [{ ...member, onCallDates: ["2026-06-31"] }] },
])("rejects invalid dates, windows or duplicate entity IDs (%j)", changes => {
  expect(() => run(changes)).toThrow("INPUT_INVALID");
});

it("rejects excessive requested ceilings and unverified execution state", () => {
  expect(() => run({ loadCeiling: 0.851 })).toThrow();
  expect(() => run({ readyForCommit: true })).toThrow();
  expect(() => run({ syntheticOnly: false })).toThrow();
});
