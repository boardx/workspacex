import { t } from './i18n';

// The standalone studio and cloud web app have an AIDT API but no desktop Core.
export function isLocalStudioFrame(): boolean {
  try {
    return window.parent !== window
      && window.location.pathname.startsWith('/_aidt/')
      && ['127.0.0.1', 'localhost', '[::1]'].includes(window.location.hostname)
      && window.parent.location.origin === window.location.origin
      && window.parent.document?.documentElement.dataset.edition !== 'cloud';
  } catch {
    return false; // Cross-origin parent.
  }
}

export async function installDrawingRuntime(allowed: () => boolean): Promise<void> {
  if (!allowed()) return;
  // Check Core capability before POST, including for clients running an older Core.
  const options = { mode: 'same-origin', redirect: 'error', cache: 'no-store' } as const;
  const check = await fetch('/_core/models/status', { ...options, signal: AbortSignal.timeout(15_000) });
  const core = await check.json().catch(() => null);
  if (!check.ok || !core?.ok || typeof core.sdCliReady !== 'boolean') {
    throw new Error(t('当前客户端不支持安装绘图运行时，请更新 WorkspaceX。', 'Update WorkspaceX to install the drawing runtime.'));
  }
  if (core.isolated_mode) {
    throw new Error(t('隔离模式下无法下载绘图运行时。', 'Runtime downloads are disabled in isolated mode.'));
  }
  // The user may have selected a cloud model while the capability check was in flight.
  if (!allowed()) return;
  const response = await fetch('/_core/models/runtime/sd-cli/install', {
    ...options, method: 'POST', signal: AbortSignal.timeout(1_260_000),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.ok || !result.runtimeReady) {
    throw new Error(result?.error || t('请稍后重试。', 'Please try again.'));
  }
}
