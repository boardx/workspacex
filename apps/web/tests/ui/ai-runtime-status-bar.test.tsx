import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  AiRuntimeStatusBar,
  type AiRuntimeSyncStatus,
} from "@/components/shell/ai-runtime-status-bar";

describe("AiRuntimeStatusBar (4 UX visibility pillars)", () => {
  it("renders desktop local-default state with entry mode, preset A, no-silent-egress, and unauthenticated-local sync", () => {
    render(
      <AiRuntimeStatusBar
        entrySurface="desktop"
        connectionMode="cloud-offline"
        preset="local-only"
        activeModelLabel="qwen3.5:4b"
        visibilityBadge="local-default"
        syncStatus="unauthenticated-local"
      />,
    );

    const region = screen.getByRole("region", { name: "AI 运行时状态栏" });
    expect(region).toBeTruthy();

    expect(screen.getByTestId("runtime-status-entry-mode").textContent).toBe(
      "桌面端 · 本地离线",
    );
    expect(screen.getByTestId("runtime-status-preset").textContent).toBe("策略 A");
    expect(screen.getByTestId("runtime-status-active-model").textContent).toContain(
      "qwen3.5:4b",
    );
    expect(screen.getByTestId("runtime-status-visibility-badge").textContent).toContain(
      "本地默认（零外发）",
    );
    expect(screen.getByTestId("runtime-status-no-silent-egress").textContent).toContain(
      "无静默外发",
    );
    expect(screen.getByTestId("runtime-status-sync").textContent).toContain(
      "未登录 · 本地模式",
    );
    expect(screen.queryByTestId("runtime-status-blocking")).toBeNull();
  });

  it("renders Preset A explicit cloud override badge with desktop online superset and cloud-synced status", () => {
    render(
      <AiRuntimeStatusBar
        entrySurface="desktop"
        connectionMode="cloud-online"
        preset="local-only"
        activeModelLabel="claude-sonnet-4"
        visibilityBadge="explicit-cloud-overriding-preset-a"
        visibilityLabel="已显式授权云端（覆盖策略 A 本地默认）"
        syncStatus="cloud-synced"
      />,
    );

    expect(screen.getByTestId("runtime-status-entry-mode").textContent).toBe(
      "桌面端 · 在线超集",
    );
    const badge = screen.getByTestId("runtime-status-visibility-badge");
    expect(badge.getAttribute("data-badge")).toBe("explicit-cloud-overriding-preset-a");
    expect(badge.textContent).toContain("已显式授权云端（覆盖策略 A 本地默认）");
    expect(screen.getByTestId("runtime-status-no-silent-egress").textContent).toContain(
      "无静默外发",
    );
    expect(screen.getByTestId("runtime-status-sync").textContent).toContain(
      "已注册 · 云端持久化",
    );
  });

  it("renders fail-closed recovery banner and invokes callback for LOCAL_RUNTIME_NOT_RUNNING and INSUFFICIENT_DISK_SPACE", () => {
    const onRecoveryAction = vi.fn();

    const { rerender } = render(
      <AiRuntimeStatusBar
        entrySurface="desktop"
        connectionMode="guest-offline"
        preset="local-only"
        activeModelLabel="qwen3.5:4b"
        visibilityBadge="blocked-fail-closed"
        blockingReason="LOCAL_RUNTIME_NOT_RUNNING"
        onRecoveryAction={onRecoveryAction}
        syncStatus="unauthenticated-local"
      />,
    );

    expect(screen.getByTestId("runtime-status-entry-mode").textContent).toBe(
      "访客本地模式",
    );
    const alert = screen.getByRole("alert");
    expect(alert.getAttribute("data-blocking-reason")).toBe("LOCAL_RUNTIME_NOT_RUNNING");
    expect(alert.textContent).toContain("本地运行时未启动");

    const startBtn = screen.getByTestId("runtime-status-recovery-btn");
    expect(startBtn.textContent).toBe("启动本地 Ollama");
    fireEvent.click(startBtn);
    expect(onRecoveryAction).toHaveBeenCalledWith("LOCAL_RUNTIME_NOT_RUNNING");

    rerender(
      <AiRuntimeStatusBar
        entrySurface="desktop"
        connectionMode="cloud-online"
        preset="hybrid-cn"
        activeModelLabel="qwen3.5:9b"
        visibilityBadge="blocked-fail-closed"
        blockingReason="INSUFFICIENT_DISK_SPACE"
        blockingDetail="仅剩 1.2 GB"
        onRecoveryAction={onRecoveryAction}
        syncStatus="cloud-synced"
      />,
    );

    const diskAlert = screen.getByRole("alert");
    expect(diskAlert.getAttribute("data-blocking-reason")).toBe("INSUFFICIENT_DISK_SPACE");
    expect(diskAlert.textContent).toContain("本机磁盘空间不足");
    expect(diskAlert.textContent).toContain("仅剩 1.2 GB");

    const diskBtn = screen.getByTestId("runtime-status-recovery-btn");
    expect(diskBtn.textContent).toBe("清理磁盘空间");
    fireEvent.click(diskBtn);
    expect(onRecoveryAction).toHaveBeenCalledWith("INSUFFICIENT_DISK_SPACE");
    expect(onRecoveryAction).toHaveBeenCalledTimes(2);
  });

  it("renders all registered cloud sync statuses and browser online surface accurately", () => {
    const cases: ReadonlyArray<{
      readonly syncStatus: AiRuntimeSyncStatus;
      readonly expectedLabel: string;
    }> = [
      { syncStatus: "unauthenticated-local", expectedLabel: "未登录 · 本地模式" },
      { syncStatus: "cloud-synced", expectedLabel: "已注册 · 云端持久化" },
      { syncStatus: "offline-staging", expectedLabel: "离线暂存待同步" },
      { syncStatus: "conflict-copy", expectedLabel: "存在冲突副本" },
      { syncStatus: "syncing", expectedLabel: "同步中…" },
    ];

    const { rerender } = render(
      <AiRuntimeStatusBar
        entrySurface="browser"
        connectionMode="cloud-online"
        preset="hybrid-flagship"
        activeModelLabel="gpt-4o"
        visibilityBadge="explicit-cloud-authorized"
        syncStatus="unauthenticated-local"
      />,
    );

    expect(screen.getByTestId("runtime-status-entry-mode").textContent).toBe(
      "浏览器端 · 在线",
    );
    expect(screen.getByTestId("runtime-status-preset").textContent).toBe("策略 C");

    for (const item of cases) {
      rerender(
        <AiRuntimeStatusBar
          entrySurface="browser"
          connectionMode="cloud-online"
          preset="hybrid-flagship"
          activeModelLabel="gpt-4o"
          visibilityBadge="explicit-cloud-authorized"
          syncStatus={item.syncStatus}
        />,
      );
      const syncEl = screen.getByTestId("runtime-status-sync");
      expect(syncEl.getAttribute("data-sync-status")).toBe(item.syncStatus);
      expect(syncEl.textContent).toContain(item.expectedLabel);
    }
  });

  it("toggles CrossPlatformCapabilityDrawer via open-capability-drawer-btn without disrupting status bar", () => {
    render(
      <AiRuntimeStatusBar
        entrySurface="desktop"
        connectionMode="cloud-offline"
        preset="local-only"
        activeModelLabel="qwen3.5:4b"
        visibilityBadge="local-default"
        syncStatus="unauthenticated-local"
      />,
    );

    expect(screen.queryByTestId("cross-platform-capability-drawer")).toBeNull();
    const triggerBtn = screen.getByTestId("open-capability-drawer-btn");
    fireEvent.click(triggerBtn);
    expect(screen.getByTestId("cross-platform-capability-drawer")).toBeTruthy();
    expect(screen.getByTestId("capability-mode-legend")).toBeTruthy();
    fireEvent.click(triggerBtn);
    expect(screen.queryByTestId("cross-platform-capability-drawer")).toBeNull();
  });

  it("uses plain user-friendly copy without leaking Fail-Closed jargon on blocked cloud authorization", () => {
    render(
      <AiRuntimeStatusBar
        entrySurface="desktop"
        connectionMode="cloud-online"
        preset="local-only"
        activeModelLabel="claude-sonnet-4"
        visibilityBadge="blocked-fail-closed"
        blockingReason="CLOUD_AUTH_REQUIRED"
        syncStatus="unauthenticated-local"
      />,
    );

    const barText = screen.getByTestId("ai-runtime-status-bar").textContent ?? "";
    expect(barText).not.toContain("Fail-Closed");
    expect(barText).toContain("未授权已安全拦截");
    expect(barText).toContain("云端调用需本人确认授权");
  });
});
