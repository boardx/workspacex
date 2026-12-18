import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SURVEY_PROPOSAL_TEXT_MAX_CHARS } from "@repo/contracts/survey-markdown-proposal";
import { CreateSurveyDialog } from "@/components/survey/live/create-survey-dialog";
import { SurveyTemplateDialog } from "@/components/survey/live/survey-template-picker";
import { SurveyAiProposal } from "@/components/survey/live/ai-proposal";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/lib/survey/runtime-client", async original => ({
  ...await original<typeof import("@/lib/survey/runtime-client")>(), surveyRequest: request,
}));

const first = "# 客户回访\n\n## usage [open]\n您遇到过哪些问题？\n";
const second = first + "\n## speed [rating]\n请评价响应速度。\n";
const proposal = (markdown: string) => ({
  markdown,
  source: { kind: "text", sha256: "a".repeat(64) },
  execution: { id: "85f6e172-8b43-4a75-a917-0e91742d1e8c", provider: "test", modelId: "model", generatedAt: "2026-12-01T00:00:00Z" },
});
const button = (name: string) => screen.getByRole("button", { name });
const fill = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
const click = (name: string) => fireEvent.click(button(name));

beforeEach(() => { request.mockReset(); sessionStorage.clear(); });
afterEach(cleanup);

it("offers three creation methods together, without creating an AI survey before acceptance", () => {
  const onCreated = vi.fn();
  render(<CreateSurveyDialog open onOpenChange={vi.fn()} onCreated={onCreated}/>);
  const methods = screen.getAllByRole("radio");
  expect(methods).toHaveLength(3);
  expect(methods[0]).toHaveAccessibleName(/空白创建/);
  expect(methods[1]).toHaveAccessibleName(/从模板创建/);
  expect(methods[2]).toHaveAccessibleName(/AI 迭代创建/);
  fireEvent.click(methods[2]!);
  fill("问卷名称", "项目复盘");
  click("下一步");
  expect(onCreated).toHaveBeenCalledWith(null, "ai", { name: "项目复盘", tags: [] });
  expect(request).not.toHaveBeenCalled();
});

it("searches template question text, previews branching and applies an independent copy to an empty draft", async () => {
  const onApply = vi.fn();
  const question = { id: "first", type: "single", chapterId: "服务", order: 1, required: true,
    title: "是否需要回访？", options: ["需要", "不用"], config: { jumpTo: [{ optionId: "需要", targetId: "last" }] } };
  const template = {
    id: "customer", kind: "question", title: "客户服务", description: "售后服务体验",
    questions: [question, { ...question, id: "last", title: "回访时间", order: 2, type: "open", options: [], config: {} }],
    version: 1, updatedAt: "2026-12-08T00:00:00.000Z", template: { id: "report", title: "统计", sections: [] },
  };
  request.mockResolvedValue([template]);
  render(<SurveyTemplateDialog open onOpenChange={vi.fn()} onApply={onApply}/>);
  expect(button("使用此模板")).toBeDisabled();
  fill("搜索模板", "回访时间");
  fireEvent.click(await screen.findByRole("button", { name: /客户服务/ }));
  const preview = within(screen.getByRole("region", { name: "模板预览" }));
  expect(preview.getByText("→ Q2")).toBeVisible();
  click("使用此模板");
  const copy = onApply.mock.calls[0]![0];
  expect(copy.questions[0].provenance).toEqual({ source: "template", sourceId: "customer" });
  expect(copy.template).toEqual(template.template);
  expect(copy.questions[0]).not.toBe(question);
  expect(request).toHaveBeenCalledTimes(1);
});

it("branches from the selected edited version, excludes source files and adopts only the chosen version", async () => {
  request.mockResolvedValueOnce(proposal(first)).mockResolvedValueOnce(proposal(second)).mockResolvedValueOnce(proposal(first));
  const apply = vi.fn();
  render(<SurveyAiProposal locked={false} onApply={apply} destination={{ name: "客户回访", tags: [] }} storageKey="session"/>);
  fireEvent.change(screen.getByLabelText("上传问卷文件"), { target: { files: [new File(["私密备注"], "客户.txt")] } });
  await screen.findByRole("button", { name: "移除文件 客户.txt" });
  click("生成问卷");
  await screen.findByLabelText("AI 提案 Markdown");
  const edited = first.replace("问题", "困难");
  fill("AI 提案 Markdown", edited);
  fill("修改要求", "增加评分题");
  click("发送修改");
  await screen.findByRole("button", { name: "第 2 版" });
  expect(request.mock.calls[1]![1].body).toEqual({ text: expect.stringContaining(edited) });
  expect(request.mock.calls[1]![1].body.text).toContain("增加评分题");
  expect(screen.getByLabelText("AI 提案 Markdown")).toHaveValue(second);
  expect(sessionStorage.getItem("session")).not.toMatch(/私密备注|客户\.txt|增加评分题/);
  click("第 1 版");
  expect(screen.getByLabelText("AI 提案 Markdown")).toHaveValue(edited);
  fill("修改要求", "保留原题型");
  click("发送修改");
  await screen.findByRole("button", { name: "第 3 版" });
  expect(request.mock.calls[2]![1].body.text).toContain(edited);
  expect(request.mock.calls[2]![1].body.text).not.toContain("响应速度");
  expect(apply).not.toHaveBeenCalled();
  click("第 2 版");
  click("应用到问卷");
  await waitFor(() => expect(apply).toHaveBeenCalledWith(second));
  expect(apply).toHaveBeenCalledTimes(1);
});

it("honors existing-design opt-in, guards the combined size, and preserves the active version on cancellation or failure", async () => {
  let resolve!: (value: unknown) => void;
  request.mockResolvedValueOnce(proposal(first))
    .mockImplementationOnce(() => new Promise(done => { resolve = done; }))
    .mockRejectedValueOnce(new Error("unavailable"));
  render(<SurveyAiProposal locked={false} onApply={vi.fn()} currentDesign={second}/>);
  const include = screen.getByRole("checkbox", { name: /基于当前问卷/ });
  expect(include).not.toBeChecked();
  fireEvent.click(include);
  fill("问卷需求", "删除评分题");
  click("生成问卷");
  await screen.findByLabelText("AI 提案 Markdown");
  expect(request.mock.calls[0]![1].body.text).toContain(second);
  fill("修改要求", "改".repeat(SURVEY_PROPOSAL_TEXT_MAX_CHARS));
  expect(button("发送修改")).toBeDisabled();
  fill("修改要求", "恢复评分题");
  click("发送修改");
  expect(button("应用到问卷")).toBeDisabled();
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "取消生成" }));
  expect(request.mock.calls[1]![1].signal.aborted).toBe(true);
  await act(async () => resolve(proposal(second)));
  click("发送修改");
  expect(await screen.findByRole("alert")).toHaveTextContent("生成失败");
  expect(screen.getByLabelText("修改要求")).toHaveValue("恢复评分题");
  expect(screen.getByLabelText("AI 提案 Markdown")).toHaveValue(first);
  expect(screen.queryByRole("button", { name: "第 2 版" })).not.toBeInTheDocument();
});
