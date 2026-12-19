import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SurveyWorkflowQuestion as Question } from "@repo/contracts/survey-question-types";
import { PublicSurveyForm } from "@/components/survey/live/public-survey-form";
import { I18nProvider } from "@/lib/i18n/provider";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/lib/survey-guest-runtime", () => ({guestAwareSurveyRequest: request}));
const q: Question = { id: "q", order: 1, chapterId: "c", type: "short", title: "建议", required: true, options: [] };
const page: Question = { ...q, id: "break", type: "page_break", title: "分页", required: false };
const tail: Question = { ...q, id: "end", title: "补充", required: false };
const tools: Question = { ...q, type: "single", title: "工具", required: false, options: ["文档", "图表"], config: {optionIds:["doc","chart"]} };
const btn = (name: string | RegExp) => screen.getByRole("button", {name});
const click = (name: string | RegExp) => fireEvent.click(btn(name));
const change = (input: HTMLElement, value: string) => fireEvent.change(input, {target:{value}});
async function show(questions: Question[], locale: "zh-CN" | "en" = "zh-CN") {
  request.mockResolvedValueOnce({id:"s",title:"测试调研",questions,version:1,expiresAt:"2099-01-01T00:00:00Z"}).mockResolvedValueOnce({});
  await act(async () => {
    render(<I18nProvider initialLocale={locale}><PublicSurveyForm token="real-public" /></I18nProvider>);
  });
  expect(screen.getByRole("heading",{name:"测试调研"})).toBeVisible();
}
async function payload() {
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  return request.mock.calls[1]![1].body.answers;
}
beforeEach(() => { request.mockReset(); });
afterEach(() => { vi.restoreAllMocks(); });

it("navigates the visible page directory without persisting answers or skipping final validation", async () => {
  const write = vi.spyOn(Storage.prototype,"setItem");
  await show([q,page,tail]);
  const directory = screen.getByRole("combobox",{name:"问卷目录"});
  expect(directory).toHaveTextContent(/第 1 页.*0 \/ 1/);
  change(directory,"1");
  change(screen.getByLabelText("补充"),"机密建议");
  click("提交答卷");
  expect(screen.getByLabelText("建议")).toBeVisible();
  expect(screen.getByRole("combobox",{name:"问卷目录"})).toHaveTextContent(/第 2 页.*1 \/ 1/);
  expect(request).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(write.mock.calls)).not.toContain("机密建议");
});

it("filters review by flag, incomplete status and title, retaining original numbers and excluding hidden answers", async () => {
  const hidden = {...tail, id:"hidden", title:"跳过题", config:{visibleWhen:[{questionId:"q",operator:"equals" as const,value:"chart"}]}};
  await show([tools,hidden,{...tail,required:true}]);
  fireEvent.click(screen.getByRole("radio",{name:"文档"}));
  click("标记第 1 题");
  click("核对答案（1 个标记）");
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.click(dialog.getByRole("button",{name:"仅标记"}));
  expect(dialog.getByRole("button",{name:/第 1 题/})).toBeVisible();
  expect(dialog.queryByText("补充")).toBeNull();
  fireEvent.click(dialog.getByRole("button",{name:"待检查"}));
  expect(dialog.getByRole("button",{name:/第 2 题/})).toHaveTextContent("补充");
  change(dialog.getByRole("searchbox"),"跳过题");
  expect(dialog.getByText("没有匹配的题目")).toBeVisible();
  fireEvent.click(dialog.getByRole("button",{name:"查看全部题目"}));
  expect(dialog.getByRole("button",{name:"全部题目",pressed:true})).toHaveFocus();
  expect(dialog.getAllByRole("listitem")).toHaveLength(2);
  expect(dialog.queryByText("跳过题")).toBeNull();
  expect(request).toHaveBeenCalledTimes(1);
});

