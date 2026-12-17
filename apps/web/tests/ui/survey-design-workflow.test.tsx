import * as React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { createSurveyQuestion, type SurveyWorkflowQuestion as Question } from "@repo/contracts/survey-question-types";
import { I18nProvider } from "@/lib/i18n/provider";
import { SurveyQuestionEditor } from "@/components/survey/live/question-editor";

function sample() {
  const first = { ...createSurveyQuestion("single", "source", 1), title: "合作意向" };
  const target = { ...createSurveyQuestion("single", "target", 2), title: "使用频率", chapterId: "习惯" };
  const follow = { ...createSurveyQuestion("short", "follow", 3), title: "合作说明" };
  first.config!.jumpTo = [{ optionId: first.config!.optionIds![1]!, targetId: target.id }];
  follow.config!.visibleWhen = [{ questionId: target.id, operator: "equals", value: target.config!.optionIds![0]! }];
  return [first, target, follow] as const;
}
function editor(initial: Question[], props: { locked?: boolean; disabled?: boolean } = {}) {
  const changed = vi.fn<(questions: Question[]) => void>();
  function Designer() {
    const [questions, setQuestions] = React.useState(initial);
    return <SurveyQuestionEditor studioLayout {...props} questions={questions} onChange={next => {
      changed(next);
      setQuestions(next);
    }} />;
  }
  render(<Designer />);
  return { changed, latest: () => changed.mock.lastCall![0] };
}
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const choose = (name: string, value: string) =>
  fireEvent.change(screen.getByRole("combobox", { name }), { target: { value } });
const fill = (name: string, value: string) =>
  fireEvent.change(screen.getByRole("textbox", { name }), { target: { value } });

it("combines outline rule and issue filters with text search, including in read-only mode", () => {
  const [first, target, follow] = sample();
  editor([first, { ...target, options: [] }, follow], { locked: true });
  click("题目大纲");
  choose("筛选题目", "logic");
  expect(screen.getAllByRole("button", { name: /选择题目/ })).toHaveLength(2);
  fireEvent.change(screen.getByRole("searchbox", { name: "搜索题目" }), { target: { value: "说明" } });
  expect(screen.getByRole("button", { name: "选择题目 3：合作说明" })).toBeVisible();
  expect(screen.queryByRole("checkbox")).toBeNull();
  choose("筛选题目", "issues");
  expect(screen.getByText("没有匹配的题目")).toBeVisible();
  fireEvent.change(screen.getByRole("searchbox", { name: "搜索题目" }), { target: { value: "习惯" } });
  expect(screen.getByRole("button", { name: "选择题目 2：使用频率" })).toBeVisible();
});

it("applies required status to selected questions in one undoable operation and skips page elements", () => {
  const [first, target] = sample();
  const items = [first, target, createSurveyQuestion("page_break", "page", 3)];
  const { latest, changed } = editor(items);
  click("题目大纲");
  fireEvent.click(screen.getByRole("checkbox", { name: "全选筛选结果" }));
  click("设为选答");
  expect(changed).toHaveBeenCalledTimes(1);
  expect(latest().map(q => q.required)).toEqual([false, false, false]);
  click("关闭");
  click("撤销最近修改");
  expect(latest()).toEqual(items);
});

it("moves a question across a page without changing its identity and rejects broken jumps", () => {
  const [first, target] = sample();
  const separator = createSurveyQuestion("page_break", "page", 2);
  const { changed, latest } = editor([first, separator, { ...target, order: 3 }]);
  choose("移动到位置", "3");
  expect(changed).not.toHaveBeenCalled();
  expect(screen.getByRole("alert")).toHaveTextContent("跳转");
  choose("移动到位置", "2");
  expect(latest().map(q => q.id)).toEqual(["page", "source", "target"]);
  expect(latest()[1]!.config?.jumpTo).toEqual(first.config!.jumpTo);
});

it("confirms removal of both incoming rules and restores all references on undo", () => {
  const items = [...sample()];
  const { changed, latest } = editor(items);
  click("删除第 2 题");
  const dialog = screen.getByRole("alertdialog");
  expect(dialog).toHaveTextContent("合作意向");
  expect(dialog).toHaveTextContent("合作说明");
  click("取消");
  expect(changed).not.toHaveBeenCalled();
  click("删除第 2 题");
  click("删除并清理规则");
  expect(latest().map(q => q.id)).toEqual(["source", "follow"]);
  expect(latest()[0]!.config?.jumpTo).toHaveLength(0);
  expect(latest()[1]!.config?.visibleWhen).toHaveLength(0);
  click("撤销删除");
  expect(latest()).toEqual(items);
  click("重做最近修改");
  expect(latest()).toHaveLength(2);
});

it("keeps stable options, other, shuffling and rules when switching between single choice and dropdown", () => {
  const [first, target, follow] = sample();
  Object.assign(first.config!, { other: true, shuffleOptions: true });
  const { latest } = editor([first, target, follow]);
  choose("题型", "dropdown");
  expect(screen.getByRole("alertdialog")).toHaveTextContent("保留选项");
  click("确认切换");
  expect(latest()[0]).toEqual({ ...first, type: "dropdown" });
  choose("题型", "single");
  click("确认切换");
  expect(latest()[0]).toEqual(first);
});

it("drops a question at the hovered card in its chapter rather than appending it", () => {
  const { latest } = editor([...sample()]);
  const dataTransfer = { setData: vi.fn(), getData: () => "short" };
  const item = screen.getByRole("button", { name: "编辑第 2 题：使用频率" });
  fireEvent.dragStart(screen.getByTestId("add-question-short"), { dataTransfer });
  fireEvent.dragOver(item, { dataTransfer });
  fireEvent.drop(item, { dataTransfer });
  expect(latest()[1]).toMatchObject({ type: "short", order: 2, chapterId: "习惯" });
  expect(latest()[2]?.id).toBe("target");
});

