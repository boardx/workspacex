import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { createSurveyQuestion, type SurveyResponse } from "@repo/contracts/survey";
import { I18nProvider } from "@/lib/i18n/provider";
import { InsightStudio } from "@/components/survey/insight/studio";
import { adjacentRange } from "@/components/survey/insight/periods";
import { submissionCalendar } from "@/components/survey/insight/date-comparison";

const questions = [{ ...createSurveyQuestion("rating", "r", 1), title: "满意度" }];
function day(date: string, normal: number, review = 0, excluded = 0): SurveyResponse[] {
  return Array.from({ length: normal + review + excluded }, (_, i) => ({
    id: date + "-" + i, role: "customer", companySize: "team",
    analysis: i >= normal + review ? "excluded" : "included",
    quality: i >= normal && i < normal + review ? "review" : "normal",
    durationSeconds: 60,
    submittedAt: new Date(date + "T12:00:00").toISOString(),
    answers: [{ questionId: "r", value: "3" }],
  }));
}
const rows = [...day("2024-02-28", 4, 2, 2), ...day("2024-03-01", 8, 2), ...day("2024-03-02", 2)];
const open = (responses = rows, en = false) => render(
  <I18nProvider initialLocale={en ? "en" : "zh-CN"}>
    <InsightStudio batchPicker={null} title="测试课题" questions={questions} responses={responses}>
      {null}
    </InsightStudio>
  </I18nProvider>,
);
const button = (name: string) => screen.getByRole("button", { name });
const click = (name: string) => fireEvent.click(button(name));
const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

it("steps by inclusive calendar ranges across leap days, DST and year boundaries", () => {
  expect(adjacentRange({ from: "2024-03-01", until: "2024-03-02" }, -1))
    .toEqual({ from: "2024-02-28", until: "2024-02-29" });
  expect(adjacentRange({ from: "2024-03-09", until: "2024-03-10" }, 1))
    .toEqual({ from: "2024-03-11", until: "2024-03-12" });
  expect(adjacentRange({ from: "2026-01-01", until: "2026-01-01" }, -1))
    .toEqual({ from: "2025-12-31", until: "2025-12-31" });
  expect(adjacentRange({ from: "2026-01-02", until: "2026-01-01" }, -1)).toBeUndefined();
  expect(adjacentRange({ from: "0001-01-01", until: "0001-01-01" }, -1)).toBeUndefined();
});

it("keeps only daily totals and valid counts, with no pending or excluded responses counted as valid", () => {
  const calendar = submissionCalendar([...rows].reverse());
  expect(calendar.first).toBe("2024-02-28");
  expect(calendar.last).toBe("2024-03-02");
  expect(calendar.days.size).toBe(3);
  expect(calendar.days.get("2024-02-28")).toEqual({ date: "2024-02-28", total: 8, valid: 4 });
});

it("reports actual active dates, prior counts and percentage-point changes and bounds both directions", () => {
  open();
  expect(screen.getByText("实际提交日期 2024-02-28 – 2024-03-02 · 有提交 3 天")).toBeVisible();
  change("起始日期", "2024-03-01");
  change("截止日期", "2024-03-02");
  expect(screen.getByText("上期 2024-02-28 – 2024-02-29")).toBeVisible();
  expect(screen.getByText("有效率 50.0%")).toBeVisible();
  expect(screen.getByText(/本期较上期/)).toHaveTextContent("提交 +4 · 有效 +6 · 有效率 +33.3 个百分点");
  expect(button("下一期")).toBeDisabled();
  click("上一期");
  expect(button("上一期")).toBeDisabled();
  expect(screen.getByText("上期无提交，暂无法比较。")).toBeVisible();
  expect(screen.queryByText(/本期较上期/)).toBeNull();
  click("下一期");
  expect(screen.getByLabelText("起始日期")).toHaveValue("2024-03-01");
  expect(screen.getByLabelText("截止日期")).toHaveValue("2024-03-02");
});

it("returns to the exact original range after a drill-down and a move to an empty day", () => {
  open();
  change("起始日期", "2024-03-01");
  fireEvent.click(screen.getByText("按日核对明细"));
  click("2024-03-01");
  expect(screen.getByText("上期无提交，暂无法比较。")).toBeVisible();
  click("上一期");
  expect(screen.getByText("所选日期没有提交。")).toBeVisible();
  expect(screen.queryByText(/本期较上期/)).toBeNull();
  click("返回原范围");
  expect(screen.getByLabelText("起始日期")).toHaveValue("2024-03-01");
  expect(screen.getByLabelText("截止日期")).toHaveValue("");
  expect(screen.queryByRole("button", { name: "返回原范围" })).toBeNull();
});

it("swaps reversed bounds and retains a report available for the previous date range", () => {
  open(day("2024-03-01", 24));
  click("生成图文报告");
  change("报告标题", "保留原始报告标题");
  click("生成调查报告");
  click("返回看板");
  change("起始日期", "2024-03-02");
  change("截止日期", "2024-02-28");
  expect(screen.getByRole("alert")).toBeVisible();
  click("互换起止日期");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByLabelText("起始日期")).toHaveValue("2024-02-28");
  expect(screen.getByLabelText("截止日期")).toHaveValue("2024-03-02");
  click("恢复范围与草稿");
  click("调查报告");
  expect(screen.getByTestId("survey-insight-paper")).toHaveTextContent("保留原始报告标题");
});

it("shows a zero valid rate in English when the prior period has submissions but none are valid", () => {
  open([...day("2024-01-01", 0, 2), ...day("2024-01-02", 1)], true);
  change("Start date", "2024-01-02");
  expect(screen.getByText("Valid rate 0.0%")).toBeVisible();
  expect(screen.getByText(/Change vs. prior period/)).toHaveTextContent("Submitted -1 · Valid +1 · Valid rate +100.0 pp");
  expect(button("Previous period")).toBeEnabled();
});
