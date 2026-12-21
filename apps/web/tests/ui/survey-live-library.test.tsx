import { act, fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CreateSurveyDialog } from "@/components/survey/live/create-survey-dialog";
import SurveyPage from "@/app/studio/survey/page";
import { decodeSurveyCreationDraft } from "@/lib/survey/creation-draft";
import { LiveSurveyLibrary } from "@/components/survey/live/survey-library";

const request = vi.hoisted(() => vi.fn());
const push = vi.hoisted(() => vi.fn());
vi.mock("@/lib/survey/runtime-client", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/survey/runtime-client")>(),
  surveyRequest: request,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), useSearchParams: () => new URLSearchParams() }));

const survey = (patch = {}) => ({
  id: "survey-1", title: "客户满意度", version: 1, status: "collecting", anonymity: "anonymous",
  answerRevision: 0, reportBasisAnswerRevision: null, updatedAt: "2026-09-27T10:00:00.000Z",
  questions: [{ id: "q1", title: "满意吗", type: "single", chapterId: "general", order: 1, required: true, options: ["是", "否"] }],
  template: { id: "t1", title: "报告", sections: [] }, responses: [{ id: "r1" }], publication: { token: "token", status: "collecting", version: 1, expiresAt: "2099-10-01T00:00:00.000Z", questions: [] },
  report: null, reportBasisVersion: null, reportGeneratedAt: null, ...patch,
});

beforeEach(() => { request.mockReset(); push.mockReset(); window.localStorage.clear(); });

