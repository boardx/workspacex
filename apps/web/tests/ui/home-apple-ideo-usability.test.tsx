import { cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { homeConfig } from "@repo/contracts";
import { LiveHome } from "@/components/home/spatial/LiveHome";
import {
  cleanWorkDisplayTitle,
  hasCustomOrgBanner,
  isStalePlaceholderThread,
  shouldShowOrgEyebrow,
} from "@/components/home/spatial/home-usability-model";
import { useHomeTasks, useHomeWork } from "@/components/home/use-home-work";
import { useComposerDraft } from "@/lib/chat-workbench/use-composer-draft";
import { homeActionAccentStyle } from "@/lib/home-theme";
import type { HomeConfig } from "@/lib/live-home-config";
import { orgHomeFixture } from "@/tests/fixtures/org-home-redesign";

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  session: vi.fn(),
  writableProjects: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("@/components/session/session-provider", () => ({
  useSession: mocks.session,
  useOptionalSession: mocks.session,
}));
vi.mock("@/lib/writable-project-options", () => ({
  writableProjectOptions: mocks.writableProjects,
}));
vi.mock("@/components/home/use-home-work", () => ({ useHomeWork: vi.fn(), useHomeTasks: vi.fn() }));
vi.mock("@/components/home/spatial/render", () => ({
  renderCampus() {
    throw new Error("WebGL unavailable");
  },
}));

const baseConfig: HomeConfig = {
  ...orgHomeFixture,
  orgId: "org-1",
  quickActions: [],
  recommendedAgents: [],
  recommendedCapabilities: [],
  themeColors: null,
  sections: { recentWork: true, currentTasks: true },
};

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  localStorage.clear();
  vi.clearAllMocks();
});

