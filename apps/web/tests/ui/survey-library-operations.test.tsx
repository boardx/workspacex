import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api-client";
import { LiveSurveyLibrary } from "@/components/survey/live/survey-library";
import { CreateSurveyDialog } from "@/components/survey/live/create-survey-dialog";

const { request, link, push } = vi.hoisted(() => ({ request: vi.fn(), link: vi.fn(), push: vi.fn() }));
vi.mock("@/lib/survey/runtime-client", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/survey/runtime-client")>(), surveyRequest: request,
}));
vi.mock("@/lib/live-project-resources", () => ({ linkProjectResource: link }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push }) }));

const first = { id: "one", title: "购买渠道", type: "open", chapterId: "general", order: 1, required: true, options: [] };
const second = { ...first, id: "two", title: "建议改善配送速度吗？", required: false, order: 2 };
const description = { ...second, id: "desc", title: "请仔细阅读", type: "description" };
const publication = {
  token: "live/survey", status: "collecting", version: 3,
  expiresAt: "2099-12-01T00:00:00.000Z", questions: [first, description, second],
};
const template = {
  id: "customer-template", kind: "question", title: "售后问卷", description: "适用于物流售后回访",
  questions: publication.questions, version: 1, updatedAt: "2026-12-08T00:00:00.000Z",
  template: { id: "report", title: "统计", sections: [] },
};
const survey = (patch = {}) => ({
  id: "survey", title: "季度回访", tags: ["客户"], version: 4, anonymity: "anonymous",
  updatedAt: "2026-12-08T00:00:00.000Z", status: "collecting", publication,
  questions: [{ ...first, title: "未发布的内部记录" }], template: template.template, responses: [],
  report: null, reportBasisVersion: null, reportGeneratedAt: null, ...patch,
});
const draft = survey({ id: "draft", title: "新员工", status: "draft", publication: null, anonymity: "identified" });
const row = (id: string) => screen.getByTestId(`survey-card-${id}`);
const search = () => screen.getByLabelText("搜索问卷");
function action(name: string) { return screen.getByRole("button", { name }); }
async function openMenu() {
  fireEvent.pointerDown(within(row("survey")).getByRole("button", { name: /更多操作/ }), { button: 0, ctrlKey: false });
  return screen.findByRole("menu");
}