describe("LiveSurveyLibrary", () => {
  it("distinguishes a malformed payload from an empty library", async () => {
    request.mockResolvedValueOnce({ items: null });
    render(<LiveSurveyLibrary />);
    await screen.findByRole("alert");
    expect(screen.queryByRole("heading", { name: "还没有问卷" })).not.toBeInTheDocument();
  });
  it("creates a named draft with a pending tag and navigates only after persistence", async () => {
    request.mockResolvedValueOnce([]).mockResolvedValueOnce(survey({id:'created',title:'产品调研',tags:['产品'],publication:null}));
    render(<LiveSurveyLibrary />);await screen.findByRole('heading',{name:'还没有问卷'});
    fireEvent.click(screen.getByTestId('survey-create-primary'));
    fireEvent.change(screen.getByLabelText('问卷名称'),{target:{value:'产品调研'}});
    fireEvent.change(screen.getByTestId('survey-create-tag-input'),{target:{value:'产品'}});
    fireEvent.click(screen.getByRole('button',{name:'下一步'}));
    await waitFor(()=>expect(push).toHaveBeenCalledWith('/studio/survey/created/design'));
    expect(request).toHaveBeenLastCalledWith('/surveys',expect.objectContaining({method:'POST',body:expect.objectContaining({title:'产品调研',tags:['产品'],questions:[]})}),expect.anything());
  });
  it("keeps an implicit blank submit in the dialog without sending a request or replacing the name hint", () => {
    const onCreated = vi.fn();
    const onOpenChange = vi.fn();
    render(<CreateSurveyDialog open onOpenChange={onOpenChange} onCreated={onCreated} />);
    const name = screen.getByRole("textbox", { name: "问卷名称" });
    fireEvent.change(name, { target: { value: "   " } });
    expect(screen.getByRole("button", { name: "下一步" })).toBeDisabled();
    // jsdom does not dispatch the implicit submit for Enter.
    fireEvent.keyDown(name, { key: "Enter" });
    fireEvent.submit(name.closest("form")!);
    expect(name).toHaveAccessibleDescription("名称不能只含空格");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(request).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(onCreated).not.toHaveBeenCalled();
  });

  it("sends a non-anonymous draft only when deliberately selected", async () => {
    request.mockResolvedValueOnce([]).mockResolvedValueOnce(survey({ id: "identified", publication: null }));
    render(<LiveSurveyLibrary initialCreateOpen />);
    await screen.findByRole("dialog", { name: "新建问卷" });
    const privacy = screen.getByRole("checkbox", { name: "匿名填写" });
    expect(privacy).toBeChecked();
    expect(privacy).toHaveAccessibleDescription(/避免询问姓名/);
    fireEvent.click(privacy);
    expect(privacy).not.toBeChecked();
    expect(privacy).toHaveAccessibleDescription(/创建后无法更改.*单独询问联系方式/);
    expect(screen.getByText(/单独询问联系方式/)).toHaveAttribute("aria-live", "polite");
    fireEvent.change(screen.getByLabelText("问卷名称"), { target: { value: "报名" } });
    fireEvent.click(screen.getByRole("button", { name: "下一步" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/studio/survey/identified/design"));
    expect(request).toHaveBeenLastCalledWith("/surveys", {
      method: "POST", body: { draft: expect.objectContaining({ title: "报名" }), anonymity: "identified" },
    }, expect.anything());
  });

  it("carries the explicit privacy choice into AI import without creating a draft prematurely", async () => {
    request.mockResolvedValueOnce([]);
    render(<LiveSurveyLibrary initialCreateOpen projectId="project-1" />);
    await screen.findByRole("dialog", { name: "新建问卷" });
    fireEvent.change(screen.getByLabelText("问卷名称"), { target: { value: "回访" } });
    fireEvent.click(screen.getByRole("radio", { name: /AI智能创建/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "匿名填写" }));
    fireEvent.click(screen.getByRole("button", { name: "下一步" }));
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    const url = new URL(push.mock.calls[0]![0], "http://localhost");
    expect(url.searchParams.get("projectId")).toBe("project-1");
    expect(decodeSurveyCreationDraft(url.searchParams.get("draft") ?? undefined)).toEqual({
      name: "回访", tags: [], anonymity: "identified",
    });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("routes AI creation to a separate import page without creating a draft first", async () => {
    request.mockResolvedValueOnce([]);
    render(<LiveSurveyLibrary />);await screen.findByRole('heading',{name:'还没有问卷'});
    fireEvent.click(screen.getByTestId('survey-create-primary'));
    fireEvent.change(screen.getByLabelText('问卷名称'),{target:{value:'AI 调研'}});
    fireEvent.click(screen.getByRole('radio',{name:/AI智能创建/}));
    fireEvent.click(screen.getByRole('button',{name:'下一步'}));
    await waitFor(()=>expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/studio\/survey\/new\/import\?draft=/)));
    const target = new URL(push.mock.calls[0]?.[0], 'http://localhost');
    expect(JSON.parse(target.searchParams.get('draft') ?? '{}')).toEqual({name:'AI 调研',tags:[]});
    expect(request).toHaveBeenCalledTimes(1);
  });
  it('reopens an unfinished AI draft at import and preserves its project context', async () => {
    window.localStorage.setItem('survey:pending-ai-import:survey-1', '1');
    request.mockResolvedValueOnce([survey({status:'draft',publication:null,responses:[]})]);
    render(<LiveSurveyLibrary projectId="project-1" />);
    fireEvent.click(await screen.findByRole('button',{name:'继续设计'}));
    expect(push).toHaveBeenCalledWith('/studio/survey/survey-1?step=import&mode=ai&projectId=project-1');
  });
  it("combines live collection windows with name and tag filters, and clears all constraints", async () => {
    const current = survey().publication;
    const shared = { title: "产品调研", tags: ["产品"] };
    request.mockResolvedValueOnce({ items: [
      survey({ ...shared, id: "current" }),
      survey({ ...shared, id: "scheduled", publication: { ...current, startsAt: "2099-01-01T00:00:00.000Z" } }),
      survey({ ...shared, id: "old", publication: { ...current, expiresAt: "2000-01-01T00:00:00.000Z" } }),
      survey({ ...shared, id: "closed", publication: { ...current, status: "closed" } }),
      survey({ ...shared, id: "draft", status: "draft", publication: null }),
      survey({ ...shared, id: "ready", status: "ready", publication: null }),
      survey({ id: "other-tag", title: "产品调研", tags: ["其他"] }),
      survey({ id: "other-title", title: "客户体验", tags: ["产品"] }),
    ] });
    render(<LiveSurveyLibrary />);
    const filters = within(await screen.findByRole("group", { name: "按状态筛选" }));
    expect(screen.getByTestId("survey-status-scheduled")).toHaveTextContent("等待开始");
    expect(screen.getByTestId("survey-status-old")).toHaveTextContent("已到截止时间");
    expect(screen.getByTestId("survey-status-closed")).toHaveTextContent("已停止");
    expect(filters.getByRole("button", { name: /发布中.*3/ })).toBeVisible();
    fireEvent.click(screen.getByTestId("survey-tag-产品"));
    fireEvent.change(screen.getByLabelText("搜索问卷"), { target: { value: "调研" } });
    fireEvent.click(filters.getByRole("button", { name: /发布中.*1/ }));
    expect(screen.getAllByRole("article")).toEqual([screen.getByTestId("survey-card-current")]);
    fireEvent.click(filters.getByRole("button", { name: /待发布.*1/ }));
    expect(screen.getAllByRole("article")).toEqual([screen.getByTestId("survey-card-ready")]);
    fireEvent.click(screen.getByRole("button", { name: "清除筛选" }));
    expect(screen.getAllByRole("article")).toHaveLength(8);
    expect(screen.getByLabelText("搜索问卷")).toHaveFocus();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("sorts by actual responses and preserves project context for publishing and reviewing", async () => {
    request.mockResolvedValueOnce([
      survey({ title: "A", updatedAt: "2026-10-01T00:00:00.000Z" }),
      survey({ title: "B", id: "s/2", responses: [{ id: "r1" }, { id: "r2" }] }),
    ]);
    render(<LiveSurveyLibrary projectId="p/1" />);
    const first = () => screen.getAllByRole("article")[0]!;
    await screen.findByTestId("survey-card-survey-1");
    expect(first()).toHaveTextContent("A");
    fireEvent.change(screen.getByRole("combobox", { name: "问卷排序" }), { target: { value: "responses" } });
    expect(first()).toHaveTextContent("B");
    fireEvent.click(within(first()).getByRole("button", { name: "发布回收" }));
    expect(push).toHaveBeenLastCalledWith("/studio/survey/s%2F2/publish?projectId=p%2F1");
    fireEvent.click(within(first()).getByRole("button", { name: "查看答卷" }));
    expect(push).toHaveBeenLastCalledWith("/studio/survey/s%2F2/responses?projectId=p%2F1");
    fireEvent.change(screen.getByRole("combobox", { name: "问卷排序" }), { target: { value: "name" } });
    expect(first()).toHaveTextContent("A");
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("shows and sorts only the active batch, using the published questions", async () => {
    const first = survey();
    const current = survey({ id: "current", collectionBatches: [{ id: "a" }, { id: "b" }], activeCollectionBatchId: "b",
      publication: { ...first.publication, questions: [...first.questions, { ...first.questions[0], id: "q2" }] },
      responses: [
        { id: "old", collectionBatchId: "a" }, { id: "unscoped" }, { id: "excluded", collectionBatchId: "b", analysis: "excluded" },
      ] });
    request.mockResolvedValueOnce([current, survey({ responses: [{ id: "r1" }, { id: "r2" }] })]);
    render(<LiveSurveyLibrary />);
    const row = await screen.findByTestId("survey-card-current");
    expect(row).toHaveTextContent("本批次答卷");
    expect(row).toHaveTextContent("2 个题目 · 1 份答卷（纳入分析 0）");
    fireEvent.change(screen.getByRole("combobox", { name: "问卷排序" }), { target: { value: "responses" } });
    expect(screen.getAllByRole("article")[0]).toBe(screen.getByTestId("survey-card-survey-1"));
  });

  it("moves a scheduled survey into collection and then out of an active filter without refetching", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-10-01T00:00:00.000Z"));
      request.mockResolvedValueOnce([survey({ publication: {
        ...survey().publication, startsAt: "2026-10-01T00:00:01.000Z", expiresAt: "2026-10-01T00:00:02.000Z",
      } })]);
      await act(async () => { render(<LiveSurveyLibrary />); });
      expect(screen.getByTestId("survey-status-survey-1")).toHaveTextContent("等待开始");
      act(() => { vi.advanceTimersByTime(1100); });
      expect(screen.getByTestId("survey-status-survey-1")).toHaveTextContent("发布中");
      fireEvent.click(screen.getByRole("button", { name: /发布中.*1/ }));
      act(() => { vi.advanceTimersByTime(1000); });
      expect(screen.getByText("没有符合筛选条件的问卷")).toBeVisible();
      expect(screen.getByRole("button", { name: /发布中.*0/ })).toHaveAttribute("aria-pressed", "true");
      fireEvent.click(screen.getByRole("button", { name: "清除筛选" }));
      expect(screen.getByTestId("survey-status-survey-1")).toHaveTextContent("已到截止时间");
      expect(request).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });

  it("searches actual persisted tags as well as survey names", async () => {
    request.mockResolvedValueOnce([survey({tags:['组织诊断']})]);render(<LiveSurveyLibrary />);
    await screen.findByTestId('survey-status-survey-1');fireEvent.change(screen.getByLabelText('搜索问卷'),{target:{value:'组织诊断'}});
    expect(screen.getByRole('link',{name:'客户满意度'})).toBeInTheDocument();
  });
  it("excludes pending-review responses from the default report sample", async () => {
    request.mockResolvedValueOnce([survey({responses:[
      {id:"r1",quality:"normal",analysis:"included"},
      {id:"r2",quality:"review",analysis:"included"},
      {id:"r3",quality:"normal",analysis:"excluded"},
    ]})]);
    render(<LiveSurveyLibrary />);
    expect(await screen.findByTestId("survey-card-survey-1")).toHaveTextContent("纳入分析 1");
  });
  it("keeps report navigation outside the resource collection", async () => {
    request.mockResolvedValueOnce([survey()]);
    render(<LiveSurveyLibrary />);
    const card = await screen.findByTestId("survey-card-survey-1");
    const report = screen.getByRole("link", { name: /创建报告/ });
    expect(report).toHaveAttribute("href", "/studio/survey?tab=reports");
    expect(card.parentElement).not.toContainElement(report);
  });

  it.each(["collecting", "closed", "unknown_future_state"])("does not invent a draft badge for %s without publication", async (status) => {
    request.mockResolvedValueOnce([survey({ status, publication: null })]);
    render(<LiveSurveyLibrary />);
    await screen.findByTestId("survey-card-survey-1");
    expect(screen.queryByTestId("survey-status-survey-1")).toBeNull();
    expect(screen.queryByText("草稿")).toBeNull();
  });

  it("shows real survey status and routes collecting surveys to response review", async () => {
    request.mockResolvedValueOnce([survey()]);
    render(<LiveSurveyLibrary />);
    expect(await screen.findByRole("heading", { name: "问卷" })).toBeInTheDocument();
    expect(screen.getByTestId("survey-status-survey-1")).toHaveTextContent("发布中");
    fireEvent.click(screen.getByRole("button", { name: "查看答卷" }));
    expect(push).toHaveBeenCalledWith("/studio/survey/survey-1/responses");
  });

  it("presents the approved library hierarchy in the standard resource card", async () => {
    request.mockResolvedValueOnce([survey({ tags: ["客户调研", "满意度"] })]);
    render(<LiveSurveyLibrary />);

    expect(await screen.findByTestId("survey-card-survey-1")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "导入 Markdown" })).not.toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "问卷二级导航" })).toHaveClass("survey-library-nav");
    expect(screen.getByTestId("survey-status-survey-1")).toHaveTextContent("发布中");
  });

  it("reports matching results and keeps optional templates out of an empty search", async () => {
    request.mockResolvedValueOnce([survey(), survey({ id: "survey-2", title: "员工体验" })]);
    render(<LiveSurveyLibrary />);
    await screen.findByTestId("survey-card-survey-1");
    const search = screen.getByLabelText("搜索问卷");
    const scope = screen.getByRole("combobox", { name: "搜索范围" });
    const sorting = screen.getByRole("combobox", { name: "问卷排序" });
    fireEvent.change(sorting, { target: { value: "name" } });
    fireEvent.change(scope, { target: { value: "title" } });
    fireEvent.change(search, { target: { value: "不存在的问卷" } });
    expect(screen.getByRole("status", { name: "问卷数量" })).toHaveTextContent("匹配 0 / 共 2 个问卷");
    expect(screen.queryByRole("heading", { name: "为该问卷设计报告模板" })).not.toBeInTheDocument();
    const empty = within(screen.getByText("没有符合筛选条件的问卷").parentElement!);
    expect(empty.getByText(/Esc 清除搜索/)).toBeVisible();
    fireEvent.click(empty.getByRole("button", { name: "清除筛选" }));
    expect(search).toHaveFocus();
    expect(search).toHaveValue("");
    expect(scope).toHaveValue("all");
    expect(sorting).toHaveValue("name");
    expect(request).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status", { name: "问卷数量" })).toHaveTextContent("共 2 个问卷");
    expect(screen.getByTestId("survey-card-survey-1")).toBeVisible();
  });

  it("does not announce a zero count before loading completes", () => {
    request.mockReturnValueOnce(new Promise(() => undefined));
    render(<LiveSurveyLibrary />);
    expect(screen.queryByText("共 0 个问卷")).not.toBeInTheDocument();
  });

  it("places survey card headings directly below the page heading", async () => {
    request.mockResolvedValueOnce([survey()]);
    render(<LiveSurveyLibrary />);
    const card = await screen.findByTestId("survey-card-survey-1");
    expect(within(card).getByRole("heading", { level: 2, name: "客户满意度" })).toBeVisible();
  });

  it("uses a structured loading skeleton while the real survey list is pending", () => {
    request.mockReturnValueOnce(new Promise(() => undefined));
    render(<LiveSurveyLibrary />);
    expect(screen.getByTestId("survey-library-loading")).toBeInTheDocument();
    expect(screen.getByRole("status", { name: "正在加载问卷" })).toBeInTheDocument();
  });

  it("distinguishes a failed list request from an empty survey list", async () => {
    request.mockRejectedValueOnce(new Error("无访问权限"));
    render(<LiveSurveyLibrary />);
    expect(await screen.findByRole("alert")).toHaveTextContent("无访问权限");
    expect(screen.queryByText("还没有问卷")).not.toBeInTheDocument();
  });

  it("retries a failed list request with feedback and returns focus after recovery", async () => {
    let resolveRetry!: (value: unknown) => void;
    request.mockRejectedValueOnce(new Error("网络暂时不可用"))
      .mockReturnValueOnce(new Promise(resolve => { resolveRetry = resolve; }));
    render(<LiveSurveyLibrary />);
    const retry = await screen.findByRole("button", { name: "重新加载" });
    fireEvent.change(screen.getByLabelText("搜索问卷"), { target: { value: "客户" } });
    retry.focus(); fireEvent.click(retry); fireEvent.click(retry);
    expect(screen.getByRole("button", { name: "重新加载中…" })).toBeDisabled();
    expect(request).toHaveBeenCalledTimes(2);
    await act(async () => { resolveRetry([survey()]); });
    expect(await screen.findByTestId("survey-card-survey-1")).toBeVisible();
    expect(screen.getByLabelText("搜索问卷")).toHaveValue("客户");
    expect(screen.getByLabelText("搜索问卷")).toHaveFocus();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps a recoverable error after another failure and returns search focus when clearing", async () => {
    request.mockRejectedValueOnce(new Error("第一次失败"))
      .mockRejectedValueOnce(new Error("仍然不可用"))
      .mockResolvedValueOnce([survey({ tags: ["客户调研"] })]);
    render(<LiveSurveyLibrary />);
    fireEvent.click(await screen.findByRole("button", { name: "重新加载" }));
    expect(await screen.findByText("仍然不可用")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "重新加载" }));
    await screen.findByTestId("survey-card-survey-1");
    fireEvent.click(screen.getByRole("button", { name: /^客户调研/ }));
    fireEvent.change(screen.getByLabelText("搜索问卷"), { target: { value: "无匹配" } });
    fireEvent.click(screen.getByRole("button", { name: "清除筛选" }));
    expect(screen.getByLabelText("搜索问卷")).toHaveFocus();
    expect(screen.getByLabelText("搜索问卷")).toHaveValue("");
    expect(screen.getByRole("button", { name: /^客户调研/ })).toHaveAttribute("aria-pressed", "false");
  });

  it("renders a focused empty state with create and template actions", async () => {
    request.mockResolvedValueOnce([]);
    render(<LiveSurveyLibrary />);
    expect(await screen.findByRole("heading", { name: "还没有问卷" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "新建问卷" })).toHaveLength(1);
    const create = screen.getByTestId("survey-create-primary");
    expect(create).toHaveClass("bg-primary");
    fireEvent.click(create);
    expect(screen.getByRole("dialog", { name: "新建问卷" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    expect(screen.getByRole("link", { name: "问卷模板" })).toHaveAttribute("href", "/studio/survey?tab=modules");
  });
  it("returns keyboard focus to the header create control after cancelling", async () => {
    request.mockResolvedValueOnce([]);
    render(<LiveSurveyLibrary />);
    await screen.findByRole("heading", { name: "还没有问卷" });
    const create = screen.getByTestId("survey-create-primary");
    create.focus(); fireEvent.click(create);
    await waitFor(() => expect(screen.getByLabelText("问卷名称")).toHaveFocus());
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    await waitFor(() => expect(create).toHaveFocus());
  });
  it("does not request opener focus after successful AI navigation", async () => {
    const returnFocus = vi.fn(); const created = vi.fn(); const close = vi.fn();
    const props = { onOpenChange: close, onCreated: created, onReturnFocus: returnFocus };
    const view = render(<CreateSurveyDialog open {...props} />);
    fireEvent.change(screen.getByLabelText("问卷名称"), { target: { value: "AI 导入" } });
    fireEvent.click(screen.getByRole("radio", { name: /AI智能创建/ }));
    fireEvent.click(screen.getByRole("button", { name: "下一步" }));
    expect(created).toHaveBeenCalled();
    view.rerender(<CreateSurveyDialog open={false} {...props} />);
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(returnFocus).not.toHaveBeenCalled();
  });
  it("filters by real tags and keeps templates available alongside the results", async () => {
    request.mockResolvedValueOnce([survey({tags:['客户调研']}),survey({id:'survey-2',title:'员工体验',tags:['员工体验'],publication:null,responses:[]})]);
    render(<LiveSurveyLibrary />);
    await screen.findByRole('link',{name:'员工体验'});
    expect(screen.getByRole('group', {name:'按状态筛选'})).toBeVisible();
    fireEvent.click(screen.getByRole('button',{name:/^客户调研/}));
    expect(screen.getByRole('link',{name:'客户满意度'})).toBeInTheDocument();
    expect(screen.queryByRole('link',{name:'员工体验'})).not.toBeInTheDocument();
    expect(screen.getByRole('link',{name:'报告模板'})).toBeInTheDocument();
    expect(screen.getByTestId("survey-create-primary").querySelectorAll("svg")).toHaveLength(1);
  });
  it("expands persisted tags beyond the first seven and keeps them selectable", async () => {
    const tags = Array.from({ length: 8 }, (_, index) => `标签${index + 1}`);
    request.mockResolvedValueOnce([survey({ tags })]);
    render(<LiveSurveyLibrary />);
    await screen.findByRole("link", { name: "客户满意度" });
    expect(screen.queryByRole("button", { name: "标签8" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /更多标签/ }));
    fireEvent.click(screen.getByRole("button", { name: /^标签8/ }));
    expect(screen.getByRole("link", { name: "客户满意度" })).toBeInTheDocument();
  });
});


describe("template load cancellation", () => {
  it("allows AI creation after closing and reopening during a pending template load", () => {
    request.mockReturnValue(new Promise(() => undefined));
    const onCreated = vi.fn();
    const props = { onOpenChange: vi.fn(), onCreated };
    const view = render(<CreateSurveyDialog open {...props} />);
    fireEvent.change(screen.getByLabelText("问卷名称"), { target: { value: "模板取消前" } });
    fireEvent.click(screen.getByRole("radio", { name: /从模板创建/ }));
    expect(screen.getByRole("button", { name: "下一步" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    expect(props.onOpenChange).toHaveBeenCalledWith(false);
    view.rerender(<CreateSurveyDialog open={false} {...props} />);
    view.rerender(<CreateSurveyDialog open {...props} />);
    fireEvent.change(screen.getByLabelText("问卷名称"), { target: { value: "重新AI创建" } });
    fireEvent.click(screen.getByRole("radio", { name: /AI智能创建/ }));
    expect(screen.getByRole("button", { name: "下一步" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "下一步" }));
    expect(onCreated).toHaveBeenCalledWith(null, "ai", { name: "重新AI创建", tags: [] });
    expect(request.mock.calls.every(([path]) => path === "/surveys/templates?kind=question")).toBe(true);
  });

  it.each([/空白创建/, /AI智能创建/])("unlocks creation when leaving a pending template load for %s", (mode) => {
    request.mockReturnValueOnce(new Promise(() => undefined));
    render(<CreateSurveyDialog open onOpenChange={vi.fn()} onCreated={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("问卷名称"), { target: { value: "切换模式" } });
    fireEvent.click(screen.getByRole("radio", { name: /从模板创建/ }));
    expect(screen.getByRole("button", { name: "下一步" })).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: mode }));
    expect(screen.getByRole("button", { name: "下一步" })).toBeEnabled();
  });

  it("retries a failed question template load inside the creation dialog", async () => {
    request.mockRejectedValueOnce(new Error("离线")).mockResolvedValueOnce([]);
    render(<CreateSurveyDialog open onOpenChange={vi.fn()} onCreated={vi.fn()} />);
    fireEvent.click(screen.getByRole("radio", { name: /从模板创建/ }));
    fireEvent.click(await screen.findByRole("button", { name: "重试" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(request).toHaveBeenCalledTimes(2);
  });
  it("ignores a cancelled template request while keeping builtins available", async () => {
    let finishOld!: (value: unknown) => void;
    let finishNew!: (value: unknown) => void;
    request.mockReturnValueOnce(new Promise(resolve => { finishOld = resolve; }))
      .mockReturnValueOnce(new Promise(resolve => { finishNew = resolve; }));
    render(<CreateSurveyDialog open onOpenChange={vi.fn()} onCreated={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("问卷名称"), { target: { value: "当前模板加载" } });
    fireEvent.click(screen.getByRole("radio", { name: /从模板创建/ }));
    fireEvent.click(screen.getByRole("radio", { name: /AI智能创建/ }));
    fireEvent.click(screen.getByRole("radio", { name: /从模板创建/ }));
    await act(async () => { finishOld([]); });
    expect(screen.getByRole("button", { name: "下一步" })).toBeDisabled();
    const picker = screen.getByRole("combobox", { name: "选择问卷模板" }) as HTMLSelectElement;
    expect(picker).toBeEnabled();
    fireEvent.change(picker, { target: { value: picker.options[1]!.value } });
    expect(screen.getByRole("button", { name: "下一步" })).toBeEnabled();
    await act(async () => { finishNew([]); });
    expect(screen.getByRole("button", { name: "下一步" })).toBeEnabled();
    expect(screen.getByRole("combobox", { name: "选择问卷模板" })).toBeEnabled();
    expect(request).toHaveBeenCalledTimes(2);
  });
});

 it("opens the shared creation choices immediately for a project creation entry without creating a survey", async () => {
 request.mockResolvedValue([]);
 render(<SurveyPage searchParams={{projectId:"p1",create:"1"}} />);
 expect(await screen.findByRole('dialog')).toBeInTheDocument();
 expect(screen.getByText('空白创建')).toBeInTheDocument();
 expect(screen.getByText('AI智能创建')).toBeInTheDocument();
 expect(screen.getByText('从模板创建')).toBeInTheDocument();
 expect(request.mock.calls.every(([path])=>path==='/surveys')).toBe(true);
 expect(push).not.toHaveBeenCalled();
 });
