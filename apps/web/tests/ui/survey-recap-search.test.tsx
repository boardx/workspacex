import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { createSurveyQuestion, type SurveyWorkflowQuestion } from "@repo/contracts/survey-question-types";
import { AnswerReview } from "@/components/survey/live/answer-review";
import { I18nProvider } from "@/lib/i18n/provider";

const questions: SurveyWorkflowQuestion[] = [
  { ...createSurveyQuestion("short", "region", 1), title: "服务区域" },
  { ...createSurveyQuestion("email", "email", 2), title: "联系邮箱 Ｖ２", required: false },
  { ...createSurveyQuestion("short", "name", 3), title: "联系人姓名" },
  { ...createSurveyQuestion("open", "extra", 4), title: "其他意见", required: false },
];
const example = {
  questions, answers: { region: "私密答案", email: "invalid" },
  completed: new Set(["region"]), marked: new Set(["email", "region", "hidden"]),
  names: {}, onNavigate: vi.fn(), disabled: false,
};

function show(props = example, locale: "zh-CN" | "en" = "zh-CN") {
  render(<I18nProvider initialLocale={locale}><AnswerReview {...props} /></I18nProvider>);
  fireEvent.click(screen.getByRole("button", { name: /核对答案|Review answers/ }));
  return within(screen.getByRole("dialog"));
}
const query = (value: string) => fireEvent.change(screen.getByRole("searchbox"), { target: { value } });
const button = (name: string) => screen.getByRole("button", { name });

it("uses exact visible positions for Q2, leading zeros and full-width numbers, even when Q20 contains Q2", () => {
  const rows = Array.from({ length: 20 }, (_, i) => ({
    ...createSurveyQuestion("short", "q" + i, i + 1), title: i === 19 ? "Q2 汇总" : "题干 " + (i + 1),
  }));
  const recap = show({ ...example, questions: rows });
  for (const key of ["Q2", "q02", "Ｑ０２"]) {
    query(key);
    expect(recap.getAllByRole("listitem")).toHaveLength(1);
    expect(recap.getByText("第 2 题")).toBeVisible();
  }
  query("Q20");
  expect(recap.getByText("第 20 题")).toBeVisible();
});

it("normalizes width, case, keyword order and whitespace in titles without searching private answers", () => {
  const recap = show();
  query("  v2　邮箱   联系  ");
  expect(recap.getAllByRole("listitem")).toHaveLength(1);
  expect(recap.getByText("联系邮箱 Ｖ２")).toBeVisible();
  query("Q2 联系");
  expect(recap.getByText("第 2 题")).toBeVisible();
  query("私密答案");
  expect(recap.getByText("没有匹配的题目")).toBeVisible();
});

it("counts only visible matches per scope while preserving each filter's accessible name", () => {
  show();
  const check = (counts: string[]) => ["全部题目", "仅标记", "待检查"].forEach((name, i) => {
    expect(button(name)).toHaveTextContent(counts[i]!);
    expect(button(name)).toHaveAccessibleDescription(counts[i]!);
  });
  check(["4", "2", "2"]);
  query("联系");
  check(["2", "1", "2"]);
  fireEvent.click(button("仅标记"));
  check(["2", "1", "2"]);
  expect(screen.getAllByRole("listitem")).toHaveLength(1);
});

it("distinguishes missing required answers from invalid optional answers using the canonical localized issue", () => {
  const recap = show(example, "en");
  fireEvent.click(button("Needs attention"));
  expect(recap.getAllByRole("listitem")).toHaveLength(2);
  const email = recap.getByRole("button", { name: /Question 2/ });
  expect(email).toHaveTextContent("Invalid answer");
  expect(email).toHaveTextContent("Enter a valid email address.");
  const missing = recap.getByRole("button", { name: /Question 3/ });
  expect(missing).toHaveTextContent("Required answer missing");
  expect(missing).toHaveTextContent("Complete this required question.");
});

it("clears a failed search without clearing the flagged scope", () => {
  const recap = show();
  fireEvent.click(button("仅标记"));
  query("Q3");
  expect(recap.getByText("没有匹配的题目")).toBeVisible();
  fireEvent.click(button("清除搜索"));
  expect(recap.getByRole("searchbox")).toHaveFocus();
  expect(recap.getByRole("searchbox")).toHaveValue("");
  expect(button("仅标记")).toHaveAttribute("aria-pressed", "true");
  expect(recap.getAllByRole("listitem")).toHaveLength(2);
});

it("explains empty pending and flagged ranges separately", () => {
  const recap = show({ ...example, questions: [questions[0]!], marked: new Set() });
  fireEvent.click(button("仅标记"));
  expect(recap.getByText("还没有标记题目")).toBeVisible();
  fireEvent.click(button("待检查"));
  expect(recap.getByText("没有待检查的题目")).toBeVisible();
  fireEvent.click(button("查看全部题目"));
  expect(button("全部题目")).toHaveFocus();
  expect(recap.getAllByRole("listitem")).toHaveLength(1);
});
