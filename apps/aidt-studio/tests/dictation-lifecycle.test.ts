// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { setLang } from '../web/i18n';

const button = (id: string) => document.querySelector<HTMLButtonElement>(id)!;
const ports: MessagePort[] = [];
const controls = vi.fn();

afterEach(() => {
  for (const port of ports) port.close();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.body.replaceChildren();
});

test('interview survives its own redraw and a pending composer cannot lock the next step', async () => {
  setLang('zh');
  history.replaceState(null, '', '/_aidt/index.html#step-2');
  vi.stubGlobal('parent', {
    location,
    postMessage(msg: { type: string; action?: string }, _origin: string, channels: MessagePort[]) {
      if (msg.type !== 'wsx:aidt-dictation') return;
      const port = channels[0]!;
      if (msg.action === 'devices') {
        port.postMessage({ devices: [], selected: null });
        port.close();
      } else if (msg.action === 'start') {
        ports.push(port);
        const number = ports.length;
        port.onmessage = e => controls(number, e.data);
        port.postMessage({ type: 'connecting' });
      }
    },
  });
  vi.stubGlobal('scrollTo', vi.fn());
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  document.body.innerHTML = '<header id="topbar"></header><aside id="engine-drawer"></aside><main id="app"></main>';
  const steps = Array.from({ length: 6 }, () => ({ confirmed: true, fields: {}, notes: [], ideas: { phase: 'start' } }));
  const participant = { id: 'i1', interviewee: '甲', transcript: '' };
  const other = { id: 'i2', interviewee: '乙', transcript: '' };
  Object.assign(steps[1], { ready: true, activeInterviewId: 'i1', interviews: [participant, other] });
  const workshop = { id: 'w', title: '测试', engine: { lang: 'zh', model: 'test', port: 11434 },
    steps, artifacts: { saved: [], drafts: [] }, report: {} };
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.endsWith('/action')) {
      const body = JSON.parse(String(init?.body));
      if (body.action === 'save_interview_transcript') participant.transcript = body.transcript;
    }
    return Response.json({ ok: true, models: [], workshops: [], active: workshop, workshop });
  });
  await import('../web/main');
  await vi.waitFor(() => expect(button('#btn-interview-rec')).toBeTruthy());
  const remove = () => button('#btn-s2-delete-participant');
  expect(remove().disabled).toBe(false);
  button('#btn-interview-rec').click();
  expect(remove().disabled).toBe(true);
  remove().click();
  expect(document.querySelector('.modal-dialog')).toBeNull();
  ports[0]!.postMessage({ type: 'update', partialText: '临时结果', level: 0.1 });
  await vi.waitFor(() => expect(document.querySelector<HTMLTextAreaElement>('#interview-transcript')!.value).toBe('临时结果'));
  expect(button('#interview-save-badge').textContent).not.toContain('临时结果');
  button('#btn-s2-unlock-discovery').click();
  expect(button('#btn-interview-rec').textContent).toContain('停止');
  const transcript = () => document.querySelector<HTMLTextAreaElement>('#interview-transcript')!.value;
  expect(transcript()).toBe('临时结果');
  expect(button('#btn-s2-magic-quote').disabled).toBe(true);
  expect(button('#btn-s2-save-discovery').disabled).toBe(true);
  expect(participant.transcript).toBe('');
  ports[0]!.postMessage({ type: 'update', addition: '重绘后', partialText: '', level: 0.1 });
  await vi.waitFor(() => expect(transcript()).toBe('重绘后'));
  button('#btn-interview-rec').click();
  await vi.waitFor(() => expect(controls).toHaveBeenCalledWith(1, 'stop'));
  expect(button('#btn-interview-rec').disabled).toBe(true);
  expect(remove().disabled).toBe(true);
  button('#btn-interview-rec').click();
  expect(ports).toHaveLength(1);
  ports[0]!.postMessage({ type: 'update', addition: '最后一句', partialText: '', level: 0 });
  ports[0]!.postMessage({ type: 'finished' });
  await vi.waitFor(() => expect(transcript()).toBe('重绘后 最后一句'));
  await vi.waitFor(() => expect(remove().disabled).toBe(false));
  const hold = () => button('#btn-ptt').dispatchEvent(new MouseEvent('pointerdown', { button: 0 }));
  const release = () => button('#btn-ptt').dispatchEvent(new MouseEvent('pointerup'));
  const now = Date.now();
  const time = vi.spyOn(Date, 'now').mockReturnValue(now);
  hold();
  time.mockReturnValue(now + 1000);
  release();
  time.mockRestore();
  await vi.waitFor(() => expect(controls).toHaveBeenCalledWith(2, 'stop'));
  button('#btn-overview').click();
  await vi.waitFor(() => expect(button('button[data-step="0"]')).toBeTruthy());
  button('button[data-step="0"]').click();
  await vi.waitFor(() => expect(button('#btn-ptt')).toBeTruthy());
  ports[1]!.postMessage({ type: 'update', addition: '不应出现在新页面', partialText: '', level: 0 });
  ports[1]!.postMessage({ type: 'finished' });
  hold();
  expect(ports).toHaveLength(3);
  expect(document.querySelector<HTMLTextAreaElement>('#chat-input')!.value).toBe('');
  button('#btn-overview').click();
  await vi.waitFor(() => expect(controls).toHaveBeenCalledWith(3, 'cancel'));
  await vi.waitFor(() => expect(participant.transcript).toBe('重绘后 最后一句'), { timeout: 3000 });
}, 20_000);
