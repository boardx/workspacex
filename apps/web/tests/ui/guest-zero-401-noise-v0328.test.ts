// @vitest-environment jsdom
import * as React from "react";
import { act, cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { knowledgeGraph } from "@repo/contracts/chat-knowledge-graph";

const mockSessionRef = vi.hoisted(() => ({ current: null as unknown }));

vi.mock("next/navigation", () => ({
  usePathname: () => "/chat",
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
  }),
}));

vi.mock("@/components/session/session-provider", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/session/session-provider")>();
  return {
    ...actual,
    useOptionalSession: () =>
      mockSessionRef.current !== undefined ? mockSessionRef.current : actual.useOptionalSession(),
  };
});

import { SESSION_TOKEN_STORAGE_KEY } from "@/lib/api-client";
import { EditionProvider } from "@/lib/edition";
import { GUEST_LOCAL_IDENTITY } from "@/lib/onboarding/user-journey";
import {
  GUEST_PLATFORM_ACCESS,
  getPlatformAccess,
  invalidatePlatformAccess,
  usePlatformAccess,
} from "@/lib/live-platform-access";
import { useNotificationCenter } from "@/lib/notifications/use-notification-center";
import { useScheduleNotifications } from "@/lib/chat-workbench/use-schedule-notifications";
import {
  readNotificationPreferences,
  saveNotificationPreferences,
} from "@/lib/workspace-messaging/api";
import { EditionBanner } from "@/components/shell/edition-banner";
import { IconRail } from "@/components/shell/icon-rail";
import { VersionUpdatePill } from "@/components/shell/version-update-pill";
import { FeedbackProvider } from "@/components/feedback/feedback-provider";
import { GuestSessionProvider } from "@/components/session/session-provider";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("v0.3.28 P2: Zero 401 guest network noise, zero browser desktop-download leak, and KG schema parity", () => {
  let fetchSpy: ReturnType<typeof vi.fn>;
  let wsSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    invalidatePlatformAccess();
    window.localStorage.clear();
    mockSessionRef.current = undefined;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), "http://localhost:3200");
      if (url.pathname.endsWith("/platform/access")) {
        return jsonResponse({
          platformSuperuser: false,
          platformAdmin: true,
          platformOperator: true,
        });
      }
      if (url.pathname.endsWith("/notifications/preferences")) {
        return jsonResponse({
          dndEnabled: false,
          dndUntil: null,
          desktopEnabled: true,
          soundEnabled: true,
          mutedKinds: [],
        });
      }
      if (url.pathname.endsWith("/notifications")) {
        return jsonResponse({
          notifications: [
            {
              id: "00000000-0000-4000-8000-000000000001",
              kind: "task",
              title: "后台任务已完成",
              body: "",
              threadId: "thr-1",
              actionable: false,
              createdAt: "2026-12-17T00:00:00.000Z",
              readAt: null,
            },
          ],
          unreadCount: 1,
        });
      }
      if (url.pathname.endsWith("/schedule-notifications")) {
        return jsonResponse({ notifications: [] });
      }
      return jsonResponse({ error: "unexpected_url", path: url.pathname }, 500);
    });
    vi.stubGlobal("fetch", fetchSpy);

    wsSpy = vi.fn();
    class StubWebSocket {
      readyState = 1;
      constructor(url: string) {
        wsSpy(url);
      }
      addEventListener() {}
      removeEventListener() {}
      send() {}
      close() {}
    }
    vi.stubGlobal("WebSocket", StubWebSocket);
  });

  afterEach(() => {
    cleanup();
    invalidatePlatformAccess();
    window.localStorage.clear();
    vi.unstubAllGlobals();
  });

  it("makes 0 fetch calls and 0 WebSocket connections in anonymous and guest-local-offline modes", async () => {
    // 1. Direct getPlatformAccess & usePlatformAccess in guest / unauthenticated state
    await expect(getPlatformAccess()).resolves.toEqual(GUEST_PLATFORM_ACCESS);
    await expect(getPlatformAccess("guest-local-offline")).resolves.toEqual(GUEST_PLATFORM_ACCESS);

    const guestAccess = renderHook(() =>
      usePlatformAccess("guest-local-user", "guest-local-offline"),
    );
    expect(guestAccess.result.current).toEqual(GUEST_PLATFORM_ACCESS);

    const anonAccess = renderHook(() => usePlatformAccess(null, null));
    expect(anonAccess.result.current).toBeUndefined();

    const noTokenAccess = renderHook(() => usePlatformAccess("stale-user-id"));
    expect(noTokenAccess.result.current).toEqual(GUEST_PLATFORM_ACCESS);

    // 2. useNotificationCenter in anonymous, guest, and preview modes
    const guestCenter = renderHook(() =>
      useNotificationCenter("guest-local-offline", { pollMs: 25 }),
    );
    expect(guestCenter.result.current.loading).toBe(false);
    expect(guestCenter.result.current.items).toEqual([]);
    expect(guestCenter.result.current.unreadCount).toBe(0);
    expect(guestCenter.result.current.failed).toBe(false);

    const anonCenter = renderHook(() => useNotificationCenter(null, { pollMs: 25 }));
    expect(anonCenter.result.current.items).toEqual([]);

    // Trigger window focus and wait past pollMs to ensure no background timer or focus listener fires
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    await new Promise((resolve) => setTimeout(resolve, 60));

    // 3. useScheduleNotifications & workspace-messaging preference helpers in guest mode
    const guestSchedule = renderHook(() =>
      useScheduleNotifications("global", "guest-local-offline"),
    );
    expect(guestSchedule.result.current.notices).toEqual([]);
    expect(guestSchedule.result.current.failed).toBe(false);

    const prefs = await readNotificationPreferences("guest-local-offline");
    expect(prefs.dndEnabled).toBe(false);
    const updatedPrefs = await saveNotificationPreferences("guest-local-offline", {
      ...prefs,
      dndEnabled: true,
    });
    expect(updatedPrefs.dndEnabled).toBe(true);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(wsSpy).not.toHaveBeenCalled();
  });

  it("renders GuestSessionProvider shell on browser edition with 0 401 network calls and 0 desktop download/update leaks", async () => {
    const shellChildren = React.createElement(
      React.Fragment,
      null,
      React.createElement(EditionBanner, {}),
      React.createElement(VersionUpdatePill, {}),
      React.createElement(IconRail, {
        identity: GUEST_LOCAL_IDENTITY,
        organizations: [
          { id: GUEST_LOCAL_IDENTITY.org.id, label: GUEST_LOCAL_IDENTITY.org.name },
        ],
        onSwitchOrganization: () => {},
        avatarInitial: "访",
      }),
    );
    const view = render(
      React.createElement(EditionProvider, {
        edition: "cloud",
        cloudUrl: "https://devapp.boardx.us",
        children: React.createElement(GuestSessionProvider, {
          identity: GUEST_LOCAL_IDENTITY,
          children: React.createElement(FeedbackProvider, {
            children: shellChildren,
          }),
        }),
      }),
    );

    expect(screen.getByTestId("shell-rail")).toBeInTheDocument();
    // Notification bell is suppressed for unauthenticated guest mode so no 401 trigger exists
    expect(screen.queryByTestId("task-notifications-trigger")).toBeNull();
    // Zero desktop edition banner / version pill / client download leak on browser edition
    expect(screen.queryByTestId("edition-banner")).toBeNull();
    expect(screen.queryByTestId("topbar-version-badge")).toBeNull();
    expect(view.container.textContent ?? "").not.toContain("下载客户端");
    expect(view.container.textContent ?? "").not.toContain("下载桌面");

    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(wsSpy).not.toHaveBeenCalled();
  });

  it("preserves full authenticated fetching for /platform/access, /notifications*, and /schedule-notifications when a real sessionToken is present", async () => {
    window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "st_real_authenticated_token");
    mockSessionRef.current = {
      status: "authenticated",
      session: {
        userId: "user-real-1",
        sessionToken: "st_real_authenticated_token",
        orgIds: ["org-real-1"],
        currentOrgId: "org-real-1",
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      },
    };

    render(
      React.createElement(EditionProvider, {
        edition: "cloud",
        cloudUrl: "https://devapp.boardx.us",
        children: React.createElement(FeedbackProvider, {
          children: React.createElement(IconRail, {
            identity: {
              ...GUEST_LOCAL_IDENTITY,
              displayName: "正式用户",
              orgRole: "admin",
              org: { ...GUEST_LOCAL_IDENTITY.org, id: "org-real-1", name: "正式组织" },
            },
            organizations: [{ id: "org-real-1", label: "正式组织" }],
            onSwitchOrganization: () => {},
            avatarInitial: "正",
          }),
        }),
      }),
    );

    await waitFor(() => {
      const calledPaths = fetchSpy.mock.calls.map(([input]) =>
        new URL(String(input), "http://localhost:3200").pathname,
      );
      expect(calledPaths.some((p) => p.endsWith("/platform/access"))).toBe(true);
      expect(calledPaths.some((p) => p.endsWith("/notifications"))).toBe(true);
      expect(calledPaths.some((p) => p.endsWith("/notifications/preferences"))).toBe(true);
      expect(calledPaths.some((p) => p.endsWith("/schedule-notifications"))).toBe(true);
    });

    await waitFor(() => {
      expect(screen.getByTestId("task-notifications-badge")).toHaveTextContent("1");
    });
  });

  it("validates Desktop local_api_kg JSON payloads against strict @repo/contracts/chat-knowledge-graph schemas", () => {
    expect(
      knowledgeGraph.getThreadKnowledge.out.safeParse({
        scope: { kind: "chat_session", id: "thread-local-1" },
        revision: 0,
        objects: [],
        claims: [],
        edges: [],
        ingestion: { queued: 0, running: 0, failed: 0, failures: [] },
        canEdit: true,
        canPromote: true,
        canPromoteToProject: false,
        visibility: "owner_only",
        extractionActive: false,
      }).success,
    ).toBe(true);

    expect(
      knowledgeGraph.getMessageExtraction.out.safeParse({
        claims: [],
        status: "skipped",
      }).success,
    ).toBe(true);

    expect(
      knowledgeGraph.getTurnMemory.out.safeParse({
        messageId: "msg-asst-1",
        captured: [],
        pending: false,
        prompt: null,
        supersede: null,
        recalled: [],
        recallDegraded: false,
        cited: [],
        canCorrect: false,
      }).success,
    ).toBe(true);
  });
});
