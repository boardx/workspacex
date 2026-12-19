import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { createSurveyQuestion, type SurveyAnswerValue, type SurveyWorkflowQuestion } from "@repo/contracts/survey-question-types";
import { SurveyQuestionRenderer } from "@/components/survey/live/question-renderer";
import { I18nProvider } from "@/lib/i18n/provider";

function Answer({ question, initial }: { question: SurveyWorkflowQuestion; initial?: SurveyAnswerValue }) {
  const [value, setValue] = useState(initial);
  return <SurveyQuestionRenderer question={question} value={value} onChange={setValue} participant />;
}
const choices = {
  ...createSurveyQuestion("multi", "tools", 1),
  title: "常用工具",
  options: ["文档", "图表", "都不用"],
  config: { optionIds: ["doc", "chart", "none"] },
};
const box = (name: string) => screen.getByRole("checkbox", { name });

it("shows the single-choice hint outside the accessible names of the question and options", () => {
  render(<Answer question={{ ...choices, type: "single" }} />);
  const group = within(screen.getByRole("group", { name: "常用工具 *" }));
  expect(group.getByText("单选题")).toBeVisible();
  fireEvent.click(group.getByRole("radio", { name: "文档" }));
  expect(group.getByRole("radio", { name: "文档" })).toBeChecked();
  expect(group.queryByText(/已选/)).toBeNull();
});

it("keeps an unrestricted count in sync across additions and removals", () => {
  render(<Answer question={choices} />);
  const count = screen.getByText("多选题 · 已选 0 项");
  expect(count).toHaveAttribute("aria-live", "polite");
  fireEvent.click(box("图表"));
  fireEvent.click(box("文档"));
  expect(count).toHaveTextContent("已选 2 项");
  fireEvent.click(box("文档"));
  expect(count).toHaveTextContent("已选 1 项");
});

it("ties disabled row styling to native limits, keeping explicit replacements enabled", () => {
  render(<Answer question={{ ...choices, config: { ...choices.config, maxSelections: 1, other: true, exclusiveOptionIds: ["none"] } }} />);
  fireEvent.click(box("文档"));
  for (const name of ["图表", "其他"]) {
    expect(box(name)).toBeDisabled();
    expect(box(name).closest("label")).toHaveClass("has-[:disabled]:cursor-not-allowed", "has-[:disabled]:bg-disabled", "has-[:disabled]:text-disabled-foreground");
  }
  expect(box("都不用")).toBeEnabled();
  fireEvent.click(box("都不用"));
  expect(box("文档")).not.toBeChecked();
  expect(box("图表")).toBeEnabled();
  expect(box("其他")).toBeEnabled();
  expect(screen.queryByText(/已达上限/)).toBeNull();
});

it("reflects the actual star scale without treating an empty answer as a score", () => {
  const question = { ...createSurveyQuestion("rating", "stars", 1), config: { min: 1, max: 3 } };
  render(<Answer question={question} />);
  expect(screen.getByText("未评分 · 满分 3 分")).toBeVisible();
  expect(screen.queryByRole("radio", { checked: true })).toBeNull();
  fireEvent.click(screen.getByRole("radio", { name: "2 星" }));
  expect(screen.getByText("2 / 3 分")).toBeVisible();
  expect(screen.getByRole("radio", { name: "2 星" })).toBeChecked();
});

it("localizes rating feedback and keeps each matrix score scoped to the correct row", () => {
  render(<I18nProvider initialLocale="en"><Answer question={createSurveyQuestion("matrix_scale", "stars", 1)} /></I18nProvider>);
  const first = within(screen.getByRole("group", { name: "项目一 *" }));
  const second = within(screen.getByRole("group", { name: "项目二 *" }));
  fireEvent.click(first.getByRole("radio", { name: "4" }));
  expect(first.getByText("4 out of 5")).toBeVisible();
  expect(second.getByText("Not rated · 5 stars")).toBeVisible();
});

it.each(["open", "short"] as const)("shows live counts on %s without losing native length and remaining count", type => {
  render(<Answer question={{ ...createSurveyQuestion(type, "text", 1), title: "建议", config: { maxLength: 1200 } }} />);
  const field = screen.getByRole("textbox", { name: "建议" });
  expect(field).toHaveAccessibleDescription("已输入 0 字");
  expect(field).toHaveAttribute("maxlength", "1200");
  fireEvent.change(field, { target: { value: "你好" } });
  expect(field).toHaveAccessibleDescription("已输入 2 字");
  fireEvent.change(field, { target: { value: "字".repeat(1190) } });
  expect(field).toHaveAccessibleDescription("已输入 1190 字 · 还可输入 10 字");
});
