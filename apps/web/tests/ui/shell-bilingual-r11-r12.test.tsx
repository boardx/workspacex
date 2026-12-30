import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
  }),
  usePathname: () => "/chat",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/use-authed-image-src", () => ({
  useAuthedImageSrc: () => ({ src: null, failed: false }),
}));

import {
  AIDT_LOCALE_MESSAGE_TYPE,
  I18nProvider,
  SHELL_LANG_STORAGE_KEY,
} from "@/lib/i18n/provider";
import { LOCALE_COOKIE } from "@/lib/i18n/locale";
import { EditionProvider } from "@/lib/edition";
import { FeedbackProvider } from "@/components/feedback/feedback-provider";
import type { Identity } from "@/lib/identity";
import { createDefaultPolicyForPreset } from "@/lib/model-routing-policy";
import { enqueueLocalSyncOp, clearPendingOutbox } from "@/lib/workspace-messaging/local-sync-outbox";
import NotFound from "@/app/not-found";
import ErrorBoundary from "@/app/error";
import { QuickLanguageToggle } from "@/components/shell/language-switcher";
import { IconRail } from "@/components/shell/icon-rail";
import { ModelRoutingPolicyPanel } from "@/components/shell/model-routing-policy-panel";
import { CrossPlatformCapabilityDrawer } from "@/components/shell/cross-platform-capability-drawer";
import { OnboardingJourneyGuide } from "@/components/shell/onboarding-journey-guide";
import { VersionUpdatePill } from "@/components/shell/version-update-pill";
import { AiRuntimeStatusBar } from "@/components/shell/ai-runtime-status-bar";
import { EditionBanner } from "@/components/shell/edition-banner";
import { PrototypeDataBanner } from "@/components/shell/prototype-data-banner";
import { CreateOrganizationDialog } from "@/components/shell/create-organization-dialog";
import {
  OrgSwitchConfirm,
  OrgSwitchFailed,
  OrgSwitchLanded,
  OrgSwitchProgress,
} from "@/components/shell/org-switch-feedback";

const CJK_RE = /[\u4e00-\u9fff]/;

function assertZeroEnglishCjkLeak(root: ParentNode): void {
  const rawText = (root.textContent ?? "").replace(/简体中文/g, "").replace(/中文/g, "");
  expect(rawText).not.toMatch(CJK_RE);

  const elements = root.querySelectorAll("*");
  elements.forEach((el) => {
    for (const attr of ["aria-label", "title", "placeholder", "alt"]) {
      const val = el.getAttribute(attr);
      if (val) {
        expect(val, `Attribute ${attr}="${val}" leaked CJK in English mode`).not.toMatch(CJK_RE);
      }
    }
  });
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const ENGLISH_ORG_IDENTITY: Identity = {
  displayName: "Alex Rivera",
  avatarUrl: null,
  orgRole: "admin",
  org: {
    id: "org-global",
    name: "Acme Global Labs",
    kind: "organization",
    team: "Core Platform",
    avatarUrl: null,
    modelPolicy: " unrestricted" as unknown as Identity["org"]["modelPolicy"],
  },
  projectRole: null,
  projectName: null,
  groupName: null,
};

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  clearPendingOutbox();
  document.cookie = `${LOCALE_COOKIE}=; Max-Age=0; Path=/`;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.cookie = `${LOCALE_COOKIE}=; Max-Age=0; Path=/`;
});

