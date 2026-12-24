// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { setActiveAidtCloudPayload } from '../web/cloudBridge';
import { setLang } from '../web/i18n';

afterEach(() => {
  setActiveAidtCloudPayload(null);
  vi.unstubAllGlobals();
  location.hash = '';
  document.body.replaceChildren();
});

test('Plan A follows the workshop inference model across policy updates and cloud overrides', async () => {
  setLang('zh');
  vi.stubGlobal('parent', { postMessage: vi.fn() });
  vi.stubGlobal('scrollTo', vi.fn());
  location.hash = 'lobby';
  document.body.innerHTML = '<header id="topbar"></header><aside id="engine-drawer"></aside><main id="app"></main>';
  const model = 'qwen2.5:1.5b';
  const defaultModel = 'qwen3.5:4b';
  const workshop = {
    id: 'test', title: '测试', engine: { port: 11434, lang: 'zh', model },
    steps: Array.from({ length: 6 }, () => ({ confirmed: false })), report: {},
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(
    url.startsWith('/api/engine/status')
      ? { ok: true, activeModel: defaultModel, models: [{ name: defaultModel }, { name: model }] }
      : { ok: true, models: [], active: workshop, workshops: [] }
  )));
  await import('../web/main');
  const label = () => document.querySelector('#btn-toggle-drawer')?.textContent?.trim();
  const sync = () => window.dispatchEvent(new MessageEvent('message', {
    origin: location.origin,
    data: { type: 'wsx:model-policy-sync', preset: 'local-only', label: 'A', model: defaultModel },
  }));
  await vi.waitFor(() => expect(label()).toBe(model));
  sync();
  expect(label()).toBe(`A · ${model}`);
  const modelId = 'workspacex-cloud';
  setActiveAidtCloudPayload({
    enabled: true, preset: 'local-only', slotId: 'chat.reasoning', selectionMode: 'explicit-user',
    modelId, provider: 'WorkspaceX', explicitUserCloudConsent: true, explicitPrivacyOverride: true,
    authorizationBinding: { userId: 'test', modelId, provider: 'WorkspaceX' },
  });
  sync();
  expect(label()).toBe(`授权云模型 · ${modelId}`);
  setActiveAidtCloudPayload(null);
  expect(label()).toBe(`A · ${model}`);
}, 20_000);