describe("Wave 2 Apple HIG × Linear /home UI Unity & 10-Gate Guarantees (#8988)", () => {
  beforeEach(() => {
    mocks.session.mockReturnValue({
      status: "authenticated",
      session: { userId: "usamshen", currentOrgId: "org-1", sessionToken: "tok-1" },
      identity: {
        org: { id: "org-1", name: "Workspace", kind: "organization" },
        orgRole: "admin",
        displayName: "usamshen",
      },
    });
    mocks.writableProjects.mockResolvedValue([
      { value: "p-active", label: "2027 体验重构专项" },
    ]);
    vi.mocked(useHomeTasks).mockReturnValue({ status: "ready", items: null });
    vi.mocked(useHomeWork).mockReturnValue({
      projects: {
        status: "ready",
        items: [
          {
            id: "p-active",
            name: "2027 体验重构专项",
            kind: "general",
            tags: ["UX"],
            collaborators: [{ userId: "u2", displayName: "林可" }],
          },
        ],
      },
      threads: {
        status: "ready",
        items: [
          {
            id: "t-approval",
            title: "免费多引擎搜索 · 语音转录 2026-12-04 23:46",
            subtitle: "请求调用语音转录工具",
            badges: [],
            pinned: false,
            status: "awaiting-approval",
            artifactCount: 0,
            visibilityScope: "private",
            lastActivityAt: "2026-12-30T10:00:00Z",
          },
          {
            id: "t-meaningful",
            title: "录音波形异常与麦克风选择 2026-12-20 18:30",
            subtitle: "已定位重采样缓冲区大小问题",
            badges: [],
            pinned: false,
            status: "done",
            artifactCount: 1,
            visibilityScope: "private",
            lastActivityAt: "2026-12-21T10:00:00Z",
          },
          {
            id: "t-empty-stale",
            title: "新对话",
            subtitle: "",
            badges: [],
            pinned: false,
            status: "done",
            artifactCount: 0,
            visibilityScope: "private",
            lastActivityAt: "2026-12-19T10:00:00Z",
          },
        ],
      },
      research: {
        status: "ready",
        items: [
          {
            sessionId: "r-1",
            title: "AI 原生工作台用户心智调研",
            status: "active",
            progress: 70,
            stage: "research",
            updatedAt: "2026-12-29T12:00:00Z",
          },
        ],
      },
      interviews: { status: "ready", items: [] },
      surveys: { status: "ready", items: [] },
    });
  });

  it("Gate 2 (One-Accent Color Discipline): org magenta themeColors NEVER overrides --primary, --secondary, or --ring on LiveHome", () => {
    const magentaTheme = {
      ...homeConfig.DEFAULT_HOME_THEME,
      primary: "#ED125F",
      secondary: "#D81B60",
    };
    const isolated = homeActionAccentStyle(magentaTheme) as Record<string, string>;
    expect(isolated["--action"]).toBeTruthy();
    expect(isolated["--action-foreground"]).toBe("0 0% 100%");
    expect(isolated["--primary"]).toBeUndefined();
    expect(isolated["--secondary"]).toBeUndefined();
    expect(isolated["--ring"]).toBeUndefined();

    render(
      <LiveHome
        config={{ ...baseConfig, themeColors: magentaTheme }}
        orgId="org-1"
        userId="usamshen"
        orgName="Workspace"
        displayName="usamshen"
      />,
    );

    const rootStyle = screen.getByTestId("home-screen").style;
    expect(rootStyle.getPropertyValue("--action")).not.toBe("");
    expect(rootStyle.getPropertyValue("--primary")).toBe("");
    expect(rootStyle.getPropertyValue("--secondary")).toBe("");
    expect(rootStyle.getPropertyValue("--ring")).toBe("");

    // Active category tab uses calm neutral bg-card (NEVER bg-primary / bg-secondary / bg-action)
    const allTab = screen.getByTestId("recent-category-all");
    expect(allTab.className).toContain("bg-card");
    expect(allTab.className).not.toMatch(/bg-primary|bg-secondary|bg-action/);

    // 3D Space active toggle uses neutral bg-inverse (NEVER bg-primary / bg-action)
    const toggle3d = screen.getByTestId("toggle-3d-space");
    fireEvent.click(toggle3d);
    expect(toggle3d.className).toContain("bg-inverse");
    expect(toggle3d.className).not.toMatch(/bg-primary|bg-action/);

    // Primary CTA (`live-draft`) is the ONLY action-accent button on the page
    const actionButtons = document.querySelectorAll('[data-wsx-button="action"]');
    expect(actionButtons).toHaveLength(1);
    expect(actionButtons[0]).toBe(screen.getByTestId("live-draft"));
  });

  it("Gate 3 & Gate 4 (Quiet Done Status + Full h-28 Uncropped Card Visuals): resting Completed cards have NO solid bg-success fill and full h-28 covers", () => {
    render(
      <LiveHome
        config={baseConfig}
        orgId="org-1"
        userId="usamshen"
        orgName="Workspace"
        displayName="usamshen"
      />,
    );

    // Completed chat card uses quiet muted resting indicator (zero solid bg-success badge)
    const doneCard = screen.getByTestId("home-recent-thread-t-meaningful");
    const doneStatus = doneCard.querySelector('[data-status-tone="done"]');
    expect(doneStatus).not.toBeNull();
    expect(doneStatus!.className).not.toContain("bg-success");
    expect(doneStatus!.className).toContain("text-muted-foreground");

    // WorkCardVisual renders full h-36 (144px) studio-lit Apple-glass 3D artwork + live telemetry SVG HUD
    const covers = screen.getAllByTestId("home-work-card-cover");
    expect(covers.length).toBeGreaterThan(0);
    for (const cover of covers) {
      expect(cover.className).toContain("h-36");
      expect(cover.className).not.toContain("h-14");
      expect(cover.querySelector("img")?.getAttribute("src")).toMatch(/^\/images\/home\//);
      expect(cover.querySelector("svg")).not.toBeNull();
    }
  });

  it("Gate 5, 6 & 7 (Zero Toy Game, Zero Default Orange Banner, Pure 3D Viewport, Clean Deduplication)", () => {
    // Content-based default banner suppression
    expect(
      hasCustomOrgBanner({
        bannerHeadline: "让创造更有人性，让协作更有效率",
        bannerImageUrl: null,
        updatedAt: "2026-12-30T00:00:00Z",
        updatedBy: "u-admin",
      }),
    ).toBe(false);
    expect(
      hasCustomOrgBanner({
        bannerHeadline: "Make creativity more human and teamwork more effective",
        bannerImageUrl: null,
        updatedAt: "2026-12-30T00:00:00Z",
        updatedBy: "u-admin",
      }),
    ).toBe(false);
    expect(
      hasCustomOrgBanner({
        bannerHeadline: "欢迎来到星河 2027 创新工作台",
        bannerImageUrl: null,
        updatedAt: "2026-12-30T00:00:00Z",
        updatedBy: "u-admin",
      }),
    ).toBe(true);
    expect(
      hasCustomOrgBanner({
        bannerHeadline: "让创造更有人性，让协作更有效率",
        bannerImageUrl: "/organizations/org-1/home-banner-file/b1",
        updatedAt: "2026-12-30T00:00:00Z",
        updatedBy: "u-admin",
      }),
    ).toBe(true);

    // Pure helpers
    expect(shouldShowOrgEyebrow("Workspace", "usamshen")).toBe(false);
    expect(shouldShowOrgEyebrow("星河创新工作室", "usamshen")).toBe(true);
    expect(cleanWorkDisplayTitle("免费多引擎搜索 · 语音转录 2026-12-04 23:46", true)).toBe(
      "免费多引擎搜索 · 语音转录",
    );
    expect(
      isStalePlaceholderThread(
        {
          title: "新对话",
          subtitle: "",
          artifactCount: 0,
          status: "done",
          lastActivityAt: "2026-12-19T10:00:00Z",
        },
        { hasMeaningfulWork: true },
      ),
    ).toBe(true);

    render(
      <LiveHome
        config={baseConfig}
        orgId="org-1"
        userId="usamshen"
        orgName="Workspace"
        displayName="usamshen"
      />,
    );

    // Zero toy practice game anywhere in DOM
    expect(document.body.textContent).not.toMatch(/示例练习|共创挑战|让白板轻松过弯|切换到经典版首页|收起沟通快捷项/);

    // Awaiting-approval item appears ONCE (in Action Required), NOT duplicated in Recent Work
    const actionStrip = screen.getByTestId("home-current-tasks");
    expect(actionStrip).toHaveTextContent("免费多引擎搜索 · 语音转录");
    expect(actionStrip).not.toHaveTextContent("2026-12-04 23:46");
    expect(screen.queryByTestId("home-recent-thread-t-approval")).toBeNull();

    // Stale placeholder "新对话" filtered by default, discoverable on search
    expect(screen.queryByTestId("home-recent-thread-t-empty-stale")).toBeNull();
    fireEvent.click(screen.getByTestId("toggle-recent-search"));
    fireEvent.change(screen.getByLabelText("筛选最近工作"), { target: { value: "新对话" } });
    expect(screen.getByTestId("home-recent-thread-t-empty-stale")).toBeVisible();
  });

  it("Gate 1 & Gate 8 (Unified Radix Preferences Dialog + Spotlight Project Switching Preserves Draft)", async () => {
    render(
      <LiveHome
        config={baseConfig}
        orgId="org-1"
        userId="usamshen"
        orgName="Workspace"
        displayName="usamshen"
      />,
    );

    // Global "/" focuses Spotlight composer
    const composer = screen.getByTestId("live-input");
    fireEvent.keyDown(window, { key: "/" });
    expect(composer).toHaveFocus();

    // Type draft, switch destination to existing project — draft stays 100% intact!
    fireEvent.change(composer, { target: { value: "梳理 Q2 体验重构里程碑" } });
    fireEvent.pointerDown(screen.getByTestId("composer-destination"));
    fireEvent.click(screen.getByTestId("composer-destination"));
    const projItem = await screen.findByTestId("destination-project-p-active");
    fireEvent.click(projItem);
    expect(composer).toHaveValue("梳理 Q2 体验重构里程碑");

    fireEvent.click(screen.getByTestId("live-draft"));
    expect(mocks.push).toHaveBeenCalledWith("/chat?projectId=p-active");
    expect(
      renderHook(() =>
        useComposerDraft({ orgId: "org-1", userId: "usamshen", projectId: "p-active", threadId: null }),
      ).result.current.text,
    ).toBe("梳理 Q2 体验重构里程碑");

    // Preferences dialog opens as real shadcn Radix Dialog with zero dead/toy switches
    fireEvent.click(screen.getByTestId("space-settings"));
    const dialog = screen.getByTestId("preferences-dialog");
    expect(dialog).toBeVisible();
    expect(screen.queryByTestId("toggle-quiet")).toBeNull();
    expect(screen.queryByTestId("toggle-showGame")).toBeNull();
    expect(screen.getByTestId("toggle-lowPower")).toBeVisible();
    expect(screen.getByTestId("toggle-signals")).toBeVisible();
    expect(screen.getByTestId("save-space")).toBeVisible();
  });

  it("Zero-Inbox Calmness: Action Strip disappears completely when 0 items require attention", () => {
    vi.mocked(useHomeWork).mockReturnValue({
      projects: {
        status: "ready",
        items: [{ id: "p-1", name: "供应链项目", kind: "general", tags: [], collaborators: [] }],
      },
      threads: {
        status: "ready",
        items: [
          {
            id: "t-done",
            title: "周报总结",
            subtitle: "已完成三项里程碑",
            badges: [],
            pinned: false,
            status: "done",
            artifactCount: 1,
            visibilityScope: "private",
            lastActivityAt: "2026-12-30T10:00:00Z",
          },
        ],
      },
      research: { status: "ready", items: [] },
      interviews: { status: "ready", items: [] },
      surveys: { status: "ready", items: [] },
    });

    render(
      <LiveHome
        config={baseConfig}
        orgId="org-1"
        userId="usamshen"
        orgName="Workspace"
        displayName="usamshen"
      />,
    );

    expect(screen.queryByTestId("home-action-required")).toBeNull();
    expect(screen.queryByTestId("home-current-tasks")).toBeNull();

    fireEvent.click(screen.getByTestId("recent-category-project"));
    expect(screen.getByTestId("home-recent-project-p-1")).toBeVisible();
    expect(screen.queryByTestId("home-recent-thread-t-done")).toBeNull();
  });
});