describe("R11 & R12 Bilingual Spine and 100% Bilingual AppShell Verification", () => {
  it("R11: mirrors wsx_shell_lang to localStorage and synchronizes wsx:aidt-locale bidirectionally with child iframes", async () => {
    const iframePostMessage = vi.fn();
    const iframe = document.createElement("iframe");
    Object.defineProperty(iframe, "contentWindow", {
      value: { postMessage: iframePostMessage },
      configurable: true,
    });
    document.body.appendChild(iframe);

    try {
      render(
        <I18nProvider initialLocale="zh-CN">
          <QuickLanguageToggle testId="rail-language-toggle" />
        </I18nProvider>,
      );

      expect(document.documentElement.lang).toBe("zh-CN");
      expect(window.localStorage.getItem(SHELL_LANG_STORAGE_KEY)).toBe("zh");
      expect(iframePostMessage).toHaveBeenCalledWith(
        { type: AIDT_LOCALE_MESSAGE_TYPE, locale: "zh-CN", lang: "zh" },
        "*",
      );

      const toggle = screen.getByTestId("rail-language-toggle");
      expect(toggle).toHaveTextContent("EN");

      // 1-click switch to English
      fireEvent.click(toggle);
      expect(document.documentElement.lang).toBe("en");
      expect(document.cookie).toContain(`${LOCALE_COOKIE}=en`);
      expect(window.localStorage.getItem(SHELL_LANG_STORAGE_KEY)).toBe("en");
      expect(toggle).toHaveTextContent("中文");
      expect(toggle.getAttribute("aria-label")).toBe("Switch to Simplified Chinese");
      expect(iframePostMessage).toHaveBeenCalledWith(
        { type: AIDT_LOCALE_MESSAGE_TYPE, locale: "en", lang: "en" },
        "*",
      );

      // Child AIDT / Desktop frame posts wsx:aidt-locale back to parent window
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { type: AIDT_LOCALE_MESSAGE_TYPE, lang: "zh" },
        }),
      );

      await waitFor(() => {
        expect(document.documentElement.lang).toBe("zh-CN");
      });
      expect(window.localStorage.getItem(SHELL_LANG_STORAGE_KEY)).toBe("zh");
      expect(toggle).toHaveTextContent("EN");
    } finally {
      iframe.remove();
    }
  });

  it("R11: localizes NotFound and ErrorBoundary routes cleanly in zh-CN and en with zero CJK leaks", () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ ok: true })));

    const zhView = render(
      <I18nProvider initialLocale="zh-CN">
        <NotFound />
        <ErrorBoundary error={new Error("synthetic")} reset={() => {}} />
      </I18nProvider>,
    );
    expect(screen.getByText("页面不存在或已迁移")).toBeInTheDocument();
    expect(screen.getByText("页面出了点问题")).toBeInTheDocument();
    zhView.unmount();

    const enView = render(
      <I18nProvider initialLocale="en">
        <NotFound />
        <ErrorBoundary error={new Error("synthetic")} reset={() => {}} />
      </I18nProvider>,
    );
    expect(screen.getByText("Page not found or moved")).toBeInTheDocument();
    expect(screen.getByText("Something went wrong")).toBeInTheDocument();
    assertZeroEnglishCjkLeak(enView.container);
  });

  it("R11 & R12: renders IconRail with rail-language-toggle in account menu and zero CJK leaks in English mode", () => {
    const view = render(
      <I18nProvider initialLocale="zh-CN">
        <FeedbackProvider>
          <IconRail
            identity={ENGLISH_ORG_IDENTITY}
            organizations={[{ id: "org-global", label: "Acme Global Labs" }]}
            onSwitchOrganization={() => {}}
            avatarInitial="A"
            onLogout={() => {}}
          />
        </FeedbackProvider>
      </I18nProvider>,
    );

    expect(screen.getByTestId("rail-chat")).toHaveTextContent("对话");
    fireEvent.pointerDown(screen.getByTestId("rail-profile-menu"), { button: 0 });
    const railToggle = screen.getByTestId("rail-language-toggle");
    expect(screen.getByTestId("rail-personal-menu").contains(railToggle)).toBe(true);
    expect(railToggle).toHaveTextContent("EN");

    fireEvent.click(railToggle);
    expect(screen.getByTestId("rail-chat")).toHaveTextContent("Chats");
    expect(screen.getByTestId("rail-home")).toHaveTextContent("Home");
    expect(screen.queryByTestId("rail-projects")).toBeNull();
    const messages = screen.getByTestId("rail-workspace-messaging");
    const meetings = screen.getByTestId("rail-workspace-meetings");
    expect(messages).toHaveTextContent("Messages");
    expect(meetings).toHaveTextContent("Meetings");
    expect(meetings).toHaveAttribute("href", "/workspace/meetings");
    expect(messages.nextElementSibling).toBe(meetings);
    expect(railToggle).toHaveTextContent("中文");
    assertZeroEnglishCjkLeak(view.container);
  });

  it("R12: renders ModelRoutingPolicyPanel (A/B/C/D presets, 6 slots, BYOK, budget, privacy lock, 8-model lifecycle & disk warning) in zh-CN and en with zero CJK leaks", async () => {
    const policyWithBudget = {
      ...createDefaultPolicyForPreset("hybrid-cn"),
      byok: {
        enabled: true,
        provider: "openai",
        endpoint: "https://api.openai.com",
        model: "gpt-6.3-astra",
        apiKeyConfigured: true,
        apiKeyMasked: "sk-****9999",
      },
      budget: {
        limitTokens: 2_000_000,
        usedTokens: 2_000_000,
        resetMonth: "2026-12",
        autoDowngradeToLocal: true,
      },
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => {
        const u = String(url);
        if (u.endsWith("/v1/runtime/policy")) {
          return jsonResponse({ ok: true, policy: policyWithBudget });
        }
        if (u.endsWith("/_core/models/status")) {
          return jsonResponse({
            ok: true,
            ollama_running: false,
            models: ["qwen3.5:4b"],
            errorCode: "INSUFFICIENT_DISK_SPACE",
            availableDiskBytes: 1024 * 1024 * 1024,
            requiredDiskBytes: 4 * 1024 * 1024 * 1024,
            hardware: {
              chip: "Apple M4 Max",
              ram_gb: 64,
              tier: "ultra-64gb",
              recommended_models: [{ id: "qwen3.5:4b" }, { id: "flux2-klein-4b" }],
            },
          });
        }
        if (u.endsWith("/_core/models/pull/status")) {
          return jsonResponse({
            pulls: {
              "qwen3-asr-0.6b-int8": {
                model: "qwen3-asr-0.6b-int8",
                status: "downloading",
                downloaded_bytes: 256 * 1024 * 1024,
                total_bytes: 512 * 1024 * 1024,
                speed_bps: 12 * 1024 * 1024,
              },
              "pp-ocrv5-mobile": {
                model: "pp-ocrv5-mobile",
                status: "paused",
                downloaded_bytes: 10 * 1024 * 1024,
                total_bytes: 20 * 1024 * 1024,
              },
            },
          });
        }
        return jsonResponse({ ok: true, policy: policyWithBudget });
      }),
    );

    const zhView = render(
      <I18nProvider initialLocale="zh-CN">
        <ModelRoutingPolicyPanel initialTab="policy" />
      </I18nProvider>,
    );
    await waitFor(() => {
      expect(screen.getByTestId("policy-preset-hybrid-cn")).toHaveTextContent("国内均衡优选");
    });
    expect(screen.getByTestId("policy-local-first-summary")).toHaveTextContent("全套餐本地优先能力");
    expect(screen.getByTestId("policy-local-first-summary")).toHaveTextContent("WorkspaceX 云端模型");
    zhView.unmount();

    const enView = render(
      <I18nProvider initialLocale="en">
        <ModelRoutingPolicyPanel initialTab="policy" />
      </I18nProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("policy-preset-local-only")).toHaveTextContent(
        "A · Pure Local Zero-Cost",
      );
    });
    expect(screen.getByTestId("policy-local-first-summary")).toHaveTextContent(
      "Local-First Across All Plans (A/B/C/D)",
    );
    expect(screen.getByTestId("policy-local-first-summary")).toHaveTextContent(
      "WorkspaceX Cloud models",
    );
    expect(screen.getByTestId("policy-slot-chat-reasoning")).toHaveTextContent(
      "Deep Reasoning & Agents/Skills",
    );
    expect(screen.getByTestId("budget-usage-label")).toHaveTextContent("Cap reached");
    assertZeroEnglishCjkLeak(enView.container);

    // Switch to 8-model lifecycle manager tab in English mode
    fireEvent.click(screen.getByTestId("policy-tab-models"));
    await waitFor(() => {
      expect(screen.getByTestId("core-models-hardware-banner")).toHaveTextContent(
        "Device Hardware: Apple M4 Max",
      );
    });
    expect(screen.getByTestId("catalog-disk-space-warning")).toHaveTextContent(
      "Insufficient disk space",
    );
    expect(screen.getByTestId("catalog-delete-qwen3-5-4b")).toHaveTextContent("Delete");
    expect(screen.getByTestId("catalog-pause-qwen3-asr-0-6b-int8")).toHaveTextContent("Pause");
    expect(screen.getByTestId("catalog-cancel-qwen3-asr-0-6b-int8")).toHaveTextContent("Cancel");
    expect(screen.getByTestId("catalog-resume-pp-ocrv5-mobile")).toHaveTextContent("Resume");
    assertZeroEnglishCjkLeak(enView.container);
  });

  it("R12: renders CrossPlatformCapabilityDrawer across macOS, Windows, and Browser tabs in zh-CN and en with zero CJK leaks", () => {
    const zhView = render(
      <I18nProvider initialLocale="zh-CN">
        <CrossPlatformCapabilityDrawer
          platform="macos-desktop"
          entryMode="desktop-local"
          defaultOpen
        />
      </I18nProvider>,
    );
    expect(screen.getByTestId("capability-drawer-summary")).toHaveTextContent("共 7 项能力");
    zhView.unmount();

    const enView = render(
      <I18nProvider initialLocale="en">
        <CrossPlatformCapabilityDrawer
          platform="macos-desktop"
          entryMode="desktop-local"
          defaultOpen
          env={{
            online: false,
            localApiReady: true,
            localModelsReady: true,
            cloudAuthorized: false,
          }}
        />
      </I18nProvider>,
    );

    expect(screen.getByTestId("capability-drawer-summary")).toHaveTextContent("7 capabilities:");
    assertZeroEnglishCjkLeak(enView.container);

    // Switch to Windows Desktop tab (surfaces untested-no-windows-host alert)
    fireEvent.click(screen.getByTestId("capability-platform-tab-windows-desktop"));
    expect(screen.getByTestId("windows-untested-banner")).toHaveTextContent(
      "Untested on Windows Host",
    );
    assertZeroEnglishCjkLeak(enView.container);

    // Switch to Web Browser tab
    fireEvent.click(screen.getByTestId("capability-platform-tab-browser-web"));
    expect(screen.getByTestId("capability-tier-badge-local-models-8")).toHaveTextContent(
      "Unsupported on Platform",
    );
    assertZeroEnglishCjkLeak(enView.container);
  });

  it("R12: renders OnboardingJourneyGuide (guest & registered stages, shortcuts, 10 milestones, 1-click toggle) with zero CJK leaks in English", () => {
    enqueueLocalSyncOp({
      clientOpId: "op-r12-test-1",
      entityKind: "whiteboard_snapshot",
      entityId: "board-1",
      operation: "upsert",
      payload: { ok: true },
    });

    const guestView = render(
      <I18nProvider initialLocale="zh-CN">
        <OnboardingJourneyGuide isGuest orgId="guest-local-org" />
      </I18nProvider>,
    );
    expect(screen.getByTestId("onboarding-stage-label")).toHaveTextContent("免登录体验");
    fireEvent.click(screen.getByTestId("onboarding-checklist-toggle"));
    expect(screen.getByTestId("guest-core-quick-links")).toBeInTheDocument();
    expect(screen.getByTestId("guest-register-claim-cta")).toHaveTextContent(/^免费注册$/);
    expect(screen.getByTestId("onboarding-step-register-and-claim")).toHaveTextContent("注册不会自动上传本地内容");
    guestView.unmount();

    const enGuestView = render(
      <I18nProvider initialLocale="en">
        <OnboardingJourneyGuide isGuest orgId="guest-local-org" />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByTestId("onboarding-checklist-toggle"));
    expect(screen.getByTestId("onboarding-stage-label")).toHaveTextContent("Guest Trial");
    expect(screen.getByTestId("guest-register-claim-cta")).toHaveTextContent(/^Register for free$/);
    expect(screen.getByTestId("guest-register-claim-cta")).toHaveAttribute("href", "/register?claim=1");
    expect(screen.getByTestId("onboarding-step-register-and-claim")).toHaveTextContent("Registering won’t upload your local work");
    assertZeroEnglishCjkLeak(enGuestView.container);
    enGuestView.unmount();

    const regView = render(
      <I18nProvider initialLocale="en">
        <OnboardingJourneyGuide isGuest={false} orgId="org-global" />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByTestId("onboarding-checklist-toggle"));
    expect(screen.getByTestId("claim-local-bundle-btn")).toHaveTextContent("Upload to this organization (1)");
    assertZeroEnglishCjkLeak(regView.container);
  });

  it("R12: renders VersionUpdatePill desktop upgrade dialog in zh-CN and en with zero CJK leaks", async () => {
    const validSha = "a".repeat(64);
    const invoke = vi.fn(async (cmd: string) => {
      if (cmd === "get_desktop_info") {
        return { version: "0.3.24", engine: "tauri", platform: "macos", arch: "arm64" };
      }
      if (cmd === "check_for_update") {
        return {
          ok: true,
          current_version: "0.3.24",
          latest_version: "0.3.25",
          update_available: true,
          platform: "macos",
          arch: "arm64",
          download_url: "https://files.workspacex.cn/workspacex/WorkspaceX-0.3.25-arm64.dmg",
          filename: "WorkspaceX-0.3.25-arm64.dmg",
          sha256: validSha,
          notes: "Bilingual R11/R12 desktop release",
        };
      }
      return null;
    });
    vi.stubGlobal("__TAURI__", { core: { invoke } });

    const zhView = render(
      <I18nProvider initialLocale="zh-CN">
        <VersionUpdatePill />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByTestId("topbar-version-badge"));
    fireEvent.click(screen.getByTestId("version-check-now-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("version-primary-update-btn")).toHaveTextContent(
        "立即更新到 v0.3.25",
      );
    });
    zhView.unmount();

    const enView = render(
      <I18nProvider initialLocale="en">
        <VersionUpdatePill />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByTestId("topbar-version-badge"));
    fireEvent.click(screen.getByTestId("version-check-now-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("version-primary-update-btn")).toHaveTextContent(
        "Update Now to v0.3.25",
      );
    });
    expect(screen.getByTestId("version-matched-artifact")).toHaveTextContent(
      "Matched artifact: WorkspaceX-0.3.25-arm64.dmg",
    );
    assertZeroEnglishCjkLeak(enView.container);
  });

  it("R12: renders AiRuntimeStatusBar, EditionBanner/EditionSwitch, PrototypeDataBanner, CreateOrganizationDialog & OrgSwitchFeedback in English with zero CJK leaks", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          edition: "local",
          since: "2026-12-16T00:00:00.000Z",
          counts: { onRequest: 1, refused: 0, export: 0, unexpected: 0 },
          recent: [{ kind: "onRequest", target: "example.com:443", at: "2026-12-16T00:01:00.000Z" }],
        }),
      ),
    );

    const view = render(
      <I18nProvider initialLocale="en">
        <EditionProvider edition="local" cloudUrl={null}>
          <EditionBanner />
          <AiRuntimeStatusBar
            entrySurface="desktop"
            connectionMode="cloud-offline"
            preset="local-only"
            activeModelLabel="qwen3.5:4b"
            visibilityBadge="blocked-fail-closed"
            blockingReason="LOCAL_RUNTIME_NOT_RUNNING"
            onRecoveryAction={() => {}}
            syncStatus="offline-staging"
          />
          <PrototypeDataBanner />
          <OrgSwitchConfirm
            pending={{
              orgId: "org-2",
              toLabel: "Design Studio",
              fromLabel: "Engineering",
              runsInFlight: 2,
            }}
            onConfirm={() => {}}
            onCancel={() => {}}
          />
          <OrgSwitchProgress toLabel="Design Studio" />
          <OrgSwitchFailed toLabel="Design Studio" onRetry={() => {}} onDismiss={() => {}} />
          <OrgSwitchLanded
            toLabel="Design Studio"
            fromLabel="Engineering"
            runsLeftBehind={2}
            onDismiss={() => {}}
          />
          <CreateOrganizationDialog
            open
            onOpenChange={() => {}}
            create={async () => ({ orgId: "org-new", orgName: "New Team" })}
            onSelect={() => {}}
          />
        </EditionProvider>
      </I18nProvider>,
    );

    // Expand EditionSwitch dialog from slim EditionBanner
    fireEvent.click(screen.getByTestId("edition-switch-open"));

    await waitFor(() => {
      expect(screen.getByTestId("edition-switch-dialog")).toBeInTheDocument();
    });

    assertZeroEnglishCjkLeak(document.body);
    assertZeroEnglishCjkLeak(view.container);
  });
});
