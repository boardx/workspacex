// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { setActiveAidtCloudPayload } from '../web/cloudBridge';
import { setLang } from '../web/i18n';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.body.replaceChildren();
});

test('local Step 05 repairs sd-cli without reloading weights or dispatching a generation job', async () => {
  setLang('zh');
  history.replaceState(null, '', '/_aidt/index.html#step-5');
  vi.stubGlobal('parent', { location, postMessage: vi.fn() });
  vi.stubGlobal('scrollTo', vi.fn());
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  document.body.innerHTML = '<header id="topbar"></header><aside id="engine-drawer"></aside><main id="app"></main>';
  const steps = Array.from({ length: 6 }, () => ({ confirmed: true, fields: {}, notes: [], ideas: { phase: 'start' } }));
  Object.assign(steps[4], {
    prototypeScenario: 'storyboard',
    storyboardFrames: Array.from({ length: 6 }, (_, index) => ({ index, title: '分镜', desc: '等候取号' })),
    prototypeGallery: [{ id: 'ui', version: 1, dataUrl: 'data:image/png;base64,AA==' }],
  });
  const workshop = {
    id: 'demo', title: '测试', engine: { lang: 'zh', model: 'test', port: 11434 },
    steps, artifacts: { saved: [], drafts: [] }, report: {},
  };
  let ready = false;
  let finishInstall!: (response: Response) => void;
  const install = vi.fn(() => new Promise<Response>(resolve => { finishInstall = resolve; }));
  const requests = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith('/_aidt/api/image/status')) {
      return Response.json({ ok: ready, flux2WeightsReady: true, sdcppReady: ready, flux2Ready: ready });
    }
    if (url === '/_core/models/status') return Response.json({ ok: true, isolated_mode: false, sdCliReady: false });
    if (url === '/_core/models/runtime/sd-cli/install' && init?.method === 'POST') return install();
    return Response.json({ ok: true, models: [], workshops: [], active: workshop, workshop });
  });
  vi.stubGlobal('fetch', requests);
  await import('../web/main');
  const sync = (preset: string) => window.dispatchEvent(new MessageEvent('message', {
    origin: location.origin, data: { type: 'wsx:model-policy-sync', preset, label: 'A', model: 'test' },
  }));
  const button = (selector: string) => document.querySelector<HTMLButtonElement>(selector);
  const repair = () => button('.proto-studio-box [data-install-sd-cli]');
  const draw = () => button('#sb2-gen-missing');
  sync('local-only');
  await vi.waitFor(() => expect(draw()).toBeTruthy());
  expect(document.querySelector('.sb2-count')?.textContent).toContain('0/6');
  expect(document.querySelector('.proto-studio-box')?.textContent).not.toContain('下载 FLUX.2');
  expect(draw()?.disabled).toBe(true);
  requests.mockClear();
  draw()!.click();
  expect(requests.mock.calls.some(([url]) => url.includes('/steps/4/'))).toBe(false);

  sync('cloud-only');
  expect(repair()).toBeNull();
  sync('local-only');
  const stale = repair()!;
  const modelId = 'workspacex-cloud';
  setActiveAidtCloudPayload({
    enabled: true, preset: 'local-only', slotId: 'chat.reasoning', selectionMode: 'explicit-user',
    modelId, provider: 'WorkspaceX', explicitUserCloudConsent: true, explicitPrivacyOverride: true,
    authorizationBinding: { userId: 'test', modelId, provider: 'WorkspaceX' },
  });
  expect(repair()).toBeNull();
  expect(draw()).toBeNull();
  stale.click();
  expect(requests.mock.calls.some(([url]) => url.startsWith('/_core/'))).toBe(false);
  setActiveAidtCloudPayload(null);

  repair()!.click();
  repair()!.click();
  await vi.waitFor(() => expect(install).toHaveBeenCalledOnce());
  finishInstall(Response.json({ ok: false, error: 'failed' }, { status: 502 }));
  await vi.waitFor(() => expect(repair()?.disabled).toBe(false));
  expect(draw()?.disabled).toBe(true);
  repair()!.click();
  await vi.waitFor(() => expect(install).toHaveBeenCalledTimes(2));
  finishInstall(Response.json({ ok: true, runtimeReady: true }));
  await vi.waitFor(() => expect(repair()?.disabled).toBe(false));
  expect(draw()?.disabled).toBe(true);
  ready = true;
  button('.proto-studio-box [data-check-image]')!.click();
  await vi.waitFor(() => expect(draw()?.disabled).toBe(false));
  expect(repair()).toBeNull();
  expect(document.querySelector('.sb2-count')?.textContent).toContain('0/6');
}, 20_000);

test('standalone, hosted, and untrusted frames cannot offer desktop installation', async () => {
  const { isLocalStudioFrame } = await import('../web/prototypeRuntime');
  history.replaceState(null, '', '/_aidt/index.html');
  expect(isLocalStudioFrame()).toBe(false);
  vi.stubGlobal('parent', { location: { origin: 'https://other.example' } });
  expect(isLocalStudioFrame()).toBe(false);
  vi.stubGlobal('parent', { location, document: { documentElement: { dataset: { edition: 'cloud' } } } });
  expect(isLocalStudioFrame()).toBe(false);
  vi.stubGlobal('parent', { location });
  history.replaceState(null, '', '/index.html');
  expect(isLocalStudioFrame()).toBe(false);
});

test('missing support, isolation, and a mid-check model change never POST to Core', async () => {
  const { installDrawingRuntime } = await import('../web/prototypeRuntime');
  const requests = vi.fn()
    .mockResolvedValueOnce(Response.json({ ok: true }))
    .mockResolvedValueOnce(Response.json({ ok: true, sdCliReady: false, isolated_mode: true }))
    .mockResolvedValueOnce(Response.json({ ok: true, sdCliReady: false, isolated_mode: false }));
  vi.stubGlobal('fetch', requests);
  await expect(installDrawingRuntime(() => true)).rejects.toThrow();
  await expect(installDrawingRuntime(() => true)).rejects.toThrow();
  const allowed = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);
  await installDrawingRuntime(allowed);
  expect(requests.mock.calls.map(([url]) => url)).toEqual(Array(3).fill('/_core/models/status'));
});
