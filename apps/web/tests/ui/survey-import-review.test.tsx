import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SurveyImportWorkspace } from "@/components/survey/live/survey-import-workspace";
import { I18nProvider } from "@/lib/i18n/provider";

const { request, replace, link } = vi.hoisted(() => ({ request: vi.fn(), replace: vi.fn(), link: vi.fn() }));
vi.mock("@/lib/survey/runtime-client", async actual => ({
  ...await actual<typeof import("@/lib/survey/runtime-client")>(), surveyRequest: request,
}));
vi.mock("@/lib/live-project-resources", () => ({ linkProjectResource: link }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));

const draft = { name: "客户回访", tags: ["季度"], anonymity: "identified" as const };
const source = "# 原标题\n\n## q1 [single, required]\n推荐我们吗？\n- 会\n- 不会\n\n## q2 [open]\n请说明理由\n";
const show = (lang: "zh-CN" | "en" = "zh-CN", projectId: string | null = null) => render(
  <I18nProvider initialLocale={lang}><SurveyImportWorkspace draft={draft} projectId={projectId} /></I18nProvider>,
);
const button = (name: string) => screen.getByRole("button", { name });
const click = (name: string) => fireEvent.click(button(name));
const fill = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
function markdown(text = source) {
  click("导入 Markdown");
  fill("问卷 Markdown", text);
  click("核对题目");
  return screen.getByLabelText("导入源码") as HTMLTextAreaElement;
}

