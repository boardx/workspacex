import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SESSION_TOKEN_STORAGE_KEY } from "@/lib/api-client";

vi.mock("@/lib/interview-expert-library-api",()=>({loadCustomInterviewExperts:async()=>({items:[]}),createCustomInterviewExpert:vi.fn()}));
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), useSearchParams: () => new URLSearchParams() }));

vi.mock("@/components/session/session-provider", () => ({
  useOptionalSession: () => ({session:{currentOrgId:"org-f02",userId:"user-f02"}}),
  useSession: () => ({ session: { currentOrgId: "org-f02" } }),
}));

import { InterviewStudioHome } from "@/components/itv/interview-studio-home";
import { avatarStorageKey } from "@/lib/interview-expert-avatar";
import { DigitalInterviewSetup } from "@/components/itv/digital-interview-setup";
import {
  createMockDigitalInterviewDraft,
  loadMockDigitalInterviewDraft,
  updateMockDigitalInterviewDraft,
} from "@/lib/mock/digital-interview-drafts";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function activateDropdownTrigger(trigger: HTMLElement) {
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  fireEvent.pointerUp(trigger, { button: 0, ctrlKey: false });
  fireEvent.click(trigger);
}

const catalogExpert = {
  expertId: "catalog-expert-home",
  agentDefinitionId: "agent-definition-home",
  agentVersion: "agent-version-home",
  initials: "CE",
  displayName: "服务端目录专家",
  role: "采购决策顾问",
  domains: ["采购"],
  category: "采购",
  bio: "长期研究企业采购决策链。",
  location: "德国",
  typicalAdvice: "先确认采购决策人。",
  age: 48, occupation: "采购决策顾问", goals: ["优化采购决策"], interests: ["供应商管理"],
  painPoints: ["决策链不透明"], motivations: ["提高采购质量"], influences: ["工业采购实践"],
  personalityTraits: { introvertExtrovert: 5, analyticalCreative: 7, busyTimeRich: 4 },
  serviceValue: "采购决策咨询",
  materialContextPackId: "context-pack-home",
  materialVersion: "material-version-home",
  materialBoundary: "当前组织可见材料",
  exploratory: true,
};

