import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LiveHome } from "@/components/home/spatial/LiveHome";
import {
  cleanWorkDisplayTitle,
  isStalePlaceholderThread,
  shouldShowOrgEyebrow,
} from "@/components/home/spatial/home-usability-model";
import { useHomeTasks, useHomeWork } from "@/components/home/use-home-work";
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

describe("Apple HIG × IDEO 10-Round /home Usability Guarantees (#8988)", () => {
  beforeEach(() => {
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

  it("R1 & R5 pure helpers: suppresses generic Workspace eyebrow, strips trailing machine timestamps, and detects stale placeholder chats", () => {
    expect(shouldShowOrgEyebrow("Workspace", "usamshen")).toBe(false);
    expect(shouldShowOrgEyebrow("WorkspaceX", "usamshen")).toBe(false);
    expect(shouldShowOrgEyebrow("usamshen", "usamshen")).toBe(false);
    expect(shouldShowOrgEyebrow("星河创新工作室", "usamshen")).toBe(true);

    expect(cleanWorkDisplayTitle("免费多引擎搜索 · 语音转录 2026-12-04 23:46", true)).toBe(
      "免费多引擎搜索 · 语音转录",
    );
    expect(cleanWorkDisplayTitle("W027工作流详细解释", true)).toBe("W027工作流详细解释");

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
    expect(
      isStalePlaceholderThread(
        {
          title: "新对话",
          subtitle: "已经有真实讨论摘要",
          artifactCount: 0,
          status: "done",
          lastActivityAt: "2026-12-19T10:00:00Z",
        },
        { hasMeaningfulWork: true },
      ),
    ).toBe(false);
  });

  it("R1-R3: omits generic 'Workspace' eyebrow, puts Spotlight AI Composer first in DOM, and keeps 3D campus unmounted until explicitly toggled", () => {
    render(
      <LiveHome
        config={baseConfig}
        orgId="org-1"
        userId="usamshen"
        orgName="Workspace"
        displayName="usamshen"
      />,
    );

    // Generic English "Workspace" eyebrow is suppressed
    expect(screen.getByTestId("home-greeting")).toHaveTextContent("usamshen");
    expect(screen.queryByText("Workspace")).toBeNull();

    // 3D campus panel is unmounted by default (Option A) and opens only on explicit click
    const toggle3d = screen.getByTestId("toggle-3d-space");
    expect(toggle3d).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByTestId("spatial-campus-panel")).toBeNull();
    expect(screen.queryByTestId("team-space")).toBeNull();

    // Spotlight AI Composer (`live-input`) precedes Action Required and Recent Work in DOM order
    const composer = screen.getByTestId("live-input");
    const actionStrip = screen.getByTestId("home-action-required");
    const recentSection = screen.getByTestId("live-recent");
    expect(composer.compareDocumentPosition(actionStrip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(actionStrip.compareDocumentPosition(recentSection) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // Global "/" shortcut focuses the Spotlight AI Composer
    fireEvent.keyDown(window, { key: "/" });
    expect(composer).toHaveFocus();

    // Toggling 3D Space mounts the spatial campus drawer on demand
    fireEvent.click(toggle3d);
    expect(toggle3d).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("spatial-campus-panel")).toBeVisible();
    expect(screen.getByTestId("team-space")).toBeVisible();
  });

  it("R4 & R5: enforces strict cross-section deduplication (awaiting-approval appears once, not 3x) and filters stale '新对话' noise", () => {
    render(
      <LiveHome
        config={baseConfig}
        orgId="org-1"
        userId="usamshen"
        orgName="Workspace"
        displayName="usamshen"
      />,
    );

    // 1. Awaiting-approval thread is surfaced cleanly in Action Required WITHOUT noisy trailing timestamp
    const actionStrip = screen.getByTestId("home-current-tasks");
    expect(actionStrip).toHaveTextContent("免费多引擎搜索 · 语音转录");
    expect(actionStrip).not.toHaveTextContent("2026-12-04 23:46");

    // 2. It is NOT duplicated as a card in Continue Your Work
    expect(screen.queryByTestId("home-recent-thread-t-approval")).toBeNull();

    // 3. Meaningful conversation IS shown in Continue Your Work with cleaned title & real summary
    const meaningfulCard = screen.getByTestId("home-recent-thread-t-meaningful");
    expect(meaningfulCard).toHaveTextContent("录音波形异常与麦克风选择");
    expect(meaningfulCard).not.toHaveTextContent("2026-12-20 18:30");
    expect(meaningfulCard).toHaveTextContent("已定位重采样缓冲区大小问题");

    // 4. Stale empty "新对话" placeholder does NOT pollute default cards, but remains findable via explicit search
    expect(screen.queryByTestId("home-recent-thread-t-empty-stale")).toBeNull();
    fireEvent.click(screen.getByTestId("toggle-recent-search"));
    fireEvent.change(screen.getByLabelText("筛选最近工作"), { target: { value: "新对话" } });
    expect(screen.getByTestId("home-recent-thread-t-empty-stale")).toBeVisible();
  });

  it("R4 & R6: achieves Zero-Inbox Calmness (action strip completely absent when 0 items pending) and filters by category pills", () => {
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

    // Zero pending approvals & zero tasks => Action Required strip renders 0 DOM nodes!
    expect(screen.queryByTestId("home-action-required")).toBeNull();
    expect(screen.queryByTestId("home-current-tasks")).toBeNull();

    // Category filter pills narrow recent work without leaving /home
    fireEvent.click(screen.getByTestId("recent-category-project"));
    expect(screen.getByTestId("home-recent-project-p-1")).toBeVisible();
    expect(screen.queryByTestId("home-recent-thread-t-done")).toBeNull();

    fireEvent.click(screen.getByTestId("recent-category-chat"));
    expect(screen.getByTestId("home-recent-thread-t-done")).toBeVisible();
    expect(screen.queryByTestId("home-recent-project-p-1")).toBeNull();
  });
});
