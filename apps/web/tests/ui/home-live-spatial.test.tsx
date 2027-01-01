import { cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { spatialHomeEnabled } from "@/components/home/home-screen";
import { LiveHome } from "@/components/home/spatial/LiveHome";
import { useHomeTasks, useHomeWork } from "@/components/home/use-home-work";
import { seedComposerDraft, useComposerDraft } from "@/lib/chat-workbench/use-composer-draft";
import type { HomeConfig } from "@/lib/live-home-config";
import { orgHomeFixture } from "@/tests/fixtures/org-home-redesign";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/components/home/use-home-work", () => ({ useHomeWork: vi.fn(), useHomeTasks: vi.fn() }));
vi.mock("@/components/home/spatial/render", () => ({
  renderCampus() {
    throw new Error("WebGL unavailable");
  },
}));

const identity = { orgId: "org", userId: "alice", orgName: "TestOrg", displayName: "Alice" };
const config: HomeConfig = {
  ...orgHomeFixture,
  orgId: identity.orgId,
  quickActions: [],
  recommendedAgents: [],
  recommendedCapabilities: [],
  themeColors: null,
  sections: { recentWork: true, currentTasks: true },
};

const work: ReturnType<typeof useHomeWork> = {
  projects: {
    status: "ready",
    items: [
      {
        id: "p1",
        name: "售后试点",
        kind: "general",
        tags: [],
        collaborators: [{ userId: "bob", displayName: "Bob" }],
      },
      { id: "p2", name: "试点工作坊", kind: "workshop", tags: [], collaborators: [] },
    ],
  },
  threads: {
    status: "ready",
    items: [
      {
        id: "t1",
        title: "我的访谈提纲",
        subtitle: "确认访谈目标",
        badges: [],
        pinned: false,
        status: "done",
        artifactCount: 1,
        visibilityScope: "private",
        lastActivityAt: "2026-11-18T12:00:00Z",
      },
    ],
  },
  research: {
    status: "ready",
    items: [
      {
        sessionId: "r1",
        title: "客户调研报告",
        status: "completed",
        progress: 100,
        stage: "report",
        updatedAt: "2026-11-18T12:00:00Z",
      },
    ],
  },
  interviews: { status: "ready", items: [] },
  surveys: { status: "ready", items: [] },
};

const tasks: ReturnType<typeof useHomeTasks> = {
  status: "ready",
  items: {
    anchorProjectName: "授权锚点",
    mine: [
      {
        id: "k1",
        title: "确认试点负责人",
        status: "todo",
        sourceKind: "手工创建",
        ownerUserId: identity.userId,
        executor: null,
        dueAt: null,
        riskLevel: null,
        waitingOn: null,
        syncStatus: "synced",
        projectId: "p2",
      },
    ],
  },
};

const scope = { orgId: identity.orgId, userId: identity.userId, projectId: null, threadId: null };

async function openHome(sections = config.sections) {
  render(<LiveHome {...identity} config={{ ...config, sections }} />);
  await screen.findByTestId("room-list-1");
}

beforeEach(() => {
  vi.mocked(useHomeWork).mockReturnValue(work);
  vi.mocked(useHomeTasks).mockReturnValue(tasks);
});

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  localStorage.clear();
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe("spatial home for the signed-in account", () => {
  it("uses the account, organization and existing work cards and links to actual product modules", async () => {
    await openHome();
    expect(useHomeWork).toHaveBeenCalledWith("org", true);
    expect(useHomeTasks).toHaveBeenCalledWith(work.projects, true);
    expect(document.body).toHaveTextContent("Alice");
    expect(document.body).toHaveTextContent("TestOrg");
    expect(document.body).not.toHaveTextContent(/usamshen|BoardX 创新团队/);
    const el = screen.getByTestId;
    expect(el("home-recent-project-p1")).toHaveAttribute("href", "/projects/p1");
    expect(el("home-project-collaborators-p1")).toHaveTextContent("Bob");
    expect(el("home-recent-thread-t1")).toHaveAttribute("href", "/chat?thread=t1");
    expect(el("home-current-tasks")).toHaveTextContent("确认试点负责人");
    expect(el("home-current-tasks")).not.toHaveTextContent("授权锚点");
    expect(el("home-current-tasks")).toHaveTextContent("AI 转型项目大脑");
    expect(el("toggle-3d-space")).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByTestId("spatial-campus-panel")).toBeNull();
  });

  it("keeps a saved organization banner without introducing a second chat composer", async () => {
    render(<LiveHome {...identity} config={config} customBanner />);
    await screen.findByTestId("room-list-1");
    expect(screen.getByTestId("home-banner")).toHaveTextContent(config.bannerHeadline);
    expect(screen.queryByTestId("home-ai-command-bar")).toBeNull();
    expect(screen.getByTestId("live-input")).toBeVisible();
  });

  it("filters to project cards in list mode and restores the other categories", async () => {
    await openHome();
    const el = screen.getByTestId;
    expect(el("toggle-3d-space")).toHaveAttribute("aria-pressed", "false");
    expect(el("home-recent-project-p2")).toBeVisible();
    expect(el("home-recent-research-r1")).toHaveAttribute("href", "/research/r1/report");
    fireEvent.click(el("room-list-1"));
    expect(el("room-list-1")).toHaveAttribute("aria-pressed", "true");
    expect(el("open-room")).toHaveAttribute("href", "/projects");
    expect(el("home-recent-project-p1")).toBeVisible();
    expect(screen.queryByTestId("home-recent-project-p2")).toBeNull();
    expect(screen.queryByTestId("home-recent-thread-t1")).toBeNull();
    expect(screen.queryByTestId("home-recent-research-r1")).toBeNull();
    fireEvent.click(el("all-rooms"));
    expect(el("home-recent-project-p2")).toBeVisible();
    expect(el("home-recent-thread-t1")).toBeVisible();
    expect(el("home-recent-research-r1")).toBeVisible();
  });

  it("omits a partial room count on load failure while keeping other records accessible", async () => {
    vi.mocked(useHomeWork).mockReturnValue({ ...work, interviews: { status: "error" } });
    await openHome();
    expect(screen.getByTestId("room-list-1")).toHaveTextContent("1 条最近工作");
    const research = screen.getByTestId("room-list-2");
    expect(research).not.toHaveTextContent("条最近工作");
    fireEvent.click(research);
    expect(screen.getByTestId("live-recent")).toHaveTextContent("部分最近工作加载失败");
    expect(screen.getByTestId("home-recent-research-r1")).toBeVisible();
  });

  it("hands the signed-in user's text to the chat composer without putting it in the URL", async () => {
    await openHome();
    const text = "核对 A&B 的支持范围";
    fireEvent.change(screen.getByTestId("live-input"), { target: { value: text } });
    fireEvent.click(screen.getByTestId("live-draft"));
    expect(push).toHaveBeenCalledWith("/chat");
    expect(renderHook(() => useComposerDraft(scope)).result.current.text).toBe(text);
    expect(renderHook(() => useComposerDraft({ ...scope, userId: "bob" })).result.current.text).toBe("");
    expect(renderHook(() => useComposerDraft({ ...scope, orgId: "another" })).result.current.text).toBe("");
    expect(renderHook(() => useComposerDraft({ ...scope, projectId: "p1" })).result.current.text).toBe("");
  });

  it("keeps unsent room prompts separate and hands only the selected room context to the composer", async () => {
    await openHome();
    const el = screen.getByTestId;
    fireEvent.change(el("live-input"), { target: { value: "个人想法" } });
    fireEvent.click(el("room-list-1"));
    expect(el("live-input")).toHaveValue("");
    fireEvent.change(el("live-input"), { target: { value: "讨论试点范围" } });
    fireEvent.click(el("all-rooms"));
    expect(el("live-input")).toHaveValue("个人想法");
    fireEvent.click(el("room-list-1"));
    expect(el("live-input")).toHaveValue("讨论试点范围");
    fireEvent.click(el("live-draft"));
    expect(push).toHaveBeenCalledWith("/chat");
    expect(renderHook(() => useComposerDraft(scope)).result.current.text).toBe("在「团队项目」中，讨论试点范围");
  });

  it("preserves the original chat draft if a second home prompt is submitted", async () => {
    expect(seedComposerDraft(scope, "旧草稿")).toBe(true);
    await openHome();
    fireEvent.change(screen.getByTestId("live-input"), { target: { value: "新草稿" } });
    fireEvent.click(screen.getByTestId("live-draft"));
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("已保留原文");
    expect(renderHook(() => useComposerDraft(scope)).result.current.text).toBe("旧草稿");
    expect(screen.getByTestId("live-input")).toHaveValue("新草稿");
  });

  it("hides even previously loaded records when both organization sections are disabled", async () => {
    await openHome({ recentWork: false, currentTasks: false });
    expect(useHomeWork).toHaveBeenCalledWith("org", false);
    expect(useHomeTasks).toHaveBeenCalledWith(work.projects, false);
    expect(screen.queryByTestId("home-current-tasks")).toBeNull();
    expect(screen.queryByTestId("live-recent")).toBeNull();
    expect(screen.getByTestId("room-list")).not.toHaveTextContent("条最近工作");
    expect(document.body).not.toHaveTextContent(/确认试点负责人|售后试点|试点工作坊|我的访谈提纲|客户调研报告|Bob/);
  });
});