it("checks required fields and format before changing page and focuses the first error", () => {
  const { changed } = editor([
    createSurveyQuestion("email", "email", 1),
    createSurveyQuestion("page_break", "page", 2),
    createSurveyQuestion("file", "file", 3),
  ]);
  click("试填问卷");
  click("下一页");
  expect(screen.getByText("请完成必答题")).toBeVisible();
  expect(document.getElementById("answer-email")).toHaveFocus();
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "bad" } });
  expect(screen.getByText("邮箱格式不正确")).toBeVisible();
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "tester@example.com" } });
  click("下一页");
  click("完成试填");
  expect(screen.getByText(/附件和签名/)).toBeVisible();
  expect(changed).not.toHaveBeenCalled();
});

it("completes locally, omits now-hidden answers from the receipt and resets for another run", () => {
  const [, target, follow] = sample();
  const { changed } = editor([target, follow]);
  click("试填问卷");
  fireEvent.click(screen.getByLabelText("选项一"));
  fill("合作说明", "需要隐藏的值");
  fireEvent.click(screen.getByLabelText("选项二"));
  click("完成试填");
  const result = screen.getByRole("region", { name: "试填结果" });
  expect(result).toHaveTextContent("选项二");
  expect(result).not.toHaveTextContent("需要隐藏的值");
  click("重新试填");
  expect(screen.getByLabelText("选项二")).not.toBeChecked();
  expect(changed).not.toHaveBeenCalled();
});

it("shows the current conditional route and returns to the hidden question for editing", () => {
  const [, target, follow] = sample();
  const { changed } = editor([target, follow]);
  click("试填问卷");
  fireEvent.click(screen.getByText("试填路径"));
  const route = screen.getByRole("list", { name: "试填路径" });
  expect(route).toHaveTextContent("未显示");
  fireEvent.click(screen.getByLabelText("选项一"));
  expect(route).not.toHaveTextContent("未显示");
  fireEvent.click(screen.getByLabelText("选项二"));
  fireEvent.click(within(route).getByRole("button", { name: "返回设计并编辑合作说明" }));
  expect(document.activeElement).toHaveAttribute("data-survey-question-id", "follow");
  expect(changed).not.toHaveBeenCalled();
});

it("keeps trial answers and the selected width between preview and trial", () => {
  const { changed } = editor([{ ...createSurveyQuestion("short", "one", 1), title: "公司" }]);
  click("手机预览");
  click("试填问卷");
  expect(screen.getByRole("button", { name: "手机预览" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByLabelText("公司").closest(".survey-scrollbar")).toHaveClass("max-w-sm");
  fill("公司", "测试公司");
  click("平板预览");
  expect(screen.getByLabelText("公司")).toHaveValue("测试公司");
  expect(screen.getByLabelText("公司").closest(".survey-scrollbar")).toHaveClass("max-w-2xl");
  click("退出试填");
  expect(screen.getByRole("button", { name: "平板预览" })).toHaveAttribute("aria-pressed", "true");
  expect(changed).not.toHaveBeenCalled();
});

it("explains skipped questions after a jump and checks only the resulting path", () => {
  const [first, target] = sample();
  const skip = { ...createSurveyQuestion("email", "skip", 2), title: "跳过的题目" };
  const { changed } = editor([first, skip, { ...target, order: 3, required: false }]);
  click("试填问卷");
  fill(skip.title, "not-an-email");
  fireEvent.click(within(screen.getByRole("group", { name: "合作意向 *" })).getByLabelText("选项二"));
  fireEvent.click(screen.getByText("试填路径"));
  expect(screen.getByRole("list", { name: "试填路径" })).toHaveTextContent("被第 1 题跳过");
  click("完成试填");
  expect(screen.getByRole("region", { name: "试填结果" })).not.toHaveTextContent("not-an-email");
  expect(changed).not.toHaveBeenCalled();
});

it("keeps unrelated jump and condition rules when removing a target and invalidates changed certifications", () => {
  const [first, target, follow] = sample();
  const other = { ...createSurveyQuestion("short", "kept", 4), title: "其他说明" };
  first.config!.jumpTo!.push({ optionId: first.config!.optionIds![0]!, targetId: other.id });
  follow.config!.visibleWhen!.push({ questionId: first.id, operator: "equals", value: first.config!.optionIds![1]! });
  first.provenance = { source: "manual", certifiedAt: "2026-01-01T00:00:00.000Z" };
  const { latest } = editor([first, target, follow, other]);
  click("删除第 2 题");
  click("删除并清理规则");
  expect(latest()[0]!.config?.jumpTo).toEqual([first.config!.jumpTo![1]]);
  expect(latest()[0]!.provenance?.certifiedAt).toBeUndefined();
  expect(latest()[1]!.config?.visibleWhen).toEqual([follow.config!.visibleWhen![1]]);
  click("撤销删除");
  expect(latest()).toEqual([first, target, follow, other]);
});

it("localizes trial receipts without changing authored text or the draft", () => {
  const [question] = sample();
  question.config = { optionIds: ["a", "b"], other: true };
  const changed = vi.fn();
  render(<I18nProvider initialLocale="en">
    <SurveyQuestionEditor studioLayout questions={[question]} onChange={changed} />
  </I18nProvider>);
  click("Try survey");
  fireEvent.click(screen.getByLabelText("Other"));
  fill("合作意向: Other details", "其他 {count}");
  click("Finish trial");
  const result = screen.getByRole("region", { name: "Trial results" });
  expect(result).toHaveTextContent("Other · 其他 {count}");
  expect(changed).not.toHaveBeenCalled();
});
