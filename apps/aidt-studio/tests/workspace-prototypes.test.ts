// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Box3, Vector3 } from 'three';
import { setLang } from '../web/i18n';
import { materializeCard } from '../web/templates';
import type { Workshop } from '../web/types';
import { exportPrototype, prototypeMesh, validParts, type PrototypePart } from '../web/prototypeScene';
import { createWorkspacePrototypes, hasWorkspacePrototypes } from '../web/workspacePrototypes';
import { open3DViewerModal, orbitDistance } from '../web/viewer3d';
import { getActiveAidtCloudPayload, injectCloudPolicyIntoSerializedBody, setActiveAidtCloudPayload } from '../web/cloudBridge';

const uiPlan = {
  title: '预约图书', subtitle: '选择取书日期', layout: 'mobile', accent: '#1564a5',
  sections: [{ title: '时间', body: '明天下午' }], cta: '立即预约',
};
const parts: PrototypePart[] = [
  { shape: 'box', size: [3, 1, 2], position: [0, 0, 0], color: '#af5128' },
  { shape: 'cylinder', size: [1, 3, 1], position: [0, 2, 0], color: '#38567a' },
];
const raster = 'data:image/jpeg;base64,/9j/2Q==';

beforeEach(() => setLang('zh'));
afterEach(() => {
  setActiveAidtCloudPayload(null);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.body.replaceChildren();
});

