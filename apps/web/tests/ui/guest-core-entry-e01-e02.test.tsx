import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  listPersonalThreads: vi.fn(),
  listProjects: vi.fn(),
  getHomeProjectPreviews: vi.fn(),
  listGuidedResearchSessions: vi.fn(),
  listMyDigitalInterviews: vi.fn(),
  surveyRequest: vi.fn(),
  getMyToday: vi.fn(),
  flushOutboxToCloud: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mocks.push,
    replace: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
  }),
  usePathname: () => "/home",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/use-authed-image-src", () => ({
  useAuthedImageSrc: () => ({ src: null, failed: false }),
}));

vi.mock("@/lib/live-chat", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/live-chat")>();
  return {
    ...actual,
    listPersonalThreads: mocks.listPersonalThreads,
  };
});
vi.mock("@/lib/live-projects", () => ({ listProjects: mocks.listProjects }));
vi.mock("@/lib/live-home-project-previews", () => ({
  getHomeProjectPreviews: mocks.getHomeProjectPreviews,
}));
vi.mock("@/lib/live-guided-research-api", () => ({
  listGuidedResearchSessions: mocks.listGuidedResearchSessions,
}));
vi.mock("@/lib/live-interviews", () => ({
  listMyDigitalInterviews: mocks.listMyDigitalInterviews,
}));
vi.mock("@/lib/survey/runtime-client", () => ({ surveyRequest: mocks.surveyRequest }));
vi.mock("@/lib/live-tasks", () => ({ getMyToday: mocks.getMyToday }));
vi.mock("@/lib/workspace-messaging/local-sync-outbox", async () => {
  const actual = await vi.importActual<
    typeof import("@/lib/workspace-messaging/local-sync-outbox")
  >("@/lib/workspace-messaging/local-sync-outbox");
  return {
    ...actual,
    flushOutboxToCloud: mocks.flushOutboxToCloud,
  };
});

import { I18nProvider } from "@/lib/i18n/provider";
import { FeedbackProvider } from "@/components/feedback/feedback-provider";
import { SessionProvider } from "@/components/session/session-provider";
import { LoginForm } from "@/components/entry/login-form";
import { EditionProvider } from "@/lib/edition";
import { OnboardingJourneyGuide } from "@/components/shell/onboarding-journey-guide";
import { IconRail } from "@/components/shell/icon-rail";
import { CollaborationQuickEntries } from "@/components/home/home-sections";
import { useHomeTasks, useHomeWork } from "@/components/home/use-home-work";
import {
  GUEST_LOCAL_IDENTITY,
  ONBOARDING_MILESTONES,
  isGuestAllowedPath,
  setGuestModeActive,
} from "@/lib/onboarding/user-journey";
import { createGuestThread } from "@/lib/guest-chat-store";
import { clearStoredSessionToken, storeSessionToken } from "@/lib/api-client";
import {
  clearPendingOutbox,
  enqueueLocalSyncOp,
} from "@/lib/workspace-messaging/local-sync-outbox";

const CJK_RE = /[\u4e00-\u9fff]/;

function assertZeroEnglishCjkLeak(root: ParentNode): void {
  const rawText = (root.textContent ?? "").replace(/简体中文/g, "").replace(/中文/g, "");
  expect(rawText).not.toMatch(CJK_RE);
}

beforeEach(async () => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  await clearStoredSessionToken();
  clearPendingOutbox();
  for (const fn of Object.values(mocks)) {
    fn.mockReset();
  }
  mocks.flushOutboxToCloud.mockResolvedValue({
    ok: true,
    acceptedOpIds: ["op-1"],
    skippedDuplicateOpIds: [],
    conflicts: [],
    syncedAt: new Date().toISOString(),
  });
});

afterEach(() => {
  cleanup();
  delete document.documentElement.dataset.edition;
  delete document.documentElement.dataset.guestPreview;
  vi.restoreAllMocks();
});

