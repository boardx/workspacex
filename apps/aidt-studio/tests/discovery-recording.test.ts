// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { setLang } from '../web/i18n';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  location.hash = '';
});

test('the discovery card pauses both file pickers until quote analysis succeeds or fails', async () => {
  setLang('zh');
  vi.stubGlobal('scrollTo', vi.fn());
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  document.body.innerHTML = '<header id="topbar"></header><aside id="engine-drawer"></aside><main id="app"></main>';
  location.hash = 'step-2';

  const steps = Array.from({ length: 6 }, () => ({ fields: {}, notes: [], ideas: { phase: 'start' } }));
  Object.assign(steps[1], {
    ready: true, activeInterviewId: 'i1',
    interviews: [{ id: 'i1', interviewee: '示例', transcript: '我得再确认一次。', behavior: '已有观察' }],
  });
  const workshop = {
    id: 'demo', title: '测试', engine: { lang: 'zh', model: 'test', port: 11434 },
    steps, artifacts: { saved: [], drafts: [] }, report: {},
  };
  let complete!: (res: Response) => void;
  const stt = vi.fn(() => Response.json({ text: '再次确认' }));
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/action') && JSON.parse(String(init?.body)).action === 'suggest_quote_hint') {
      return new Promise<Response>(resolve => { complete = resolve; });
    }
    if (url.endsWith('/voice/stt')) return stt();
    return Response.json({ ok: true, models: [], workshops: [], active: workshop, workshop });
  }));
  await import('../web/main');
  const magic = () => document.querySelector<HTMLButtonElement>('#btn-s2-magic-quote')!;
  const upload = (label: string) => document.querySelector<HTMLButtonElement>(`button[aria-label$="${label}"]`)!;
  const pick = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
  await vi.waitFor(() => expect(magic()).toBeTruthy());
  for (const result of [Response.json({ quote: '确认一次' }), Response.json({ error: 'failed' }, { status: 503 })]) {
    magic().click();
    for (const label of ['用户引言', '学生的观察']) {
      expect(upload(label).disabled).toBe(true);
      upload(label).click();
    }
    expect(pick).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('分析结束后即可上传引言和观察录音');
    complete(result);
    await vi.waitFor(() => expect(magic().disabled).toBe(false));
    expect(document.body.textContent).not.toContain('分析结束后即可上传引言和观察录音');
    expect(upload('用户引言').disabled).toBe(false);
    expect(upload('学生的观察').disabled).toBe(false);
  }
  const button = upload('学生的观察');
  button.click();
  expect(pick).toHaveBeenCalledOnce();
  const input = button.parentElement!.querySelector('input')!;
  Object.defineProperty(input, 'files', { value: [new File(['sample'], 'observation.wav', { type: 'audio/wav' })] });
  input.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(document.querySelector<HTMLTextAreaElement>('#s2-obs-input')!.value).toBe('已有观察\n再次确认'));
  expect(stt).toHaveBeenCalledOnce();
  expect(document.querySelector<HTMLTextAreaElement>('#s2-quote-input')!.value).toBe('');
}, 20_000);