function canvas() {
  const ctx = {
    beginPath: vi.fn(), roundRect: vi.fn(), fill: vi.fn(), stroke: vi.fn(), fillText: vi.fn(),
    createLinearGradient: () => ({ addColorStop: vi.fn() }), fillRect: vi.fn(), translate: vi.fn(), scale: vi.fn(),
    measureText: (text: string) => ({ width: text.length * 15 }),
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(raster);
  vi.stubGlobal('Path2D', class { constructor(public path: string) {} });
  return ctx;
}

function mount(kind: 'app' | '3d-forma', fail?: 'save' | 'sync') {
  const root = document.createElement('div');
  document.body.append(root);
  let current = {
    id: 'group', title: 'workshop', steps: Array.from({ length: 6 }, () => ({ fields: {}, confirmed: false })),
    artifacts: { saved: [], drafts: [] }, engine: { lang: 'zh' },
  } as unknown as Workshop;
  let busy = false;
  const action = vi.fn(async (id: string, body: Record<string, unknown>) => {
    expect(id).toBe('group');
    const workshop = structuredClone(current);
    const step = workshop.steps[4];
    switch (body.action) {
      case 'generate_prototype_image':
        return { workshop, uiPlan };
      case 'upload_prototype_image':
        if (fail === 'save') { fail = undefined; throw new Error('稍后重试'); }
        step.selectedPrototypeId = 'ui-1';
        step.prototypeGallery = [{ id: 'ui-1', version: 1, dataUrl: String(body.dataUrl) }];
        break;
      case 'generate_prototype_3d':
        step.selectedForma3dId = 'm1';
        step.forma3dGallery = [Object.assign({ id: 'm1', version: 1, script: '', previewDataUrl: '' }, { parts })];
        break;
      case 'set_prototype_3d_preview':
        step.forma3dGallery![0].previewDataUrl = String(body.dataUrl);
        break;
      default: throw new Error('Unexpected operation');
    }
    return { workshop };
  });
  const sync = vi.fn(async (source: Workshop) => {
    if (fail === 'sync') { fail = undefined; throw new Error('同步失败'); }
    source.artifacts.saved[6] = materializeCard(source, 4, 6);
    return source;
  });
  const studio = createWorkspacePrototypes({
    current: () => current, disabled: () => busy, replace: next => { current = next; }, action, sync,
    select: vi.fn(), busy(value) { busy = value; render(); },
  });
  function render() {
    root.replaceChildren();
    studio.render(root, kind, 'modern-ui');
  }
  render();
  const submit = () => root.querySelector<HTMLButtonElement>('[data-generate-prototype]')!;
  const prompt = root.querySelector('textarea')!;
  expect(submit().disabled).toBe(true);
  prompt.value = kind === 'app' ? '手机端预约图书' : '一盏台灯';
  prompt.dispatchEvent(new Event('input'));
  const first = submit();
  first.click();
  first.click();
  return { root, action, sync, workshop: () => current };
}

test.each([0.52, 1, 1.62])('rotating a prototype keeps its bounding sphere visible at aspect %s', aspect => {
  const radius = 2.25;
  const halfHeight = 21 * Math.PI / 180;
  const halfWidth = Math.atan(Math.tan(halfHeight) * aspect);
  const angularRadius = Math.asin(radius / orbitDistance(radius, 42, aspect));
  expect(angularRadius).toBeLessThan(Math.min(halfHeight, halfWidth));
  expect(angularRadius).toBeGreaterThan(0.8 * Math.min(halfHeight, halfWidth));
});

test('needs both the project group and the host capability, regardless of URL query parameters', () => {
  expect(hasWorkspacePrototypes('group')).toBe(false);
  const frame = document.createElement('iframe');
  frame.dataset.workspacePrototypes = 'true';
  vi.stubGlobal('frameElement', frame);
  expect(hasWorkspacePrototypes(null)).toBe(false);
  expect(hasWorkspacePrototypes('group')).toBe(true);
  frame.removeAttribute('data-workspace-prototypes');
  expect(hasWorkspacePrototypes('group')).toBe(false);
});

test('uses the same model consent binding as other signed workshop actions', () => {
  const cloud = { modelId: 'workspacex-cloud', provider: 'WorkspaceX' };
  setActiveAidtCloudPayload({
    ...cloud, enabled: true, preset: 'hybrid-cn', slotId: 'chat.reasoning', selectionMode: 'explicit-user',
    explicitUserCloudConsent: true, explicitPrivacyOverride: false,
    authorizationBinding: { userId: 'alice', ...cloud },
  });
  for (const action of ['generate_prototype_image', 'generate_prototype_3d']) {
    const body = JSON.stringify({ action, iterationNote: '改变颜色' });
    expect(JSON.parse(String(injectCloudPolicyIntoSerializedBody('/api/workshops/group/steps/4/action', 'POST', body))))
      .toEqual({ ...JSON.parse(body), cloud: getActiveAidtCloudPayload() });
  }
});

test('draws and saves the UI plan, retrying a failed upload without requesting a second model run', async () => {
  const ctx = canvas();
  const view = mount('app', 'save');
  const retry = () => view.root.querySelector<HTMLButtonElement>('[role=alert] button');
  await vi.waitFor(() => expect(retry()?.textContent).toBe('重试保存'));
  retry()!.click();
  await vi.waitFor(() => expect(view.workshop().artifacts.saved[6]).toContain(raster));
  expect(view.action.mock.calls.map(([, body]) => body.action)).toEqual([
    'generate_prototype_image', 'upload_prototype_image', 'upload_prototype_image',
  ]);
  expect(view.action.mock.calls[2][1]).toMatchObject({ uiPlan, dataUrl: raster, note: '手机端预约图书' });
  expect(ctx.fillText.mock.calls.map(([text]) => text)).toContain(uiPlan.cta);
  expect(view.root.querySelector('textarea')?.value).toBe('');
});

test('persists the projected 3D preview and board ID, retrying only sync when the board write fails', async () => {
  const ctx = canvas();
  const view = mount('3d-forma', 'sync');
  expect(view.root.textContent).toContain('自助服务终端模板');
  const retry = () => view.root.querySelector<HTMLButtonElement>('[role=alert] button');
  await vi.waitFor(() => expect(retry()?.textContent).toBe('重试同步'));
  retry()!.click();
  await vi.waitFor(() => expect(view.workshop().artifacts.saved[6]).toContain('data-prototype-3d-id="m1"'));
  expect(view.sync).toHaveBeenCalledTimes(2);
  expect(view.action).toHaveBeenCalledTimes(2);
  expect(view.action.mock.calls[1][1]).toEqual({ action: 'set_prototype_3d_preview', versionId: 'm1', dataUrl: raster });
  expect(ctx.fill.mock.calls.some(([path]) => path?.path?.startsWith('M'))).toBe(true);
  expect(view.root.querySelector('.ws-prototype-models img')?.getAttribute('src')).toBe(raster);
});

test('keeps the generated mesh rotatable without WebGL, then releases the modal', () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  let frame!: FrameRequestCallback;
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frame = cb; return 1; });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  open3DViewerModal({ parts, title: '台灯' });
  const modal = document.getElementById('aidt-3d-viewer-modal')!;
  const paths = () => modal.querySelector('svg')?.innerHTML;
  const start = paths();
  expect(start).toContain('<path');
  Array.from(modal.querySelectorAll('button')).find(b => b.textContent?.includes('自动旋转'))!.click();
  for (let i = 1; i <= 4; i++) frame(i * 16);
  expect(paths()).not.toBe(start);
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  expect(modal.isConnected).toBe(false);
});

test('builds actual meshes, only accepts bounded geometry and exports binary GLB and STL', async () => {
  const mesh = prototypeMesh(parts);
  const size = new Box3().setFromObject(mesh).getSize(new Vector3());
  expect(size.toArray()).toEqual([3, 4, 2]);
  for (const invalid of [{ shape: 'script' }, { size: [0, 1, 1] }, { position: [1, NaN, 1] },
    { rotation: [361, 2, 3] }, { color: 'url(https://example.com)' }]) {
    expect(validParts([{ ...parts[0], ...invalid }])).toBe(false);
  }
  expect(validParts(Array(49).fill(parts[0]))).toBe(false);
  const stl = await exportPrototype(parts, 'stl');
  expect(stl.size).toBeGreaterThan(84);
  expect((stl.size - 84) % 50).toBe(0);
  const glb = await exportPrototype(parts, 'glb');
  const reader = new FileReader();
  const magic = new Promise(resolve => { reader.onload = () => resolve(reader.result); });
  reader.readAsText(glb.slice(0, 4));
  expect(await magic).toBe('glTF');
});