describe("E01-E02 Entry Shell & Guest Core Capabilities", () => {
  it("does not advertise an offline guest workspace on web sign-in", () => {
    render(<SessionProvider><LoginForm state="default" /></SessionProvider>);
    expect(screen.queryByTestId("login-guest-offline-btn")).toBeNull();
    expect(screen.getByTestId("login-create-org")).toBeInTheDocument();
  });

  it("desktop sign-in hides guest access and the loopback region before the account server loads", () => {
    render(<EditionProvider edition="local"><SessionProvider><LoginForm state="default" /></SessionProvider></EditionProvider>);
    expect(screen.getByTestId("login-form")).toBeInTheDocument();
    expect(screen.queryByTestId("login-guest-offline-btn")).toBeNull();
    expect(screen.queryByTestId("login-region-indicator")).toBeNull();
    expect(screen.queryByTestId("login-desktop-download")).toBeNull();
  });

  it("isolated preview LoginForm routes guest CTA to /home?guest=1 in zh-CN and en", () => {
    const zhView = render(
      <I18nProvider initialLocale="zh-CN">
        <SessionProvider>
          <EditionProvider edition="local" guestPreview><LoginForm state="default" /></EditionProvider>
        </SessionProvider>
      </I18nProvider>,
    );
    const zhCta = screen.getByTestId("login-guest-offline-btn");
    expect(zhCta.getAttribute("href")).toBe("/home?guest=1");
    expect(zhCta.textContent).toContain("AI 对话");
    expect(zhCta.textContent).toContain("深度研究");
    expect(zhCta.textContent).toContain("项目大脑");
    expect(zhCta.textContent).toContain("AIDT");
    expect(zhCta.textContent).toContain("技能");
    expect(zhCta.textContent).not.toContain("3D 空间");
    zhView.unmount();

    const enView = render(
      <I18nProvider initialLocale="en">
        <SessionProvider>
          <EditionProvider edition="local" guestPreview><LoginForm state="default" /></EditionProvider>
        </SessionProvider>
      </I18nProvider>,
    );
    const enCta = screen.getByTestId("login-guest-offline-btn");
    expect(enCta.getAttribute("href")).toBe("/home?guest=1");
    expect(enCta.textContent).toContain("AI Chat");
    expect(enCta.textContent).toContain("Deep Research");
    expect(enCta.textContent).toContain("Project Brain");
    expect(enCta.textContent).toContain("AIDT");
    expect(enCta.textContent).toContain("Skills");
    expect(enCta.textContent).not.toContain("3D Space");
    assertZeroEnglishCjkLeak(enView.container);
  });

  it("OnboardingJourneyGuide keeps top bar slim and exposes all 9 core capability guest links inside checklist without 3D filler copy", () => {
    const expectedLinks: Array<[string, string]> = [
      ["guest-quick-chat", "/chat?guest=1"],
      ["guest-quick-research", "/research?guest=1"],
      ["guest-quick-projects", "/projects?guest=1"],
      ["guest-quick-aidt", "/aidt/studio?guest=1"],
      ["guest-quick-skill", "/skill?guest=1"],
      ["guest-quick-agent", "/agent?guest=1"],
      ["guest-quick-interview", "/itv?guest=1"],
      ["guest-quick-board", "/studio/board?guest=1"],
      ["guest-quick-survey", "/studio/survey?guest=1"],
    ];

    const zhView = render(
      <I18nProvider initialLocale="zh-CN">
        <OnboardingJourneyGuide isGuest orgId="guest-local-org" />
      </I18nProvider>,
    );
    // Collapsed slim strip hides the 9 quick links until checklist is expanded.
    expect(screen.queryByTestId("guest-core-quick-links")).toBeNull();
    fireEvent.click(screen.getByTestId("onboarding-checklist-toggle"));
    for (const [testId, href] of expectedLinks) {
      expect(screen.getByTestId(testId).getAttribute("href")).toBe(href);
    }
    expect(zhView.container.textContent).not.toContain("3D 会议空间");
    expect(zhView.container.textContent).not.toContain("3D 办公空间");
    zhView.unmount();

    const enView = render(
      <I18nProvider initialLocale="en">
        <OnboardingJourneyGuide isGuest orgId="guest-local-org" />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByTestId("onboarding-checklist-toggle"));
    expect(enView.container.textContent).not.toContain("3D Space");
    expect(enView.container.textContent).not.toContain("3D office");
    assertZeroEnglishCjkLeak(enView.container);
  });

  it("OnboardingJourneyGuide passes real getStoredSessionToken() to flushOutboxToCloud instead of hardcoded session-cookie", async () => {
    enqueueLocalSyncOp({
      clientOpId: "op-claim-token-check",
      entityKind: "whiteboard_snapshot",
      entityId: "board-1",
      operation: "upsert",
      payload: { ok: true },
    });
    await storeSessionToken("real-bearer-token-e01");

    render(
      <I18nProvider initialLocale="en">
        <OnboardingJourneyGuide isGuest={false} orgId="org-real-1" />
      </I18nProvider>,
    );

    const claimBtn = await screen.findByTestId("claim-local-bundle-btn");
    expect(mocks.flushOutboxToCloud).not.toHaveBeenCalled();
    fireEvent.click(claimBtn);

    await waitFor(() => {
      expect(mocks.flushOutboxToCloud).toHaveBeenCalledTimes(1);
    });
    expect(mocks.flushOutboxToCloud).toHaveBeenCalledWith({
      apiBaseUrl: "/api",
      sessionToken: "real-bearer-token-e01",
      targetOrgId: "org-real-1",
    });
    expect(await screen.findByTestId("claim-local-status")).toHaveTextContent("Changes accepted (1)");
  });

  it.each([
    ["zh-CN", "确认上传 1 条记录到当前组织", "请检查登录状态和网络后重试"],
    ["en", "Upload to this organization (1)", "Check your sign-in and connection, then try again"],
  ] as const)("keeps the pending upload available for manual retry in %s", async (locale, label, retry) => {
    enqueueLocalSyncOp({ entityKind: "whiteboard_snapshot", entityId: "board-1", operation: "upsert", payload: {} });
    await storeSessionToken("session-for-retry");
    mocks.flushOutboxToCloud.mockRejectedValueOnce(new Error("HTTP 503"));
    render(
      <I18nProvider initialLocale={locale}>
        <OnboardingJourneyGuide isGuest={false} orgId="org-1" />
      </I18nProvider>,
    );
    const button = screen.getByTestId("claim-local-bundle-btn");
    expect(button).toHaveTextContent(label);
    fireEvent.click(button);
    expect(await screen.findByTestId("claim-local-status")).toHaveTextContent(retry);
    expect(button).toBeEnabled();
    fireEvent(window, new Event("online"));
    expect(mocks.flushOutboxToCloud).toHaveBeenCalledTimes(1);
    fireEvent.click(button);
    await waitFor(() => expect(button).toBeEnabled());
    expect(mocks.flushOutboxToCloud).toHaveBeenCalledTimes(2);
  });

  it("CollaborationQuickEntries opens the consulting hub from Project Brain in both languages", () => {
    const zhView = render(
      <I18nProvider initialLocale="zh-CN">
        <CollaborationQuickEntries actions={[]} />
      </I18nProvider>,
    );
    const zhCard = screen.getByRole("link", { name: /AI 转型项目大脑/ });
    expect(zhCard).toHaveAttribute("href", "/consulting");
    expect(zhCard).toHaveTextContent("进入咨询");
    expect(screen.getByTestId("home-quick-entry-aidt-studio").getAttribute("href")).toBe(
      "/aidt/studio",
    );
    expect(screen.queryByTestId("home-quick-entry-messages")).toBeNull();
    expect(zhView.container.textContent).not.toContain("3D 空间");
    zhView.unmount();

    const enView = render(
      <I18nProvider initialLocale="en">
        <CollaborationQuickEntries actions={[]} />
      </I18nProvider>,
    );
    const enCard = screen.getByRole("link", { name: /AI Transformation Project Brain/ });
    expect(enCard).toHaveAttribute("href", "/consulting");
    expect(enCard).toHaveTextContent("Open Consulting");
    expect(screen.getByTestId("home-quick-entry-aidt-studio")).toHaveTextContent(
      "AIDT 7-Step Innovation Studio",
    );
    assertZeroEnglishCjkLeak(enView.container);
  });

  it("Guest identity uses non-admin member role (consultant) so IconRail hides /admin, and all core prefixes are guest-allowed", () => {
    expect(GUEST_LOCAL_IDENTITY.orgRole).toBe("consultant");

    const view = render(
      <I18nProvider initialLocale="zh-CN">
        <FeedbackProvider>
          <IconRail
            identity={GUEST_LOCAL_IDENTITY}
            organizations={[{ id: "guest-local-org", label: "本地访客空间" }]}
            onSwitchOrganization={() => {}}
            avatarInitial="访"
            onLogout={() => {}}
          />
        </FeedbackProvider>
      </I18nProvider>,
    );
    expect(view.container.querySelector('a[href="/admin"]')).toBeNull();
    expect(view.container.textContent).not.toContain("组织后台");

    const allowedPaths = [
      "/home",
      "/chat",
      "/research",
      "/projects",
      "/project/demo-h17/brain",
      "/aidt/studio",
      "/skill",
      "/agent",
      "/itv",
      "/studio",
      "/studio/board",
      "/studio/survey",
      "/rec",
      "/brain",
    ];
    for (const p of allowedPaths) {
      expect(isGuestAllowedPath(p), `Expected ${p} to be guest-allowed`).toBe(true);
    }
    expect(isGuestAllowedPath("/admin")).toBe(false);

    for (const milestone of ONBOARDING_MILESTONES) {
      expect(milestone.title).not.toContain("3D");
      expect(milestone.description).not.toContain("3D");
    }
  });

  it("useHomeWork fires zero cloud API requests in guest mode and returns local guest threads", async () => {
    document.documentElement.dataset.edition = "local";
    document.documentElement.dataset.guestPreview = "1";
    createGuestThread("Guest Local Strategy Session");

    const { result, unmount } = renderHook(() => {
      const work = useHomeWork("guest-local-org", true);
      const tasks = useHomeTasks(work.projects, true);
      return { work, tasks };
    });

    await waitFor(() => {
      expect(result.current.work.threads.status).toBe("ready");
      expect(result.current.work.projects.status).toBe("ready");
      expect(result.current.work.research.status).toBe("ready");
      expect(result.current.work.interviews.status).toBe("ready");
      expect(result.current.work.surveys.status).toBe("ready");
      expect(result.current.tasks.status).toBe("ready");
    });

    expect(
      (result.current.work.threads as { items: Array<{ title: string }> }).items[0]?.title,
    ).toBe("Guest Local Strategy Session");
    expect((result.current.work.projects as { items: unknown[] }).items).toEqual([]);
    expect((result.current.work.research as { items: unknown[] }).items).toEqual([]);
    expect((result.current.work.interviews as { items: unknown[] }).items).toEqual([]);
    expect((result.current.work.surveys as { items: unknown[] }).items).toEqual([]);
    expect((result.current.tasks as { items: unknown }).items).toBeNull();

    expect(mocks.listPersonalThreads).not.toHaveBeenCalled();
    expect(mocks.listProjects).not.toHaveBeenCalled();
    expect(mocks.getHomeProjectPreviews).not.toHaveBeenCalled();
    expect(mocks.listGuidedResearchSessions).not.toHaveBeenCalled();
    expect(mocks.listMyDigitalInterviews).not.toHaveBeenCalled();
    expect(mocks.surveyRequest).not.toHaveBeenCalled();
    expect(mocks.getMyToday).not.toHaveBeenCalled();
    unmount();

    // Also verify guest-local-offline token and active guest mode without real token.
    await storeSessionToken("guest-local-offline");
    const offlineHook = renderHook(() => useHomeWork("any-org", true));
    await waitFor(() => expect(offlineHook.result.current.threads.status).toBe("ready"));
    expect(mocks.listPersonalThreads).not.toHaveBeenCalled();
    expect(mocks.listProjects).not.toHaveBeenCalled();
    offlineHook.unmount();

    await clearStoredSessionToken();
    setGuestModeActive(true);
    const guestFlagHook = renderHook(() => useHomeWork("any-org", true));
    await waitFor(() => expect(guestFlagHook.result.current.threads.status).toBe("ready"));
    expect(mocks.listPersonalThreads).not.toHaveBeenCalled();
    expect(mocks.listProjects).not.toHaveBeenCalled();
  });
});
