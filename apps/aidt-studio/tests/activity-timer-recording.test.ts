// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { openActivityTimerModal, recoverActivityTranscript } from '../web/activity';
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
  document.querySelector<HTMLButtonElement>('#mic-diag-close')?.click();
  button('done')?.click();
  vi.unstubAllGlobals();
});

test('a microphone test waits for the final discussion words, then drains separately before resume', async () => {
  setLang('zh');
  const streams: MessagePort[] = [];
  const stops = vi.fn();
  let selected = '';
  vi.stubGlobal('parent', {
    postMessage(message: { type: string; action: string; deviceId: string }, _origin: string, ports: MessagePort[]) {
      if (message.type !== 'wsx:aidt-dictation') return;
      if (message.action === 'select') { selected = message.deviceId; return; }
      const port = ports[0]!;
      if (message.action === 'devices') {
        port.postMessage({ devices: [{ deviceId: 'external', label: 'USB' }], selected });
        port.close();
      } else if (message.action === 'start') {
        streams.push(port);
        port.onmessage = event => stops(event.data);
        port.postMessage({ type: 'update', level: 0.1, partialText: '' });
      }
    },
  });
  const onSaveTranscript = vi.fn(async () => {});
  const onSummarize = vi.fn(async (text: string) => text);
  const onStopVoice = vi.fn();
  openActivityTimerModal({
    stepIndex: 0, existingPhotos: [], onUploadPhoto: async () => [],
    onStopVoice, onSaveTranscript, onSummarize,
  });
  await vi.waitFor(() => expect(streams).toHaveLength(1));
  button('mic-diag').click();
  await vi.waitFor(() => expect(stops).toHaveBeenCalledWith('stop'));
  expect(onStopVoice).toHaveBeenCalledOnce();
  expect(document.getElementById('mic-diag-overlay')).toBeNull();
  expect(button('pause').disabled).toBe(true);
  streams[0]!.postMessage({ type: 'update', addition: '暂停前的末句', partialText: '', level: 0 });
  streams[0]!.postMessage({ type: 'finished' });
  const selector = () => document.querySelector<HTMLSelectElement>('#mic-diag-select')!;
  await vi.waitFor(() => expect(selector()?.options.length).toBe(2));
  selector().value = 'external';
  selector().dispatchEvent(new Event('change'));
  expect(selected).toBe('external');
  document.getElementById('mic-diag-start')!.click();
  expect(streams).toHaveLength(2);
  streams[1]!.postMessage({ type: 'update', addition: '测试一二三', partialText: '', level: 0.3 });
  await vi.waitFor(() => expect(document.getElementById('mic-diag-report')!.textContent).toBe('测试一二三'));
  document.getElementById('mic-diag-close')!.click();
  expect(button('pause').textContent).toContain('继续计时');
  button('pause').click();
  await vi.waitFor(() => expect(stops).toHaveBeenCalledTimes(2));
  expect(streams).toHaveLength(2);
  streams[1]!.postMessage({ type: 'update', addition: '测试尾句', partialText: '', level: 0 });
  streams[1]!.postMessage({ type: 'finished' });
  await vi.waitFor(() => expect(streams).toHaveLength(3));
  button('finish').click();
  streams[2]!.postMessage({ type: 'update', addition: '继续讨论', partialText: '', level: 0 });
  streams[2]!.postMessage({ type: 'finished' });
  await vi.waitFor(() => expect(onSummarize).toHaveBeenCalledOnce());
  expect(onSummarize.mock.calls[0]?.[0]).toBe('暂停前的末句\n继续讨论');
  expect(JSON.stringify(onSaveTranscript.mock.calls)).not.toContain('测试');
  streams.forEach(port => port.close());
});

test('only recovers an unarchived discussion, excluding every past round and interview mirror', () => {
  const saved = {
    activityLogs: ['第一轮\n讨论', '第二轮讨论'].map(transcript => ({
      id: transcript, title: '讨论', transcript, durationSeconds: 10, summary: '总结',
    })),
    interviewTranscript: '当前受访者',
    interviews: [{
      id: 'a', index: 1, interviewee: '甲', transcript: '另一位受访者',
      quoteOptions: [], selectedQuote: '', context: '',
    }],
  };
  for (const liveTranscript of ['  ', '第一轮\r\n讨论 ', '第二轮讨论', '当前受访者', '另一位受访者']) {
    expect(recoverActivityTranscript({ ...saved, liveTranscript })).toBe('');
  }
  expect(recoverActivityTranscript({ ...saved, liveTranscript: ' 新的未归档讨论 ' })).toBe('新的未归档讨论');
});

test.each([0, 480])('upload entry restores saved notes without a mic, narration or empty save (silent prefix %i)', async silentPrefixSeconds => {
  setLang('zh');
  const getUserMedia = vi.fn();
  const onSpeakReminder = vi.fn();
  const onSaveTranscript = vi.fn(async () => {});
  const onSummarize = vi.fn(async (transcript: string) => transcript);
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ text: '补充方案' })));
  openActivityTimerModal({
    stepIndex: 3, startPaused: true, silentPrefixSeconds, initialTranscript: '此前讨论',
    startVoicePrompt: '开始', endVoicePrompt: '结束', onSpeakReminder, existingPhotos: [],
    onUploadPhoto: async () => [], onSaveTranscript, onSummarize,
  });
  const notes = document.querySelector<HTMLTextAreaElement>('#act-transcript')!;
  expect(notes.value).toBe('此前讨论');
  expect(status().textContent).toContain('已暂停');
  expect(button('pause').textContent).toContain('继续计时');
  expect(onSaveTranscript).not.toHaveBeenCalled();
  const input = document.querySelector<HTMLInputElement>('#act-audio-input')!;
  Object.defineProperty(input, 'files', { value: [new File(['audio'], 'round.wav')] });
  input.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(button('finish').disabled).toBe(false));
  expect(notes.value).toBe('此前讨论\n补充方案');
  expect(onSaveTranscript).toHaveBeenCalledWith(notes.value);
  expect(onSummarize).not.toHaveBeenCalled();
  button('finish').click();
  await vi.waitFor(() => expect(onSummarize).toHaveBeenCalledOnce());
  expect(onSummarize.mock.calls[0][0]).toBe(notes.value);
  expect(onSaveTranscript).toHaveBeenCalledOnce();
  expect(onSpeakReminder).not.toHaveBeenCalled();
  expect(getUserMedia).not.toHaveBeenCalled();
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

test.each([true, false])('a completed recording updates both statuses and reflects aiPowered=%s', async aiPowered => {
  setLang('zh');
  openActivityTimerModal({
    stepIndex: 3, startPaused: true, existingPhotos: [], initialTranscript: '现场讨论',
    onUploadPhoto: async () => [],
    onSummarize: async () => ({ summary: '本轮内容', aiPowered }),
  });
  button('finish').click();
  await vi.waitFor(() => expect(button('done').hidden).toBe(false));
  expect(status().textContent).not.toContain('正在生成');
  expect(status().textContent).toContain(aiPowered ? '已生成总结' : '已保存录音摘录');
  expect(button('finish').textContent).toBe(status().textContent?.trim());
  const summary = document.querySelector('.activity-summary-head')!.textContent!;
  expect(summary.includes('仅录音摘录')).toBe(!aiPowered);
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
