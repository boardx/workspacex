import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { createSurveyQuestion, type SurveyResponse } from "@repo/contracts/survey";
import { SURVEY_REPORT_SHARE_MIN_SAMPLE as minimum } from "@repo/contracts/survey-report";
import { InsightStudio } from "@/components/survey/insight/studio";
import { I18nProvider } from "@/lib/i18n/provider";

const questions = [createSurveyQuestion("rating", "first", 1), createSurveyQuestion("rating", "second", 2)];
const responses = Array.from({ length: minimum }, (_, i): SurveyResponse => ({
  id: "r" + i, quality: "normal", analysis: "included", role: "", companySize: "",
  submittedAt: "2026-12-15T04:00:00Z", durationSeconds: 90,
  answers: questions.map(q => ({ questionId: q.id, value: "4" })),
}));
const button = (name: string) => screen.getByRole("button", { name });
const change = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
function show(locale: "zh-CN" | "en" = "zh-CN") {
  render(
    <I18nProvider initialLocale={locale}>
      <InsightStudio title="客户体验" batchPicker={null} questions={questions} responses={responses}>{null}</InsightStudio>
    </I18nProvider>,
  );
  fireEvent.click(button(locale === "en" ? "Consulting report" : "咨询报告"));
  return {
    cost: screen.getByLabelText(/^(新增固定成本|Fixed cost)/),
    margin: screen.getByLabelText(/^(单次净贡献|Unit contribution)/),
    generate: button(locale === "en" ? "Generate Consulting report" : "生成咨询报告"),
  };
}

it("normalizes full-width grouped amounts and uses the same rounded-up volume in the report", () => {
  const { cost, margin, generate } = show();
  change(cost, "１２，０００");
  expect(margin).toHaveAccessibleDescription("请填写单次净贡献，或清空测算。");
  expect(generate).toBeDisabled();
  change(margin, "６１");
  expect(screen.getByText(/向上取整/)).toHaveTextContent("12,000 ÷ 61");
  expect(screen.getByText("预计盈亏平衡量为 197 次。")).toBeVisible();
  fireEvent.click(generate);
  expect(screen.getByTestId("survey-insight-paper")).toHaveTextContent("固定成本 12000 元，单次净贡献 61 元，至少需要 197 次新增转化");
});

it("rejects malformed grouping, fractions and non-decimal syntax before generation", () => {
  const { cost, margin, generate } = show();
  change(margin, "1");
  expect(cost).toHaveAccessibleDescription("请填写新增固定成本，或清空测算。");
  for (const invalid of ["1,20", "01,000", "１，，０００", "1,000.5", "1e3", "²", "12 345"]) {
    change(cost, invalid);
    expect(cost).toHaveAttribute("aria-invalid", "true");
    expect(cost).toHaveAccessibleDescription(/新增固定成本须为整数/);
    expect(generate).toBeDisabled();
  }
  change(cost, "1,000");
  change(margin, "1.25");
  expect(margin).toHaveAccessibleDescription(/单次净贡献须为整数/);
  expect(generate).toBeDisabled();
});

it("localizes range errors on both fields and accepts inclusive endpoints", () => {
  const { cost, margin, generate } = show("en");
  change(cost, "10,000,000");
  change(margin, "0");
  expect(cost).toHaveAccessibleDescription("Fixed cost must be between 1 and 9,999,999.");
  expect(margin).toHaveAccessibleDescription("Unit contribution must be between 1 and 9,999,999.");
  expect(generate).toBeDisabled();
  change(cost, "9,999,999");
  change(margin, "1");
  expect(generate).toBeEnabled();
  expect(screen.getByText("Break-even volume of 9999999 conversions.")).toBeVisible();
});

it("clears just the two optional assumptions and restores focus, leaving the report configuration in place", () => {
  const { cost, margin, generate } = show();
  const fields = [
    ["报告标题", "体验改进试点"],
    ["阅读对象", "运营部"],
    ["研究目标（选填）", "制定试点计划"],
    ["重点分析题目", "second"],
  ] as const;
  for (const [label, value] of fields) change(screen.getByLabelText(label), value);
  change(cost, "123");
  change(margin, "456");
  fireEvent.click(button("清空测算"));
  expect(cost).toHaveFocus();
  expect(cost).toHaveValue("");
  expect(margin).toHaveValue("");
  expect(generate).toBeEnabled();
  expect(screen.queryByText(/预计盈亏平衡量/)).toBeNull();
  for (const [label, value] of fields) expect(screen.getByLabelText(label)).toHaveValue(value);
});
