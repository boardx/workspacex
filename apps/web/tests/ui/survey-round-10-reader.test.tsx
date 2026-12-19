import { fireEvent, render, screen, within } from "@testing-library/react";
import { it, expect } from "vitest";
import { createSurveyQuestion } from "@repo/contracts/survey-question-types";
import type { SurveyResponse } from "@repo/contracts/survey";
import { InsightStudio } from "@/components/survey/insight/studio";
import { printSurveyReport } from "@/components/survey/report/report-export";
import { buildPaper } from "@/components/survey/insight/paper";
import { analyze } from "@/components/survey/insight/analysis";
import { manuscript, matchesChapter } from "@/components/survey/insight/manuscript";
const questions = [{ ...createSurveyQuestion("rating", "s", 1), title: "满意度" }];
const responses = Array.from(
  { length: 16 },
  (_, i): SurveyResponse => ({
    id: "r" + i,
    role: "customer",
    companySize: "team",
    analysis: "included",
    quality: "normal",
    durationSeconds: 60,
    submittedAt: new Date(2026, 11, 1, 12).toISOString(),
    answers: [{ questionId: "s", value: "3" }],
  }),
);
const page = (rows = responses) => (
  <InsightStudio batchPicker={null} title="课题" questions={questions} responses={rows}>
    {null}
  </InsightStudio>
);
const button = (name: string) => screen.getByRole("button", { name });
const click = (name: string) => fireEvent.click(button(name));
const change = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const paper = () => screen.getByTestId("survey-insight-paper");
it("restores independent edits after navigation, regeneration and a date change while retaining stale checks", () => {
  const ui = render(page());
  click("生成图文报告");
  change("研究目标（选填）", "测试目的");
  click("生成调查报告");
  click("编辑报告");
  change("执行摘要", " ");
  expect(button("保存修改")).toBeDisabled();
  click("重置本次修改");
  change("研究目标（选填）", "修订目标");
  change("执行摘要", "讨论稿");
  fireEvent.keyDown(screen.getByLabelText("执行摘要"), { key: "Enter", ctrlKey: true });
  expect(paper()).toHaveTextContent("讨论稿");
  click("撤销报告修改");
  expect(paper()).not.toHaveTextContent("讨论稿");
  click("重做报告修改");
  click("新建报告");
  expect(screen.getByLabelText("研究目标（选填）")).toHaveValue("修订目标");
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.click(dialog.getByRole("button", { name: "咨询报告" }));
  expect(dialog.getByLabelText("研究目标（选填）")).toHaveValue("");
  expect(dialog.getByLabelText("报告标题")).toHaveValue("课题 · 咨询报告");
  change("研究目标（选填）", "咨询方向");
  fireEvent.click(dialog.getByRole("button", { name: "调查报告" }));
  expect(dialog.getByLabelText("研究目标（选填）")).toHaveValue("修订目标");
  click("生成调查报告");
  expect(paper()).not.toHaveTextContent("讨论稿");
  click("撤销报告修改");
  expect(paper()).toHaveTextContent("讨论稿");
  click("返回看板");
  change("起始日期", "2099-01-01");
  click("恢复范围与草稿");
  click("调查报告");
  expect(paper()).toHaveTextContent("讨论稿");
  expect(button("导出 Markdown")).toBeEnabled();
  ui.rerender(page(responses.slice(1)));
  expect(button("导出 Markdown")).toBeDisabled();
});
it("finds evidence by table content, moves focus to the matching chapter and guards dirty dismissal", () => {
  render(page());
  click("生成图文报告");
  click("生成调查报告");
  change("搜索报告章节", "不同量程");
  fireEvent.keyDown(screen.getByLabelText("搜索报告章节"), { key: "Enter" });
  expect(document.activeElement).toHaveTextContent("量化指标");
  click("回到封面");
  expect(paper()).toHaveFocus();
  click("编辑报告");
  change("执行摘要", "修改内容");
  fireEvent.keyDown(screen.getByLabelText("执行摘要"), { key: "Escape" });
  expect(within(screen.getByRole("dialog")).getByRole("alert")).toHaveTextContent("放弃未保存的修改");
  click("继续编辑");
  expect(screen.getByLabelText("执行摘要")).toHaveValue("修改内容");
});
it("exports a structured text alternative and escapes Markdown, raw HTML and table delimiters", () => {
  const draft = buildPaper(
    analyze({ questions, responses }, true),
    { kind: "survey", title: "<script> [x](link)", audience: "A|B", focus: "s" },
    "v2",
    true,
  );
  const text = manuscript(draft.paper);
  expect(text).not.toContain("<script>");
  expect(text).toContain("A\\|B");
  expect(text).toContain("|---|");
  expect(text).toContain("## 1 · Overview");
  expect(draft.paper.chapters.some((c) => matchesChapter(c, "MEAN 3.00"))).toBe(true);
});

it("discards an invalidated print snapshot after preparing the preview", async () => {
  const article = document.createElement("article");
  let current = true;
  const pending = printSurveyReport(article, undefined, () => current);
  current = false;
  await pending;
  expect(document.querySelector('iframe[title="调研报告 PDF"]')).toBeNull();
});
