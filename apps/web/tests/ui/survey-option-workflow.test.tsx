import * as React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { createSurveyQuestion, visibleSurveyQuestions, type SurveyWorkflowQuestion as Question } from "@repo/contracts/survey-question-types";
import { I18nProvider } from "@/lib/i18n/provider";
import { SurveyQuestionEditor } from "@/components/survey/live/question-editor";
import { SurveyQuestionSettings } from "@/components/survey/live/question-settings";

const choices = (): Question => ({
  ...createSurveyQuestion("multi", "group", 1), title: "团队", options: ["销售", "产品", "研发"],
  config: { optionIds: ["sales", "pm", "dev"] },
});
function setup(initial: Question, before: Question[] = [], after: Question[] = [], en = false) {
  const changed = vi.fn<(value: Question) => void>();
  function Settings() {
    const [value, setValue] = React.useState(initial);
    return <SurveyQuestionSettings question={value} questions={[...before, value, ...after]}
      onChange={next => { changed(next); setValue(next); }} />;
  }
  render(<I18nProvider initialLocale={en ? "en" : "zh-CN"}><Settings /></I18nProvider>);
  return { changed, latest: () => changed.mock.lastCall![0] };
}
function studio(initial: Question[]) {
  const changed = vi.fn<(value: Question[]) => void>();
  function Editor() {
    const [value, setValue] = React.useState(initial);
    return <SurveyQuestionEditor studioLayout questions={value} onChange={next => { changed(next); setValue(next); }} />;
  }
  render(<Editor />);
  return { changed, latest: () => changed.mock.lastCall![0] };
}

const click = (name: string) => fireEvent.click(screen.getByRole("button", {name}));
const open = (text: string) => fireEvent.click(screen.getByText(text));
const text = (name: string, value: string) =>
  fireEvent.change(screen.getByRole("textbox", { name }), { target: { value } });
const select = (name: string, value: string) =>
  fireEvent.change(screen.getByRole("combobox", { name }), { target: { value } });
const bulk = (value: string) => text("批量选项，每行一个", value);

it("previews duplicate lines and blanks and refuses oversized pastes", () => {
  const { changed, latest } = setup(choices());
  open("批量粘贴选项");
  bulk("销售\n 研发 \n\n销售\n市场");
  expect(screen.getByText(/重复 1 行/)).toHaveTextContent("空白 1 行");
  expect(screen.getByRole("button", {name:"应用选项"})).toBeDisabled();
  click("清理空行和重复项");
  click("应用选项");
  expect(latest().options).toEqual(["销售", "研发", "市场"]);
  bulk(Array.from({ length: 101 }, (_, i) => String(i)).join("\n"));
  expect(screen.getByRole("button", {name:"应用选项"})).toBeDisabled();
  expect(changed).toHaveBeenCalledTimes(1);
});

it("can append to the latest choices without overwriting intervening edits", () => {
  const { latest } = setup(choices());
  open("批量粘贴选项");
  bulk("产品\n市场");
  text("选项 1", "客户成功");
  expect(screen.getByRole("button", {name:"应用选项"})).toBeDisabled();
  fireEvent.click(screen.getByLabelText("仅追加新选项"));
  click("清理空行和重复项");
  click("应用选项");
  expect(latest().options).toEqual(["客户成功", "产品", "研发", "市场"]);
  expect(latest().config?.optionIds?.slice(0, 3)).toEqual(["sales", "pm", "dev"]);
});

it("moves a choice together with images, exclusive flags and jumps", () => {
  const q = choices();
  q.type = "image_multi";
  Object.assign(q.config!, { exclusiveOptionIds: ["pm"], jumpTo: [{optionId:"pm",targetId:"end"}],
    images: { pm: { url: "https://example.com/image.png", alt: "产品" } } });
  const { latest } = setup(q);
  open("调整选项顺序");
  select("待移动的选项", "2");
  select("移动到序号", "1");
  click("移动选项");
  expect(latest().options).toEqual(["产品", "销售", "研发"]);
  expect(latest().config).toEqual({ ...q.config, optionIds: ["pm", "sales", "dev"] });
});

function linked() {
  const q = choices();
  const next = { ...createSurveyQuestion("short", "next", 2), title: "跟进" };
  q.config!.other = true;
  q.config!.jumpTo = [{ optionId: "pm", targetId: "next" }];
  next.config!.visibleWhen = [
    { questionId: "group", operator: "includes", value: "产品" },
    { questionId: "group", operator: "includes", value: "__other__" },
  ];
  return [q, next];
}

it("confirms and atomically removes only affected downstream conditions and jumps on option deletion", () => {
  const items = linked();
  const { changed, latest } = studio(items);
  click("删除选项 2");
  expect(screen.getByRole("alertdialog")).toHaveTextContent("跟进");
  click("取消");
  expect(changed).not.toHaveBeenCalled();
  click("删除选项 2");
  click("确认更改选项");
  expect(latest()[0]?.config?.jumpTo).toEqual([]);
  expect(latest()[1]?.config?.visibleWhen).toEqual([items[1]!.config!.visibleWhen![1]]);
  click("撤销最近修改");
  expect(latest()).toEqual(items);
  open("高级规则");
  fireEvent.click(screen.getByLabelText("包含“其他”及填写说明"));
  click("确认更改选项");
  expect(latest()[1]?.config?.visibleWhen).toEqual([items[1]!.config!.visibleWhen![0]]);
});

