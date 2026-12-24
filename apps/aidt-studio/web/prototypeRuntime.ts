import { t } from './i18n';
import { showToast } from './ui';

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

interface DrawingHost {
  readonly status: { flux2Ready?: boolean; flux2WeightsReady?: boolean; sdcppReady?: boolean };
  readonly busy: boolean;
  isLocal(): boolean;
  refresh(): Promise<void>;
  render(): void;
  openModels(): void;
}

// Both the engine drawer and the storyboard share one in-flight installation.
// Read the current policy/status on each action, including after asynchronous checks.
export function createDrawingSetup(host: DrawingHost) {
  let installingDrawingRuntime = false;

  function localDrawingMode(): boolean {
    return host.isLocal() && isLocalStudioFrame();
  }

  function drawingBlocked(): boolean {
    return localDrawingMode() && !host.status.flux2Ready
      && (host.status.sdcppReady === false || host.status.flux2WeightsReady === false);
  }

  function drawingStatusLabel(): string {
    if (host.status.flux2Ready) return t('✓ 已就绪', '✓ Ready');
    if (host.status.flux2WeightsReady === false) return t('未下载 FLUX.2 权重', 'FLUX.2 weights missing');
    if (host.status.flux2WeightsReady && host.status.sdcppReady === false) {
      return t('权重已就绪，缺少绘图运行时 sd-cli', 'Weights ready, sd-cli runtime missing');
    }
    return t('绘图引擎状态待检查', 'Check drawing engine status');
  }

  function drawingSetupActions(): string {
    if (host.status.flux2Ready) return '';
    const disabled = host.busy || installingDrawingRuntime ? 'disabled' : '';
    const check = `<button type="button" class="ghost" data-check-image ${disabled}>${t('重新检查', 'Recheck')}</button>`;
    if (host.status.flux2WeightsReady === false) {
      return `<button type="button" class="primary" data-download-flux ${disabled}>⬇ ${t('下载 FLUX.2', 'Get FLUX.2')}</button>` + check;
    }
    if (!drawingBlocked()) return check;
    return `<button type="button" class="primary" data-install-sd-cli ${disabled}>${installingDrawingRuntime
      ? t('正在安装…', 'Installing…') : t('安装绘图运行时', 'Install drawing runtime')}</button>` + check;
  }

  function bindDrawingSetup(root: HTMLElement) {
    root.querySelector('[data-check-image]')?.addEventListener('click', () => void host.refresh());
    root.querySelector('[data-download-flux]')?.addEventListener('click', host.openModels);
    root.querySelector('[data-install-sd-cli]')?.addEventListener('click', async () => {
      if (host.busy || installingDrawingRuntime || !drawingBlocked()) return;
      installingDrawingRuntime = true;
      host.render();
      let failure = '';
      try {
        await installDrawingRuntime(drawingBlocked);
      } catch (err) {
        failure = (err as Error).message;
      } finally {
        // The installer and the AIDT image engine can see different directories.
        // Only the latter can confirm that drawing is now possible.
        try {
          await host.refresh();
        } finally {
          installingDrawingRuntime = false;
          host.render();
        }
      }
      if (!localDrawingMode()) return;
      if (host.status.flux2Ready) {
        showToast(t('绘图引擎已就绪，可以开始绘制。', 'The drawing engine is ready.'), 'ok');
      } else if (failure) {
        showToast(t(`绘图运行时安装失败，${failure}`, `Drawing runtime installation failed. ${failure}`), 'error', 6000);
      } else {
        showToast(t('安装结束，绘图引擎仍未就绪，请重新检查。', 'Install finished. Recheck the drawing engine before drawing.'), 'warn');
      }
    });
  }

  return { drawingBlocked, drawingStatusLabel, drawingSetupActions, bindDrawingSetup };
}
