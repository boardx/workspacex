import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CreateSurveyDialog } from "@/components/survey/live/create-survey-dialog";
import { SurveyAiProposal } from "@/components/survey/live/ai-proposal";
import { revisionText } from "@/components/survey/live/proposal-iterations";
import { getBuiltinSurveyTemplates } from "@/lib/survey/builtin-templates";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/lib/survey/runtime-client", async original => ({
  ...await original<typeof import("@/lib/survey/runtime-client")>(), surveyRequest: request,
}));

const first = "# 回访\n\n## reason [open]\n有何建议？\n\n## speed [rating]\n速度如何？\n";
const second = "# 回访\n\n## reason [open]\n有哪些意见？\n\n## service [rating]\n服务如何？\n";
const proposal = (markdown: string) => ({
  markdown, source: { kind: "text", sha256: "a".repeat(64) },
  execution: { id: "85f6e172-8b43-4a75-a917-0e91742d1e8c", provider: "test", modelId: "test", generatedAt: "2026-12-01T00:00:00Z" },
});
const question = {
  id: "source", chapterId: "售后Ａ区", type: "single", required: true,
  order: 1, title: "选择处理方式", options: ["快速理赔", "专人回电"],
  config: { jumpTo: [{ optionId: "专人回电", targetId: "phone" }] },
};
const template = {
  id: "aftercare", title: "售后回访", kind: "question", description: "服务体验", version: 2, updatedAt: "2026-12-01T00:00:00Z",
  questions: [
    question,
    { ...question, id: "page", order: 2, type: "page_break", title: "下一页", options: [], config: {} },
    { ...question, id: "phone", order: 3, type: "open", title: "回访时段", options: [], config: {} },
  ],
  template: { id: "report", title: "售后简报", sections: [{ id: "summary", title: "渠道分布", blocks: [] }] },
};
function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}
function click(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
}
async function openTemplates(rows: unknown[]) {
  request.mockResolvedValueOnce(rows);
  render(<CreateSurveyDialog open onOpenChange={vi.fn()} onCreated={vi.fn()}/>);
  fireEvent.click(screen.getByRole("radio", { name: /从模板创建/ }));
  await screen.findByRole("option", { name: template.title });
}
beforeEach(() => { request.mockReset(); sessionStorage.clear(); });
afterEach(cleanup);

it("keeps the highest valid question template version and never shadows a built-in", async () => {
  const builtin = getBuiltinSurveyTemplates("question")[0]!;
  await openTemplates([template, { ...template, version: 1, title: "旧模板" }, null,
    { ...template, id: "report-only", kind: "report", title: "仅报告" },
    { ...template, id: builtin.id, title: "同名标识" }]);
  expect(screen.getByRole("alert")).toHaveTextContent("模板数据格式不正确");
  expect(screen.queryByRole("option", { name: /旧模板|同名标识|仅报告/ })).toBeNull();
  expect(screen.getByRole("option", { name: builtin.title })).toHaveValue(builtin.id);
});

it("matches chapters, types and choices across fields and selects without posting", async () => {
  await openTemplates([template]);
  fill("问卷名称", "已有名称");
  const search = screen.getByLabelText("搜索模板");
  fireEvent.keyDown(search, { key: "Enter" });
  expect(screen.getByLabelText("选择问卷模板")).toHaveValue("");
  fill("搜索模板", "售后A区 单选 回电");
  expect(screen.getByText(/我的模板 · 1/)).toBeVisible();
  expect(screen.getByText(/内置模板 · 0/)).toBeVisible();
  fireEvent.keyDown(search, { key: "Enter", isComposing: true });
  expect(screen.getByLabelText("选择问卷模板")).toHaveValue("");
  expect(fireEvent.keyDown(search, { key: "Enter" })).toBe(false);
  expect(screen.getByLabelText("选择问卷模板")).toHaveValue(template.id);
  expect(request).toHaveBeenCalledTimes(1);
  const preview = within(screen.getByRole("region", { name: "模板预览" }));
  expect(preview.getByText("2 页 · 1 道题含逻辑规则")).toBeVisible();
  fireEvent.click(preview.getByText(/配套报告 · 售后简报/));
  expect(preview.getByText("渠道分布")).toBeVisible();
});

it("follows an explicitly adopted name until the first manual edit", async () => {
  await openTemplates([template, { ...template, id: "workflow", title: "工作流程" }]);
  fill("选择问卷模板", template.id);
  click("使用模板名称");
  const name = screen.getByRole("textbox", { name: "问卷名称" }) as HTMLInputElement;
  expect(name).toHaveFocus();
  expect(name.selectionEnd).toBe(template.title.length);
  fill("选择问卷模板", "workflow");
  expect(screen.getByLabelText("问卷名称")).toHaveValue("工作流程");
  fill("问卷名称", "人工命名");
  fill("选择问卷模板", template.id);
  expect(screen.getByLabelText("问卷名称")).toHaveValue("人工命名");
  fireEvent.click(screen.getByRole("radio", { name: /空白创建/ }));
  expect(name).toHaveValue("人工命名");
});

