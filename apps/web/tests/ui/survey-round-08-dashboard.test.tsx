import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { createSurveyQuestion } from "@repo/contracts/survey-question-types";
import type { SurveyResponse } from "@repo/contracts/survey";
import { periods } from "@/components/survey/insight/periods";
import { trend } from "@/components/survey/insight/graphics";
import { InsightStudio } from "@/components/survey/insight/studio";

const questions = [
  { ...createSurveyQuestion("multi", "q", 1), title: "购物", options: ["线上", "超市"], config: undefined },
  { ...createSurveyQuestion("rating", "r", 2), title: "体验" },
];
const rows = Array.from(
  { length: 20 },
  (_, i): SurveyResponse => ({
    id: "row-" + i,
    role: "customer",
    companySize: "team",
    analysis: "included",
    quality: "normal",
    durationSeconds: 100,
    submittedAt: new Date(2026, 11, i < 10 ? 1 : 15, 12).toISOString(),
    answers: [
      { questionId: "q", value: i % 2 ? ["线上", "超市"] : ["线上"] },
      ...(i < 12 ? [{ questionId: "r", value: "3" }] : []),
    ],
  }),
);
const open = () =>
  render(
    <InsightStudio batchPicker={null} questions={questions} responses={rows} title="市场调研">
      {null}
    </InsightStudio>,
  );
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
it("keeps empty local days, long ranges, leap days and cross-year bins bounded without losing totals", () => {
  const days = [
    { date: "2024-02-28", total: 10, valid: 8 },
    { date: "2024-03-01", total: 20, valid: 12 },
  ];
  expect(periods(days)[1]).toEqual({ date: "2024-02-29", end: "2024-02-29", total: 0, valid: 0 });
  const bins = periods(days, "2023-01-01", "2025-01-02");
  expect(bins.length).toBeLessThanOrEqual(7);
  expect(bins.at(-1)?.end).toBe("2025-01-02");
  expect(bins.reduce((n, b) => n + b.valid, 0)).toBe(20);
  expect(trend(days, false, false, "2023-01-01", "2025-01-02").svg).toContain("2023-01-01");
  expect(periods([])).toEqual([]);
});
it("filters by daily detail and jumps back to all dates after an empty range", () => {
  open();
  fireEvent.click(screen.getByText("按日核对明细"));
  click("2026-12-01");
  expect(screen.getByText("2026-12-01 – 2026-12-01")).toBeVisible();
  fireEvent.change(screen.getByLabelText("截止日期"), { target: { value: "" } });
  fireEvent.change(screen.getByLabelText("起始日期"), { target: { value: "2027-01-01" } });
  click("查看全部日期");
  fireEvent.click(screen.getByText("全部日期"));
  click("近 7 天");
  expect(screen.getByText("2026-12-09 – 2026-12-15")).toBeVisible();
});
it("supports ranking by coverage, option searches, score filters and recovery", () => {
  open();
  const change = (name: string, value: string) =>
    fireEvent.change(screen.getByLabelText(name), { target: { value } });
  expect(screen.getByText(/人均选择 1.50/)).toBeVisible();
  change("题目排序", "coverage");
  expect(screen.getAllByRole("heading", { name: /^Q/ })[0]).toHaveTextContent("体验");
  change("搜索统计题目", "超市");
  expect(screen.queryByRole("heading", { name: /体验/ })).toBeNull();
  change("统计类型", "score");
  expect(screen.getByText("没有匹配的统计题目。")).toBeVisible();
  click("重置题目筛选");
  expect(screen.getAllByRole("heading", { name: /^Q/ })).toHaveLength(2);
});