describe("spatial home rollout", () => {
  it("defaults only the exact devapp HTTPS origin to the live layout in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(spatialHomeEnabled("https://devapp.boardx.us")).toBe(true);
    expect(spatialHomeEnabled("https://devapp.boardx.us", "classic")).toBe(false);
    for (const origin of [
      "https://app.boardx.us",
      "http://devapp.boardx.us",
      "https://devapp.boardx.us.example.org",
      "https://devapp.boardx.us:8443",
    ]) {
      expect(spatialHomeEnabled(origin)).toBe(false);
      expect(spatialHomeEnabled(origin, "workspace")).toBe(false);
    }
  });
  it("allows explicit local opt-in while retaining the classic default", () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(spatialHomeEnabled("http://localhost:3000")).toBe(false);
    expect(spatialHomeEnabled("http://localhost:3000", "workspace")).toBe(true);
  });
});

describe("first AI task on the spatial home", () => {
  it("opens a self-contained sample as a personal draft without submitting any content", async () => {
    vi.mocked(useHomeWork).mockReturnValue({ ...work, threads: { status: "ready", items: [] } });
    await openHome();
    const el = screen.getByTestId;
    fireEvent.change(el("live-input"), {target:{value:"我在写自己的需求"}});
    expect(screen.queryByTestId("first-ai-examples")).toBeNull();
    fireEvent.change(el("live-input"), {target:{value:""}});
    fireEvent.click(el("first-ai-meeting"));
    expect(push).toHaveBeenCalledWith("/chat");
    const saved = renderHook(() => useComposerDraft(scope)).result.current;
    expect(saved.text).toContain("小林");
    expect(saved.text).toContain("截止时间");
    expect(renderHook(() => useComposerDraft({...scope, projectId:"p1"})).result.current.text).toBe("");
  });

  it("protects unsent chat input when an example is chosen", async () => {
    vi.mocked(useHomeWork).mockReturnValue({ ...work, threads: { status: "ready", items: [] } });
    expect(seedComposerDraft(scope, "我刚写的")).toBe(true);
    await openHome();
    fireEvent.click(screen.getByTestId("first-ai-feedback"));
    expect(screen.getByRole("link", {name:"查看草稿"})).toHaveAttribute("href","/chat");
    expect(push).not.toHaveBeenCalled();
    expect(renderHook(() => useComposerDraft(scope)).result.current.text).toBe("我刚写的");
  });

  it.each([work.threads, {status:"loading"} as const, {status:"error"} as const])("never mistakes an unavailable or nonempty list for a first visit",async (threads)=>{
    vi.mocked(useHomeWork).mockReturnValue({...work,threads});
    await openHome();
    expect(screen.queryByTestId("first-ai-examples")).toBeNull();
  });
});

