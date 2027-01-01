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
  await screen.findByTestId("live-input");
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
    expect(el("toggle-3d-space")).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByTestId("spatial-campus-panel")).toBeNull();
  });

  it("keeps a saved organization banner without introducing a second chat composer", async () => {
    render(<LiveHome {...identity} config={config} customBanner />);
    await screen.findByTestId("live-input");
    expect(screen.getByTestId("home-banner")).toHaveTextContent(config.bannerHeadline);
    expect(screen.queryByTestId("home-ai-command-bar")).toBeNull();
    expect(screen.getByTestId("live-input")).toBeVisible();
  });

  it("filters cards cleanly via the single neutral segmented bar and restores all categories", async () => {
    await openHome();
    const el = screen.getByTestId;
    expect(el("home-recent-project-p1")).toBeVisible();
    expect(el("home-recent-project-p2")).toBeVisible();
    expect(el("home-recent-research-r1")).toHaveAttribute("href", "/research/r1/report");

    fireEvent.click(el("recent-category-project"));
    expect(el("recent-category-project")).toHaveAttribute("aria-pressed", "true");
    expect(el("home-recent-project-p1")).toBeVisible();
    expect(el("home-recent-project-p2")).toBeVisible();
    expect(screen.queryByTestId("home-recent-thread-t1")).toBeNull();
    expect(screen.queryByTestId("home-recent-research-r1")).toBeNull();

    fireEvent.click(el("recent-category-all"));
    expect(el("home-recent-thread-t1")).toBeVisible();
    expect(el("home-recent-research-r1")).toBeVisible();
  });

  it("surfaces partial load failure gracefully while keeping healthy records accessible", async () => {
    vi.mocked(useHomeWork).mockReturnValue({ ...work, interviews: { status: "error" } });
    await openHome();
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
    fireEvent.change(el("live-input"), { target: { value: "我在写自己的需求" } });
    expect(screen.queryByTestId("first-ai-examples")).toBeNull();
    fireEvent.change(el("live-input"), { target: { value: "" } });
    fireEvent.click(el("first-ai-meeting"));
    expect(push).toHaveBeenCalledWith("/chat");
    const saved = renderHook(() => useComposerDraft(scope)).result.current;
    expect(saved.text).toContain("小林");
    expect(saved.text).toContain("截止时间");
    expect(renderHook(() => useComposerDraft({ ...scope, projectId: "p1" })).result.current.text).toBe("");
  });

  it("protects unsent chat input when an example is chosen", async () => {
    vi.mocked(useHomeWork).mockReturnValue({ ...work, threads: { status: "ready", items: [] } });
    expect(seedComposerDraft(scope, "我刚写的")).toBe(true);
    await openHome();
    fireEvent.click(screen.getByTestId("first-ai-feedback"));
    expect(screen.getByRole("link", { name: "查看草稿" })).toHaveAttribute("href", "/chat");
    expect(push).not.toHaveBeenCalled();
    expect(renderHook(() => useComposerDraft(scope)).result.current.text).toBe("我刚写的");
  });

  it.each([work.threads, { status: "loading" } as const, { status: "error" } as const])(
    "never mistakes an unavailable or nonempty list for a first visit",
    async (threads) => {
      vi.mocked(useHomeWork).mockReturnValue({ ...work, threads });
      await openHome();
      expect(screen.queryByTestId("first-ai-examples")).toBeNull();
    },
  );
});

describe("pure 3D viewport & preferences dialog on the live home", () => {
  it("renders a pure 3D WebGL fallback card without legacy list mode or duplicate room-list controls", async () => {
    await openHome();
    const el = screen.getByTestId;
    fireEvent.click(el("toggle-3d-space"));
    await screen.findByTestId("retry-3d");
    expect(el("spatial-webgl-fallback")).toBeVisible();
    // Strictly zero legacy list-mode controls inside the 3D drawer
    expect(screen.queryByTestId("view-list")).toBeNull();
    expect(screen.queryByTestId("room-list")).toBeNull();

    // Fullscreen toggle + Escape returns focus cleanly
    fireEvent.click(el("expand-map"));
    expect(el("expand-map")).toHaveAttribute("aria-expanded", "true");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(el("expand-map")).toHaveAttribute("aria-expanded", "false");
    expect(el("expand-map")).toHaveFocus();
  });

  it("opens unified Radix Preferences Dialog, reports partial layout write failure, and keeps mode usable", async () => {
    await openHome();
    const write = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementationOnce(() => {})
      .mockImplementationOnce(() => {
        throw new Error("storage full");
      });
    try {
      fireEvent.click(screen.getByTestId("space-settings"));
      expect(screen.getByTestId("preferences-dialog")).toBeVisible();
      expect(screen.queryByTestId("toggle-quiet")).toBeNull();
      expect(screen.queryByTestId("toggle-showGame")).toBeNull();
      fireEvent.click(screen.getByTestId("blueprint-2"));
      fireEvent.click(screen.getByTestId("preset-personal"));
      fireEvent.click(screen.getByTestId("blueprint-0"));
      fireEvent.click(screen.getByTestId("save-space"));
      expect(screen.getByText(/未能保存全部更改/)).toBeVisible();
      fireEvent.click(screen.getByTestId("toggle-3d-space"));
      expect(screen.getByTestId("mode-personal")).toHaveAttribute("aria-pressed", "true");
    } finally {
      write.mockRestore();
    }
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
