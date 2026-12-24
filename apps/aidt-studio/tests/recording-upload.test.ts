// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { openActivityTimerModal, transcribeAudioFile } from '../web/activity';
import { setLang } from '../web/i18n';
import { createRecordingInputs } from '../web/recordingInput';

function selectRecording() {
  const input = document.querySelector<HTMLInputElement>('#act-audio-input')!;
  const file = new File(['recording'], 'group.wav', { type: 'audio/wav' });
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  input.dispatchEvent(new Event('change'));
}

const button = (action: string) => document.querySelector<HTMLButtonElement>('#act-btn-' + action)!;
const transcript = () => document.querySelector<HTMLTextAreaElement>('#act-transcript')!.value;

afterEach(() => {
  button('done')?.click();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

test('without a mic, wait for the uploaded discussion, append once and only then allow summarizing', async () => {
  setLang('zh');
  vi.stubGlobal('navigator', {});
  let resolve!: (r: Response) => void;
  const fetch = vi.fn(() => new Promise<Response>(r => { resolve = r; }));
  vi.stubGlobal('fetch', fetch);
  const onSummarize = vi.fn(async (text: string) => text);
  const onSaveTranscript = vi.fn(async () => {});
  openActivityTimerModal({
    stepIndex: 3, initialTranscript: '已有记录', existingPhotos: [],
    onUploadPhoto: async () => [], onSaveTranscript, onSummarize,
  });
  selectRecording();
  selectRecording();
  expect(button('finish').disabled).toBe(true);
  button('finish').click();
  expect(onSummarize).not.toHaveBeenCalled();
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  expect(fetch).toHaveBeenCalledWith('/api/voice/stt', expect.objectContaining({
    method: 'POST', body: JSON.stringify({ audioBase64: 'data:audio/wav;base64,cmVjb3JkaW5n', lang: 'zh' }),
  }));
  resolve(Response.json({ text: '分享新的点子' }));
  await vi.waitFor(() => expect(button('finish').disabled).toBe(false));
  expect(transcript()).toBe('已有记录\n分享新的点子');
  expect(onSaveTranscript).toHaveBeenCalledWith(transcript());
  button('finish').click();
  await vi.waitFor(() => expect(onSummarize).toHaveBeenCalledOnce());
  expect(onSummarize.mock.calls[0][0]).toBe(transcript());
});

test('an upload started during silent sketching never requests microphone access or writes to another project', async () => {
  const getUserMedia = vi.fn();
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
  let current = true;
  const onSaveTranscript = vi.fn();
  vi.stubGlobal('fetch', vi.fn(async () => {
    current = false;
    return Response.json({ text: '旧项目' });
  }));
  openActivityTimerModal({
    stepIndex: 3, silentPrefixSeconds: 480, existingPhotos: [], isCurrent: () => current,
    onUploadPhoto: async () => [], onSummarize: async () => '', onSaveTranscript,
  });
  selectRecording();
  await vi.waitFor(() => expect(current).toBe(false));
  expect(getUserMedia).not.toHaveBeenCalled();
  expect(onSaveTranscript).not.toHaveBeenCalled();
  expect(transcript()).toBe('');
});

test('rejects oversize recordings before reading and never uses an error or blank response as speech', async () => {
  setLang('en');
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  await expect(transcribeAudioFile({ size: 45 * 1024 * 1024 + 1 } as File)).rejects.toThrow('45 MB');
  expect(fetch).not.toHaveBeenCalled();
  const file = new File(['audio'], 'audio.wav');
  fetch.mockResolvedValueOnce(Response.json({ ok: false, text: 'error', error: 'Unavailable' }));
  await expect(transcribeAudioFile(file)).rejects.toThrow('Unavailable');
  fetch.mockResolvedValueOnce(Response.json({ text: ' ' }));
  await expect(transcribeAudioFile(file)).rejects.toThrow('No clear speech');
});

test('normalizes stereo audio to 16 kHz PCM16 mono and sends through the embedded STT route', async () => {
  setLang('en');
  const close = vi.fn(async () => {});
  vi.stubGlobal('AudioContext', class {
    close = close;
    async decodeAudioData() {
      return {
        length: 6, sampleRate: 48000, numberOfChannels: 2,
        getChannelData: (channel: number) => new Float32Array([1, 1, 1, channel ? -1 : 1, 1, channel ? 1 : -1]),
      };
    }
  });
  vi.stubGlobal('__AIDT_API_BASE__', '/_aidt/api');
  const fetch = vi.fn(async (_url: string, _opts: RequestInit) => Response.json({ text: '  Hello  ' }));
  vi.stubGlobal('fetch', fetch);
  const file = { size: 1024, arrayBuffer: async () => new ArrayBuffer(1024) } as File;
  expect(await transcribeAudioFile(file)).toBe('Hello');
  expect(close).toHaveBeenCalledOnce();
  const [url, init] = fetch.mock.calls[0];
  expect(url).toBe('/_aidt/api/voice/stt');
  const { lang, audioBase64 } = JSON.parse(String(init.body));
  expect(lang).toBe('en');
  const bytes = Uint8Array.from(atob(audioBase64.split(',')[1]), ch => ch.charCodeAt(0));
  const data = new DataView(bytes.buffer);
  expect(data.getUint16(22, true)).toBe(1);
  expect(data.getUint32(24, true)).toBe(16000);
  expect(data.getUint16(34, true)).toBe(16);
  expect(data.getUint32(40, true)).toBe(4);
  expect(data.getInt16(44, true)).toBe(32767);
  expect(data.getInt16(46, true)).toBe(10922);
});

test('recording inputs lock the card during STT and append only to the selected field without submitting', async () => {
  setLang('zh');
  let resolve!: (response: Response) => void;
  const fetch = vi.fn(() => new Promise<Response>(r => { resolve = r; }));
  vi.stubGlobal('fetch', fetch);
  const save = document.createElement('button');
  const onSave = vi.fn();
  save.onclick = onSave;
  const mic = document.createElement('button');
  const quote = document.createElement('textarea');
  const observation = document.createElement('textarea');
  const onInput = vi.fn();
  observation.oninput = onInput;
  const upload = createRecordingInputs(() => true, [save]);
  const first = upload(quote, '用户引言');
  const second = upload(observation, '学生的观察', mic);
  document.body.append(save, mic, quote, first, observation, second);
  const file = new File(['audio'], 'notes.wav', { type: 'audio/wav' });
  const input = second.querySelector('input')!;
  Object.defineProperty(input, 'files', { value: [file] });
  input.dispatchEvent(new Event('change'));
  input.dispatchEvent(new Event('change'));
  expect(save.disabled && mic.disabled && first.querySelector('button')!.disabled).toBe(true);
  save.click();
  observation.value = '现场记录';
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  resolve(Response.json({ text: '她反复查看收购单' }));
  await vi.waitFor(() => expect(save.disabled).toBe(false));
  expect(quote.value).toBe('');
  expect(observation.value).toBe('现场记录\n她反复查看收购单');
  expect(onInput).toHaveBeenCalledOnce();
  expect(onSave).not.toHaveBeenCalled();
});

test.each(['switch', 'replace'])('discard a field recording after a project switch or DOM replacement (%s)', async (change) => {
  let current = true;
  const target = document.createElement('textarea');
  const replacement = document.createElement('textarea');
  const field = createRecordingInputs(() => current, [])(target, 'Feedback');
  document.body.append(field, target);
  vi.stubGlobal('fetch', vi.fn(async () => {
    if (change === 'switch') current = false;
    else target.replaceWith(replacement);
    return Response.json({ text: 'old feedback' });
  }));
  const input = field.querySelector('input')!;
  Object.defineProperty(input, 'files', { value: [new File(['audio'], 'test.wav')] });
  input.dispatchEvent(new Event('change'));
  expect(field.querySelector('button')!.disabled).toBe(true);
  await vi.waitFor(() => expect(field.querySelector('button')!.disabled).toBe(false));
  expect(target.value).toBe('');
  expect(replacement.value).toBe('');
});

test('a failed send restores the recording transcript in the replacement composer and respects newer drafts', async () => {
  setLang('zh');
  vi.stubGlobal('scrollTo', vi.fn());
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  document.body.innerHTML = '<header id="topbar"></header><aside id="engine-drawer"></aside><main id="app"></main>';
  location.hash = 'step-1';
  const workshop = {
    id: 'demo', title: '测试', engine: { lang: 'zh', model: 'test', port: 11434 },
    steps: Array.from({ length: 6 }, () => ({ fields: {}, notes: [], ideas: { phase: 'start' } })),
    artifacts: { saved: [], drafts: [] }, report: {},
  };
  const other = { ...workshop, id: 'other', title: '另一个项目', updatedAt: new Date().toISOString(), confirmedCount: 0 };
  let fail!: () => void;
  const messages = vi.fn(() => new Promise<Response>(resolve => {
    fail = () => resolve(Response.json({ error: 'send failed' }, { status: 503 }));
  }));
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.endsWith('/message')) return messages();
    if (url.endsWith('/voice/stt')) return Response.json({ text: '我们想访谈果农' });
    const active = url.includes('/workshops/other') ? other : workshop;
    return Response.json({ ok: true, models: [], workshops: [other], active, workshop: active });
  }));
  await import('../web/main');
  const input = () => document.querySelector<HTMLTextAreaElement>('#chat-input')!;
  const send = () => document.querySelector<HTMLButtonElement>('#btn-send')!.click();
  await vi.waitFor(() => expect(input()).toBeTruthy());
  const audio = document.querySelector<HTMLInputElement>('#composer-audio-input')!;
  Object.defineProperty(audio, 'files', { value: [new File(['recording'], 'voice.wav')] });
  audio.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(input().value).toBe('我们想访谈果农'));
  const original = input();
  send();
  expect(input()).not.toBe(original);
  expect(input().value).toBe('');
  fail();
  await vi.waitFor(() => expect(input().value).toBe('我们想访谈果农'));
  send();
  expect(messages).toHaveBeenCalledTimes(2);
  input().value = '稍后补充的内容';
  input().dispatchEvent(new Event('input'));
  fail();
  await vi.waitFor(() => expect(input().disabled).toBe(false));
  expect(input().value).toBe('稍后补充的内容');
  send();
  expect(messages).toHaveBeenCalledTimes(3);
  window.dispatchEvent(new MessageEvent('message', {
    origin: location.origin, data: { type: 'workspacex:aidt:navigate', view: 'workshop' },
  }));
  await vi.waitFor(() => expect(document.querySelector('[data-enter-ws="other"]')).toBeTruthy());
  document.querySelector<HTMLButtonElement>('[data-enter-ws="other"]')!.click();
  await vi.waitFor(() => expect(document.querySelector('#app [data-step="0"]')).toBeTruthy());
  document.querySelector<HTMLButtonElement>('#app [data-step="0"]')!.click();
  await vi.waitFor(() => expect(input()?.disabled).toBe(true));
  fail();
  await vi.waitFor(() => expect(input().disabled).toBe(false));
  expect(input().value).toBe('');
  location.hash = '';
}, 20_000);
