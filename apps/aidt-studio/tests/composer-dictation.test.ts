// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest';
import { setLang } from '../web/i18n';

const button = (id: string) => document.querySelector<HTMLButtonElement>(id)!;
const input = () => document.querySelector<HTMLTextAreaElement>('#chat-input')!;
const messages = vi.fn();
const controls = vi.fn();
const selectDevice = vi.fn();
const ports: MessagePort[] = [];

beforeAll(async () => {
  setLang('zh');
  history.replaceState(null, '', '/_aidt/index.html#step-1');
  vi.stubGlobal('parent', {
    location,
    postMessage(msg: { type: string; action?: string; deviceId?: string }, _origin: string, channels: MessagePort[]) {
      if (msg.type !== 'wsx:aidt-dictation') return;
      if (msg.action === 'devices') {
        channels[0]!.postMessage({ devices: [{ deviceId: 'usb', label: 'USB Mic' }], selected: null });
        channels[0]!.close();
      } else if (msg.action === 'select') {
        selectDevice(msg.deviceId);
      } else if (msg.action === 'start') {
        const port = channels[0]!;
        ports.push(port);
        port.onmessage = event => controls(event.data);
        port.postMessage({ type: 'connecting' });
      }
    },
  });
  vi.stubGlobal('scrollTo', vi.fn());
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  document.body.innerHTML = '<header id="topbar"></header><aside id="engine-drawer"></aside><main id="app"></main>';
  const workshop = {
    id: 'demo', title: '测试', engine: { lang: 'zh', model: 'test', port: 11434 },
    steps: Array.from({ length: 6 }, () => ({ fields: {}, notes: [], ideas: { phase: 'start' } })),
    artifacts: { saved: [], drafts: [] }, report: {},
  };
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.endsWith('/message')) messages(JSON.parse(String(init?.body)).message);
    return Response.json({ ok: true, vision: true, models: [], workshops: [], active: workshop, workshop });
  });
  await import('../web/main');
  await vi.waitFor(() => expect(button('#btn-ptt')).toBeTruthy());
}, 20_000);

afterEach(() => {
  button('#btn-ptt-cancel')?.click();
  for (const port of ports.splice(0)) port.close();
  messages.mockClear();
  controls.mockClear();
});

afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.body.replaceChildren();
});

function start(draft: string) {
  input().value = draft;
  input().dispatchEvent(new Event('input', { bubbles: true }));
  const now = Date.now();
  const clickMic = (at: number) => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(at);
    try {
      button('#btn-ptt').dispatchEvent(new MouseEvent('pointerdown', { button: 0, bubbles: true }));
      button('#btn-ptt').dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
    } finally {
      clock.mockRestore();
    }
  };
  clickMic(now);
  const port = ports.at(-1)!;
  return {
    port,
    update: (addition: string, partialText: string) => port.postMessage({ type: 'update', addition, partialText, level: 0.2 }),
    stop: () => clickMic(now + 1_000),
  };
}

test('the mic selector and both upload actions work without starting a recording', async () => {
  const mic = document.querySelector<HTMLSelectElement>('.ptt-control .aidt-microphone')!;
  await vi.waitFor(() => expect(mic.options.length).toBe(2));
  mic.dispatchEvent(new MouseEvent('pointerdown', { button: 0, bubbles: true }));
  mic.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
  mic.value = 'usb';
  mic.dispatchEvent(new Event('change'));
  expect(selectDevice).toHaveBeenCalledWith('usb');
  const upload = button('#btn-composer-upload');
  for (const kind of ['image', 'audio']) {
    const picker = document.querySelector<HTMLInputElement>(`#composer-${kind}-input`)!;
    const choose = vi.spyOn(picker, 'click');
    upload.click();
    expect(upload.getAttribute('aria-expanded')).toBe('true');
    button(`#btn-composer-${kind}`).click();
    expect(choose).toHaveBeenCalledOnce();
    expect(upload.getAttribute('aria-expanded')).toBe('false');
  }
  expect(ports).toHaveLength(0);
});

