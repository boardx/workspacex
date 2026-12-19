import { it, expect } from "vitest";
import { buildPaper, type ReportOptions } from "@/components/survey/insight/paper";
import type { Insights, Measure } from "@/components/survey/insight/analysis";
const question = (id: string): Measure => ({
  id,
  name: "Question " + id,
  base: 48,
  visible: 48,
  multiple: false,
  score: "Mean 4",
  options: [],
});
const options: ReportOptions = {
  title: "Study",
  audience: "Team",
  kind: "survey",
  focus: "channels",
  objective: "Test demand",
};
const channels: Measure = {
  ...question("channels"),
  multiple: true,
  score: undefined,
  options: [
    { label: "A", num: 24 },
    { label: "B", num: 24 },
  ],
  matrix: [
    [24, 12],
    [12, 24],
  ],
};
const data: Insights = {
  valid: 50,
  submitted: 50,
  pending: 0,
  excluded: 0,
  from: "",
  until: "",
  duration: "00:28",
  durationBand: [15, 32],
  timeline: [{ date: "2026-12-20", total: 50, valid: 50 }],
  measures: [
    ...Array.from({ length: 15 }, (_, i) => question(String(i + 1))),
    channels,
    { ...question("lowest"), visible: 50, base: 20 },
  ],
};
it("reports ties, missing items, duration spread, full coverage, metrics and deduplicated overlap", () => {
  const draft = buildPaper(data, options, "v1", true);
  expect(draft.exportable).toBe(true);
  expect(JSON.stringify(draft.paper.chapters)).toContain(
    JSON.stringify(["Question 1", "—", "—", "48", "—", "—"]),
  );
  expect(draft.paper.summary).toContain("2 joint leaders");
  const chapters = JSON.stringify(draft.paper.chapters);
  for (const fragment of [
    "Test demand",
    "Review Question lowest",
    "15 and 32",
    "33.3%",
    "Summary · 2/2",
    "Item coverage · 2/2",
    "Question 15",
  ])
    expect(chapters).toContain(fragment);
  expect(() => buildPaper(data, { ...options, focus: "vanished" }, "v1", true)).toThrow(RangeError);
});
it("protects small counts that appear only in the long tail of the full option table", () => {
  const focus = {
    ...channels,
    options: [
      ...Array.from({ length: 8 }, (_, i) => ({ label: String(i), num: 10 })),
      { label: "tail", num: 1 },
    ],
  };
  const draft = buildPaper({ ...data, measures: [focus] }, options, "v1", false);
  expect(JSON.stringify(draft.paper.chapters)).toContain("tail");
  expect(draft.exportable).toBe(false);
});
it("rounds up each scenario independently without inferring a winner from tied choices", () => {
  const draft = buildPaper(data, { ...options, kind: "consulting", cost: 10000, margin: 60 }, "v1", true);
  const text = JSON.stringify(draft.paper.chapters);
  for (const n of ["209", "167", "139", "Test demand", "Pilot Question channels"]) expect(text).toContain(n);
});
