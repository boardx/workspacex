/**
 * #4615（PROP-PROJECT-WORKSPACE-001 §3.4）—— 通用项目（`kind: "general"`）的工作台。
 * （前身：#4584 研究项目 / 用户洞察的工作台；两类已并入 `general`。）
 *
 * 钉住：
 *   1. 每种容器一份显式 tab 清单：通用项目 = 概览 / 增长飞轮 / 内容 / 项目大脑 / 成果 / 设置；工作坊仍是七个。
 *   2. URL 上手敲工作坊专属 tab（`?tab=live`）⇒ 落回概览；`?tab=research&sub=…`（各 Studio 返回链接 /
 *      证据引用）⇒ 通用项目的「内容」对应筛选 /「大脑」。
 *   3. 概览：项目名、成员、各类内容数量、最近更新、项目大脑摘要（全部来自已有接口），不渲染工作坊卡片。
 *   4. 内容：统一列表合并对话与资源；类型筛选切到对应的既有列表组件；白板「新建」就地创建并挂到项目。
 *   5. 大脑：项目大脑面板 + 证据列表（testid 同原研究洞察）。
 *   6. 设置：协作者面板（不是工作坊的成员 / 邀请面板）；AI 权限面板带编辑控件与「白板」开关。
 *
 * 只 mock 网络边界（`@/lib/live-*` / `knowledge-graph-api` 适配器）与外壳，不 mock 被测逻辑。
 */
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { I18nProvider } from "@/lib/i18n/provider";
import { LanguageSwitcher } from "@/components/shell/language-switcher";
import { ApiError, SESSION_TOKEN_STORAGE_KEY } from "@/lib/api-client";
import { resolveTabForKind, tabDefsForKind, TAB_DEFS_BY_KIND } from "@/lib/project-workbench";

const getProjectOverview = vi.fn();
const listAgendaSegments = vi.fn(async () => []);
const listProjectEvidence = vi.fn();
const listNonWorkshopMembers = vi.fn();
const listThreads = vi.fn();
const listProjectResources = vi.fn();
const linkProjectResource = vi.fn();
const createBoard = vi.fn();
const getBoard = vi.fn();
const updateBoard = vi.fn();
const createDesignProject = vi.fn();
const listDesignProjects = vi.fn();
const fetchProjectKnowledge = vi.fn();
const fetchProjectReasoning = vi.fn();
const pushMock = vi.fn();
const listTasks = vi.fn();

vi.mock("@/components/project/project-member-chat", () => ({
  ProjectMemberChat: ({ projectId, active }: { projectId: string; active: boolean }) => <span data-testid="member-chat-fixture">{projectId}:{String(active)}</span>,
}));