it("cancels provisional option edits via Escape without losing history or IME composition", () => {
  const { latest } = studio([choices()]);
  click("编辑选项 1：销售");
  const input = screen.getByRole("textbox", { name: "选项 1" });
  fireEvent.change(input, { target: { value: "临时" } });
  fireEvent.keyDown(input, {key:"Escape",isComposing:true});
  expect(input).toHaveValue("临时");
  fireEvent.keyDown(input, {key:"Escape"});
  expect(screen.getByRole("button", {name:"编辑选项 1：销售"})).toHaveFocus();
  expect(latest()[0]?.options).toEqual(choices().options);
  expect(screen.getByRole("button", {name:"撤销最近修改"})).toBeDisabled();
});

it("imports matrix rows in one operation while preserving the existing required flags", () => {
  const q = createSurveyQuestion("matrix_multi", "matrix", 1);
  q.config!.rows![0]!.required = false;
  const { latest, changed } = setup(q);
  open("批量添加矩阵行");
  text("每行一个名称", "响应速度\n准确性");
  click("添加 2 项");
  expect(changed).toHaveBeenCalledTimes(1);
  expect(latest().config?.rows?.slice(0, 2)).toEqual(q.config!.rows);
  expect(latest().config?.rows?.slice(-2).map(row => row.label)).toEqual(["响应速度", "准确性"]);
  expect(new Set(latest().config?.rows?.map(row => row.id)).size).toBe(q.config!.rows!.length + 2);
});

it("moves named fields with their original IDs and required status in English", () => {
  const q = createSurveyQuestion("multiple_text", "links", 1);
  q.config!.fields![0]!.required = false;
  const { latest } = setup(q, [], [], true);
  open("Reorder fields");
  select("Move to position", "2");
  click("Move field");
  expect(latest().config?.fields?.[1]).toEqual(q.config!.fields![0]);
});

it("offers option labels and Other as canonical condition values and defaults to inclusion for multiple choice", () => {
  const source = choices();
  source.config!.other = true;
  const { latest } = setup(createSurveyQuestion("short","other",2), [source]);
  open("高级规则");
  click("添加显示条件");
  const picker = screen.getByRole("combobox", { name: "选择条件答案 1" });
  expect(within(picker).getByRole("option", {name:"产品"})).toHaveValue("pm");
  select("选择条件答案 1", "__other__");
  expect(latest().config?.visibleWhen).toEqual([{questionId:"group",operator:"includes",value:"__other__"}]);
});

it("changes which matching jump wins for a multiple-choice answer", () => {
  const q = choices();
  const extra = createSurveyQuestion("short","extra",2);
  const end = createSurveyQuestion("short","end",3);
  q.config!.jumpTo = [{optionId:"sales",targetId:"extra"}, {optionId:"dev",targetId:"end"}];
  const { latest } = setup(q, [], [extra,end]);
  open("高级规则");
  open("调整跳转优先级");
  const jumps = screen.getByText("调整跳转优先级").closest("details")!;
  fireEvent.change(within(jumps).getByRole("combobox", { name: "移动到序号" }), { target: { value: "2" } });
  click("移动跳转规则");
  const visible = visibleSurveyQuestions([latest(), extra, end], {group:["sales","dev"]});
  expect(visible.map(item => item.id)).toEqual(["group","end"]);
});

it("prevents inconsistent exclusive selection constraints and repairs existing ones", () => {
  const q = choices();
  q.config!.minSelections = 2;
  q.config!.exclusiveOptionIds = ["sales", "pm"];
  const { latest, changed } = setup(q);
  open("高级规则");
  expect(screen.getByRole("alert")).toHaveTextContent("互斥");
  click("将最少选择数改为 1");
  expect(latest().config?.minSelections).toBe(1);
  const input = screen.getByRole("spinbutton", { name: "最少选择数" });
  fireEvent.change(input, {target:{value:"2"}});
  expect(changed).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("alert")).toHaveTextContent("互斥");
});

it("keeps a proposed paste on cancellation and never transfers an old option's logic to a replacement", () => {
  const items = linked();
  const { changed, latest } = studio(items);
  open("批量粘贴选项");
  const paste = "销售\n运营\n研发";
  bulk(paste);
  click("应用选项");
  expect(screen.getByRole("alertdialog")).toHaveTextContent("产品");
  click("取消");
  expect(changed).not.toHaveBeenCalled();
  expect(screen.getByRole("textbox", {name:"批量选项，每行一个"})).toHaveValue(paste);
  click("应用选项");
  click("确认更改选项");
  expect(latest()[0]!.config?.optionIds).not.toContain("pm");
  expect(latest()[0]!.config?.jumpTo).toEqual([]);
  expect(latest()[1]!.config?.visibleWhen).toHaveLength(1);
  click("撤销最近修改");
  expect(latest()).toEqual(items);
});

it("keeps historical label-based conditions working after an inline rename", () => {
  const items = linked();
  items[0]!.config!.jumpTo = [];
  const { latest } = studio(items);
  click("编辑选项 2：产品");
  text("选项 2", "产品体验");
  fireEvent.blur(screen.getByRole("textbox", {name:"选项 2"}));
  expect(latest()[1]!.config!.visibleWhen![0]!.value).toBe("pm");
  click("撤销最近修改");
  expect(latest()).toEqual(items);
});

it("retains an older completed edit when cancelling a later title edit", () => {
  const { latest } = studio([choices()]);
  click("编辑选项 1：销售");
  text("选项 1", "客户成功");
  fireEvent.blur(screen.getByRole("textbox", {name:"选项 1"}));
  click("编辑第 1 题：团队");
  text("问题内容", "部门");
  text("问题内容", "组织");
  fireEvent.keyDown(screen.getByRole("textbox", {name:"问题内容"}), {key:"Escape"});
  expect(latest()[0]!.title).toBe("团队");
  expect(latest()[0]!.options[0]).toBe("客户成功");
  click("撤销最近修改");
  expect(latest()[0]).toEqual(choices());
});
