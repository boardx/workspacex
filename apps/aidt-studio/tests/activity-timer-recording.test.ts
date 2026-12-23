// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { openActivityTimerModal } from '../web/activity';
import { setLang } from '../web/i18n';

const button = (name: string) => document.querySelector<HTMLButtonElement>(`#act-btn-${name}`)!;
const status = () => document.querySelector('#act-rec-status')!;

function openTimer(silentPrefixSeconds = 0) {
  setLang('zh');
  const getUserMedia = vi.fn();
  const track = { enabled: true, stop: vi.fn() };
  const stream = { getTracks: () => [track] };
  const close = vi.fn().mockResolvedValue(undefined);
  const fallback = vi.fn();
  const processor = { connect: vi.fn(), disconnect: vi.fn(), onaudioprocess: null as null | ((ev: unknown) => void) };
  class AudioContext {
    sampleRate = 16_000;
    createMediaStreamSource() { return { connect: vi.fn() }; }
    createScriptProcessor() { return processor; }
    createGain() { return { connect: vi.fn(), gain: { value: 0 } }; }
    close = close;
  }
  let grant!: (value: typeof stream) => void;
  let deny!: (error: Error) => void;
  const permission = new Promise<typeof stream>((resolve, reject) => { grant = resolve; deny = reject; });
  getUserMedia.mockReturnValueOnce(permission).mockResolvedValue(stream);
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
  vi.stubGlobal('AudioContext', AudioContext);
  vi.stubGlobal('SpeechRecognition', fallback);
  const onSummarize = vi.fn(async (transcript: string) => transcript);
  openActivityTimerModal({
    stepIndex: 3, silentPrefixSeconds, existingPhotos: [],
    onUploadPhoto: async () => [], onSummarize,
  });
  return { grant: () => grant(stream), deny, track, close, getUserMedia, fallback, processor, onSummarize };
}

afterEach(() => {
  button('done')?.click();
  vi.unstubAllGlobals();
});

test('pausing before permission resolves releases the late stream and resume can start again', async () => {
  const mic = openTimer();
  button('pause').click();
  mic.grant();
  await Promise.resolve();
  expect(status().textContent).toContain('已暂停');
  expect(status().classList.contains('is-recording')).toBe(false);
  expect(mic.track.stop).toHaveBeenCalledOnce();
  expect(mic.close).toHaveBeenCalledOnce();
  button('pause').click();
  await Promise.resolve();
  expect(mic.getUserMedia).toHaveBeenCalledTimes(2);
  expect(status().classList.contains('is-recording')).toBe(true);
});

test('pause disables an active audio track, resume restores it and finish releases it', async () => {
  const mic = openTimer();
  mic.grant();
  await Promise.resolve();
  button('pause').click();
  expect(mic.track.enabled).toBe(false);
  button('pause').click();
  expect(mic.track.enabled).toBe(true);
  expect(mic.getUserMedia).toHaveBeenCalledOnce();
  button('finish').click();
  expect(mic.track.stop).toHaveBeenCalledOnce();
});

test('a stale permission grant cannot replace the active microphone after a quick resume', async () => {
  const mic = openTimer();
  const resumed = { enabled: true, stop: vi.fn() };
  mic.getUserMedia.mockResolvedValueOnce({ getTracks: () => [resumed] });
  button('pause').click();
  button('pause').click();
  await Promise.resolve();
  mic.grant();
  await Promise.resolve();
  expect(mic.track.stop).toHaveBeenCalledOnce();
  expect(resumed.stop).not.toHaveBeenCalled();
  button('finish').click();
  expect(resumed.stop).toHaveBeenCalledOnce();
});

test('denying the microphone keeps manual notes available without fallback recognition', async () => {
  const mic = openTimer();
  mic.deny(new DOMException('denied', 'NotAllowedError'));
  await Promise.resolve();
  expect(mic.fallback).not.toHaveBeenCalled();
  expect(status().textContent).toContain('未获麦克风权限');
  expect(status().classList.contains('is-recording')).toBe(false);
  expect(mic.close).toHaveBeenCalledOnce();
});

test('finish releases the mic immediately while still waiting for the last transcription', async () => {
  const mic = openTimer();
  let complete!: (r: Response) => void;
  const request = new Promise<Response>(resolve => { complete = resolve; });
  vi.stubGlobal('fetch', vi.fn(() => request));
  mic.grant();
  await Promise.resolve();
  for (let i = 0; i < 2; i++) {
    mic.processor.onaudioprocess!({ inputBuffer: { getChannelData: () => new Float32Array(4096).fill(0.1) } });
  }
  button('finish').click();
  expect(mic.track.stop).toHaveBeenCalledOnce();
  expect(mic.onSummarize).not.toHaveBeenCalled();
  complete(Response.json({ text: '最后一句' }));
  await vi.waitFor(() => expect(mic.onSummarize).toHaveBeenCalledOnce());
  expect(mic.onSummarize.mock.calls[0]?.[0]).toBe('最后一句');
});

test.each(['pause', 'finish'])('late microphone failure after %s cannot start another recorder', async action => {
  const mic = openTimer();
  button(action).click();
  mic.deny(new Error('device unavailable'));
  await Promise.resolve();
  expect(mic.fallback).not.toHaveBeenCalled();
  expect(status().classList.contains('is-recording')).toBe(false);
  expect(mic.close).toHaveBeenCalledOnce();
});

test('resuming the sketch phase keeps the microphone off and shows the sketch countdown', () => {
  const mic = openTimer(480);
  button('pause').click();
  button('pause').click();
  expect(status().textContent).toContain('静默速写');
  expect(status().classList.contains('is-recording')).toBe(false);
  expect(mic.getUserMedia).not.toHaveBeenCalled();
});
