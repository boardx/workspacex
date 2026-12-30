import type { DeploymentEditionValue } from "@repo/contracts/deployment";

interface DesktopModelWindowBridge {
  workspaceXDesktop?: {
    openLocalModels?: () => unknown;
  };
  __TAURI__?: unknown;
  __TAURI_INTERNALS__?: unknown;
}

/**
 * 判断当前本地桌面界面（Tauri 2 + workspacex-core v0.3.59 或 Electron 壳）是否可就地打开本机模型管理。
 */
export function canOpenLocalModelManager(edition: DeploymentEditionValue): boolean {
  if (edition !== "local" || typeof window === "undefined") return false;
  const w = window as unknown as DesktopModelWindowBridge;
  if (typeof w.workspaceXDesktop?.openLocalModels === "function") return true;
  if ("__TAURI__" in window || "__TAURI_INTERNALS__" in window) return true;
  if (typeof document !== "undefined" && document.querySelector('[data-testid="local-model-manager-btn"]') !== null) {
    return true;
  }
  return false;
}

/**
 * 一键唤起本机模型管理 / 离线模型包导入入口：
 * 1. Electron 壳走受控 preload `openLocalModels()`；
 * 2. Tauri 2 + workspacex-core（v0.3.59）优先就地触发顶栏 `local-model-manager-btn` 弹窗，不丢失当前输入草稿；
 * 3. 无顶栏按钮时跳转 `/settings/models`。
 */
export function openLocalModelManager(): void {
  if (typeof window === "undefined") return;
  const w = window as unknown as DesktopModelWindowBridge;
  if (typeof w.workspaceXDesktop?.openLocalModels === "function") {
    void w.workspaceXDesktop.openLocalModels();
    return;
  }
  if (typeof document !== "undefined") {
    const trigger = document.querySelector<HTMLElement>('[data-testid="local-model-manager-btn"]');
    if (trigger) {
      trigger.click();
      return;
    }
  }
  window.location.assign("/settings/models");
}