vi.mock("next/navigation", () => ({ usePathname: () => "/projects/p-rp", useRouter: () => ({ push: pushMock, replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/shell/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({ session: { currentOrgId: "org-1", userId: "u-owner" } }),
  useOptionalSession: () => ({ status: "authenticated", session: { currentOrgId: "org-1", userId: "u-owner" }, identity: null }),
}));
vi.mock("@/lib/live-projects", async (orig) => ({
  ...(await orig<typeof import("@/lib/live-projects")>()),
  getProjectOverview: (...a: unknown[]) => getProjectOverview(...a),
  findProject: vi.fn(),
  listAgendaSegments: () => listAgendaSegments(),
}));
vi.mock("@/lib/live-project-prep", async (orig) => ({
  ...(await orig<typeof import("@/lib/live-project-prep")>()),
  getProjectTopic: vi.fn(async () => null),
  getProjectGrouping: vi.fn(async () => null),
}));
vi.mock("@/lib/live-collab-viewer-role", () => ({ getViewerOptions: vi.fn(async () => null) }));
vi.mock("@/lib/live-tasks", async (orig) => ({
  ...(await orig<typeof import("@/lib/live-tasks")>()),
  listTasks: (...a: unknown[]) => listTasks(...a),
}));
vi.mock("@/lib/live-checkin", () => ({ getCheckinBoard: vi.fn(async () => null) }));
vi.mock("@/lib/live-provenance", () => ({ queryProvenance: vi.fn(async () => ({ events: [] })) }));
vi.mock("@/lib/live-project-evidence", async (orig) => ({
  ...(await orig<typeof import("@/lib/live-project-evidence")>()),
  listProjectEvidence: (...a: unknown[]) => listProjectEvidence(...a),
}));
vi.mock("@/lib/live-project-collaborators", async (orig) => ({
  ...(await orig<typeof import("@/lib/live-project-collaborators")>()),
  listNonWorkshopMembers: (...a: unknown[]) => listNonWorkshopMembers(...a),
  addNonWorkshopMember: vi.fn(),
  removeNonWorkshopMember: vi.fn(),
}));
vi.mock("@/lib/live-org-admin", async (orig) => ({
  ...(await orig<typeof import("@/lib/live-org-admin")>()),
  listOrgMembers: vi.fn(async () => ({ members: [] })),
}));
vi.mock("@/lib/live-project-ai-settings", async (orig) => ({
  ...(await orig<typeof import("@/lib/live-project-ai-settings")>()),
  getProjectAiSettings: vi.fn().mockResolvedValue({ projectId: "p-rp", allowedSources: ["chat", "whiteboard", "transcript", "survey", "interview", "research"], updatedAt: null, updatedBy: null }),
  updateProjectAiSettings: vi.fn(),
}));
vi.mock("@/lib/live-chat", async (orig) => ({
  ...(await orig<typeof import("@/lib/live-chat")>()),
  listThreads: (...a: unknown[]) => listThreads(...a),
}));
vi.mock("@/lib/live-project-resources", async (orig) => ({
  ...(await orig<typeof import("@/lib/live-project-resources")>()),
  listProjectResources: (...a: unknown[]) => listProjectResources(...a),
  linkProjectResource: (...a: unknown[]) => linkProjectResource(...a),
}));
vi.mock("@/lib/live-whiteboard", async (orig) => ({
  ...(await orig<typeof import("@/lib/live-whiteboard")>()),
  createBoard: (...a: unknown[]) => createBoard(...a),
  getBoard: (...a: unknown[]) => getBoard(...a),
  updateBoard: (...a: unknown[]) => updateBoard(...a),
}));
vi.mock("@/lib/live-design-workbench", async (orig) => ({
  ...(await orig<typeof import("@/lib/live-design-workbench")>()),
  createProject: (...a: unknown[]) => createDesignProject(...a),
  listMyProjects: (...a: unknown[]) => listDesignProjects(...a),
}));
vi.mock("@/lib/knowledge-graph-api", async (orig) => ({
  ...(await orig<typeof import("@/lib/knowledge-graph-api")>()),
  fetchProjectKnowledge: (...a: unknown[]) => fetchProjectKnowledge(...a),
  fetchProjectReasoning: (...a: unknown[]) => fetchProjectReasoning(...a),
}));

import { ProjectWorkbench } from "@/components/project/project-workbench";

const overviewOf = (kind: "workshop" | "general") => ({
  projectId: "p-rp", name: "德国工商业储能调研", kind, status: "active",
  currentAgendaSegment: null, roleCounts: null, backflow: [], blueprint: null,
});

function renderWorkbench(tab: "overview" | "growth" | "content" | "brain" | "results" | "research" | "live" | "todo" | "settings", sub: string | null = null) {
  return render(<ProjectWorkbench uiState="default" tab={tab} view="facilitator" sub={sub} qs={{}} projectId="p-rp" />);
}

describe("lib：每种容器一份显式 tab 清单", () => {
  it("通用项目 = 概览 / 增长飞轮 / 内容 / 项目大脑 / 成果 / 设置；工作坊与未知种类是七个；别名与回落", () => {
    expect(tabDefsForKind("general").map((t) => t.label)).toEqual(["概览", "增长飞轮", "内容", "项目大脑", "成果", "设置"]);
    expect(tabDefsForKind("general").map((t) => t.key)).toEqual(["overview", "growth", "content", "brain", "results", "settings"]);
    expect(tabDefsForKind("workshop")).toBe(TAB_DEFS_BY_KIND.workshop);
    expect(tabDefsForKind("workshop").map((t) => t.key)).toEqual(["overview", "research", "prep", "live", "results", "todo", "settings"]);
    expect(tabDefsForKind(null)).toHaveLength(7);
    expect(resolveTabForKind("growth", "workshop")).toBe("overview");
    expect(resolveTabForKind("live", "general")).toBe("overview");
    expect(resolveTabForKind("settings", "general")).toBe("settings");
    expect(resolveTabForKind("research", "general", "survey")).toBe("content");
    expect(resolveTabForKind("research", "general", "sources")).toBe("brain");
    expect(resolveTabForKind("live", "workshop")).toBe("live");
    expect(resolveTabForKind("content", "workshop")).toBe("research");
    expect(resolveTabForKind("brain", null)).toBe("research");
  });
});

const THREADS = {
  groups: [{ label: "今天", cards: [{
    id: "th1", title: "定价讨论", subtitle: "", badges: [], status: null, artifactCount: 0,
    lastActivityAt: "2026-09-28T09:00:00.000Z", visibilityScope: "plenary", pinned: false,
  }] }],
};
const res = (kind: string, id: string, title: string, updatedAt: string) => ({
  kind, id, title, ownerUserId: "u-owner", status: null, updatedAt, linkedAt: updatedAt,
});
const RESOURCES = {
  items: [
    res("whiteboard", "wb1", "用户旅程白板", "2026-09-28T10:00:00.000Z"),
    res("survey", "sv1", "价格敏感度问卷", "2026-09-27T10:00:00.000Z"),
    res("design", "ds1", "结算页原型", "2026-09-26T10:00:00.000Z"),
  ],
  counts: { survey: 1, guided_research: 0, personal_transcription: 0, interview: 0, whiteboard: 1, design: 1 },
};
const SCOPE = { level: "project", orgId: "org-1", ownerUserId: null, projectId: "p-rp" };
const claim = (id: string, kind: string, triState = "confirmed") => ({
  id, scope: SCOPE, kind, statement: `结论 ${id}`, subjectObjectId: null, triState, status: "accepted",
  supportingCount: 0, contradictingCount: 0, createdBy: "human", reviewedBy: null,
  createdAt: "2026-09-28T00:00:00.000Z", updatedAt: "2026-09-28T00:00:00.000Z",
});

describe("#4615 通用项目的工作台", () => {
  beforeEach(() => {
    window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "tok-1");
    getProjectOverview.mockReset();
    listAgendaSegments.mockClear();
    listProjectEvidence.mockReset();
    listProjectEvidence.mockResolvedValue({
      items: [], nextCursor: null,
      countsBySource: { chat_message: 0, attachment: 0, survey_response: 0, interview_segment: 0, transcript_segment: 0, research_source: 0, whiteboard_note: 0 },
    });
    listNonWorkshopMembers.mockReset();
    listNonWorkshopMembers.mockResolvedValue({ members: [{ userId: "u-owner", displayName: "林可", role: "owner" }] });
    listThreads.mockReset();
    listThreads.mockResolvedValue(THREADS);
    listProjectResources.mockReset();
    listProjectResources.mockResolvedValue(RESOURCES);
    linkProjectResource.mockReset();
    createBoard.mockReset();
    pushMock.mockReset();
    fetchProjectKnowledge.mockReset();
    fetchProjectKnowledge.mockResolvedValue({
      scope: SCOPE, revision: 1, objects: [], edges: [],
      claims: [claim("c1", "fact"), claim("c2", "hypothesis", "pending"), claim("c3", "decision")],
    });
    fetchProjectReasoning.mockReset();
    fetchProjectReasoning.mockResolvedValue({ conflicts: [], gaps: [], chains: [], computedAt: "2026-09-28T00:00:00.000Z" });
  });
  afterEach(() => {
    window.localStorage.clear();
    vi.unstubAllEnvs();
  });

  it("宁越能源默认直达 A24，飞轮内可查证据并保留原生白板与成果链接", async () => {
    const projectId = "prj-b7dcca5e-3ea9-406f-abf8-626d84c1153b";
    const boardId = "a7dc0838-15ba-492a-8ff8-e9683e1b8c5c";
    getProjectOverview.mockResolvedValue({ ...overviewOf("general"), projectId, name: "宁越能源" });
    listProjectResources.mockResolvedValue({ ...RESOURCES, items: [res("whiteboard", boardId, "宁越能源 A24", "")] });
    render(<ProjectWorkbench uiState="default" tab="overview" defaultTab view="facilitator" sub={null} qs={{}} projectId={projectId} />);
    expect(await screen.findByRole("heading", { name: "在原范围续约并补证" })).toBeVisible();
    expect(screen.getByRole("link", { name: "咨询项目室" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "概览" })).toHaveAttribute("href", expect.stringContaining("tab=overview"));
    expect(await screen.findByRole("link", { name: "继续白板共创" })).toHaveAttribute("href", expect.stringContaining(boardId));
    expect(screen.getByRole("link", { name: /A24-T24/ })).toHaveAttribute("href", expect.stringContaining("sub=delivery-A24-T24"));
    fireEvent.click(screen.getByText("增长飞轮", { exact: true }));
    expect(screen.getByTestId("consulting-growth-details")).toHaveAttribute("open");
    expect(screen.getByText(/EN-V1/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /跨园区复用/ }));
    expect(screen.getByText(/EN-P1/)).toBeVisible();
    expect(screen.getByText(/取得新园区授权后/)).toBeVisible();
  });

  it("澄海零售从默认 A01 走到 A24，覆盖 24 步、33 项成果和正确纸型", async () => {
    const projectId = "prj-5d1193ef-0cca-46ca-90da-de640aa768bc";
    const boardId = "06f7aee4-a159-415b-8fe8-ec2958dcf0a5";
    const maauId = "e81b0198-f3d1-4685-90a2-689737756426";
    getProjectOverview.mockResolvedValue({ ...overviewOf("general"), projectId, name: "澄海零售" });
    listProjectResources.mockResolvedValue({
      ...RESOURCES, items: [res("whiteboard", boardId, "方案阶段白板", ""), res("whiteboard", maauId, "MAAU", "")],
    });
    const open = (step: number | null) => (
      <ProjectWorkbench uiState="default" tab={step === null ? "overview" : "growth"} defaultTab={step === null}
        view="facilitator" sub={step === null ? null : `consulting-A${String(step).padStart(2, "0")}`} qs={{}} projectId={projectId} />
    );
    const view = render(open(null));
    expect(await screen.findByRole("heading", { name: /核定 CS-LOW 诊断投入/ })).toBeVisible();
    expect(screen.getByRole("link", { name: "全部 33 项成果" })).toHaveAttribute("href", expect.stringContaining("sub=delivery"));
    const outputLinks = new Set<string | null>();
    for (let stage = 1; stage <= 24; stage += 1) {
      view.rerender(open(stage));
      const code = `A${String(stage).padStart(2, "0")}`;
      expect(screen.getByRole("link", { name: new RegExp(`^${code} `) })).toHaveAttribute("aria-current", "step");
      expect(screen.getByText("负责角色").nextElementSibling?.textContent).toBeTruthy();
      for (const output of within(screen.getByRole("region", { name: "本步骤成果" })).getAllByRole("link")) {
        expect(output).toHaveTextContent(output.textContent?.includes("A11-T11") ? "A1" : "A3");
        outputLinks.add(output.getAttribute("href"));
      }
      if (stage === 11) {
        expect(screen.getByRole("link", { name: /A11-T11/ })).toHaveTextContent("A1 · 案例待补证");
        expect(await screen.findByRole("link", { name: "打开阶段协作白板" })).toHaveAttribute("href", expect.stringContaining(boardId));
        expect(screen.getByRole("link", { name: "打开 A1 MAAU 共创画布" })).toHaveAttribute("href", expect.stringContaining(maauId));
      }
      if (stage === 20) expect(screen.getByRole("link", { name: /A20-T20/ })).toHaveTextContent("待补证");
    }
    expect(outputLinks.size).toBe(33);
  });

  it("在通用项目成果内打开七阶段交付清单并按完整编号搜索", async () => {
    getProjectOverview.mockResolvedValue(overviewOf("general"));
    const view = renderWorkbench("results");
    expect(await screen.findByRole("link", { name: "客户交付评审" })).toHaveAttribute("href", expect.stringContaining("sub=delivery"));
    view.unmount();

    renderWorkbench("results", "delivery");
    expect(await screen.findByRole("heading", { name: "七阶段交付清单" })).toBeVisible();
    expect(screen.getByRole("link", { name: /价值复盘与扩围/ })).toHaveAttribute("href", expect.stringContaining("sub=delivery-7"));
    fireEvent.change(screen.getByRole("searchbox", { name: "搜索阶段成果" }), { target: { value: "A19-D02" } });
    expect(screen.getByRole("link", { name: /A19-D02.*生产发布决定单/ })).toHaveAttribute("href", expect.stringContaining("sub=delivery-A19-D02"));
    expect(screen.queryByRole("link", { name: /试点去留决定单/ })).toBeNull();
  });

  it("交付清单只使用本项目明确匹配的固定版，保留待核对和待附状态", async () => {
    const row = (version: number, title: string, mode: "pinned" | "live" = "pinned") => ({
      bindingId: `binding-${title}-${version}`, artifactId: title, title, mode, badge: mode,
      version, pinnedBy: "u-owner", pinnedAt: "2026-09-28T10:00:00.000Z",
    });
    getProjectOverview.mockResolvedValue({ ...overviewOf("general"), backflow: [
      row(2, "A17-T17 试点回执"),
      row(1, "A18-D02 去留"),
      row(3, "A18-D02 去留"),
      row(4, "A19-D02 发布草稿", "live"),
      row(7, "访谈提及 A19-D02"),
    ] });
    renderWorkbench("results", "delivery-5");
    expect(await screen.findByTestId("project-delivery-A17-T17")).toHaveTextContent("版本 2");
    expect(screen.getByTestId("project-delivery-A18-D02")).toHaveTextContent("多个固定版待核对");
    expect(screen.getByTestId("project-delivery-A19-D02")).toHaveTextContent("待附固定版");
  });

  it("参与者从真实项目打开未发送的建议，继续原项目对话，回看原生白板与成果", async () => {
    getProjectOverview.mockResolvedValue(overviewOf("general"));
    renderWorkbench("growth");
    await screen.findByTestId("project-growth-workbench");
    expect(screen.getByRole("heading", { name: "客户为什么会选择我们？" })).toBeInTheDocument();
    expect(screen.queryByTestId("growth-facilitator-note")).toBeNull();
    const chat = new URL(screen.getByTestId("growth-primary-action").getAttribute("href")!, "https://workspace.test");
    expect(chat.pathname).toBe("/chat");
    expect(chat.searchParams.get("projectId")).toBe("p-rp");
    expect(chat.searchParams.get("prefill")).toContain("客户为什么会选择我们？");
    expect(chat.searchParams.get("prefill")).toContain("待验证假设");
    expect(screen.getByTestId("growth-step-experiment")).toHaveAttribute("href", expect.stringContaining("participate%3Aexperiment"));
    expect(await screen.findByTestId("growth-recent-chat")).toHaveAttribute("href", "/chat/th1?projectId=p-rp");
    fireEvent.click(await screen.findByTestId("growth-board"));
    expect(pushMock).toHaveBeenCalledWith(expect.stringContaining("participate%3Acustomer%3Awb1"), { scroll: false });
    expect(screen.getByTestId("growth-results")).toHaveAttribute("href", expect.stringContaining("tab=results"));
    expect(screen.getByTestId("growth-evidence")).toHaveAttribute("href", expect.stringContaining("tab=brain"));
    expect(listProjectResources).toHaveBeenCalledWith("p-rp");
  });

  it("引导师直接回到指定议题，画飞轮使用关联的项目白板", async () => {
    getProjectOverview.mockResolvedValue(overviewOf("general"));
    renderWorkbench("growth", "facilitate:loop");
    expect(await screen.findByTestId("growth-facilitator-note")).toHaveTextContent("收入与成本");
    expect(screen.getByTestId("growth-step-loop")).toHaveAttribute("aria-current", "step");
    expect(screen.getByTestId("growth-mode-participate")).toHaveAttribute("href", expect.stringContaining("participate%3Aloop"));
    const boardAction = screen.getByTestId("growth-primary-action");
    await waitFor(() => expect(boardAction).toHaveTextContent("在白板上共创"));
    fireEvent.click(boardAction);
    expect(pushMock).toHaveBeenCalledWith(expect.stringContaining("facilitate%3Aloop%3Awb1"), { scroll: false });
    fireEvent.click(screen.getByText("本环节要交付什么"));
    expect(screen.getByText("增长飞轮与瓶颈")).toBeVisible();
  });

  it("组员打开同一项目链接时，只有已关联的白板能嵌入", async () => {
    getProjectOverview.mockResolvedValue(overviewOf("general"));
    renderWorkbench("growth", "participate:loop:wb1");
    const embedded = await screen.findByTestId("growth-embedded-board");
    expect(embedded).toHaveTextContent("用户旅程白板");
    expect(screen.getByRole("link", { name: "全屏打开" })).toHaveAttribute("href", "/studio/board/wb1?projectId=p-rp");
    expect(screen.getByTestId("growth-ai-chat")).toHaveAttribute("href", expect.stringContaining("projectId=p-rp"));
  });

  it("外来白板 ID 不会加载协作编辑器或取代已关联的白板", async () => {
    getProjectOverview.mockResolvedValue(overviewOf("general"));
    renderWorkbench("growth", "participate:loop:other-project");
    expect(await screen.findByTestId("growth-board-unavailable")).toBeInTheDocument();
    expect(screen.queryByTestId("growth-embedded-board")).toBeNull();
    expect(getBoard).not.toHaveBeenCalledWith("other-project");
  });

  it("已启用的组员讨论使用同一项目，收起后停止活动但保留已挂载窗口", async () => {
    vi.stubEnv("NEXT_PUBLIC_ENABLE_PROJECT_MEMBER_CHAT", "1");
    getProjectOverview.mockResolvedValue(overviewOf("general"));
    renderWorkbench("growth");
    fireEvent.click(await screen.findByTestId("growth-team-chat"));
    expect(await screen.findByTestId("member-chat-fixture")).toHaveTextContent("p-rp:true");
    fireEvent.click(screen.getByRole("button", { name: "收起组员讨论" }));
    expect(screen.getByTestId("member-chat-fixture")).toHaveTextContent("p-rp:false");
    expect(screen.getByTestId("growth-team-discussion")).not.toBeVisible();
  });

  it("成果回看使用原生发布页，并且不伪造项目成果", async () => {
    getProjectOverview.mockResolvedValue(overviewOf("general"));
    renderWorkbench("growth", "facilitate:review");
    expect(await screen.findByTestId("growth-primary-action")).toHaveAttribute("href", expect.stringContaining("tab=results"));
    expect(screen.getByText("讨论或白板内容发布后，从项目成果查找正式版本。")).toBeInTheDocument();
  });

  it("归档项目不给出新对话入口，仍可跳到项目既有对话", async () => {
    getProjectOverview.mockResolvedValue({ ...overviewOf("general"), status: "archived" });
    renderWorkbench("growth", "participate:experiment");
    const mainAction = await screen.findByTestId("growth-primary-action");
    expect(mainAction).toHaveTextContent("打开项目对话");
    await waitFor(() => expect(mainAction).toHaveAttribute("href", "/chat/th1?projectId=p-rp"));
    expect(screen.queryByText("在项目对话开始")).toBeNull();
  });

  it("主标签：概览 / 增长飞轮 / 内容 / 项目大脑 / 成果 / 设置，不含工作坊专属屏；类型标签「项目」", async () => {
    getProjectOverview.mockResolvedValue(overviewOf("general"));
    renderWorkbench("overview");
    await waitFor(() => expect(screen.getByTestId("project-header-meta")).toHaveTextContent("项目"));
    expect(screen.queryByTestId("project-access-denied")).toBeNull();
    expect(screen.queryByTestId("project-preview-bar")).toBeNull();
    for (const t of ["overview", "growth", "content", "brain", "results", "settings"]) expect(screen.getByTestId(`project-tab-${t}`)).toBeInTheDocument();
    expect(screen.getByTestId("project-tab-content")).toHaveTextContent("内容");
    expect(screen.getByTestId("project-tab-content")).toHaveAttribute("href", expect.stringContaining("tab=content"));
    for (const t of ["research", "prep", "live", "todo"]) expect(screen.queryByTestId(`project-tab-${t}`)).toBeNull();
  });

  it("#4743 通用项目：不出视角切换器 / 角色说明条 / 角色专属按钮，页面里没有四个工作坊角色名", async () => {
    getProjectOverview.mockResolvedValue(overviewOf("general"));
    renderWorkbench("overview");
    await waitFor(() => expect(screen.getByTestId("project-header-meta")).toHaveTextContent("项目"));
    for (const id of ["project-role-switcher", "project-role-scope-note", "project-role-badge", "project-scope-can-write", "project-scope-readonly", "project-scope-stage-control", "project-submit-group", "project-raise-hand"]) {
      expect(screen.queryByTestId(id)).toBeNull();
    }
    const text = screen.getByTestId("project-workbench").textContent ?? "";
    for (const name of ["引导师", "组长", "组员", "观察者", "视角", "可发言", "全场控制"]) expect(text).not.toContain(name);
  });

  it("工作坊：七个主标签照旧，不渲染通用概览", async () => {
    getProjectOverview.mockResolvedValue(overviewOf("workshop"));
    renderWorkbench("overview");
    await waitFor(() => expect(screen.getByTestId("project-header-meta")).toHaveTextContent("工作坊"));
    for (const t of ["overview", "research", "prep", "live", "results", "todo", "settings"]) {
      expect(screen.getByTestId(`project-tab-${t}`)).toBeInTheDocument();
    }
    expect(screen.queryByTestId("project-tab-content")).toBeNull();
    expect(screen.queryByTestId("project-general-overview")).toBeNull();
    // #4743：工作坊保留角色预览切换器与角色说明条
    expect(screen.getByTestId("project-role-switcher")).toHaveTextContent("引导师");
    expect(screen.getByTestId("project-role-switcher")).toHaveTextContent("观察者");
    expect(screen.getByTestId("project-role-scope-note")).toBeInTheDocument();
  });

  it("概览：成员 / 各类数量 / 最近更新 / 大脑摘要，全部来自接口；不渲染工作坊概览", async () => {
    getProjectOverview.mockResolvedValue(overviewOf("general"));
    renderWorkbench("overview");
    await waitFor(() => expect(screen.getByTestId("project-general-overview")).toBeInTheDocument());
    expect(screen.queryByTestId("project-overview")).toBeNull();
    await waitFor(() => expect(screen.getByTestId("project-general-overview-member-u-owner")).toHaveTextContent("林可"));
    await waitFor(() => expect(screen.getByTestId("project-general-overview-count-whiteboard")).toHaveTextContent("1"));
    expect(screen.getByTestId("project-general-overview-count-conv")).toHaveTextContent("1");
    expect(screen.getByTestId("project-general-overview-count-itv")).toHaveTextContent("0");
    expect(screen.getByTestId("project-general-overview-count-whiteboard")).toHaveAttribute("href", expect.stringContaining("tab=content"));
    const recent = screen.getByTestId("project-general-overview-recent");
    // 按更新时间倒序：白板（10:00）> 对话（09:00）> 问卷（前一天）
    expect(recent.querySelectorAll("li")[0]).toHaveTextContent("用户旅程白板");
    expect(recent.querySelectorAll("li")[1]).toHaveTextContent("定价讨论");
    await waitFor(() => expect(screen.getByTestId("project-general-overview-brain-claims")).toHaveTextContent("3"));
    expect(screen.getByTestId("project-general-overview-brain-unverified")).toHaveTextContent("1");
    expect(screen.getByTestId("project-general-overview-brain-conflicts")).toHaveTextContent("0");
  });

  it("?tab=todo（工作坊看板）⇒ 落回概览，种类落定前不挂看板、不打 GET /tasks（无 403）；概览链到本项目的 Workflow 运行看板", async () => {
    listTasks.mockReset();
    getProjectOverview.mockResolvedValue(overviewOf("general"));
    renderWorkbench("todo");
    expect(screen.getByTestId("project-tab-kind-pending")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("project-general-overview")).toBeInTheDocument());
    expect(screen.queryByTestId("project-tab-todo")).toBeNull();
    expect(screen.getByTestId("project-tab-overview")).toHaveAttribute("aria-current", "page");
    expect(listTasks).not.toHaveBeenCalled();
    expect(screen.getByTestId("project-general-overview-workflow-runs")).toHaveAttribute("href", "/workflows/board?projectId=p-rp");
  });

  it("工作坊 ?tab=todo：种类落定后照常挂看板并读 GET /tasks", async () => {
    listTasks.mockReset();
    listTasks.mockResolvedValue({ cards: [], runCards: [], scope: "project", columns: [], collapsedInboxCount: 0, badgeCount: 0, footer: { overdue: 0, dueToday: 0 } });
    getProjectOverview.mockResolvedValue(overviewOf("workshop"));
    renderWorkbench("todo");
    await waitFor(() => expect(listTasks).toHaveBeenCalledWith("p-rp", "project"));
    expect(screen.getByTestId("project-tab-todo")).toHaveAttribute("aria-current", "page");
  });

  it("?tab=live ⇒ 落回概览，不渲染主持台", async () => {
    getProjectOverview.mockResolvedValue(overviewOf("general"));
    renderWorkbench("live");
    await waitFor(() => expect(screen.getByTestId("project-general-overview")).toBeInTheDocument());
    expect(screen.queryByTestId("project-live")).toBeNull();
    expect(screen.getByTestId("project-tab-overview")).toHaveAttribute("aria-current", "page");
  });

  it("内容：「全部」合并对话与资源，链到各自的页面；筛选白板切到资源列表", async () => {
    getProjectOverview.mockResolvedValue(overviewOf("general"));
    renderWorkbench("content");
    await waitFor(() => expect(screen.getByTestId("project-content-list")).toBeInTheDocument());
    expect(screen.getByTestId("project-tab-content")).toHaveAttribute("aria-current", "page");
    // #4743：卡片网格——整张卡是打开入口（标题 <a> 拉伸铺满），带类型徽标与更新时间
    const card = screen.getByTestId("project-content-item-whiteboard-wb1").closest("li")!;
    expect(screen.getByTestId("project-content-list").className).toContain("lg:grid-cols-3");
    expect(card).toHaveTextContent("白板");
    expect(card).toHaveTextContent("更新于");
    expect(screen.getByTestId("project-content-item-whiteboard-wb1").className).toContain("after:inset-0");
    expect(screen.getByTestId("project-content-item-conv-th1")).toHaveAttribute("href", "/chat/th1?projectId=p-rp");
    expect(screen.getByTestId("project-content-item-whiteboard-wb1")).toHaveAttribute("href", "/studio/board/wb1?projectId=p-rp");
    expect(screen.getByTestId("project-content-item-design-ds1")).toHaveAttribute("href", "/studio/design-workbench/ds1?projectId=p-rp");
    expect(screen.getByTestId("project-content-files")).toHaveAttribute("href", "/projects/p-rp/files");
    expect(screen.getByTestId("project-content-filter-whiteboard")).toHaveTextContent("1");
    fireEvent.click(screen.getByTestId("project-content-filter-whiteboard"));
    await waitFor(() => expect(screen.getByTestId("project-resources")).toHaveAttribute("data-kind", "whiteboard"));
    expect(await screen.findByTestId("project-resource-wb1")).toBeInTheDocument();
    expect(screen.queryByTestId("project-resource-sv1")).toBeNull();
  });

  it("从项目内容卡保存白板名称并重读资源", async () => {
    getProjectOverview.mockResolvedValue(overviewOf("general"));
    getBoard.mockResolvedValue({ id: "wb1", name: "用户旅程白板", role: "owner" });
    updateBoard.mockImplementation(async () => {
      listProjectResources.mockResolvedValue({
        ...RESOURCES,
        items: RESOURCES.items.map((item) => item.id === "wb1" ? { ...item, title: "已改名白板" } : item),
      });
    });
    renderWorkbench("content");
    fireEvent.click(await screen.findByTestId("project-board-edit-wb1"));
    const name = await screen.findByRole("textbox", { name: "白板名称" });
    expect(name).toHaveValue("用户旅程白板");
    fireEvent.change(name, { target: { value: "已改名白板" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(updateBoard).toHaveBeenCalledWith("wb1", { name: "已改名白板" }));
    expect(await screen.findByRole("link", { name: "已改名白板" })).toBeInTheDocument();
  });

  it("R7 通用项目「成果」没有假子导航；概览与看板统一叫「工作流」，协作者面板叫「角色」不叫「档位」", async () => {
    getProjectOverview.mockResolvedValue(overviewOf("general"));
    const { unmount } = renderWorkbench("results");
    await screen.findByTestId("project-results");
    expect(screen.queryByTestId("project-sub-nav")).toBeNull();
    unmount();

    renderWorkbench("overview");
    const runs = await screen.findByTestId("project-general-overview-workflow-runs");
    expect(runs.closest("section")).toHaveTextContent("工作流运行");
    expect(document.body.textContent ?? "").not.toMatch(/Workflow 运行/);
  });

  it("R6 地标与标题：项目名是 h1；不再嵌套第二个 <main>；内容筛选 tablist 里只有 tab，「文件」链接在外面", async () => {
    getProjectOverview.mockResolvedValue(overviewOf("general"));
    const { container } = renderWorkbench("content");
    await screen.findByTestId("project-content-filters");
    expect(screen.getByTestId("project-title").tagName).toBe("H1");
    expect(container.querySelector("main")).toBeNull();
    const tablist = screen.getByTestId("project-content-filters");
    expect(tablist.querySelectorAll('[role="tab"]').length).toBeGreaterThan(0);
    expect(Array.from(tablist.children).every((c) => c.getAttribute("role") === "tab")).toBe(true);
    expect(tablist.contains(screen.getByTestId("project-content-files"))).toBe(false);
  });

  it("R3 概览：项目空时给「开始使用」引导（新建内容 / 邀请协作者），有内容后不再出现", async () => {
    getProjectOverview.mockResolvedValue(overviewOf("general"));
    listThreads.mockResolvedValue({ groups: [] });
    listProjectResources.mockResolvedValue({ items: [] });
    const { unmount } = renderWorkbench("overview");
    const guide = await screen.findByTestId("project-general-overview-start");
    expect(guide).toHaveTextContent("开始使用这个项目");
    expect(screen.getByTestId("project-general-overview-start-content")).toHaveAttribute("href", expect.stringContaining("tab=content"));
    expect(screen.getByTestId("project-general-overview-start-invite")).toHaveAttribute("href", expect.stringContaining("tab=settings"));
    unmount();

    listThreads.mockResolvedValue(THREADS);
    listProjectResources.mockResolvedValue(RESOURCES);
    renderWorkbench("overview");
    await waitFor(() => expect(screen.getByTestId("project-general-overview-count-whiteboard")).toHaveTextContent("1"));
    expect(screen.queryByTestId("project-general-overview-start")).toBeNull();
  });

  it("#4743 内容为空：友好的空状态卡，带新建白板 / 新建对话", async () => {
    getProjectOverview.mockResolvedValue(overviewOf("general"));
    listThreads.mockResolvedValue({ groups: [] });
    listProjectResources.mockResolvedValue({ items: [] });
    renderWorkbench("content");
    const empty = await screen.findByTestId("project-content-empty");
    expect(empty).toHaveTextContent("还没有内容——新建一块白板或一段对话");
    expect(screen.queryByTestId("project-content-empty-new-whiteboard")).toBeNull();
    expect(screen.queryByTestId("project-content-empty-new-conv")).toBeNull();
    expect(screen.getByTestId("project-content-new-menu")).toBeInTheDocument();
  });

  it("内容：Studio 返回链接 ?tab=research&sub=survey 落到「内容 · 问卷」", async () => {
    getProjectOverview.mockResolvedValue(overviewOf("general"));
    renderWorkbench("research", "survey");
    await waitFor(() => expect(screen.getByTestId("project-content")).toHaveAttribute("data-filter", "survey"));
    expect(screen.getByTestId("project-tab-content")).toHaveAttribute("aria-current", "page");
    expect(await screen.findByTestId("project-resource-sv1")).toBeInTheDocument();
  });

  it.each(["whiteboard", "design", "survey", "itv", "research", "transcript", "conv"])("内容 · %s：只保留外层工具栏，操作限定当前类型", async (kind) => {
    getProjectOverview.mockResolvedValue(overviewOf("general"));
    renderWorkbench("content", kind);
    await waitFor(() => expect(screen.getByTestId("project-content")).toHaveAttribute("data-filter", kind));
    expect(screen.queryByTestId("project-resources-new")).toBeNull();
    expect(screen.queryByTestId("project-resources-link-open")).toBeNull();
    expect(screen.queryByTestId("project-conversations-new")).toBeNull();
    fireEvent.pointerDown(await screen.findByTestId("project-content-new-menu"), { button: 0, ctrlKey: false });
    expect(await screen.findByTestId(`project-content-new-${kind}`)).toBeInTheDocument();
    expect(screen.queryAllByTestId(/^project-content-new-(?!menu)/)).toHaveLength(1);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    if (kind === "conv") {
      expect(screen.queryByTestId("project-content-link-menu")).toBeNull();
    } else {
      fireEvent.pointerDown(screen.getByTestId("project-content-link-menu"), { button: 0, ctrlKey: false });
      expect(await screen.findByTestId(`project-content-link-${kind}`)).toBeInTheDocument();
      expect(screen.queryAllByTestId(/^project-content-link-(?!menu)/)).toHaveLength(1);
    }
  });

  it("keeps all write entries hidden for an observer in the shared toolbar", async () => {
    getProjectOverview.mockResolvedValue(overviewOf("general"));
    render(<I18nProvider initialLocale="zh-CN"><ProjectWorkbench uiState="default" tab="content" view="observer" sub="survey" qs={{}} projectId="p-rp" /></I18nProvider>);
    await screen.findByTestId("project-resource-sv1");
    expect(screen.queryByTestId("project-content-new-menu")).toBeNull();
    expect(screen.queryByTestId("project-content-link-menu")).toBeNull();
    expect(screen.queryByTestId("project-resources-new")).toBeNull();
    expect(screen.queryByTestId("project-resource-more-sv1")).toBeNull();
  });

  it("内容 · 白板：「在本项目中新建白板」就地创建 → 挂到本项目 → 进入白板", async () => {
    getProjectOverview.mockResolvedValue(overviewOf("general"));
    createBoard.mockResolvedValue({ id: "wb-new" });
    linkProjectResource.mockResolvedValue({ linked: true });
    renderWorkbench("content", "whiteboard");
    fireEvent.pointerDown(await screen.findByTestId("project-content-new-menu"), { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByTestId("project-content-new-whiteboard"));
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith("/studio/board/wb-new?projectId=p-rp"));
    expect(createBoard).toHaveBeenCalledWith(expect.objectContaining({ name: "未命名白板" }));
    expect(linkProjectResource).toHaveBeenCalledWith({ projectId: "p-rp", kind: "whiteboard", resourceId: "wb-new" });
  });

  it("内容：「新建 ▾ · 设计」就地建设计稿并挂到本项目；「关联已有 ▾ · 设计」切到设计并展开候选", async () => {
    getProjectOverview.mockResolvedValue(overviewOf("general"));
    createDesignProject.mockResolvedValue({ project: { id: "ds-new" } });
    listDesignProjects.mockResolvedValue({ items: [{ id: "ds1", name: "结算页原型", updatedAt: "2026-09-26T10:00:00.000Z" }, { id: "ds2", name: "首页改版", updatedAt: "2026-09-25T10:00:00.000Z" }] });
    linkProjectResource.mockResolvedValue({ alreadyLinked: false });
    renderWorkbench("content");
    await screen.findByTestId("project-content-list");

    fireEvent.pointerDown(screen.getByTestId("project-content-link-menu"), { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByTestId("project-content-link-design"));
    await waitFor(() => expect(screen.getByTestId("project-content")).toHaveAttribute("data-filter", "design"));
    expect(await screen.findByTestId("project-resources-link-ds2")).toBeInTheDocument();
    expect(screen.queryByTestId("project-resources-link-ds1")).toBeNull();

    fireEvent.pointerDown(await screen.findByTestId("project-content-new-menu"), { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByTestId("project-content-new-design"));
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith("/studio/design-workbench/ds-new?projectId=p-rp"));
    expect(createDesignProject).toHaveBeenCalledWith({ name: "未命名设计", template: "ui" });
    expect(linkProjectResource).toHaveBeenCalledWith({ projectId: "p-rp", kind: "design", resourceId: "ds-new" });
  });

  it("consumes a closed association intent when changing content filters", async () => {
    getProjectOverview.mockResolvedValue(overviewOf("general"));
    listDesignProjects.mockResolvedValue({ items: [] });
    render(<React.StrictMode><I18nProvider initialLocale="zh-CN"><ProjectWorkbench uiState="default" tab="content" view="facilitator" sub={null} qs={{}} projectId="p-rp" /></I18nProvider></React.StrictMode>);
    await screen.findByTestId("project-content-list");
    fireEvent.pointerDown(screen.getByTestId("project-content-link-menu"), { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByTestId("project-content-link-design"));
    await screen.findByTestId("project-resources-link-panel");
    fireEvent.click(screen.getByTestId("project-resources-link-close"));
    fireEvent.click(screen.getByTestId("project-content-filter-whiteboard"));
    fireEvent.click(screen.getByTestId("project-content-filter-design"));
    expect(screen.queryByTestId("project-resources-link-panel")).toBeNull();
    fireEvent.pointerDown(screen.getByTestId("project-content-link-menu"), { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByTestId("project-content-link-design"));
    expect(await screen.findByTestId("project-resources-link-panel")).toBeVisible();
  });

  it("大脑：项目大脑面板 + 证据列表；证据引用链接 ?tab=research&sub=sources 落到这里", async () => {
    getProjectOverview.mockResolvedValue(overviewOf("general"));
    renderWorkbench("research", "sources");
    await waitFor(() => expect(screen.getByTestId("project-brain-tab")).toBeInTheDocument());
    expect(screen.getByTestId("project-tab-brain")).toHaveAttribute("aria-current", "page");
    expect(screen.queryByTestId("project-sub-nav")).toBeNull();
    await waitFor(() => expect(screen.getByTestId("project-brain-groups")).toBeInTheDocument());
    await waitFor(() => expect(listProjectEvidence).toHaveBeenCalled());
  });

  it("设置：协作者面板（不是工作坊成员 / 邀请面板），AI 权限面板带编辑控件与白板开关", async () => {
    getProjectOverview.mockResolvedValue(overviewOf("general"));
    renderWorkbench("settings");
    await waitFor(() => expect(screen.getByTestId("project-collaborators-panel")).toBeInTheDocument());
    expect(screen.queryByTestId("project-members-panel")).toBeNull();
    expect(screen.queryByTestId("project-invite-panel")).toBeNull();
    await waitFor(() => expect(screen.getByTestId("project-ai-settings-save")).toBeInTheDocument());
    expect(screen.getByTestId("project-ai-source-whiteboard")).toBeInTheDocument();
  });
  it("i18n: keeps general navigation URLs and raw project title without refetching", async () => {
    getProjectOverview.mockResolvedValue({...overviewOf("general"),name:"原文项目 {name}"});
    render(<I18nProvider initialLocale="en"><LanguageSwitcher/><ProjectWorkbench uiState="default" tab="overview" view="facilitator" sub={null} qs={{}} projectId="p-rp"/></I18nProvider>);
    await waitFor(()=>expect(screen.getByTestId("project-title")).toHaveTextContent("原文项目 {name}"));
    expect(screen.getByTestId("project-tab-content")).toHaveTextContent("Content");expect(screen.getByTestId("project-tab-results")).toHaveTextContent("Results");expect(screen.getByTestId("project-header-meta")).toHaveTextContent("Project");
    const tab=screen.getByTestId("project-tab-content"),href=tab.getAttribute("href"),reads=getProjectOverview.mock.calls.length;
    fireEvent.change(screen.getByTestId("language-switcher"),{target:{value:"zh-CN"}});expect(tab).toHaveTextContent("内容");fireEvent.change(screen.getByTestId("language-switcher"),{target:{value:"en"}});
    expect(screen.getByTestId("project-tab-content")).toBe(tab);expect(tab).toHaveAttribute("href",href);expect(getProjectOverview).toHaveBeenCalledTimes(reads);expect(screen.queryByTestId("project-role-scope-note")).toBeNull();
  });
  it("i18n: retains workshop observer scope while translating labels", async () => {
    getProjectOverview.mockResolvedValue(overviewOf("workshop"));
    render(<I18nProvider initialLocale="en"><LanguageSwitcher/><ProjectWorkbench uiState="loading" tab="overview" view="observer" sub={null} qs={{}} projectId="p-rp"/></I18nProvider>);
    await screen.findByTestId("project-role-scope-note");expect(screen.getByTestId("project-role-badge")).toHaveTextContent("Observer");expect(screen.getByTestId("project-scope-readonly")).toHaveTextContent("Read only");expect(screen.queryByTestId("project-scope-can-write")).toBeNull();expect(screen.queryByTestId("project-scope-stage-control")).toBeNull();
    const reads=getProjectOverview.mock.calls.length;fireEvent.change(screen.getByTestId("language-switcher"),{target:{value:"zh-CN"}});expect(screen.getByTestId("project-role-badge")).toHaveTextContent("观察者");fireEvent.change(screen.getByTestId("language-switcher"),{target:{value:"en"}});expect(getProjectOverview).toHaveBeenCalledTimes(reads);expect(screen.getByTestId("project-role-observer")).toHaveAttribute("href",expect.stringContaining("as=observer"));
  });
  it("i18n: retranslates structured access failure without retrying or rendering project data", async () => {
    getProjectOverview.mockRejectedValue(new ApiError(403,"NO_PROJECT_ROLE",{}));
    render(<I18nProvider initialLocale="en"><LanguageSwitcher/><ProjectWorkbench uiState="default" tab="overview" view="facilitator" sub={null} qs={{}} projectId="p-rp"/></I18nProvider>);
    const denial=await screen.findByTestId("project-access-denied");expect(denial).toHaveTextContent("not in this project");expect(denial).toHaveAttribute("data-reason","NO_PROJECT_ROLE");const reads=getProjectOverview.mock.calls.length;
    fireEvent.change(screen.getByTestId("language-switcher"),{target:{value:"zh-CN"}});expect(denial).toHaveTextContent("你还不在这个项目里");fireEvent.change(screen.getByTestId("language-switcher"),{target:{value:"en"}});expect(getProjectOverview).toHaveBeenCalledTimes(reads);expect(screen.queryByTestId("project-general-overview")).toBeNull();expect(screen.getByTestId("project-title")).toHaveTextContent("Invitation required");expect(screen.queryByTestId("project-header-meta")).toBeNull();expect(screen.queryByText("德国工商业储能调研")).toBeNull();
  });

  it("i18n: translates dependency failure and retries only explicitly", async () => {
    getProjectOverview.mockRejectedValue(new ApiError(503,"UPSTREAM_UNAVAILABLE",{}));
    render(<I18nProvider initialLocale="en"><LanguageSwitcher/><ProjectWorkbench uiState="default" tab="overview" view="facilitator" sub={null} qs={{}} projectId="p-rp"/></I18nProvider>);
    const failed=await screen.findByTestId("project-load-failed");expect(failed).toHaveTextContent("Cannot open this project right now");const reads=getProjectOverview.mock.calls.length;
    fireEvent.change(screen.getByTestId("language-switcher"),{target:{value:"zh-CN"}});expect(failed).toHaveTextContent("项目暂时打不开");fireEvent.change(screen.getByTestId("language-switcher"),{target:{value:"en"}});expect(getProjectOverview).toHaveBeenCalledTimes(reads);
    getProjectOverview.mockResolvedValue(overviewOf("general"));fireEvent.click(screen.getByTestId("project-load-failed-retry"));await waitFor(()=>expect(screen.getByTestId("project-title")).toHaveTextContent("德国工商业储能调研"));expect(getProjectOverview).toHaveBeenCalledTimes(reads+1);expect(screen.queryByTestId("project-load-failed")).toBeNull();
  });

});
