import * as React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
  createSurveyQuestion, SURVEY_QUESTION_TYPES, SURVEY_QUESTION_PRESETS, SurveyWorkflowQuestionSchema,
  validateSurveyQuestion, type SurveyWorkflowQuestion as Question,
} from "@repo/contracts/survey-question-types";
import { SurveyQuestionEditor } from "@/components/survey/live/question-editor";
import { libraryTypes } from "@/components/survey/live/question-library";
import { I18nProvider } from "@/lib/i18n/provider";

function editor(initial: Question[] = [], options: { narrow?: boolean; en?: boolean; locked?: boolean } = {}) {
  vi.stubGlobal("matchMedia", () => ({
    matches: !!options.narrow, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }));
  const onChange = vi.fn<(next: Question[]) => void>();
  function Editor() {
    const [questions, setQuestions] = React.useState(initial);
    const [title, setTitle] = React.useState("满意度调研");
    return (
      <I18nProvider initialLocale={options.en ? "en" : "zh-CN"}>
        <SurveyQuestionEditor studioLayout surveyTitle={title} onTitleChange={setTitle}
          questions={questions} locked={options.locked} onChange={next => {
            onChange(next);
            setQuestions(next);
          }} />
      </I18nProvider>
    );
  }
  render(<Editor />);
  return { onChange, latest: () => onChange.mock.lastCall![0] };
}
afterEach(() => vi.unstubAllGlobals());
const button = (name: string) => screen.getByRole("button", { name });
const click = (name: string) => fireEvent.click(button(name));
const searchTypes = (value: string) => fireEvent.change(screen.getByTestId("kind-search"), { target: { value } });
const source = () => ({ ...createSurveyQuestion("single", "first", 1), title: "所在地区", chapterId: "受访者信息" });
const end = () => ({ ...createSurveyQuestion("short", "last", 2), title: "其他意见", chapterId: "反馈" });

it("exposes every real type and preset exactly once, filters by use and resets empty results", async () => {
  const { onChange } = editor();
  const trigger = button("选择题型");
  trigger.focus();
  fireEvent.click(trigger);
  const dialog = screen.getByRole("dialog", {name:"添加题目"});
  const types = [...SURVEY_QUESTION_TYPES.map(item => item.type), ...Object.keys(SURVEY_QUESTION_PRESETS)];
  expect([...libraryTypes].sort()).toEqual(types.sort());
  expect(within(dialog).getAllByTestId(/^add-kind-/)).toHaveLength(types.length);
  expect(within(dialog).getByTestId("add-kind-file")).toBeEnabled();
  expect(within(dialog).getByTestId("add-kind-signature")).toBeEnabled();
  searchTypes("支付宝");
  expect(within(dialog).getAllByTestId(/^add-kind-/)).toHaveLength(1);
  expect(within(dialog).getByTestId("add-kind-payment")).toBeEnabled();
  fireEvent.change(within(dialog).getByLabelText("题型分类"), { target: { value: "Matrices" } });
  expect(within(dialog).queryAllByTestId(/^add-kind-/)).toHaveLength(0);
  click("查看全部题型");
  expect(within(dialog).getAllByTestId(/^add-kind-/)).toHaveLength(types.length);
  fireEvent.keyDown(dialog, { key: "Escape" });
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(onChange).not.toHaveBeenCalled();
});

it.each(["amount", "percentage", "url", "payment"] as const)("inserts %s in the current chapter and retains it through undo/redo", async preset => {
  const initial = [source(), end()];
  const { latest } = editor(initial);
  click("在第 1 题后添加题目");
  expect(screen.getByRole("dialog")).toHaveTextContent("插入到 Q01 之后，沿用「受访者信息」章节");
  fireEvent.click(screen.getByTestId(`add-kind-${preset}`));
  const inserted = latest()[1]!;
  expect(inserted).toMatchObject({
    type: SURVEY_QUESTION_PRESETS[preset], order: 2, chapterId: "受访者信息", config: { preset },
  });
  expect(validateSurveyQuestion(SurveyWorkflowQuestionSchema.parse(inserted))).toEqual([]);
  expect(latest()[2]).toMatchObject({ id: "last", order: 3, chapterId: "反馈" });
  await waitFor(() => expect(document.activeElement).toHaveAttribute("data-survey-question-id", inserted.id));
  expect(screen.getByLabelText("题型")).toHaveValue(preset);
  click("撤销最近修改");
  expect(latest()).toEqual(initial);
  click("重做最近修改");
  expect(latest()[1]).toEqual(inserted);
});

