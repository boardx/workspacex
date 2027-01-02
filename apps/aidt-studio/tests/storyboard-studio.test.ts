// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import type { StoryboardFrame } from '../web/types';
import { setLang } from '../web/i18n';

afterEach(() => {
  Reflect.deleteProperty(HTMLIFrameElement.prototype, 'sandbox');
  history.replaceState(null, '', '/');
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const button = (s: string) => document.querySelector<HTMLButtonElement>(s)!;
const field = (s: string) => document.querySelector<HTMLTextAreaElement>(s)!;
const thumb = (index: number) => document.querySelectorAll<HTMLButtonElement>('.sb2-thumb')[index];
const wait = (fn: () => void) => vi.waitFor(fn, { timeout: 8000 });
const ready = () => wait(() => expect(button('#sb2-gen-all')?.disabled).toBe(false));
function type(sel: string, text: string) {
  field(sel).value = text;
  field(sel).dispatchEvent(new Event('input', { bubbles: true }));
}

test('a hosted group can revise one story or generate exactly one, six and nine images with one consent per batch', async () => {
  setLang('zh');
  // jsdom does not implement the sandbox DOMTokenList on artifact frames.
  Object.defineProperty(HTMLIFrameElement.prototype, 'sandbox', { configurable: true, value: new Set() });
  history.replaceState(null, '', '/_aidt/index.html?groupId=group&imageService=workspace#step-5');
  vi.stubGlobal('scrollTo', vi.fn());
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  document.body.innerHTML = '<header id="topbar"></header><aside id="engine-drawer"></aside><main id="app"></main>';
  const steps = Array.from({ length: 6 }, () => ({ confirmed: true, fields: {}, notes: [], ideas: { phase: 'start' } }));
  const original = Array.from({ length: 6 }, (_, index) => ({ index, title: '分镜' + index, desc: '排队取号' }));
  const deck = {id: 'story', title: '故事板 V1（6 格）', version: 1, frames: structuredClone(original) as StoryboardFrame[]};
  const fifth = Object.assign(steps[4], {
    canConfirm: true, prototypeScenario: 'storyboard', activeStoryboardId: deck.id, storyboardFrames: deck.frames, storyboardGallery: [deck],
  });
  const workshop = { id: 'group', title: '测试', engine: {lang: 'zh', model: '', port: 11434},
    steps, artifacts: {saved: [], drafts: []}, report: {} };
  const calls: Record<string,unknown>[] = [];
  let failure = -1;
  let confirmed = '';
  const body = () => JSON.stringify({ok: true, mode: 'cloud-web', models: [], workshops: [], active: workshop, workshop});
  vi.stubGlobal('fetch', async () => new Response(body()));
  vi.stubGlobal('parent', {
    location, postMessage(msg: {type: string; path: string; body?: string}, _origin: string, ports: MessagePort[]) {
      if (msg.type !== 'wsx:aidt-group') return;
      const port = ports[0]!;
      const payload = JSON.parse(msg.body || '{}');
      if (payload.action === 'confirm_step') confirmed = payload.artifacts[0].html;
      if (payload.action === 'update_storyboard_frames') {
        fifth.storyboardFrames = deck.frames = payload.frames;
        fifth.confirmed = false;
      }
      if (payload.action === 'infer_storyboard_frame') {
        deck.frames[payload.frameIndex].desc = payload.iterationNote;
      }
      if (msg.path.endsWith('/generate-storyboard-frame')) {
        if (fifth.confirmed) {
          port.postMessage({status: 422, body: '{"error":"请先重新打开故事板"}'});
          port.close();
          return;
        }
        calls.push(payload);
        if (payload.frameIndex === failure) {
          port.postMessage({status: 502, body: '{"error":"配图服务暂不可用"}'});
          port.close();
          return;
        }
        deck.frames[payload.frameIndex].dataUrl = 'data:image/png;base64,' + btoa('test-' + calls.length);
      }
      port.postMessage({status: 200, body: body()});
      port.close();
    },
  });
  await import('../web/main');
  await ready();
  expect(button('#sb2-gen-frame').disabled).toBe(false);
  expect(document.querySelector('.sb2-adv .iter-panel')).toBeNull();
  const confirm = async (n: number, ok = true) => {
    await wait(() => expect(document.querySelector('.modal-dialog h3')?.textContent).toContain(`${n} 张`));
    button(ok ? '[data-ok]' : '[data-cancel]').click();
    await ready();
  };
  const choose = async (i: number) => {
    thumb(i).click();
    await wait(() => expect(thumb(i).getAttribute('aria-pressed')).toBe('true'));
  };
  await choose(5);
  button('#sb2-gen-frame').click();
  await wait(() => expect(document.querySelector('.modal-dialog p')?.textContent).toContain('重新打开'));
  await confirm(1, false);
  expect(fifth.confirmed).toBe(true);
  button('#sb2-gen-frame').click();
  await confirm(1);
  await wait(() => expect(calls).toHaveLength(1));
  await ready();
  expect(fifth.confirmed).toBe(false);
  calls.length = 0;
  type('#sb-ed-title', '借阅');
  type('#sb-ed-desc', '拿书');
  type('#sb-ed-prompt', '侧面');
  type('.sb2 .iter-textarea', '增加一只猫');
  await choose(2);
  expect(field('.sb2 .iter-textarea').value).toBe('');
  await choose(5);
  expect(field('.sb2 .iter-textarea').value).toBe('增加一只猫');
  button('#sb2-gen-frame').click();
  await confirm(1, false);
  expect(calls).toHaveLength(0);
  button('#sb2-gen-frame').click();
  await confirm(1);
  await wait(() => expect(calls).toHaveLength(1));
  await ready();
  expect(calls[0]).toMatchObject({frameIndex: 5, storyboardId: deck.id, totalFrames: 6, frameTitle: '借阅', frameDesc: '拿书',
    imagePrompt: '侧面', iterationNote: '增加一只猫', explicitImageConsent: true});
  expect(deck.frames.slice(0,5)).toEqual(original.slice(0,5));
  const last = deck.frames[5].dataUrl;
  type('.sb2 .iter-textarea', '换到下午');
  button('.sb2 .iter-actions .primary').click();
  await wait(() => expect(field('#sb-ed-desc').value).toBe('换到下午'));
  expect(deck.frames[5].dataUrl).toBe(last);
  expect(deck.frames.slice(0,5)).toEqual(original.slice(0,5));
  expect(calls).toHaveLength(1);
  calls.length = 0;
  for (const n of [6,9]) {
    if (n === 9) {
      button('[data-sb-count="9"]').click();
      await wait(() => expect(button('#sb2-gen-all').textContent).toContain('9 格'));
    }
    button('#sb2-gen-all').click();
    await confirm(n);
    await wait(() => expect(calls).toHaveLength(n));
    await ready();
    expect(calls.map(c => c.frameIndex)).toEqual(Array.from({length: n}, (_, i) => i));
    expect(calls.every(c => c.totalFrames === n && c.explicitImageConsent === true)).toBe(true);
    expect(calls[5].imagePrompt).toBe('侧面');
    expect(deck.frames.every(f => !!f.dataUrl)).toBe(true);
    if (n === 6) {
      calls.length = 0;
      failure = 2;
      const prior = deck.frames.map(f => f.dataUrl);
      button('#sb2-gen-all').click();
      await confirm(n);
      await wait(() => expect(document.body.textContent).toContain('配图服务暂不可用'));
      expect(calls).toHaveLength(3);
      expect(deck.frames.map(f => f.dataUrl).slice(2)).toEqual(prior.slice(2));
      failure = -1;
    }
    calls.length = 0;
  }
  button('[data-sb-count="6"]').click();
  await wait(() => expect(button('[data-cancel]')).toBeTruthy());
  button('[data-cancel]').click();
  expect(deck.frames).toHaveLength(9);
  expect(deck.frames[5].imagePrompt).toBe('侧面');
  type('#sb-ed-desc', '确认前最后一次修改');
  button('#btn-confirm-step').click();
  await wait(() => expect(confirmed).toContain('确认前最后一次修改'));
  // The request can reach the mock before the confirmation redraws the card.
  // Keep the frame's sandbox stub until that redraw has actually finished.
  await wait(() => expect(document.body.dataset.aidtBusy).toBe('0'));
  expect(confirmed).toContain('共 9 格分镜');
  expect(confirmed).not.toContain('故事板 V1（6 格）');
}, 40_000);