describe("F02 第 3 组 UI：访谈 Studio 首屏", () => {
  beforeEach(() => {
    push.mockReset();
    window.localStorage.clear();
    window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "tok-f02");
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      if (url.pathname === "/interviews/digital") {
        return json({ items: [{
          interviewId: "itv-1", kind: "batch", name: "德国采购决策链", tags: ["采购决策", "德国"], topic: "谁拥有否决权",
          status: "running", expertCount: 3, completedExpertCount: 2, primaryAction: "continue_runs",
          updatedAt: "2026-08-12T03:00:00.000Z",
        }, {
          interviewId: "itv-2", kind: "batch", name: "待生成报告", tags: ["报告"], topic: "归纳专家回答",
          status: "report_pending", expertCount: 2, completedExpertCount: 2, primaryAction: "generate_report",
          updatedAt: "2026-08-12T04:00:00.000Z",
        }] });
      }
      if (url.pathname === "/interviews/digital/experts") return json({ items: [catalogExpert] });
      throw new Error(`unexpected fetch ${url.pathname}`);
    }));
  });

  afterEach(() => vi.unstubAllGlobals());

  it("renders saved account SVG avatars and edit controls in the expert directory", async () => {
    localStorage.setItem(avatarStorageKey(catalogExpert.expertId), "person-1");
    const existingFetch = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      if (String(input).endsWith(`/interviews/digital/experts/${catalogExpert.expertId}/avatar`)) return json({ expertId: catalogExpert.expertId, avatarKey: "robot", version: 1 });
      return existingFetch(input, init);
    });
    render(<InterviewStudioHome initialTab="experts" />);
    const card = await screen.findByTestId(`itv-expert-card-${catalogExpert.expertId}`);
    await waitFor(() => expect(within(card).getByRole("img")).toHaveAttribute("data-avatar-key", "robot"));
    expect(within(card).getByRole("button", { name: `修改${catalogExpert.displayName}头像` })).toBeVisible();
  });

  it("默认显示历史卡，一级标签只有历史访谈与专家列表，新建按钮完整单行", async () => {
    render(<InterviewStudioHome initialTab="history" />);
    expect(screen.getAllByRole("tab")).toHaveLength(2);
    expect(screen.getByTestId("itv-tab-history")).toHaveTextContent("历史访谈");
    expect(screen.getByTestId("itv-tab-experts")).toHaveTextContent("专家列表");
    expect(screen.getByTestId("itv-create")).toHaveAttribute("type", "button");
    expect(screen.getByTestId("itv-create")).toHaveClass("whitespace-nowrap");
    expect(screen.getByTestId("itv-create")).toHaveClass("bg-primary", "text-primary-foreground");

    const card = await screen.findByTestId("itv-history-card-itv-1");
    expect(within(card).getByText("德国采购决策链")).toBeInTheDocument();
    expect(within(card).getByText("进行中")).toBeInTheDocument();
    expect(within(card).getByText("2 / 3 位专家完成")).toBeInTheDocument();
    expect(within(card).getByRole("link", { name: /继续访谈/ }))
      .toHaveAttribute("href", "/itv/itv-1/setup");
    const reportCard = await screen.findByTestId("itv-history-card-itv-2");
    expect(within(reportCard).getByRole("link", { name: /生成报告/ }))
      .toHaveAttribute("href", "/itv/itv-2/setup");
    expect(within(reportCard).queryByText("继续访谈")).not.toBeInTheDocument();
  });

  it("uses the shared Studio list-page density and tag treatment", async () => {
    render(<InterviewStudioHome initialTab="history" />);

    expect(screen.getByTestId("itv-home-page")).toHaveClass("max-w-7xl");
    const card = await screen.findByTestId("itv-history-card-itv-1");
    // PAPER 标准 ResourceCard：圆角、悬停边框反馈、整格等高，保留真实操作入口。
    expect(card).toHaveClass("rounded-card", "hover:border-input", "h-full");
    // 标签芯片是标准项目卡片的胶囊样式（与 `/projects` 卡片一致）
    expect(within(card).getByText("采购决策")).toHaveClass("rounded-full", "text-10");
  });

  it("exposes saved expert completion rather than a fabricated workflow percentage", async () => {
    render(<InterviewStudioHome />);
    const card = await screen.findByTestId("itv-history-card-itv-1");
    const progress = within(card).getByRole("progressbar", { name: "专家访谈完成进度" });
    expect(progress).toHaveAttribute("aria-valuenow", "2");
    expect(progress).toHaveAttribute("aria-valuemax", "3");
    expect(progress).toHaveAttribute("aria-valuetext", "2 / 3 位专家完成");
    expect(within(card).getByText("67%")).toBeInTheDocument();
    expect(within(card).getByText("2026/8/12")).toHaveAttribute("datetime", "2026-08-12T03:00:00.000Z");
  });

  it("completed cards emphasize the report without repeating a full progress indicator", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(json({ items: [{ interviewId: "itv-done", kind: "batch", name: "完成访谈", tags: [], topic: null,
      status: "completed", expertCount: 3, completedExpertCount: 3, primaryAction: "view_report", sourceStep: "report", updatedAt: "2026-10-20T01:00:00.000Z" }] }));
    render(<InterviewStudioHome />);
    const card = await screen.findByTestId("itv-history-card-itv-done");
    expect(within(card).getByText("已完成")).toBeInTheDocument();
    expect(within(card).getByText("3 / 3 位专家完成")).toBeInTheDocument();
    expect(within(card).getByRole("link", { name: /查看报告/ })).toHaveAttribute("href", "/itv/itv-done/report");
    expect(within(card).queryByRole("progressbar")).not.toBeInTheDocument();
  });

  it("does not imply expert completion when no experts have been selected", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(json({ items: [{ interviewId: "itv-zero", kind: "batch", name: "新研究", tags: [], topic: null,
      status: "draft", expertCount: 0, completedExpertCount: 0, primaryAction: "confirm_topic", updatedAt: "2026-09-28T01:00:00.000Z" }] }));
    render(<InterviewStudioHome />);
    const card = await screen.findByTestId("itv-history-card-itv-zero");
    expect(within(card).queryByRole("progressbar")).not.toBeInTheDocument();
    expect(within(card).getByText("尚未选择专家")).toBeInTheDocument();
  });

  it.each([{ projectId: null }, { projectId: "project night" }])("the header entry opens and reopens scoped creation without a duplicate creation tile $projectId", async ({ projectId }) => {
    render(<InterviewStudioHome initialTab="history" projectId={projectId} />);
    await screen.findByTestId("itv-history-card-itv-1");
    fireEvent.click(screen.getByTestId("itv-create"));
    expect(screen.getByTestId("itv-create-dialog")).toBeVisible();
    expect(screen.getByTestId("itv-create-scope")).toHaveTextContent(projectId ? "本项目访谈" : "独立访谈");
    expect(push).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "返回访谈列表" }));
    expect(screen.queryByTestId("itv-create-dialog")).not.toBeInTheDocument();
    expect(screen.queryByTestId("itv-create-card")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("itv-create"));
    expect(screen.getByTestId("itv-create-dialog")).toBeVisible();
    expect(push).not.toHaveBeenCalled();
    expect(vi.mocked(fetch).mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
  });

  it("starts with the topic focused and an empty editable name", async () => {
    render(<InterviewStudioHome initialCreateOpen />);
    await waitFor(() => expect(screen.getByTestId("goal")).toHaveFocus());
    expect(screen.getByLabelText("访谈名称")).toHaveValue("");
    expect(screen.getByLabelText("访谈名称")).toBeEnabled();
  });

  it("returns keyboard focus to the header after dismissing creation", async () => {
    render(<InterviewStudioHome />);
    await screen.findByTestId("itv-history-card-itv-1");
    const trigger = screen.getByTestId("itv-create"); trigger.focus();
    fireEvent.click(trigger);
    await waitFor(() => expect(screen.getByTestId("goal")).toHaveFocus());
    fireEvent.click(screen.getByTestId("cancel-start"));
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("keeps collaborators on shared drafts while the owner starts in setup", async () => {
    const draft = { kind: "batch", name: "原访谈", tags: [], topic: null, status: "draft", expertCount: 0,
      completedExpertCount: 0, primaryAction: "confirm_topic", updatedAt: "2026-09-28T01:00:00.000Z" };
    vi.mocked(fetch).mockResolvedValueOnce(json({ items: [
      { ...draft, interviewId: "shared", canManage: false, sourceStep: "intake" },
      { ...draft, interviewId: "legacy", canManage: false },
      { ...draft, interviewId: "owner", canManage: true, sourceStep: "intake" },
    ] }));
    render(<InterviewStudioHome initialTab="history" />);
    for (const id of ["shared", "legacy", "owner"]) {
      const card = await screen.findByTestId("itv-history-card-" + id);
      expect(within(card).getByRole("link")).toHaveAttribute("href", `/itv/${id}/${id === "owner" ? "setup" : "intake"}`);
    }
  });

  it("history resumes the saved canonical source step rather than inferring it from legacy status", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(json({ items: [{ interviewId: "itv-source-outline", kind: "batch", name: "已保存提纲", tags: [], topic: null,
      status: "topic_pending", expertCount: 0, completedExpertCount: 0, primaryAction: "confirm_topic", sourceStep: "outline", updatedAt: "2026-09-28T01:00:00.000Z" }] }));
    render(<InterviewStudioHome initialTab="history" />);
    const card = await screen.findByTestId("itv-history-card-itv-source-outline");
    expect(within(card).getByRole("link", { name: /继续访谈/ })).toHaveAttribute("href", "/itv/itv-source-outline/outline");
  });

  it("从全部历史记录动态派生 Tag 并在客户端单选过滤", async () => {
    render(<InterviewStudioHome initialTab="history" />);

    expect(await screen.findByRole("button", { name: "全部标签" })).toHaveClass("bg-primary");
    expect(screen.getByRole("button", { name: "采购决策" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "德国" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "报告" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "进行中" })).not.toBeInTheDocument();

    const historyRequest = vi.mocked(fetch).mock.calls.find(([input]) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      return url.pathname === "/interviews/digital";
    });
    expect(historyRequest).toBeDefined();
    expect(new URL(typeof historyRequest![0] === "string" ? historyRequest![0] : historyRequest![0].toString()).searchParams.has("status"))
      .toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "报告" }));
    expect(screen.getByTestId("itv-history-card-itv-2")).toBeInTheDocument();
    expect(screen.queryByTestId("itv-history-card-itv-1")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "全部标签" }));
    expect(screen.getByTestId("itv-history-card-itv-1")).toBeInTheDocument();
    const requests = vi.mocked(fetch).mock.calls.map(([url])=>new URL(String(url)).pathname);
    expect(requests).toEqual(["/interviews/digital","/interviews/digital-studios"]);
  });

  it("忽略空 Tag 并按首次出现顺序显示去重后的 Tag", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(json({ items: [{
      interviewId: "itv-1", kind: "batch", name: "采购访谈", tags: [" 采购 "], topic: "采购流程",
      status: "running", expertCount: 1, completedExpertCount: 0, primaryAction: "continue_runs",
      updatedAt: "2026-08-12T03:00:00.000Z",
    }, {
      interviewId: "itv-2", kind: "batch", name: "德国访谈", tags: ["采购", "德国"], topic: "区域差异",
      status: "completed", expertCount: 1, completedExpertCount: 1, primaryAction: "view_report",
      updatedAt: "2026-08-12T04:00:00.000Z",
    }, {
      interviewId: "itv-3", kind: "batch", name: "无标签访谈", tags: ["  "], topic: "不参与筛选",
      status: "draft", expertCount: 0, completedExpertCount: 0, primaryAction: "confirm_topic",
      updatedAt: "2026-08-12T05:00:00.000Z",
    }] }));

    render(<InterviewStudioHome initialTab="history" />);

    const history = await screen.findByRole("tabpanel", { name: "历史访谈" });
    expect(within(history).getAllByRole("button").filter((button) => button.hasAttribute("aria-pressed") && !button.closest('[aria-label="访谈方式"]')).map((button) => button.textContent)).toEqual(["全部标签", "采购", "德国"]);
  });

  it("搜索和标签组合过滤，排序按更新时间切换", async () => {
    render(<InterviewStudioHome initialTab="history" />);
    await screen.findByTestId("itv-history-card-itv-1");
    const cards = () => screen.getAllByTestId(/^itv-history-card-/).map(card => card.dataset.testid);
    expect(cards()).toEqual(["itv-history-card-itv-2", "itv-history-card-itv-1"]);
    fireEvent.click(screen.getByTestId("itv-history-sort"));
    expect(cards()).toEqual(["itv-history-card-itv-1", "itv-history-card-itv-2"]);
    fireEvent.change(screen.getByTestId("itv-history-search"), { target: { value: "否决权" } });
    expect(cards()).toEqual(["itv-history-card-itv-1"]);
    fireEvent.click(screen.getByTestId("itv-history-tag-报告"));
    expect(screen.queryByTestId("itv-history-card-itv-1")).not.toBeInTheDocument();
    fireEvent.change(screen.getByTestId("itv-history-search"), { target: { value: "" } });
    expect(cards()).toEqual(["itv-history-card-itv-2"]);
  });

  it("正式访谈依服务端 canManage 显示菜单，修改和删除调用真实 API client", async () => {
    let items = [{
      interviewId: "itv-managed", kind: "batch", name: "正式访谈", tags: ["采购"], topic: "业务主题",
      canManage: true, status: "report_pending", expertCount: 1, completedExpertCount: 1,
      primaryAction: "generate_report", updatedAt: "2026-08-12T03:00:00.000Z",
    }];
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const url = new URL(String(input));
      if (init?.method === "PATCH") {
        const body = JSON.parse(String(init.body));
        items = items.map(item => ({ ...item, name: body.name, tags: body.tags }));
        return json({ interviewId: "itv-managed", name: body.name, tags: body.tags });
      }
      if (init?.method === "DELETE") { items = []; return json({ deleted: true }); }
      if (url.pathname === "/interviews/digital") return json({ items });
      throw new Error(`unexpected fetch ${url.pathname}`);
    });
    render(<InterviewStudioHome initialTab="history" />);
    activateDropdownTrigger(await screen.findByTestId("itv-history-actions-itv-managed"));
    fireEvent.click(await screen.findByTestId("itv-history-edit-itv-managed"));
    fireEvent.change(screen.getByTestId("itv-edit-name"), { target: { value: "正式修改" } });
    fireEvent.change(screen.getByTestId("itv-edit-tag-input"), { target: { value: "新标签" } });
    fireEvent.click(screen.getByTestId("itv-edit-submit"));
    await waitFor(() => expect(screen.queryByTestId("itv-edit-dialog")).not.toBeInTheDocument());
    expect(await screen.findByText("正式修改")).toBeInTheDocument();
    expect(vi.mocked(fetch).mock.calls.some(([url, init]) => String(url).endsWith("/interviews/digital/itv-managed/metadata") && init?.method === "PATCH" && JSON.parse(String(init.body)).tags.includes("新标签"))).toBe(true);
    activateDropdownTrigger(screen.getByTestId("itv-history-actions-itv-managed"));
    fireEvent.click(await screen.findByTestId("itv-history-delete-itv-managed"));
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    expect(vi.mocked(fetch).mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(false);
    activateDropdownTrigger(screen.getByTestId("itv-history-actions-itv-managed"));
    fireEvent.click(await screen.findByTestId("itv-history-delete-itv-managed"));
    fireEvent.click(screen.getByTestId("itv-delete-confirm"));
    await waitFor(() => expect(screen.queryByTestId("itv-history-card-itv-managed")).not.toBeInTheDocument());
    expect(vi.mocked(fetch).mock.calls.some(([url, init]) => String(url).endsWith("/interviews/digital/itv-managed") && init?.method === "DELETE")).toBe(true);
  });

  it("通过真实创建接口提交名称、标签和可见范围，再用服务端 ID 恢复流程", async () => {
    const created = {
      interviewId: "itv-server-created",
      name: "德国采购决策链",
      tags: ["采购", "德国", "储能", "决策"],
      topic: null,
      status: "topic_pending",
      sourceQuickInterviewId: null,
      selectedExpertIds: [],
      reportId: null,
      version: 1,
      scope: { kind: "none", projectId: null, researchProjectId: null },
      currentStep: "topic",
      revisionId: "revision-server-created",
      topicVersionId: null,
      expertSnapshotVersionId: null,
      questionVersionId: null,
      expertCandidates: [],
      questions: [],
      questionCandidates: [],
      skillThreadId: "skill-thread-server-created",
      skillMessages: [],
      skillProposals: [],
      expertRuns: [],
    } as const;
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      const method = init?.method ?? "GET";
      if (method === "GET" && url.pathname === "/interviews/digital") return json({ items: [] });
      if (method === "POST" && url.pathname === "/interviews/digital") return json(created, 201);
      if (method === "PUT" && url.pathname === "/interviews/digital/itv-server-created/studio") {
        const body=JSON.parse(String(init?.body));
        expect(body).toMatchObject({expectedVersion:0,data:{mode:"sim",stage:"sim-people",brief:"比较采购决策链"}});
        return json({version:1,data:body.data});
      }
      if (method === "GET" && url.pathname === `/interviews/digital/${created.interviewId}`) return json(created);
      throw new Error(`unexpected fetch ${method} ${url.pathname}`);
    });
    const home = render(<InterviewStudioHome initialTab="history" initialCreateOpen />);
    const dialog = screen.getByTestId("itv-create-dialog");
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByTestId("to-sim-people")).not.toBeDisabled();

    fireEvent.change(within(dialog).getByTestId("itv-create-name"), {
      target: { value: "德国采购决策链" },
    });
    expect(within(dialog).queryByTestId("itv-create-tag-input")).toBeNull();
    fireEvent.click(within(dialog).getByTestId("open-tags"));
    const tagInput = within(dialog).getByTestId("itv-create-tag-input");
    for (const tag of ["采购", "德国", "储能", "决策", "B2B"]) {
      fireEvent.change(tagInput, { target: { value: tag } });
      fireEvent.keyDown(tagInput, { key: "Enter" });
    }
    expect(within(dialog).getAllByTestId(/^itv-create-tag-chip-/)).toHaveLength(5);
    expect(tagInput).not.toBeDisabled();
    expect(within(dialog).getByTestId("itv-create-scope")).toHaveTextContent("独立访谈");

    fireEvent.click(within(dialog).getByLabelText("移除标签 B2B"));
    expect(tagInput).toBeEnabled();
    fireEvent.click(within(dialog).getByTestId("done-tags"));
    expect(within(dialog).queryByTestId("itv-create-tag-input")).toBeNull();
    expect(within(dialog).getByTestId("to-real-people")).toBeEnabled();
    fireEvent.change(within(dialog).getByTestId("goal"),{target:{value:"比较采购决策链"}});
    fireEvent.click(within(dialog).getByTestId("to-sim-people"));

    await waitFor(() => expect(push).toHaveBeenCalledWith(`/itv/${created.interviewId}/setup`));
    const createRequest = vi.mocked(fetch).mock.calls.find(([input, init]) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      return (init?.method ?? "GET") === "POST" && url.pathname === "/interviews/digital";
    });
    expect(createRequest).toBeDefined();
    expect(JSON.parse(String(createRequest![1]?.body))).toMatchObject({
      name: "德国采购决策链",
      tags: ["采购", "德国", "储能", "决策"],
      scope: { kind: "none", projectId: null, researchProjectId: null },
      requestId: expect.any(String),
    });
    expect(localStorage.getItem("wsx.mockDigitalInterviewDrafts.v1")).toBeNull();

    home.unmount();
    render(<DigitalInterviewSetup interviewId={created.interviewId} />);
    expect(await screen.findByTestId("itv-workflow-status")).toHaveTextContent("topic_pending");
    expect(vi.mocked(fetch).mock.calls.some(([input, init]) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      return (init?.method ?? "GET") === "GET" && url.pathname === `/interviews/digital/${created.interviewId}`;
    })).toBe(true);
  });

  it("创建依赖失败时保留输入，并用同一个 requestId 重试相同 payload", async () => {
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      const method = init?.method ?? "GET";
      if (method === "GET" && url.pathname === "/interviews/digital") return json({ items: [] });
      if (method === "POST" && url.pathname === "/interviews/digital") return json({ reasonCode: "DEPENDENCY_UNAVAILABLE" }, 503);
      throw new Error(`unexpected fetch ${method} ${url.pathname}`);
    });
    render(<InterviewStudioHome initialTab="history" initialCreateOpen />);
    fireEvent.change(screen.getByTestId("itv-create-name"), { target: { value: "保留的创建输入" } });
    fireEvent.click(screen.getByTestId("open-tags"));
    fireEvent.change(screen.getByTestId("itv-create-tag-input"), { target: { value: "采购" } });
    fireEvent.keyDown(screen.getByTestId("itv-create-tag-input"), { key: "Enter" });
    fireEvent.click(screen.getByTestId("done-tags"));

    fireEvent.change(screen.getByTestId("goal"),{target:{value:"比较采购决策链"}}); fireEvent.click(screen.getByTestId("to-sim-people"));
    expect(await screen.findByRole("alert")).toHaveTextContent("服务暂时不可用");
    expect(screen.getByRole("alert")).not.toHaveTextContent("DEPENDENCY_UNAVAILABLE");
    expect(screen.getByTestId("itv-create-name")).toHaveValue("保留的创建输入");
    fireEvent.change(screen.getByTestId("goal"),{target:{value:"比较采购决策链"}}); fireEvent.click(screen.getByTestId("to-sim-people"));
    await waitFor(() => {
      const writes = vi.mocked(fetch).mock.calls.filter(([input, init]) => {
        const url = new URL(typeof input === "string" ? input : input.toString());
        return (init?.method ?? "GET") === "POST" && url.pathname === "/interviews/digital";
      });
      expect(writes).toHaveLength(2);
      const first = JSON.parse(String(writes[0]![1]?.body));
      const retry = JSON.parse(String(writes[1]![1]?.body));
      expect(retry.requestId).toBe(first.requestId);
    });
  });

  it("返回历史访谈后可以看到并继续本地 Mock 草稿", async () => {
    const draft = createMockDigitalInterviewDraft({ name: "德国储能采购", tags: ["采购"] });
    vi.mocked(fetch).mockResolvedValueOnce(json({ items: [] }));

    render(<InterviewStudioHome initialTab="history" includeMockPreviews />);

    const card = await screen.findByTestId(`itv-history-card-${draft.interviewId}`);
    expect(within(card).getByText("德国储能采购")).toBeInTheDocument();
    expect(within(card).getByText("草稿")).toBeInTheDocument();
    expect(within(card).getByRole("link", { name: /确认主题/ }))
      .toHaveAttribute("href", `/itv/${draft.interviewId}/setup`);
  });

  it("完成的本地 Mock 访谈从查看报告返回现有的设置工作流", async () => {
    const draft = createMockDigitalInterviewDraft({ name: "已完成采购访谈", tags: ["报告"] });
    updateMockDigitalInterviewDraft(draft.interviewId, (current) => ({
      ...current,
      currentStep: 5,
      reportMarkdown: "# 已完成采购访谈",
    }));
    vi.mocked(fetch).mockResolvedValueOnce(json({ items: [] }));

    render(<InterviewStudioHome initialTab="history" includeMockPreviews />);

    const card = await screen.findByTestId(`itv-history-card-${draft.interviewId}`);
    expect(within(card).getByRole("link", { name: /查看报告/ }))
      .toHaveAttribute("href", `/itv/${draft.interviewId}/setup`);
  });

  it("旧版 Mock 草稿缺少流程字段时仍可恢复为确认主题卡片", async () => {
    window.localStorage.setItem("wsx.mockDigitalInterviewDrafts.v1", JSON.stringify({
      "mock-batch-legacy": {
        interviewId: "mock-batch-legacy",
        name: "旧版采购访谈",
        tags: ["采购"],
        topic: "",
        status: "draft",
        sourceQuickInterviewId: null,
        selectedExpertIds: [],
        reportId: null,
        updatedAt: "2026-08-12T05:00:00.000Z",
        version: 1,
      },
    }));
    vi.mocked(fetch).mockResolvedValueOnce(json({ items: [] }));

    render(<InterviewStudioHome initialTab="history" includeMockPreviews />);

    const card = await screen.findByTestId("itv-history-card-mock-batch-legacy");
    expect(within(card).getByText("旧版采购访谈")).toBeInTheDocument();
    expect(within(card).getByRole("link", { name: /确认主题/ }))
      .toHaveAttribute("href", "/itv/mock-batch-legacy/setup");
  });

  it("本地 Mock 历史卡可编辑名称和标签，无权限的服务端记录隐藏菜单", async () => {
    const draft = createMockDigitalInterviewDraft({ name: "采购访谈", tags: ["采购"] });

    render(<InterviewStudioHome initialTab="history" includeMockPreviews />);

    const mockCard = await screen.findByTestId(`itv-history-card-${draft.interviewId}`);
    expect(within(mockCard).getByTestId(`itv-history-actions-${draft.interviewId}`)).toBeInTheDocument();
    const serverCard = await screen.findByTestId("itv-history-card-itv-1");
    expect(within(serverCard).queryByRole("button", { name: /更多操作/ })).not.toBeInTheDocument();

    activateDropdownTrigger(within(mockCard).getByRole("button", { name: /更多操作/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "修改" }));
    fireEvent.change(screen.getByTestId("itv-edit-name"), { target: { value: "新版采购访谈" } });
    fireEvent.click(screen.getByLabelText("移除标签 采购"));
    fireEvent.change(screen.getByTestId("itv-edit-tag-input"), { target: { value: "德国" } });
    fireEvent.keyDown(screen.getByTestId("itv-edit-tag-input"), { key: "Enter" });
    fireEvent.click(screen.getByTestId("itv-edit-submit"));

    expect(await screen.findByText("新版采购访谈")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "德国" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "采购" })).not.toBeInTheDocument();
    expect(loadMockDigitalInterviewDraft(draft.interviewId)).toMatchObject({
      name: "新版采购访谈",
      tags: ["德国"],
    });
  });

  it("管理访谈菜单可在完整指针事件序列后再次关闭", async () => {
    const draft = createMockDigitalInterviewDraft({ name: "采购访谈", tags: [] });

    render(<InterviewStudioHome initialTab="history" includeMockPreviews />);

    const trigger = within(await screen.findByTestId(`itv-history-card-${draft.interviewId}`))
      .getByRole("button", { name: /更多操作/ });
    activateDropdownTrigger(trigger);
    expect(await screen.findByRole("menu")).toBeInTheDocument();

    activateDropdownTrigger(trigger);
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
  });

  it("删除本地 Mock 历史卡前需要确认", async () => {
    const draft = createMockDigitalInterviewDraft({ name: "待删除访谈", tags: ["采购"] });

    render(<InterviewStudioHome initialTab="history" includeMockPreviews />);

    const mockCard = await screen.findByTestId(`itv-history-card-${draft.interviewId}`);
    fireEvent.click(screen.getByRole("button", { name: "采购" }));
    activateDropdownTrigger(within(mockCard).getByRole("button", { name: /更多操作/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "删除" }));
    expect(screen.getByRole("dialog", { name: "删除访谈？" })).toHaveTextContent("不可恢复");
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    expect(loadMockDigitalInterviewDraft(draft.interviewId)).not.toBeNull();

    activateDropdownTrigger(within(mockCard).getByRole("button", { name: /更多操作/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "删除" }));
    fireEvent.click(screen.getByTestId("itv-delete-confirm"));

    expect(screen.queryByTestId(`itv-history-card-${draft.interviewId}`)).not.toBeInTheDocument();
    expect(loadMockDigitalInterviewDraft(draft.interviewId)).toBeNull();
    await waitFor(() => expect(screen.getByRole("button", { name: "全部标签" })).toHaveClass("bg-primary"));
    expect(screen.getByTestId("itv-history-card-itv-1")).toBeInTheDocument();
  });

  it("专家列表同时显示维护的内置画像与正式专家目录", async () => {
    render(<InterviewStudioHome initialTab="history" />);
    fireEvent.mouseDown(screen.getByTestId("itv-tab-experts"), { button: 0, ctrlKey: false });
    const card = await screen.findByTestId(`itv-expert-card-${catalogExpert.expertId}`);
    expect(within(card).getByText(catalogExpert.displayName)).toBeInTheDocument();
    expect(within(card).getByText(catalogExpert.role)).toBeInTheDocument();
    expect(within(card).queryByText(/Mock/)).not.toBeInTheDocument();
    expect(screen.getByTestId("dir-manager")).toHaveTextContent("共 97 位专家");
    expect(screen.getByTestId("itv-expert-count")).toHaveTextContent("1 位专家");
    expect(screen.getByRole("button", { name: "采购" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "全部专家" }))
      .toHaveClass("bg-primary", "text-primary-foreground");
    expect(screen.getByTestId(`itv-quick-${catalogExpert.expertId}`))
      .toHaveAttribute("href", `/itv/quick/new?expertId=${catalogExpert.expertId}`);
    expect(screen.getByTestId(`itv-quick-${catalogExpert.expertId}`))
      .toHaveClass("bg-primary", "text-primary-foreground");
    expect(within(card).getByRole("link", { name: "查看专家" }))
      .toHaveAttribute("href", `/itv/experts/${catalogExpert.expertId}`);
  });

  it("本地 Mock 草稿只在显式预览模式出现", async () => {
    const draft = createMockDigitalInterviewDraft({ name: "预览草稿", tags: ["预览"] });
    vi.mocked(fetch).mockResolvedValueOnce(json({ items: [] }));
    const live = render(<InterviewStudioHome initialTab="history" />);
    expect(await screen.findByTestId("itv-history-empty")).toBeInTheDocument();
    expect(screen.queryByTestId(`itv-history-card-${draft.interviewId}`)).not.toBeInTheDocument();
    live.unmount();

    vi.mocked(fetch).mockResolvedValueOnce(json({ items: [] }));
    render(<InterviewStudioHome initialTab="history" includeMockPreviews />);
    expect(await screen.findByTestId(`itv-history-card-${draft.interviewId}`)).toBeInTheDocument();
  });

  it("专家加载失败可重试且不泄露内部错误码", async () => {
    const existing = vi.mocked(fetch).getMockImplementation()!;
    let failed = false;
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      if (String(input).includes("/interviews/digital/experts") && !failed) { failed = true; return json({ reasonCode: "DEPENDENCY_UNAVAILABLE" }, 503); }
      return existing(input, init);
    });
    render(<InterviewStudioHome initialTab="experts" />);
    const error = await screen.findByTestId("itv-experts-error");
    expect(error).toHaveTextContent("暂时无法加载专家");
    expect(error).not.toHaveTextContent("DEPENDENCY_UNAVAILABLE");
    fireEvent.click(screen.getByRole("button", { name: "重新加载专家" }));
    expect(await screen.findByTestId(`itv-expert-card-${catalogExpert.expertId}`)).toBeVisible();
  });

  it("依赖失败显示错误，不伪装成空列表", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(json({ reasonCode: "DEPENDENCY_UNAVAILABLE" }, 503));
    render(<InterviewStudioHome initialTab="history" />);
    await waitFor(() => expect(screen.getByTestId("itv-history-error")).toHaveTextContent("暂时无法加载访谈"));
    expect(screen.queryByTestId("itv-history-empty")).not.toBeInTheDocument();
    expect(screen.getByTestId("itv-history-error")).not.toHaveTextContent("DEPENDENCY_UNAVAILABLE");
    fireEvent.click(screen.getByRole("button", { name: "重新加载访谈" }));
    expect(await screen.findByTestId("itv-history-card-itv-1")).toBeVisible();
  });

  it("首次使用提供主操作，筛选无结果可恢复全部访谈", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(json({ items: [] }));
    const view = render(<InterviewStudioHome />);
    const empty = await screen.findByTestId("itv-history-empty");
    expect(empty).toHaveTextContent("还没有访谈");
    expect(within(empty).queryByRole("button", { name: "新建访谈" })).toBeNull();
    expect(screen.getAllByRole("button", { name: "新建访谈" })).toHaveLength(1);
    fireEvent.click(screen.getByTestId("itv-create"));
    expect(await screen.findByTestId("itv-create-name")).toBeVisible();
    expect(screen.getByText("共 0 次访谈")).toBeVisible();
    view.unmount();
    render(<InterviewStudioHome />);
    await screen.findByTestId("itv-history-card-itv-1");
    fireEvent.change(screen.getByRole("textbox", { name: "搜索访谈" }), { target: { value: "没有匹配项" } });
    expect(screen.getByTestId("itv-history-empty")).toHaveTextContent("没有符合条件");
    fireEvent.click(screen.getByRole("button", { name: "清除筛选" }));
    expect(screen.getByTestId("itv-history-card-itv-1")).toBeVisible();
    expect(screen.getByRole("textbox", { name: "搜索访谈" })).toHaveValue("");
  });
});