it("enables keyboard insertion only for a unique completed, non-IME query on a narrow screen", () => {
  const { onChange, latest } = editor([], { narrow: true });
  click("选择题型");
  searchTypes("矩阵");
  const input = screen.getByTestId("kind-search");
  fireEvent.keyDown(input, { key: "Enter" });
  searchTypes("人民币");
  fireEvent.keyDown(input, { key: "Enter", isComposing: true });
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.keyDown(input, { key: "Enter" });
  expect(latest()[0]).toMatchObject({ type: "number", config: { preset: "amount", min: 0 } });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  click("打开题目设置");
  expect(within(screen.getByRole("dialog")).getByLabelText("题型")).toHaveValue("amount");
});

it("finds rating by CSAT and selects the query on slash from a result without inserting it", () => {
  const { onChange } = editor();
  click("选择题型");
  const input = screen.getByTestId("kind-search") as HTMLInputElement;
  searchTypes("CSAT");
  const rating = screen.getByTestId("add-kind-rating");
  expect(screen.getAllByTestId(/^add-kind-/)).toEqual([rating]);
  fireEvent.keyDown(input, { key: "ArrowDown" });
  expect(rating).toHaveFocus();
  fireEvent.keyDown(rating, { key: "/", ctrlKey: true });
  expect(rating).toHaveFocus();
  fireEvent.keyDown(rating, { key: "/" });
  expect(input).toHaveFocus();
  expect(input).toHaveValue("CSAT");
  expect([input.selectionStart, input.selectionEnd]).toEqual([0, 4]);
  expect(onChange).not.toHaveBeenCalled();
});

it("stores column layout and provides a dedicated logic panel for the selected question", () => {
  const { latest } = editor([source(), end()]);
  click("双列");
  expect(latest()[0]!.config?.optionColumns).toEqual(2);
  expect(button("双列")).toHaveAttribute("aria-pressed", "true");
  click("跳转逻辑");
  click("添加跳转");
  expect(latest()[0]!.config?.jumpTo?.[0]?.targetId).toBe("last");
  click("题目属性");
  click("单列");
  expect(latest()[0]!.config?.optionColumns).toEqual(1);
  expect(latest()[0]!.config?.jumpTo?.[0]?.targetId).toBe("last");
});

it("switches a preset back to its base type without leaving preset-specific defaults behind", () => {
  const { latest } = editor();
  click("选择题型");
  fireEvent.click(screen.getByTestId("add-kind-percentage"));
  fireEvent.change(screen.getByLabelText("题型"), {target:{value:"number"}});
  click("确认切换");
  expect(latest()[0]?.type).toBe("number");
  expect(latest()[0]?.config?.preset).toBeUndefined();
  expect(latest()[0]?.config?.unit).not.toBe("%");
});

it("localizes the picker and still matches Chinese search terms", () => {
  const { latest } = editor([], { en: true });
  click("Choose a question type");
  searchTypes("支付方式");
  const payment = screen.getByTestId("add-kind-payment");
  expect(payment).toHaveTextContent("Payment method");
  fireEvent.click(payment);
  expect(latest()[0]?.options).toContain("WeChat Pay");
});

it("restores the cover title on Escape independently of question history", () => {
  const { onChange } = editor([source()]);
  click("问卷封面标题");
  const title = screen.getByRole("textbox", { name: "问卷封面标题" });
  fireEvent.change(title, { target: { value: "临时标题" } });
  fireEvent.keyDown(title, {key:"Escape"});
  expect(button("问卷封面标题")).toHaveTextContent("满意度调研");
  expect(onChange).not.toHaveBeenCalled();
});

it("opens a linked question from its canvas rule, and keeps published logic readable without allowing edits", () => {
  const first = source();
  first.config = { ...first.config, jumpTo: [{ optionId: first.config!.optionIds![0]!, targetId: "last" }] };
  const { onChange } = editor([first, end()], {locked:true});
  click("跳转逻辑");
  expect(button("删除跳转")).toBeDisabled();
  expect(screen.queryByRole("button", {name:"新增题目"})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", {name:/跳至 Q02/}));
  expect(document.activeElement).toHaveAttribute("data-survey-question-id","last");
  expect(onChange).not.toHaveBeenCalled();
});