beforeEach(() => { request.mockReset(); replace.mockReset(); link.mockReset(); sessionStorage.clear(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it("locally compiles tab-separated questions and identifies bad source rows without partial creation", () => {
  show();
  click("粘贴表格");
  const rows = "单选\t是\t推荐我们吗？\t会\t不会\nopen\tno\t请说明理由";
  fill("表格内容", rows + "\nsingle\tyes\t团队\t一项");
  click("核对题目");
  expect(screen.getByRole("alert")).toHaveTextContent("第 3 行");
  expect(screen.queryByRole("dialog")).toBeNull();
  fill("表格内容", rows);
  click("核对题目");
  const editor = screen.getByLabelText("导入源码") as HTMLTextAreaElement;
  expect(editor.value).toContain("## q1 [single, required]");
  expect(editor.value).toContain("## q2 [open]");
  expect(screen.getByRole("dialog")).toHaveTextContent("请说明理由");
  expect(request).not.toHaveBeenCalled();
});

it("selects the exact erroneous Markdown line and blocks a heading-only import", () => {
  show();
  const editor = markdown("# 原标题\n\n## q1 [unsupported]\n客户反馈");
  fireEvent.click(screen.getByRole("button", { name: /第 3 行/ }));
  expect(editor).toHaveFocus();
  expect(editor.value.slice(editor.selectionStart, editor.selectionEnd)).toBe("## q1 [unsupported]");
  fill("导入源码", "# 只有标题");
  expect(button("应用到问卷")).toBeDisabled();
  expect(request).not.toHaveBeenCalled();
});

it("previews the destination settings and narrows questions by option without editing the source", () => {
  show();
  const editor = markdown();
  const review = within(screen.getByRole("dialog"));
  expect(review.getByText("客户回访")).toBeVisible();
  expect(review.getByText("季度")).toBeVisible();
  expect(review.getByText("非匿名填写")).toBeVisible();
  fill("查找题目", "不会");
  expect(review.getAllByRole("article")).toHaveLength(1);
  expect(review.getByRole("article")).toHaveTextContent("推荐我们吗？");
  click("定位第 1 题");
  expect(editor).toHaveFocus();
  expect(editor.value).toBe(source);
  expect(editor.value.slice(editor.selectionStart, editor.selectionEnd)).toContain("## q1");
});

it("rejects silently skipped syntax and distinguishes repeated wording from blocking option conflicts", () => {
  show();
  markdown(source + "  - 丢失选项\n> visibleWhen: q1 equals 会\n");
  expect(button("应用到问卷")).toBeDisabled();
  expect(screen.getByRole("alert")).toHaveTextContent("忽略");
  fill("导入源码", source.replace("不会", "会").replace("请说明理由", "推荐我们吗？"));
  expect(screen.getByText(/选项重复/)).toBeVisible();
  expect(screen.getByText(/题干相同/)).toBeVisible();
  expect(button("应用到问卷")).toBeDisabled();
  fill("导入源码", source.replace("请说明理由", "推荐我们吗？"));
  expect(button("应用到问卷")).toBeEnabled();
  expect(request).not.toHaveBeenCalled();
});

it("restores original output, undoes that operation and resumes the previous review", () => {
  show();
  const editor = markdown();
  const edited = source.replace("说明", "详细说明");
  fill("导入源码", edited);
  click("恢复原稿");
  expect(editor).toHaveValue(source);
  click("撤回恢复");
  expect(editor).toHaveValue(edited);
  click("返回输入");
  click("继续核对");
  expect(screen.getByLabelText("导入源码")).toHaveValue(edited);
  expect(request).not.toHaveBeenCalled();
});

it("restores pre-generation text only when explicitly requested and works when storage is unavailable", () => {
  const one = show();
  fill("问卷需求", "不要保存");
  expect(sessionStorage.length).toBe(0);
  fireEvent.click(screen.getByLabelText("在当前标签页记住需求文字"));
  fill("问卷需求", "内勤部门");
  one.unmount();
  const two = show("en");
  expect(screen.getByLabelText("Survey requirements")).toHaveValue("内勤部门");
  two.unmount();
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw Error("Quota"); });
  show();
  fill("问卷需求", "新内容");
  expect(screen.getByText(/浏览器无法保存/)).toBeVisible();
  expect(screen.getByLabelText("问卷需求")).toHaveValue("新内容");
});

function runtime(patch = {}) {
  return { id: "my-created", version: 1, status: "draft", anonymity: "identified", title: draft.name,
    template: { id: "report", title: "报告", sections: [] }, publication: null, ...patch };
}

it("retries only linking after a completed save without a second creation or source write", async () => {
  request.mockResolvedValueOnce(runtime()).mockResolvedValueOnce(runtime({ version: 2 })).mockResolvedValueOnce(runtime({ version: 2 }));
  link.mockRejectedValueOnce(new Error("denied")).mockResolvedValueOnce({});
  show("zh-CN", "p");
  markdown();
  click("应用到问卷");
  await screen.findByText(/内容已保存/);
  click("重试关联项目");
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/studio/survey/my-created/design?projectId=p"));
  expect(link).toHaveBeenCalledTimes(2);
  expect(request.mock.calls.filter(([,o]) => o.method === "POST")).toHaveLength(1);
  expect(request.mock.calls.filter(([,o]) => o.method === "PUT")).toHaveLength(1);
  expect(request.mock.calls[0]![1].body).toMatchObject({ anonymity: "identified", draft: { title: draft.name, tags: draft.tags } });
});

it("does not adopt a collaborator's version for a failed source retry", async () => {
  request.mockResolvedValueOnce(runtime()).mockRejectedValueOnce(new Error("lost"))
    .mockResolvedValueOnce(runtime({ version: 8 }));
  show();
  markdown();
  click("应用到问卷");
  await screen.findByText("lost");
  click("应用到问卷");
  await screen.findByText(/已有修改/);
  expect(request.mock.calls.filter(([,o]) => o.method === "PUT")).toHaveLength(1);
  expect(request.mock.calls.filter(([,o]) => o.method === "POST")).toHaveLength(1);
  expect(replace).not.toHaveBeenCalled();
  click("返回输入");
  click("保留原问卷，另建一份");
  click("继续核对");
  expect(button("应用到问卷")).toBeEnabled();
  expect(screen.getByLabelText("导入源码")).toHaveValue(source);
  expect(sessionStorage.length).toBe(0);
  expect(request).toHaveBeenCalledTimes(3);
});


it("reads UTF-8 Markdown in English without generating or storing the file contents", async () => {
  show("en");
  click("Import Markdown");
  const file = screen.getByLabelText("Choose Markdown file");
  fireEvent.change(file, { target: { files: [new File([source], "internal.md")] } });
  await waitFor(() => expect(screen.getByLabelText("Survey Markdown")).toHaveValue(source));
  click("Review questions");
  expect(screen.getByLabelText("Import source")).toHaveValue(source);
  expect(screen.getByRole("dialog")).toHaveTextContent("Questions 2 · Required 1 · Pages 1");
  expect(request).not.toHaveBeenCalled();
  expect(sessionStorage.length).toBe(0);
});

it("rejects a spreadsheet over the survey question limit, pointing at its first unsupported row", () => {
  show("en");
  click("Paste spreadsheet");
  fill("Spreadsheet data", "字".repeat(90000));
  expect(screen.getByRole("alert")).toHaveTextContent("256 KB");
  expect(button("Review questions")).toBeDisabled();
  fill("Spreadsheet data", Array.from({ length: 201 }, (_, n) => "short\tyes\tPrompt " + n).join("\n"));
  click("Review questions");
  expect(screen.getByRole("alert")).toHaveTextContent("Line 201");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(request).not.toHaveBeenCalled();
});
