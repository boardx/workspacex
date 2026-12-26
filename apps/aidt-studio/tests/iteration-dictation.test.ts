// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { setLang } from '../web/i18n';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.body.replaceChildren();
});

test('embedded voice edits wait for the final segment, preserve typed corrections and never redraw from a failed stop', async () => {
  setLang('zh');
  history.replaceState(null, '', '/_aidt/index.html#step-5');
  const stops = vi.fn();
  let port!: MessagePort;
  vi.stubGlobal('parent', {
    location,
    postMessage(message: { type: string; action?: string }, _origin: string, ports: MessagePort[]) {
      if (message.type !== 'wsx:aidt-dictation') return;
      if (message.action === 'devices') {
        ports[0]!.postMessage({ devices: [], selected: null });
        ports[0]!.close();
      }
      if (message.action === 'start') {
        port = ports[0]!;
        port.onmessage = event => stops(event.data);
        port.postMessage({ type: 'connecting' });
      }
    },
  });
  vi.stubGlobal('scrollTo', vi.fn());
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  document.body.innerHTML = '<header id="topbar"></header><aside id="engine-drawer"></aside><main id="app"></main>';
  const steps = Array.from({ length: 6 }, () => ({ confirmed: true, fields: {}, notes: [], ideas: { phase: 'start' } }));
  Object.assign(steps[4], {
    prototypeScenario: 'storyboard',
    storyboardFrames: Array.from({ length: 6 }, (_, index) => ({ index, title: '分镜', desc: '排队取号' })),
  });
  const workshop = {
    id: 'sample', title: '测试', engine: { lang: 'zh', model: 'test', port: 11434 },
    steps, artifacts: { saved: [], drafts: [] }, report: {},
  };
  const redraw = vi.fn();
  const regenerate = vi.fn();
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.endsWith('/generate-storyboard-frame')) redraw();
    if (url.endsWith('/steps/4/action')) {
      const body = JSON.parse(String(init?.body));
      if (body.action === 'infer_storyboard_frame') regenerate(body.frameIndex, body.iterationNote);
      if (body.action === 'update_storyboard_frames') Object.assign(steps[4], { storyboardFrames: body.frames });
    }
    return Response.json({ ok: true, flux2Ready: true, models: [], workshops: [], active: workshop, workshop });
  });
  await import('../web/main');
  const button = (selector: string) => document.querySelector<HTMLButtonElement>(selector)!;
  await vi.waitFor(() => expect(button('.sb2 .proto-voice-opt-btn')).toBeTruthy());
  const tweak = button('.sb2 .proto-voice-opt-btn');
  tweak.click();
  port.postMessage({ type: 'update', addition: '放大', partialText: '文字', level: 0.2 });
  const prompt = document.querySelector<HTMLTextAreaElement>('#sb-ed-prompt')!;
  await vi.waitFor(() => expect(prompt.value).toBe('放大 文字'));
  expect(prompt.closest('details')).toBeNull();
  expect(tweak.textContent).not.toContain('文字');
  tweak.click();
  await vi.waitFor(() => expect(stops).toHaveBeenCalledWith('stop'));
  port.postMessage({ type: 'error', error: '转写中断' });
  await vi.waitFor(() => expect(document.body.textContent).toContain('转写中断'));
  expect(prompt.value).toBe('放大');
  expect(redraw).not.toHaveBeenCalled();
  port.close();

  const mic = button('.sb2 .iter-mic-btn');
  const submit = button('.sb2 .iter-actions .primary');
  const draft = document.querySelector<HTMLTextAreaElement>('.sb2 .iter-textarea')!;
  mic.click();
  port.postMessage({ type: 'update', addition: '周一', partialText: '上午', level: 0.2 });
  await vi.waitFor(() => expect(draft.value).toBe('周一 上午'));
  expect(document.querySelector('.iter-panel [role=status]')).toBeNull();
  submit.click();
  await vi.waitFor(() => expect(stops).toHaveBeenCalledTimes(2));
  port.postMessage({ type: 'error', error: '暂时离线' });
  await vi.waitFor(() => expect(submit.disabled).toBe(false));
  expect(regenerate).not.toHaveBeenCalled();
  expect(draft.value).toBe('周一');
  expect(document.querySelector('.iter-panel [role=status]')).toBeNull();
  port.close();

  mic.click();
  draft.value = '周二';
  draft.dispatchEvent(new Event('input', { bubbles: true }));
  mic.click();
  submit.click();
  submit.click();
  await vi.waitFor(() => expect(stops).toHaveBeenCalledTimes(3));
  expect(mic.disabled).toBe(true);
  expect(regenerate).not.toHaveBeenCalled();
  port.postMessage({ type: 'update', addition: '上午取号', partialText: '', level: 0 });
  port.postMessage({ type: 'finished' });
  await vi.waitFor(() => expect(regenerate).toHaveBeenCalledWith(0, '周二 上午取号'));
  expect(regenerate).toHaveBeenCalledOnce();
  port.close();
}, 20_000);