describe("room actions on the live home", () => {
  it.each([
    [0, "/aidt/studio", "拟议程", "试点工作坊", "/projects/p2", "45 分钟"],
    [1, "/projects", "拆任务", "售后试点", "/projects/p1", "验收标准"],
    [2, "/research", "写提纲", "客户调研报告", "/research/r1/report", "开放式问题"],
  ] as const)("opens area %i with matching resources and an editable personal prompt", async (index, href, label, title, resource, prompt) => {
    await openHome();
    const el = screen.getByTestId;
    fireEvent.click(el("room-list-" + index));
    expect(el("open-room")).toHaveAttribute("href", href);
    expect(el("room-resume")).toHaveTextContent(title);
    expect(el("room-resume")).toHaveAttribute("href", resource);
    expect(el("room-ai")).toHaveTextContent(label);
    expect(push).not.toHaveBeenCalled();
    fireEvent.click(el("room-ai"));
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith("/chat");
    expect(renderHook(() => useComposerDraft(scope)).result.current.text).toContain(prompt);
  });

  it("includes the current room input in the AI draft without mixing in other rooms", async () => {
    await openHome();
    const el = screen.getByTestId;
    fireEvent.change(el("live-input"), { target: { value: "另一个问题" } });
    fireEvent.click(el("room-list-0"));
    fireEvent.change(el("live-input"), { target: { value: "为六人讨论无障碍体验" } });
    fireEvent.click(el("room-ai"));
    const saved = renderHook(() => useComposerDraft(scope)).result.current.text;
    expect(saved).toContain("45 分钟");
    expect(saved).toContain("为六人讨论无障碍体验");
    expect(saved).not.toContain("另一个问题");
  });

  it("returns to the previous room control on Escape and keeps a pre-existing personal draft", async () => {
    expect(seedComposerDraft(scope, "待发送的文字")).toBe(true);
    await openHome();
    const el = screen.getByTestId;
    fireEvent.click(el("room-list-0"));
    fireEvent.click(el("room-ai"));
    expect(push).not.toHaveBeenCalled();
    expect(renderHook(() => useComposerDraft(scope)).result.current.text).toBe("待发送的文字");
    expect(screen.getByRole("alert")).toHaveTextContent("已保留原文");
    fireEvent.keyDown(el("room-ai"), { key: "Escape" });
    expect(screen.queryByTestId("open-room")).toBeNull();
    expect(el("room-list-0")).toHaveFocus();
  });

  it("resumes only records that still belong to this identity's visible feed", async () => {
    await openHome();
    const el = screen.getByTestId;
    const card = el("home-recent-project-p1");
    card.addEventListener("click", (event) => event.preventDefault());
    fireEvent.click(card);
    expect(el("room-resume")).toHaveTextContent("上次打开");
    expect(el("room-resume")).toHaveAttribute("href", "/projects/p1");
    fireEvent.click(el("room-list-2"));
    expect(el("room-resume")).toHaveAttribute("href", "/research/r1/report");
    expect(el("room-resume")).not.toHaveTextContent("上次打开");
    cleanup();
    await openHome();
    expect(el("room-resume")).toHaveTextContent("售后试点");
    cleanup();
    render(<LiveHome {...identity} userId="bob" config={config} />);
    await screen.findByTestId("room-list-1");
    expect(screen.queryByTestId("room-resume")).toBeNull();
    cleanup();
    await openHome({ recentWork: false, currentTasks: true });
    fireEvent.click(el("room-list-1"));
    expect(screen.queryByTestId("room-resume")).toBeNull();
    cleanup();
    vi.mocked(useHomeWork).mockReturnValue({ ...work, projects: { status: "ready", items: [] } });
    await openHome();
    expect(screen.queryByTestId("room-resume")).toBeNull();
    expect(el("room-list-0")).not.toHaveTextContent("0 条");
  });

  it("retains stable keyboard focus while retrying the renderer", async () => {
    await openHome();
    const el = screen.getByTestId;
    fireEvent.click(el("toggle-3d-space"));
    await screen.findByTestId("retry-3d");
    fireEvent.click(el("expand-map"));
    el("retry-3d").focus();
    fireEvent.click(el("retry-3d"));
    await screen.findByTestId("retry-3d");
    expect(el("view-list")).toHaveFocus();
    fireEvent.keyDown(el("view-list"), { key: "Escape" });
    expect(el("expand-map")).toHaveFocus();
  });

  it("shows when a partial layout write fails and keeps the current view usable", async () => {
    await openHome();
    HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
    HTMLDialogElement.prototype.close ??= function () { this.open = false; };
    const write = vi.spyOn(Storage.prototype, "setItem")
      .mockImplementationOnce(() => {})
      .mockImplementationOnce(() => { throw new Error("storage full"); });
    try {
      fireEvent.click(screen.getByTestId("space-settings"));
      fireEvent.click(screen.getByTestId("blueprint-2"));
      fireEvent.click(screen.getByTestId("preset-personal"));
      fireEvent.click(screen.getByTestId("blueprint-0"));
      fireEvent.click(screen.getByTestId("save-space"));
      expect(screen.getByText(/未能保存全部更改/)).toBeVisible();
      fireEvent.click(screen.getByTestId("toggle-3d-space"));
      expect(screen.getByTestId("mode-personal")).toHaveAttribute("aria-pressed","true");
    } finally {
      write.mockRestore();
    }
  });

  it("keeps explicit list mode after reloading but never persists a graphics failure", async () => {
    await openHome();
    const el = screen.getByTestId;
    fireEvent.click(el("toggle-3d-space"));
    await screen.findByTestId("retry-3d");
    expect(el("view-3d")).toBeDisabled();
    fireEvent.click(el("view-list"));
    cleanup();
    await openHome();
    fireEvent.click(el("toggle-3d-space"));
    expect(el("view-3d")).toBeEnabled();
    fireEvent.click(el("view-3d"));
    await screen.findByTestId("retry-3d");
    cleanup();
    await openHome();
    fireEvent.click(el("toggle-3d-space"));
    await screen.findByTestId("retry-3d");
    expect(el("view-3d")).toBeDisabled();
  });

  it("keeps the first AI examples available when switching to personal mode in 3D space", async () => {
    vi.mocked(useHomeWork).mockReturnValue({ ...work, threads: { status: "ready", items: [] } });
    await openHome();
    fireEvent.click(screen.getByTestId("toggle-3d-space"));
    fireEvent.click(screen.getByTestId("mode-personal"));
    expect(screen.queryByTestId("start-meet")).toBeNull();
    expect(screen.getByTestId("first-ai-examples")).toBeVisible();
  });
});