it("explains invalid names and releases only an automatically adopted title on mode changes", async () => {
  await openTemplates([template]);
  const name = screen.getByLabelText("问卷名称") as HTMLInputElement;
  fill("问卷名称", "   ");
  expect(name).toHaveAccessibleDescription("名称不能只含空格");
  fill("问卷名称", "甲".repeat(name.maxLength));
  expect(name).toHaveAccessibleDescription(/已达上限/);
  fill("问卷名称", "");
  fill("选择问卷模板", template.id);
  click("使用模板名称");
  fireEvent.click(screen.getByRole("radio", { name: /AI 迭代创建/ }));
  expect(name).toHaveValue("");
  expect(screen.getByText(/采用后创建草稿/)).toBeVisible();
  expect(request).toHaveBeenCalledTimes(1);
});

it("rejects empty or incompatible files and retains a source until its replacement was read", async () => {
  render(<SurveyAiProposal locked={false} onApply={vi.fn()}/>);
  const upload = (...files: File[]) => fireEvent.change(screen.getByLabelText("上传问卷文件"), { target: { files } });
  upload(new File([], "empty.txt"));
  expect(screen.getByRole("alert")).toHaveTextContent("文件读取失败");
  expect(screen.getByRole("button", { name: "生成问卷" })).toBeDisabled();
  upload(new File(["客户需求"], "source.TXT"));
  const source = await screen.findByRole("button", { name: "移除文件 source.TXT" });
  upload();
  expect(source).toBeInTheDocument();
  upload(new File(["unsupported"], "file.xlsx"));
  expect(screen.getByRole("alert")).toHaveTextContent("PDF");
  expect(source).toBeInTheDocument();
  expect(request).not.toHaveBeenCalled();
});

it("uses the full opted-in input for the count and protects keyboard submission", async () => {
  request.mockResolvedValueOnce(proposal(first));
  render(<SurveyAiProposal locked={false} onApply={vi.fn()} currentDesign={first}/>);
  fireEvent.click(screen.getByRole("checkbox", { name: /基于当前问卷/ }));
  fill("问卷需求", "补充");
  const prompt = screen.getByLabelText("问卷需求");
  const text = revisionText(first, "补充", false);
  expect(screen.getByLabelText("需求字数")).toHaveTextContent(String(text.trim().length));
  fireEvent.keyDown(prompt, { key: "Enter" });
  fireEvent.keyDown(prompt, { key: "Enter", ctrlKey: true, isComposing: true });
  expect(request).not.toHaveBeenCalled();
  fireEvent.keyDown(prompt, { key: "Enter", ctrlKey: true });
  await screen.findByLabelText("修改要求");
  expect(request.mock.calls[0]![1].body).toEqual({ text });
  expect(screen.getByText(/剩余 .* 字符/)).toBeVisible();
});

it("isolates pending branch instructions and compares exact revisions, without storing pending text", async () => {
  request.mockResolvedValueOnce(proposal(first)).mockResolvedValueOnce(proposal(second));
  render(<SurveyAiProposal locked={false} onApply={vi.fn()} initialText="生成调研" storageKey="prompt"/>);
  click("生成问卷");
  const revise = await screen.findByLabelText("修改要求");
  fill("修改要求", "调整措辞与题目");
  fireEvent.keyDown(revise, { key: "Enter", metaKey: true });
  await screen.findByRole("button", { name: "第 2 版" });
  fireEvent.click(screen.getByText("题目变更 · 3"));
  for (const kind of ["新增", "修改", "移除"]) expect(screen.getByText(kind)).toBeVisible();
  fill("修改要求", "第二版私密意图");
  click("第 1 版");
  expect(screen.getByLabelText("修改要求")).toHaveValue("");
  fill("修改要求", "第一版修改");
  fill("AI 提案 Markdown", first.replace("有何建议", "有哪些意见"));
  expect(screen.getByText("已手改")).toBeVisible();
  click("第 2 版");
  expect(screen.getByText("题目变更 · 3")).toBeVisible();
  click("返回输入");
  click("继续核对");
  expect(screen.getByLabelText("修改要求")).toHaveValue("第二版私密意图");
  expect(sessionStorage.getItem("prompt")).not.toMatch(/第一版修改|第二版私密意图/);
  click("第 1 版");
  expect(screen.getByLabelText("修改要求")).toHaveValue("第一版修改");
  fill("AI 提案 Markdown", first);
  expect(screen.queryByText("已手改")).toBeNull();
});