it("restores all questions after a flagged search misses, preserving answers and flags", async () => {
  await show([q,tail],"en");
  change(screen.getByLabelText("建议"),"已解决");
  change(screen.getByLabelText("补充"),"请回访");
  click("Flag question 2");
  click("Review answers (1 flagged)");
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.click(dialog.getByRole("button",{name:"Flagged only"}));
  const search = dialog.getByRole("searchbox");
  change(search,"建议");
  expect(dialog.getByText("No matching questions")).toBeVisible();
  fireEvent.click(dialog.getByRole("button",{name:"Show all questions"}));
  expect(search).toHaveValue("");
  expect(dialog.getByRole("button",{name:"All questions",pressed:true})).toHaveFocus();
  expect(dialog.getByRole("button",{name:/Question 1/})).toHaveTextContent("已解决");
  const second = dialog.getByRole("button",{name:/Question 2/});
  expect(within(second).getByText("Flagged")).toBeVisible();
  expect(second).toHaveTextContent("请回访");
  expect(dialog.queryByText("No matching questions")).toBeNull();
  expect(request).toHaveBeenCalledTimes(1);
});

it("lets a reviewer edit an earlier page and return directly without writing or losing later answers", async () => {
  await show([q,page,tail]);
  change(screen.getByLabelText("建议"),"初稿");
  click("下一页");
  change(screen.getByLabelText("补充"),"末页");
  click("核对答案");
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button",{name:/第 1 题/}));
  change(await screen.findByLabelText("建议"),"修改");
  click("返回第 2 页");
  expect(screen.getByLabelText("补充")).toHaveValue("末页");
  expect(request).toHaveBeenCalledTimes(1);
  click("提交答卷");
  expect(await payload()).toEqual([{questionId:"q",value:"修改"},{questionId:"end",value:"末页"}]);
});

it("removes an optional choice entirely and does not submit its now hidden follow-up", async () => {
  const follow = {...tail, config:{visibleWhen:[{questionId:"q",operator:"equals" as const,value:"doc"}]}};
  await show([tools,follow]);
  fireEvent.click(screen.getByRole("radio",{name:"文档"}));
  change(screen.getByLabelText("补充"),"私密");
  click("清除本题选择");
  expect(screen.getByRole("radio",{name:"文档"})).not.toBeChecked();
  expect(screen.queryByLabelText("补充")).toBeNull();
  click("提交答卷");
  expect(await payload()).toEqual([]);
});

it("searches long shuffled choices without dropping current selections or sending search terms", async () => {
  const options = Array.from({length:15},(_,i) => "Team " + i);
  await show([{...tools,type:"multi",options,config:{optionIds:options.map((_,i)=>String(i)),shuffleOptions:true}}],"en");
  const field = screen.getByRole("searchbox",{name:"Search options for 工具"});
  const original = screen.getAllByRole("checkbox").map(n => n.getAttribute("value"));
  fireEvent.click(screen.getByRole("checkbox",{name:"Team 0"}));
  change(field,"team 14");
  expect(screen.getAllByRole("checkbox")).toHaveLength(2);
  expect(screen.getByRole("checkbox",{name:"Team 0"})).toBeChecked();
  fireEvent.click(screen.getByRole("checkbox",{name:"Team 14"}));
  click("Clear search");
  expect(screen.getAllByRole("checkbox").map(n=>n.getAttribute("value"))).toEqual(original);
  click("Submit response");
  expect(await payload()).toEqual([{questionId:"q",value:["0","14"]}]);
});

it("prevents exceeding a choice limit but lets an exclusive choice replace checked items", async () => {
  await show([{...tools,type:"multi",options:[...tools.options,"都不用"],config:{optionIds:["doc","chart","none"],exclusiveOptionIds:["none"],minSelections:1,maxSelections:1}}]);
  const box = (name:string) => screen.getByRole("checkbox",{name});
  fireEvent.click(box("文档"));
  expect(box("图表")).toBeDisabled();
  expect(screen.getByText(/已选 1 项.*最多 1/)).toBeVisible();
  fireEvent.click(box("都不用"));
  expect(box("文档")).toBeEnabled();
  expect(box("文档")).not.toBeChecked();
  fireEvent.click(box("图表"));
  expect(box("都不用")).not.toBeChecked();
  click("提交答卷");
  expect(await payload()).toEqual([{questionId:"q",value:["chart"]}]);
});