test('shows interim speech in the composer only and cancels back to the exact draft without sending', async () => {
  const recording = start('第一行\n原稿');
  expect(document.querySelector('#ptt-hud')).toBeNull();
  expect(button('#btn-ptt-cancel').hidden).toBe(false);
  recording.update('', '目标');
  await vi.waitFor(() => expect(input().value).toBe('第一行\n原稿 目标'));
  recording.update('目标用户', '果农');
  await vi.waitFor(() => expect(input().value).toBe('第一行\n原稿 目标用户 果农'));
  input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  button('#btn-send').click();
  button('#btn-ptt-cancel').click();
  await vi.waitFor(() => expect(controls).toHaveBeenCalledWith('cancel'));
  expect(input().value).toBe('第一行\n原稿');
  expect(button('#btn-send').disabled).toBe(false);
  expect(messages).not.toHaveBeenCalled();
});

test('Escape during finalization cancels the pending send and ignores late speech', async () => {
  const recording = start('  草稿\n');
  recording.update('已识别', '暂存');
  recording.stop();
  await vi.waitFor(() => expect(controls).toHaveBeenCalledWith('stop'));
  expect(button('#btn-ptt-cancel').hidden).toBe(false);
  input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  recording.update('迟到的结果', '');
  recording.port.postMessage({ type: 'finished' });
  await vi.waitFor(() => expect(controls).toHaveBeenCalledWith('cancel'));
  expect(input().value).toBe('  草稿\n');
  expect(messages).not.toHaveBeenCalled();
});

test('releasing a held pointer over Cancel wins over the mic touch tolerance', async () => {
  const mic = button('#btn-ptt');
  const cancel = button('#btn-ptt-cancel');
  input().value = '原稿';
  mic.dispatchEvent(new MouseEvent('pointerdown', { clientX: 140, clientY: 12 }));
  const started = Date.now();
  ports.at(-1)!.postMessage({ type: 'update', addition: '不发送', partialText: '', level: 0 });
  await vi.waitFor(() => expect(input().value).toBe('原稿 不发送'));
  const micRect = vi.spyOn(mic, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 0, 108, 34));
  const cancelRect = vi.spyOn(cancel, 'getBoundingClientRect').mockReturnValue(new DOMRect(24, 0, 68, 34));
  const clock = vi.spyOn(Date, 'now').mockReturnValue(started + 600);
  try {
    mic.dispatchEvent(new MouseEvent('pointerup', { clientX: 60, clientY: 12 }));
  } finally {
    clock.mockRestore();
    micRect.mockRestore();
    cancelRect.mockRestore();
  }
  await vi.waitFor(() => expect(controls).toHaveBeenCalledWith('cancel'));
  expect(controls).not.toHaveBeenCalledWith('stop');
  expect(input().value).toBe('原稿');
  expect(messages).not.toHaveBeenCalled();
});

test('connection failure preserves confirmed words once and discards interim speech', async () => {
  const recording = start('草稿');
  recording.update('确认', '待确认');
  await vi.waitFor(() => expect(input().value).toBe('草稿 确认 待确认'));
  recording.port.postMessage({ type: 'error', error: '连接中断' });
  await vi.waitFor(() => expect(input().value).toBe('草稿 确认'));
  expect(messages).not.toHaveBeenCalled();
});

test('stopping waits for the final words and sends the combined draft only once', async () => {
  const recording = start('本次讨论');
  recording.update('目标', '节');
  recording.stop();
  await vi.waitFor(() => expect(controls).toHaveBeenCalledWith('stop'));
  expect(messages).not.toHaveBeenCalled();
  recording.update('节省时间', '');
  recording.port.postMessage({ type: 'finished' });
  await vi.waitFor(() => expect(messages).toHaveBeenCalledWith('本次讨论 目标 节省时间'));
  await vi.waitFor(() => expect(input().disabled).toBe(false));
  expect(messages).toHaveBeenCalledOnce();
  expect(input().value).toBe('');
});
