import * as React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { createSurveyQuestion, type SurveyWorkflowQuestion as Question } from "@repo/contracts/survey-question-types";
import { I18nProvider } from "@/lib/i18n/provider";
import { SurveyQuestionEditor } from "@/components/survey/live/question-editor";
import { matchesQuestionType } from "@/components/survey/live/question-library";

function sample(): Question[] {
  const first = createSurveyQuestion("single", "q1", 1);
  const amount = createSurveyQuestion("number", "q2", 2);
  return [
    { ...first, title: "区域", options: ["华北", "上海市"], chapterId: "A", config: {
      ...first.config, jumpTo: [{ optionId: first.config!.optionIds![0]!, targetId: "q3" }],
    } },
    { ...amount, title: "月度 A", required: false, chapterId: "A", config: {
      preset: "amount", description: "总开销", visibleWhen: [{ questionId: first.id, operator: "equals", value: first.config!.optionIds![0]! }],
    }, provenance: { source: "template", certifiedAt: "2026-12-16T00:00:00Z" } },
    { ...createSurveyQuestion("number","q3",3), title: "月度  ａ", chapterId: "AA" },
    { ...createSurveyQuestion("page_break","separator",4), title: "结束" },
  ];
}

function editor(items = sample(), en = false) {
  const changes = vi.fn<(q: Question[]) => void>();
  function Designer() {
    const [questions, setQuestions] = React.useState(items);
    return <I18nProvider initialLocale={en ? "en" : "zh-CN"}>
      <SurveyQuestionEditor studioLayout questions={questions} onChange={next => {
        setQuestions(next);
        changes(next);
      }} />
    </I18nProvider>;
  }
  render(<Designer />);
  return changes;
}
const button = (name: string) => screen.getByRole("button", { name });
const click = (name: string) => fireEvent.click(button(name));
const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const rows = () => within(screen.getByRole("dialog")).queryAllByRole("button", { name: /^选择题目/ });

it("searches by normalized order, ranges and groups of authored details", () => {
  editor();
  click("题目大纲");
  change("搜索题目", "Ｑ０２–Ｑ０３");
  expect(rows().map(row => row.textContent)).toHaveLength(2);
  change("搜索题目", "#3");
  expect(rows()[0]).toHaveAccessibleName(/选择题目 3/);
  change("搜索题目", "总开销 月度 Ａ");
  expect(rows()).toHaveLength(1);
  expect(rows()[0]).toHaveTextContent("总开销");
  change("搜索题目", "上海");
  expect(rows()[0]).toHaveTextContent("上海市");
});

it("distinguishes references, duplicated titles, optional fields and exact chapters", () => {
  editor();
  click("题目大纲");
  change("筛选题目", "referenced");
  expect(rows()).toHaveLength(2);
  expect(rows()[0]).toHaveAccessibleName(/选择题目 1/);
  expect(rows()[1]).toHaveAccessibleName(/选择题目 3/);
  change("筛选题目", "optional");
  expect(rows()).toHaveLength(1);
  change("筛选题目", "duplicates");
  expect(rows()).toHaveLength(2);
  change("按章节筛选", "A");
  expect(rows()).toHaveLength(1);
  change("按题型筛选", "amount");
  expect(rows()[0]).toHaveTextContent("金额");
  change("按题型筛选", "number");
  expect(rows()).toHaveLength(0);
  click("重置筛选");
  expect(rows()).toHaveLength(4);
  expect(screen.getByLabelText("搜索题目")).toHaveFocus();
});

it("surfaces configuration diagnostics in the filtered list", () => {
  const items = sample();
  items[0]!.options = [];
  editor(items);
  click("题目大纲");
  change("筛选题目","issues");
  expect(rows()[0]).toHaveTextContent("至少配置两个选项");
});

it("applies a chapter to just the visible selection and restores certification on undo", () => {
  const before = sample();
  const changes = editor(before);
  click("题目大纲");
  change("筛选题目", "optional");
  fireEvent.click(screen.getByLabelText("全选筛选结果"));
  change("批量设置章节", "AA");
  click("应用章节");
  const next = changes.mock.lastCall![0];
  expect(next.map(q => q.chapterId)).toEqual(["A","AA","AA","general"]);
  expect(next[1]?.provenance?.certifiedAt).toBeUndefined();
  expect(next[1]?.config).toEqual(before[1]?.config);
  click("关闭");
  click("撤销最近修改");
  expect(changes.mock.lastCall![0]).toEqual(before);
});

it("only opens a unique result after IME completion", async () => {
  const changes = editor();
  click("题目大纲");
  const search = screen.getByLabelText("搜索题目");
  change("搜索题目", "月度");
  fireEvent.keyDown(search, {key:"Enter"});
  change("搜索题目", "Q02");
  fireEvent.keyDown(search, {key:"Enter", keyCode:229});
  expect(screen.getByRole("dialog")).toBeVisible();
  fireEvent.keyDown(search, {key:"Enter"});
  await waitFor(() => expect(document.activeElement).toHaveAttribute("data-survey-question-id","q2"));
  expect(changes).not.toHaveBeenCalled();
});

it("scopes the library to types actually used and allows keyboard traversal", () => {
  editor();
  click("在末尾添加题目");
  fireEvent.change(screen.getByTestId("kind-filter"), {target:{value:"used"}});
  expect(screen.getAllByTestId(/^add-kind-/)).toHaveLength(4);
  const input = screen.getByTestId("kind-search");
  fireEvent.keyDown(input, {key:"ArrowDown"});
  expect(screen.getByTestId("add-kind-single")).toHaveFocus();
  fireEvent.keyDown(document.activeElement!, {key:"End"});
  expect(screen.getByTestId("add-kind-page_break")).toHaveFocus();
  fireEvent.keyDown(document.activeElement!, {key:"Home"});
  expect(screen.getByTestId("add-kind-single")).toHaveFocus();
  fireEvent.change(input, {target:{value:"人民币"}});
  expect(screen.getAllByTestId(/^add-kind-/)).toHaveLength(1);
  expect(screen.getByTestId("add-kind-amount")).toBeVisible();
});

it("uses the same category and intent search in the sidebar, including full-width English", () => {
  expect(matchesQuestionType("matrix_scale", "矩阵填空 评分")).toBe(true);
  expect(matchesQuestionType("signature", "ＳＩＧＮ　签收")).toBe(true);
  const changes = editor();
  click("题型工具箱");
  const input = screen.getByLabelText("搜索题型");
  fireEvent.change(input,{target:{value:"签收"}});
  fireEvent.keyDown(input,{key:"Enter",isComposing:true});
  expect(changes).not.toHaveBeenCalled();
  fireEvent.keyDown(input,{key:"Enter"});
  expect(changes.mock.lastCall![0][1]?.type).toBe("signature");
});
