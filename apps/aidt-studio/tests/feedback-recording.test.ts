// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { setLang } from '../web/i18n';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  location.hash = '';
});

test('feedback appends recognized segments once after a later STT error and waits for queued speech', async () => {
  setLang('zh');
  vi.stubGlobal('scrollTo', vi.fn());
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  document.body.innerHTML = '<header id="topbar"></header><aside id="engine-drawer"></aside><main id="app"></main>';
  location.hash = 'step-6';
  const steps = Array.from({ length: 6 }, () => ({ fields: {}, notes: [], ideas: { phase: 'start' } }));
  Object.assign(steps[5], { fields: { 测试目标: '新生能否找到主页' } });
  const workshop = {
    id: 'test', title: '测试', engine: { lang: 'zh', model: 'test', port: 11434 },
    steps, artifacts: { saved: [], drafts: [] }, report: {},
  };
  const pending: ((res: Response) => void)[] = [];
  vi.stubGlobal('fetch', async (url: string) => url.endsWith('/voice/stt')
    ? new Promise<Response>(resolve => pending.push(resolve))
    : Response.json({ ok: true, models: [], workshops: [], active: workshop, workshop }));
  await import('../web/main');
  const cell = () => document.querySelector<HTMLElement>('.dschool-quad-grid .q-pos')!;
  await vi.waitFor(() => expect(cell()).toBeTruthy());
  const btn = cell().querySelector<HTMLButtonElement>('.proto-voice-opt-btn')!;
  const field = cell().querySelector('textarea')!;
  field.value = '原记录';
  field.dispatchEvent(new Event('input'));
  const processor = { connect: vi.fn(), disconnect: vi.fn(), onaudioprocess: null as null | ((ev: unknown) => void) };
  vi.stubGlobal('AudioContext', class {
    sampleRate = 16_000;
    createMediaStreamSource() { return { connect: vi.fn() }; }
    createScriptProcessor() { return processor; }
    createGain() { return { connect: vi.fn(), gain: { value: 0 } }; }
    async close() {}
  });
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) } });
  const actions = [...document.querySelectorAll<HTMLButtonElement>('.dschool-loop-bar button')];
  expect(actions).toHaveLength(3);
  expect(actions.map(action => action.id)).toEqual(expect.arrayContaining(['save-test-feedback', 'test-revert']));
  expect(actions.find(action => action.id === 'test-revert')?.hidden).toBe(false);
  btn.click();
  expect(actions.every(action => action.disabled)).toBe(true);
  await vi.waitFor(() => expect(processor.onaudioprocess).toBeTypeOf('function'));
  for (let i = 0; i < 3; i++) {
    for (const level of [0.1, 0.1, 0, 0]) {
      processor.onaudioprocess!({ inputBuffer: { getChannelData: () => new Float32Array(4096).fill(level) } });
    }
  }
  await vi.waitFor(() => expect(pending).toHaveLength(2));
  pending[0]!(Response.json({ text: '好找' }));
  await vi.waitFor(() => expect(pending).toHaveLength(3));
  pending[1]!(Response.json({ error: '暂时不可用' }, { status: 503 }));
  await vi.waitFor(() => expect(processor.disconnect).toHaveBeenCalledOnce());
  expect(btn.disabled).toBe(true);
  expect(actions.every(action => action.disabled)).toBe(true);
  expect(field.value).toBe('原记录 好找');
  pending[2]!(Response.json({ text: '好用' }));
  await vi.waitFor(() => expect(btn.disabled).toBe(false));
  expect(actions.every(action => !action.disabled)).toBe(true);
  expect(field.value).toBe('原记录 好找 好用');
  expect(document.body.textContent).toContain('暂时不可用');
}, 20_000);
