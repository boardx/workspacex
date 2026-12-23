// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { openActivityTimerModal, transcribeAudioFile } from '../web/activity';
import { setLang } from '../web/i18n';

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
