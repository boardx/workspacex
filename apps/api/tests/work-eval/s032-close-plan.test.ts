import { expect, it } from "vitest";
import { newRow } from "../../src/application/work-eval/s032-close-evidence";
import { orderRows, schedule } from "../../src/application/work-eval/s032-close-scheduling";

const step = (id: string, days: number | null, dependsOn: string[] = []) =>
  newRow(id, id, "org-policy", { side: "us" }, dependsOn, days, days === null ? "unset" : "org-standard", [], "internal");

it("reports the longest parallel path and leaves shorter branches out of the blocking rows", () => {
  const { ordered, cycle } = orderRows([step("join", 1, ["long", "short"]), step("short", 2), step("long", 4)]);
  expect(cycle).toEqual([]);
  expect(schedule(ordered, "2026-09-21", "2026-09-25")).toMatchObject({
    criticalPath: ["long", "join"], blockingRows: ["long", "join"],
    earliestCredibleSignDate: "2026-09-28", feasibility: "infeasible",
  });
});

it("respects both a holiday and its make-up working Saturday", () => {
  const calendar = { jurisdiction: "CN" as const, nonWorkingDates: ["2026-10-08"], workingDates: ["2026-10-10"] };
  const result = schedule([step("signing", 2)], "2026-10-07", "2026-10-12", calendar);
  expect(result.earliestCredibleSignDate).toBe("2026-10-10");
});

it("keeps the entire schedule indeterminate for an unknown required duration on a parallel branch", () => {
  const result = schedule([step("known", 2), step("unknown", null)], "2026-09-21", "2026-09-30");
  expect(result).toMatchObject({ feasibility: "indeterminate", earliestCredibleSignDate: null, indeterminateRows: ["unknown"] });
});
