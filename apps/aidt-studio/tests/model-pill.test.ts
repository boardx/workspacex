// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';

const zoomKey = 'aidt_ui_zoom_pct_v1';
const model = 'qwen2.5:1.5b';
const defaultModel = 'qwen3.5:4b';

afterEach(() => {
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  localStorage.removeItem(zoomKey);
  document.body.replaceChildren();
  vi.resetModules();
});

async function startStudio(embedded: boolean) {
  const { setLang } = await import('../web/i18n');
  setLang('zh');
  const postMessage = vi.fn();
  vi.stubGlobal('parent', embedded ? { postMessage } : window);
  vi.stubGlobal('scrollTo', vi.fn());
  localStorage.setItem(zoomKey, '140');
  history.replaceState(null, '', '/?legacyImport=1#lobby');
  document.body.innerHTML = '<header id="topbar"></header><aside id="engine-drawer"></aside><main id="app"></main>';
  const workshop = {
    id: 'test', title: '测试', engine: { port: 11434, lang: 'zh', model },
    steps: Array.from({ length: 6 }, () => ({ confirmed: false })), report: {},
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(
    url.startsWith('/api/engine/status')
      ? { ok: true, activeModel: defaultModel, models: [{ name: defaultModel }, { name: model }] }
      : { ok: true, localProjects: embedded, projects: [], models: [], active: workshop, workshops: [] }
  )));
  await import('../web/main');
  await vi.waitFor(() => expect(document.querySelector('#btn-more-menu')).not.toBeNull());
  return postMessage;
}

test('embedded studio leaves model, language and zoom to WorkspaceX and delegates workshop actions', async () => {
  const postMessage = await startStudio(true);
  const { setActiveAidtCloudPayload } = await import('../web/cloudBridge');
  const sync = (data: object) => window.dispatchEvent(new MessageEvent('message', { origin: location.origin, data }));
  const expectHostControlsOnly = () => {
    expect(document.querySelector('#btn-toggle-drawer, .topbar-zoom-group, #btn-lang-toggle, #btn-models')).toBeNull();
    expect(document.querySelector('#btn-learn')).not.toBeNull();
  };
  const invokeMenuAction = (selector: string, type: string) => {
    document.querySelector<HTMLButtonElement>('#btn-more-menu')!.click();
    const menu = document.querySelector<HTMLElement>('#topbar-more-menu')!;
    expect(menu.hidden).toBe(false);
    menu.querySelector<HTMLButtonElement>(selector)!.click();
    expect(menu.hidden).toBe(true);
    expect(postMessage).toHaveBeenCalledWith({ type }, location.origin);
  };
  expectHostControlsOnly();
  window.dispatchEvent(new KeyboardEvent('keydown', { key: '-', ctrlKey: true }));
  expect(document.documentElement.style.getPropertyValue('--aidt-zoom')).toBe('1');
  expect(localStorage.getItem(zoomKey)).toBe('140');
  history.replaceState(null, '', '/?legacyImport=1#project-example');
  const more = document.querySelector<HTMLButtonElement>('#btn-more-menu')!;
  const previous = document.querySelector<HTMLButtonElement>('#btn-previous-projects')!;
  more.click();
  expect(previous.hidden).toBe(true);
  more.click();
  history.replaceState(null, '', '/?legacyImport=1#lobby');
  invokeMenuAction('#btn-previous-projects', 'wsx:aidt-previous-projects');
  expect(previous.hidden).toBe(false);
  invokeMenuAction('#btn-cloud-access', 'wsx:aidt-cloud-access');
  history.replaceState(null, '', '/#lobby');
  sync({ type: 'wsx:model-policy-sync', preset: 'local-only', label: 'A', model: defaultModel });
  expectHostControlsOnly();
  expect(document.querySelector('#btn-previous-projects')).toBeNull();
  sync({ type: 'wsx:aidt-locale', lang: 'en' });
  const cloudLabel = () => document.querySelector('#btn-cloud-access')?.textContent;
  expect(cloudLabel()).toBe('Workshop cloud access');
  const modelId = 'workspacex-cloud';
  setActiveAidtCloudPayload({
    enabled: true, preset: 'local-only', slotId: 'chat.reasoning', selectionMode: 'explicit-user',
    modelId, provider: 'WorkspaceX', explicitUserCloudConsent: true, explicitPrivacyOverride: true,
    authorizationBinding: { userId: 'test', modelId, provider: 'WorkspaceX' },
  });
  expectHostControlsOnly();
  expect(cloudLabel()).toBe('Workshop cloud access ✓');
  setActiveAidtCloudPayload(null);
  expect(cloudLabel()).toBe('Workshop cloud access');
}, 20_000);

test('standalone studio keeps its workshop model, settings and saved zoom', async () => {
  await startStudio(false);
  await vi.waitFor(() => expect(document.querySelector('#btn-toggle-drawer')?.textContent?.trim()).toBe(model));
  expect(document.querySelector('#btn-models')).not.toBeNull();
  expect(document.querySelector('#btn-lang-toggle')).not.toBeNull();
  expect(document.querySelector('#btn-cloud-access, #btn-previous-projects')).toBeNull();
  expect(document.querySelector('#btn-zoom-reset')?.textContent).toBe('140%');
  document.querySelector<HTMLButtonElement>('#btn-zoom-out')!.click();
  expect(localStorage.getItem(zoomKey)).toBe('130');
}, 20_000);
