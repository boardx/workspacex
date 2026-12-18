import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { createSurveyQuestion, type SurveyResponse } from "@repo/contracts/survey";
import { LiveResponseList } from "@/components/survey/live/response-list";
import { csvLayout } from "@/lib/survey/response-csv";
import { recentRange } from "@/lib/survey/local-range";

const questions = [
  { ...createSurveyQuestion("multi", "q", 1), title: "工具" },
  createSurveyQuestion("email", "e", 2),
  { ...createSurveyQuestion("short", "s", 3), title: "地区" },
];
const rows = Array.from(
  { length: 30 },
  (_, i): SurveyResponse => ({
    id: "surveyrecord-" + (i + 1),
    role: "customer",
    companySize: "team",
    analysis: "included",
    quality: i % 2 ? "normal" : "review",
    durationSeconds: i + 1,
    answers: [],
    submittedAt: new Date(2026, 11, i + 1, 12).toISOString(),
  }),
);
const open = () =>
  render(<LiveResponseList responses={rows} questions={questions} onReview={() => {}} busy={false} />);
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const view = () => screen.getAllByRole("button", { name: "查看完整答卷" })[0]!;
const detail = () => screen.getByRole("region", { name: "答卷详情" });
it("makes ID matches visible, restores search and clears date presets independently", () => {
  open();
  const box = screen.getByLabelText("搜索答卷");
  fireEvent.change(box, { target: { value: "-27" } });
  const marks = screen.getAllByText("-27", { selector: "mark" });
  expect(marks).toHaveLength(2); // both desktop and narrow layouts
  for (const mark of marks) expect(mark.parentElement).toHaveTextContent("surveyrecord-27");
  fireEvent.keyDown(box, { key: "Escape" });
  expect(box).toHaveValue("");
  click("筛选与排序");
  click("近 7 天");
  expect(screen.getAllByRole("button", { name: "查看完整答卷" })).toHaveLength(7);
  click("移除日期");
  click("近 30 天");
  click("清除全部条件");
  expect(screen.getByText("1–10 / 30")).toBeVisible();
  expect(recentRange(+new Date(2026, 0, 1), 7)).toEqual({ from: "2025-12-26", to: "2026-01-01" });
});
it("tracks the current response through sorting, paging and backwards review", () => {
  open();
  fireEvent.click(view());
  click("提交时间");
  expect(detail()).toHaveTextContent("30 / 30");
  fireEvent.change(screen.getByLabelText("每页条数"), { target: { value: "25" } });
  expect(detail()).toHaveTextContent("surveyrecord-1 ·");
  click("上一份待复核");
  expect(detail()).toHaveTextContent("surveyrecord-3 ·");
  click("用时");
  click("用时");
  expect(detail()).toHaveTextContent("3 / 30");
  fireEvent.keyDown(detail(), { key: "Escape" });
  expect(screen.getAllByRole("button", { name: "查看完整答卷" })[2]).toHaveFocus();
});
it("limits inspection to checked rows and derives the real, anonymous column count", () => {
  open();
  fireEvent.click(screen.getByLabelText("选择答卷 surveyrecord-2"));
  click("只看勾选");
  expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(2);
  click("只看勾选");
  click("CSV 列设置");
  fireEvent.change(screen.getByLabelText("查找导出题目"), { target: { value: "地区" } });
  click("仅选匹配项 (1)");
  expect(screen.getByText("6 列（含元数据）")).toBeVisible();
  expect(csvLayout(questions, "anonymous", { wide: true }).headers.join()).not.toContain("Q2");
});