beforeEach(() => { request.mockReset(); link.mockReset(); push.mockReset(); window.localStorage.clear(); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("survey library operations", () => {
  it.each(["重试关联", "单独打开"])("recovers a saved but unlinked project draft via %s without creating again", async choice => {
    request.mockResolvedValueOnce([]).mockResolvedValueOnce(draft);
    link.mockRejectedValueOnce(new Error("denied")).mockResolvedValueOnce({});
    render(<LiveSurveyLibrary projectId="p/1" initialCreateOpen />);
    fireEvent.change(screen.getByLabelText("问卷名称"), { target: { value: "新员工" } });
    fireEvent.click(action("下一步"));
    expect(await screen.findByRole("alert")).toHaveTextContent("新员工");
    expect(push).not.toHaveBeenCalled();
    expect(within(row("draft")).getByRole("link")).toHaveAttribute("href", "/studio/survey/draft/design");
    fireEvent.click(action(choice));
    const retry = choice === "重试关联";
    await waitFor(() => expect(push).toHaveBeenCalledWith("/studio/survey/draft/design" + (retry ? "?projectId=p%2F1" : "")));
    expect(link).toHaveBeenCalledTimes(retry ? 2 : 1);
    expect(link).toHaveBeenLastCalledWith({ projectId: "p/1", kind: "survey", resourceId: "draft" });
    expect(request.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(1);
  });

  it("isolates corrupt rows and never presents an entirely broken list as empty", async () => {
    const { unmount } = renderLibrary([survey(), null, survey({ id: "bad", tags: [42] }), survey({ id: "bad2", responses: [null] })]);
    expect(await screen.findByRole("alert")).toHaveTextContent("3 份问卷");
    expect(screen.getAllByRole("article")).toEqual([row("survey")]);
    unmount();
    renderLibrary([{}, survey({ publication: { ...publication, questions: [null] } })]);
    expect(await screen.findByRole("alert")).toHaveTextContent("列表数据格式异常");
    expect(screen.queryByText("还没有问卷")).not.toBeInTheDocument();
    expect(action("重新加载")).toBeEnabled();
  });

  it("keeps results usable during refresh and retains filters on error and recovery", async () => {
    renderLibrary([survey(), draft]);
    await screen.findByTestId("survey-card-survey");
    fireEvent.change(search(), { target: { value: "季度" } });
    fireEvent.change(screen.getByLabelText("问卷排序"), { target: { value: "responses" } });
    let fail!: (reason: Error) => void;
    request.mockReturnValueOnce(new Promise((_, reject) => { fail = reject; })).mockResolvedValueOnce([
      survey({ responses: [{ id: "one", quality: "normal" }] }), draft,
    ]);
    const refresh = action("刷新问卷");
    fireEvent.click(refresh); fireEvent.click(refresh);
    expect(row("survey")).toBeVisible();
    expect(request).toHaveBeenCalledTimes(2);
    await act(async () => fail(new Error("连接中断")));
    expect(screen.getByRole("alert")).toHaveTextContent("上次加载");
    expect(row("survey")).toBeVisible();
    fireEvent.click(action("刷新问卷"));
    await waitFor(() => expect(row("survey")).toHaveTextContent("1 份答卷"));
    expect(search()).toHaveValue("季度");
    expect(screen.getByLabelText("问卷排序")).toHaveValue("responses");
    expect(screen.getAllByRole("article")).toHaveLength(1);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("clears earlier content when the server denies a refresh", async () => {
    renderLibrary([survey()]);
    await screen.findByTestId("survey-card-survey");
    request.mockRejectedValueOnce(new ApiError(403, "FORBIDDEN", {}));
    fireEvent.click(action("刷新问卷"));
    expect(await screen.findByRole("alert")).toHaveTextContent("暂时无法加载问卷");
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
    expect(screen.queryByText("季度回访")).not.toBeInTheDocument();
  });

  it("matches a question in the published snapshot, excluding page elements and unpublished wording", async () => {
    renderLibrary([survey()]);
    await screen.findByTestId("survey-card-survey");
    fireEvent.change(search(), { target: { value: "配送" } });
    expect(row("survey")).toHaveTextContent(second.title);
    for (const value of ["内部记录", "请仔细阅读"]) {
      fireEvent.change(search(), { target: { value } });
      expect(screen.queryByRole("article")).not.toBeInTheDocument();
    }
  });

  it("counts current pending review only and combines review with the other filters", async () => {
    const review = { id: "pending", quality: "review", collectionBatchId: "b" };
    const metadata = { collectionBatches: [{ id: "a" }, { id: "b" }], activeCollectionBatchId: "b" };
    const out = [{ ...review, id: "old", collectionBatchId: "a" }, { ...review, id: "removed", analysis: "excluded" }];
    renderLibrary([survey({ ...metadata, responses: [review, ...out] }), survey({ ...metadata, id: "other", responses: out })]);
    await screen.findByTestId("survey-card-survey");
    fireEvent.click(screen.getByRole("checkbox", { name: "仅看待复核" }));
    expect(screen.getAllByRole("article")).toEqual([row("survey")]);
    expect(row("survey")).toHaveTextContent("待复核 1");
    fireEvent.change(search(), { target: { value: "无相关记录" } });
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
    fireEvent.click(action("清除筛选"));
    expect(screen.getAllByRole("article")).toHaveLength(2);
  });

  it("filters on recorded privacy and makes no assumption about missing modes", async () => {
    renderLibrary([survey(), draft, survey({ id: "legacy", anonymity: undefined })]);
    await screen.findByTestId("survey-card-survey");
    expect(row("draft")).toHaveTextContent("非匿名填写");
    expect(row("legacy")).not.toHaveTextContent("匿名填写");
    const privacy = screen.getByRole("combobox", { name: "填写方式" });
    fireEvent.change(privacy, { target: { value: "anonymous" } });
    expect(screen.getAllByRole("article")).toEqual([row("survey")]);
    fireEvent.change(privacy, { target: { value: "identified" } });
    expect(screen.getAllByRole("article")).toEqual([row("draft")]);
    fireEvent.click(action("清除筛选"));
    expect(screen.getAllByRole("article")).toHaveLength(3);
  });

  it("orders open deadlines by the actual expiry and shows the correct timestamp after expiry", async () => {
    const expired = "2022-10-01T00:00:00.000Z";
    renderLibrary([draft, survey({ id: "expired", publication: { ...publication, expiresAt: expired } }), survey(),
      survey({ id: "early", publication: { ...publication, expiresAt: "2099-01-01T00:00:00.000Z" } })]);
    await screen.findByTestId("survey-card-survey");
    expect(row("expired").querySelector("time")).toHaveAttribute("datetime", expired);
    fireEvent.change(screen.getByLabelText("问卷排序"), { target: { value: "deadline" } });
    expect(screen.getAllByRole("article").slice(0, 2)).toEqual([row("early"), row("survey")]);
  });

  it.each(["copied", "manual", "revoked", "closed", "superseded"])("revalidates the current link on copy and handles %s", async outcome => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", Object.create(navigator, { clipboard: { value: { writeText } } }));
    if (outcome === "manual") writeText.mockRejectedValueOnce(new Error("denied"));
    renderLibrary([survey()]);
    await screen.findByTestId("survey-card-survey");
    if (outcome === "revoked") request.mockRejectedValueOnce(new Error("forbidden"));
    else request.mockResolvedValueOnce(survey({ publication: {
      ...publication, status: outcome === "closed" ? "closed" : "collecting",
      token: outcome === "superseded" ? "new-link" : publication.token,
    } }));
    fireEvent.click(within(await openMenu()).getByRole("menuitem", { name: "复制答题链接" }));
    await waitFor(() => expect(request).toHaveBeenLastCalledWith("/surveys/survey", {}, expect.anything()));
    const url = window.location.origin + "/surveys/live%2Fsurvey";
    if (outcome === "copied" || outcome === "manual") {
      await waitFor(() => expect(writeText).toHaveBeenCalledWith(url));
      if (outcome === "copied") expect(await screen.findByText("链接已复制")).toBeVisible();
      else {
        const field = await screen.findByRole("textbox", { name: "答题链接" }) as HTMLInputElement;
        expect(field).toHaveValue(url);
        expect(field).toHaveAttribute("readonly");
        await waitFor(() => expect(field.selectionEnd).toBe(url.length));
      }
    } else {
      expect(await screen.findByRole("alert")).toHaveTextContent("无法复制");
      expect(writeText).not.toHaveBeenCalled();
      expect(screen.queryByDisplayValue(url)).not.toBeInTheDocument();
    }
  });

  it("copies the survey ID separately from the public URL and dismisses manual copy back to the trigger", async () => {
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("denied"));
    vi.stubGlobal("navigator", Object.create(navigator, { clipboard: { value: { writeText } } }));
    renderLibrary([survey()]);
    const card = await screen.findByTestId("survey-card-survey");
    const trigger = within(card).getByRole("button", { name: /更多操作/ });
    const copy = async () => fireEvent.click(within(await openMenu()).getByRole("menuitem", { name: "复制问卷 ID" }));
    await copy();
    expect(await screen.findByText("问卷 ID 已复制")).toBeVisible();
    expect(writeText).toHaveBeenCalledWith("survey");
    await copy();
    const field = await screen.findByRole("textbox", { name: "问卷 ID" });
    expect(field).toHaveValue("survey");
    expect(field).toHaveAttribute("readonly");
    fireEvent.keyDown(field, { key: "Escape" });
    expect(field).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("revalidates a failed response link in place and can close the fallback copy field", async () => {
    const writeText = vi.fn().mockRejectedValueOnce(new Error("denied"));
    vi.stubGlobal("navigator", Object.create(navigator, { clipboard: { value: { writeText } } }));
    renderLibrary([survey()]);
    const card = await screen.findByTestId("survey-card-survey");
    request.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(survey());
    fireEvent.click(within(await openMenu()).getByRole("menuitem", { name: "复制答题链接" }));
    await screen.findByRole("alert");
    expect(writeText).not.toHaveBeenCalled();
    fireEvent.click(action("重新校验并复制"));
    const field = await screen.findByRole("textbox", { name: "答题链接" });
    expect(writeText).toHaveBeenCalledWith(window.location.origin + "/surveys/live%2Fsurvey");
    expect(request).toHaveBeenCalledTimes(3);
    fireEvent.click(action("收起复制提示"));
    expect(field).not.toBeInTheDocument();
    expect(within(card).getByRole("button", { name: /更多操作/ })).toHaveFocus();
  });

  it("discards an outstanding copy request if refreshing changed the publication", async () => {
    const writeText = vi.fn();
    vi.stubGlobal("navigator", Object.create(navigator, { clipboard: { value: { writeText } } }));
    renderLibrary([survey()]);
    await screen.findByTestId("survey-card-survey");
    let resolve!: (record: unknown) => void;
    request.mockReturnValueOnce(new Promise(done => { resolve = done; })).mockResolvedValueOnce([
      survey({ publication: { ...publication, token: "replacement", status: "closed" } }),
    ]);
    fireEvent.click(within(await openMenu()).getByRole("menuitem", { name: "复制答题链接" }));
    await screen.findByText("正在确认链接是否可用…");
    fireEvent.click(action("刷新问卷"));
    await waitFor(() => expect(row("survey")).toHaveTextContent("已停止"));
    await act(async () => resolve(survey()));
    expect(writeText).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("答题链接")).not.toBeInTheDocument();
  });

  it("never offers a historical link when the active batch disagrees", async () => {
    renderLibrary([survey({ activeCollectionBatchId: "b", collectionBatches: [
      { ...publication, id: "a" }, { ...publication, id: "b", token: "new-token" },
    ] })]);
    await screen.findByTestId("survey-card-survey");
    expect(within(await openMenu()).queryByRole("menuitem", { name: "复制答题链接" })).not.toBeInTheDocument();
  });

  it("filters templates by name or description, preserves built-ins and resets empty matches", async () => {
    await openTemplates();
    const query = screen.getByLabelText("搜索模板");
    fireEvent.change(query, { target: { value: "物流" } });
    expect(screen.getAllByRole("option").map(el => el.textContent)).toContain(template.title);
    expect(screen.getByRole("group", { name: "我的模板" })).toBeInTheDocument();
    fireEvent.change(query, { target: { value: "无匹配的名字" } });
    expect(screen.getByText("没有匹配的模板")).toBeVisible();
    fireEvent.click(action("清除搜索"));
    expect(screen.getByRole("group", { name: "内置模板" })).toBeInTheDocument();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("previews the selected template and adopts its title only while the name is blank", async () => {
    await openTemplates();
    const title = screen.getByLabelText("问卷名称");
    const picker = screen.getByLabelText("选择问卷模板");
    fireEvent.change(picker, { target: { value: template.id } });
    const preview = screen.getByRole("region", { name: "模板预览" });
    expect(preview).toHaveTextContent("2 道题，1 道必答");
    expect(preview).toHaveTextContent(second.title);
    expect(preview).not.toHaveTextContent(description.title);
    fireEvent.click(action("使用模板名称"));
    expect(title).toHaveValue(template.title);
    fireEvent.change(title, { target: { value: "我的调研" } });
    fireEvent.change(picker, { target: { value: "" } });
    fireEvent.change(picker, { target: { value: template.id } });
    expect(title).toHaveValue("我的调研");
    expect(screen.queryByRole("button", { name: "使用模板名称" })).not.toBeInTheDocument();
  });
});

function renderLibrary(items: unknown[]) {
  request.mockResolvedValueOnce({ items });
  return render(<LiveSurveyLibrary />);
}
async function openTemplates() {
  request.mockResolvedValueOnce([template]);
  render(<CreateSurveyDialog open onOpenChange={vi.fn()} onCreated={vi.fn()} />);
  fireEvent.click(screen.getByRole("radio", { name: /从模板创建/ }));
  await screen.findByRole("option", { name: template.title });
}