test('desktop groups switch between native and managed tools in place and can reopen saved meshes offline', async () => {
  history.replaceState(null, '', '/_aidt/index.html?groupId=desktop-group#step-5');
  // jsdom does not implement the iframe sandbox token list.
  if (!('sandbox' in HTMLIFrameElement.prototype)) {
    Object.defineProperty(HTMLIFrameElement.prototype, 'sandbox', { configurable: true, value: new Set() });
  }
  vi.stubGlobal('frameElement', document.createElement('iframe'));
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  document.body.innerHTML = '<header id="topbar"></header><aside id="engine-drawer"></aside><main id="app"></main>';
  const steps = Array.from({ length: 6 }, (_, i) => ({ confirmed: i < 4, fields: {}, notes: [], ideas: { phase: 'start' } }));
  const gallery = [{ id: 'stored', version: 1, previewDataUrl: raster, parts }];
  Object.assign(steps[4], {
    prototypeScenario: '3d-forma', selectedForma3dId: 'stored', forma3dGallery: gallery,
    forma3dOptions: [{ id: 'opt', name: 'Lamp', category: 'Design', description: 'Lamp' }],
  });
  const workshop = {
    id: 'desktop-group', title: '示例', engine: { lang: 'zh', model: 'local', port: 11434 },
    steps, artifacts: { saved: [], drafts: [] }, report: {},
  };
  const requests: Record<string, unknown>[] = [];
  vi.stubGlobal('parent', { location, postMessage(message: any, _origin: string, ports: MessagePort[]) {
    if (message.type !== 'wsx:aidt-group') return;
    const payload = JSON.parse(message.body ?? '{}');
    requests.push(payload);
    if (payload.action === 'generate_prototype_3d') {
      gallery.push({ id: 'new', version: 2, previewDataUrl: '', parts });
      Object.assign(steps[4], { selectedForma3dId: 'new' });
    }
    if (payload.action === 'set_prototype_3d_preview') gallery[1].previewDataUrl = payload.dataUrl;
    ports[0].postMessage({ status: 200, body: JSON.stringify({ ok: true, active: workshop, workshop, workshops: [] }) });
    ports[0].close();
  } });
  vi.stubGlobal('fetch', async () => Response.json({ ok: true, models: [], templates: [] }));
  const ctx = canvas();
  const target = { modelId: 'workspacex-cloud', provider: 'WorkspaceX' };
  const managed = {
    enabled: true, preset: 'hybrid-cn', slotId: 'chat.reasoning', selectionMode: 'explicit-user',
    explicitUserCloudConsent: true, explicitPrivacyOverride: false, ...target,
    authorizationBinding: { userId: 'alice', ...target },
  } as const;
  await import('../web/main');
  const native = () => document.querySelector<HTMLButtonElement>('#btn-hero-3d-open');
  const generate = () => document.querySelector<HTMLButtonElement>('[data-generate-prototype="3d-forma"]');
  await vi.waitFor(() => expect(native()).toBeTruthy());
  expect(generate()).toBeNull();
  setActiveAidtCloudPayload(managed);
  expect(native()).toBeNull();
  expect(generate()).toBeTruthy();
  const prompt = document.querySelector<HTMLTextAreaElement>('.ws-prototype textarea')!;
  prompt.value = '将灯座改成蓝色';
  prompt.dispatchEvent(new Event('input'));
  generate()!.click();
  await vi.waitFor(() => expect(document.querySelectorAll('.ws-prototype-models img')).toHaveLength(2));
  expect(requests.filter(r => r.action === 'generate_prototype_3d')).toEqual([expect.objectContaining({
    iterationNote: '将灯座改成蓝色', cloud: managed,
  })]);
  expect(requests.find(r => r.action === 'set_prototype_3d_preview')).toMatchObject({ versionId: 'new', cloud: managed });
  expect(ctx.fill).toHaveBeenCalled();
  setActiveAidtCloudPayload(null);
  expect(generate()).toBeNull();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  native()!.click();
  expect(document.querySelector('#aidt-3d-viewer-modal svg path')).toBeTruthy();
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  setActiveAidtCloudPayload({ ...managed, modelId: 'qwen-max', provider: 'DashScope',
    authorizationBinding: { userId: 'alice', modelId: 'qwen-max', provider: 'DashScope' } });
  expect(generate()).toBeNull();
  expect(native()).toBeTruthy();
}, 20_000);
