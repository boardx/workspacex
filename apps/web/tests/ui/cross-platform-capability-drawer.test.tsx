import * as React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CrossPlatformCapabilityDrawer } from "@/components/shell/cross-platform-capability-drawer";

describe("CrossPlatformCapabilityDrawer", () => {
  it("fails closed when env is omitted (never renders a fake all-ready state)", () => {
    render(<CrossPlatformCapabilityDrawer platform="macos-desktop" defaultOpen />);

    expect(screen.getByTestId("cross-platform-capability-drawer")).toBeInTheDocument();
    expect(screen.getByTestId("capability-drawer-summary")).toHaveTextContent(
      "共 7 项能力：可用 0 · 降级 1 · 不可用 6",
    );
    expect(screen.getByTestId("capability-row-skills")).toHaveAttribute(
      "data-status",
      "unavailable",
    );
    expect(screen.getByTestId("capability-reason-code-skills")).toHaveTextContent(
      "LOCAL_API_UNAVAILABLE",
    );
  });

  it("opens via trigger button, closes via close button and Escape key", () => {
    render(
      <CrossPlatformCapabilityDrawer
        platform="macos-desktop"
        entryMode="desktop-local"
        env={{
          online: false,
          localApiReady: true,
          localModelsReady: true,
          cloudAuthorized: false,
        }}
      />,
    );

    const trigger = screen.getByTestId("capability-drawer-trigger");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByTestId("cross-platform-capability-drawer")).not.toBeInTheDocument();

    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByTestId("cross-platform-capability-drawer")).toBeInTheDocument();
    expect(screen.getByTestId("capability-entry-mode-badge")).toHaveTextContent(
      "桌面本地离线模式",
    );

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("cross-platform-capability-drawer")).not.toBeInTheDocument();

    fireEvent.click(trigger);
    expect(screen.getByTestId("cross-platform-capability-drawer")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("capability-drawer-close"));
    expect(screen.queryByTestId("cross-platform-capability-drawer")).not.toBeInTheDocument();
  });

  it("renders offline macOS desktop badges, degraded reasons, and actionable user guidance accurately", () => {
    render(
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
      />,
    );

    // Offline-native capabilities
    expect(screen.getByTestId("capability-status-badge-aidt-7step")).toHaveTextContent("可用");
    expect(screen.getByTestId("capability-tier-badge-aidt-7step")).toHaveTextContent("离线原生");
    expect(screen.getByTestId("capability-status-badge-local-models-8")).toHaveTextContent("可用");
    expect(screen.getByTestId("capability-tier-badge-local-models-8")).toHaveTextContent(
      "离线原生",
    );

    // Degraded capabilities
    expect(screen.getByTestId("capability-status-badge-mcp")).toHaveTextContent("降级运行");
    expect(screen.getByTestId("capability-reason-code-mcp")).toHaveTextContent(
      "OFFLINE_LOCAL_ONLY_DEGRADED",
    );
    expect(screen.getByTestId("capability-user-hint-mcp")).toHaveTextContent("本机 MCP 进程可用");

    expect(screen.getByTestId("capability-status-badge-cloud-sync")).toHaveTextContent("降级运行");
    expect(screen.getByTestId("capability-reason-code-cloud-sync")).toHaveTextContent(
      "OFFLINE_STAGING_DEGRADED",
    );

    // Unavailable cloud capability
    expect(screen.getByTestId("capability-status-badge-cloud-models-abcd")).toHaveTextContent(
      "不可用",
    );
    expect(screen.getByTestId("capability-reason-code-cloud-models-abcd")).toHaveTextContent(
      "OFFLINE_CLOUD_UNREACHABLE",
    );
    expect(screen.queryByTestId("windows-untested-banner")).not.toBeInTheDocument();
  });

  it("fails closed in UI for Skills, MCP, and Digital Experts when localApiReady is false", () => {
    render(
      <CrossPlatformCapabilityDrawer
        platform="macos-desktop"
        entryMode="desktop-hybrid"
        defaultOpen
        env={{
          online: true,
          localApiReady: false,
          localModelsReady: true,
          cloudAuthorized: true,
        }}
      />,
    );

    for (const cap of ["skills", "mcp", "digital-experts"] as const) {
      expect(screen.getByTestId(`capability-row-${cap}`)).toHaveAttribute(
        "data-status",
        "unavailable",
      );
      expect(screen.getByTestId(`capability-status-badge-${cap}`)).toHaveTextContent("不可用");
      expect(screen.getByTestId(`capability-reason-code-${cap}`)).toHaveTextContent(
        "LOCAL_API_UNAVAILABLE",
      );
    }

    // Offline-native capabilities remain available
    expect(screen.getByTestId("capability-status-badge-aidt-7step")).toHaveTextContent("可用");
    expect(screen.getByTestId("capability-status-badge-local-models-8")).toHaveTextContent("可用");
  });

  it("explicitly surfaces Windows untested-no-windows-host warning banner and badges", () => {
    render(
      <CrossPlatformCapabilityDrawer
        platform="windows-desktop"
        entryMode="desktop-hybrid"
        defaultOpen
        env={{
          online: true,
          localApiReady: true,
          localModelsReady: true,
          cloudAuthorized: true,
        }}
      />,
    );

    expect(screen.getByTestId("capability-trigger-summary")).toHaveTextContent("Win 未实机验证");
    expect(screen.getByTestId("windows-untested-banner")).toHaveTextContent(
      "untested-no-windows-host",
    );
    expect(screen.getByTestId("capability-verification-badge-skills")).toHaveTextContent(
      "Windows 未实机验证",
    );
    expect(screen.getByTestId("capability-verification-badge-aidt-7step")).toHaveTextContent(
      "Windows 未实机验证",
    );
  });

  it("shows browser-web local-models-8 as not-implemented and switches platform tabs cleanly", () => {
    render(
      <CrossPlatformCapabilityDrawer
        platform="browser-web"
        entryMode="browser-cloud"
        defaultOpen
        env={{
          online: true,
          localApiReady: true,
          localModelsReady: true,
          cloudAuthorized: true,
        }}
      />,
    );

    expect(screen.getByTestId("capability-status-badge-local-models-8")).toHaveTextContent(
      "不可用",
    );
    expect(screen.getByTestId("capability-tier-badge-local-models-8")).toHaveTextContent(
      "当前平台不支持",
    );
    expect(screen.getByTestId("capability-reason-code-local-models-8")).toHaveTextContent(
      "PLATFORM_NOT_SUPPORTED",
    );
    expect(screen.queryByTestId("windows-untested-banner")).not.toBeInTheDocument();

    // Switch tab to Windows and verify untested banner appears immediately
    fireEvent.click(screen.getByTestId("capability-platform-tab-windows-desktop"));
    expect(screen.getByTestId("cross-platform-capability-drawer")).toHaveAttribute(
      "data-platform",
      "windows-desktop",
    );
    expect(screen.getByTestId("windows-untested-banner")).toBeInTheDocument();
  });

  it("verifies full 3x7 capability parity matrix (Mac, Windows, Browser x 7 capabilities) distinguishes offline, service-connected, and graceful degradation without repo jargon", () => {
    const capabilities = [
      "skills",
      "mcp",
      "digital-experts",
      "aidt-7step",
      "local-models-8",
      "cloud-models-abcd",
      "cloud-sync",
    ] as const;

    render(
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
      />,
    );

    // 3-mode plain-language legend is present
    const legend = screen.getByTestId("capability-mode-legend");
    expect(legend).toHaveTextContent("真正离线可用");
    expect(legend).toHaveTextContent("需连接服务");
    expect(legend).toHaveTextContent("离线优雅降级");

    for (const platform of ["macos-desktop", "windows-desktop", "browser-web"] as const) {
      fireEvent.click(screen.getByTestId(`capability-platform-tab-${platform}`));
      const drawer = screen.getByTestId("cross-platform-capability-drawer");
      expect(drawer).toHaveAttribute("data-platform", platform);

      // All 7 capabilities are rendered for each platform (3 x 7 = 21 cells)
      for (const cap of capabilities) {
        expect(screen.getByTestId(`capability-row-${cap}`)).toBeInTheDocument();
        expect(screen.getByTestId(`capability-mode-summary-${cap}`)).toBeInTheDocument();
      }

      // Zero raw monorepo internal dependency identifiers leaked into user-facing text
      const drawerText = drawer.textContent ?? "";
      expect(drawerText).not.toContain("apps/api");
      expect(drawerText).not.toContain("pglite");
      expect(drawerText).not.toContain("local-sync-queue");

      if (platform !== "browser-web") {
        // Desktop platforms: real offline vs local service vs cloud explicit vs graceful degradation
        expect(screen.getByTestId("capability-mode-summary-aidt-7step")).toHaveTextContent(
          "真正离线可用",
        );
        expect(screen.getByTestId("capability-mode-summary-local-models-8")).toHaveTextContent(
          "真正离线可用",
        );
        expect(screen.getByTestId("capability-mode-summary-skills")).toHaveTextContent(
          "需连接本机服务",
        );
        expect(screen.getByTestId("capability-mode-summary-cloud-models-abcd")).toHaveTextContent(
          "需连接云端服务",
        );
        expect(screen.getByTestId("capability-mode-summary-cloud-sync")).toHaveTextContent(
          "离线优雅降级",
        );
      } else {
        // Browser platform: cloud-connected vs unsupported local 8 models
        expect(screen.getByTestId("capability-mode-summary-skills")).toHaveTextContent(
          "需连接云端服务",
        );
        expect(screen.getByTestId("capability-mode-summary-local-models-8")).toHaveTextContent(
          "当前端不支持",
        );
      }
    }
  });
});