it("links invalid matrix rows and named fields to local errors and clears only the corrected ones", async () => {
  const fields = [{id:"a",label:"名称"},{id:"b",label:"部门"}];
  await show([{...q,type:"matrix_input",config:{rows:fields}}, {...q,id:"team",title:"团队",type:"multiple_text",config:{fields}}]);
  change(screen.getByLabelText("建议：名称"),"甲");
  change(screen.getByLabelText("团队：部门"),"乙");
  click("提交答卷");
  const row = document.getElementById("answer-q-b")!;
  const field = screen.getByLabelText("团队：名称");
  expect(row).toHaveAttribute("aria-invalid","true");
  expect(row).toHaveAccessibleDescription(/部门尚未填写/);
  expect(field).toHaveAccessibleDescription(/名称尚未填写/);
  change(screen.getByLabelText("建议：部门"),"设计");
  expect(row).not.toHaveAttribute("aria-invalid");
  expect(field).toHaveAttribute("aria-invalid","true");
  change(field,"运营");
  expect(field).not.toHaveAttribute("aria-invalid");
});

it("moves an item directly to an arbitrary rank and keeps stable identifiers", async () => {
  await show([{...tools,type:"ranking",options:["一","二","三","四","五","六"],config:{optionIds:["a","b","c","d","e","f"]}}]);
  change(screen.getByRole("combobox",{name:"调整六的名次"}),"1");
  expect(screen.getByRole("listitem",{name:"六，第 1 位"})).toBeVisible();
  click("提交答卷");
  expect(await payload()).toEqual([{questionId:"q",value:["f","a","b","c","d","e"]}]);
});

it("fills the last allocation only by request and only when the remaining value is valid", async () => {
  await show([{...tools,type:"allocation",config:{...tools.config,total:1,max:0.8,step:0.1}}]);
  const field = screen.getByLabelText("工具：文档");
  change(field,"0.1");
  expect(btn("剩余分配给图表")).toBeDisabled();
  change(field,"0.3");
  expect(screen.getByLabelText("工具：图表")).toHaveValue(null);
  click("剩余分配给图表");
  expect(screen.getByLabelText("工具：图表")).toHaveValue(0.7);
  click("提交答卷");
  expect(await payload()).toEqual([{questionId:"q",value:{doc:"0.3",chart:"0.7"}}]);
});

it("keeps the precision input and slider synchronized without inventing a default answer", async () => {
  await show([{...q,type:"slider",config:{min:0,max:10,step:0.25,unit:"kg"}}],"en");
  const precise = screen.getByRole("spinbutton",{name:"Exact value for 建议"});
  const slider = screen.getByRole("slider");
  expect(precise).toHaveValue(null);
  change(precise,"3.25");
  expect(slider).toHaveValue("3.25");
  change(slider,"4.5");
  expect(precise).toHaveValue(4.5);
  click("Submit response");
  expect(await payload()).toEqual([{questionId:"q",value:"4.5"}]);
});

it("returns to the same questions when a changed branch removes an intervening page", async () => {
  const detour: Question = {
    ...tail, id:"extra", title:"文档反馈",
    config:{visibleWhen:[{questionId:"q",operator:"equals",value:"doc"}]},
  };
  await show([tools, page, detour, {...page,id:"next"}, tail]);
  fireEvent.click(screen.getByRole("radio",{name:"文档"}));
  change(screen.getByRole("combobox",{name:"问卷目录"}),"2");
  change(screen.getByLabelText("补充"),"保留内容");
  click("核对答案");
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button",{name:/第 1 题/}));
  fireEvent.click(await screen.findByRole("radio",{name:"图表"}));
  click("返回第 2 页");
  expect(screen.getByLabelText("补充")).toHaveValue("保留内容");
  click("提交答卷");
  expect(await payload()).toEqual([{questionId:"q",value:"chart"},{questionId:"end",value:"保留内容"}]);
});
