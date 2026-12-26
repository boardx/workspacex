import { afterEach, expect, test, vi } from 'vitest';
import { startSenseVoiceLiveRecorder } from '../web/activity';

afterEach(() => vi.unstubAllGlobals());

async function startMic(fetch: () => Promise<Response>, onDrainError?: (message: string) => void) {
  const track = { stop: vi.fn() };
  const processor = { connect: vi.fn(), disconnect: vi.fn(), onaudioprocess: null as null | ((ev: unknown) => void) };
  class AudioContext {
    sampleRate = 16_000;
    createMediaStreamSource() { return { connect: vi.fn() }; }
    createScriptProcessor() { return processor; }
    createGain() { return { connect: vi.fn(), gain: { value: 0 } }; }
    async close() {}
  }
  vi.stubGlobal('window', { AudioContext });
  vi.stubGlobal('localStorage', { getItem: () => null });
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [track] }) } });
  vi.stubGlobal('fetch', fetch);
  const onText = vi.fn();
  const onError = vi.fn();
  const recorder = startSenseVoiceLiveRecorder({ onText, onError, onDrainError });
  await vi.waitFor(() => expect(processor.onaudioprocess).toBeTypeOf('function'));
  const speak = () => {
    for (const level of [0.1, 0.1, 0, 0]) {
      processor.onaudioprocess!({ inputBuffer: { getChannelData: () => new Float32Array(4096).fill(level) } });
    }
  };
  return { track, speak, onText, onError, recorder };
}

test('live STT reports a missing recognizer once, then releases the microphone', async () => {
  const mic = await startMic(async () => Response.json({ error: '服务器未配置语音识别' }, { status: 503 }));
  mic.speak();
  mic.speak();
  await vi.waitFor(() => expect(mic.onError).toHaveBeenCalledWith('服务器未配置语音识别'));
  await mic.recorder.stop();
  expect(mic.onError).toHaveBeenCalledTimes(1);
  expect(mic.onText).not.toHaveBeenCalled();
  expect(mic.track.stop).toHaveBeenCalledTimes(1);
});

test('a silent fragment does not cancel the next spoken fragment', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ code: 'STT_NO_SPEECH' }, { status: 422 }))
    .mockResolvedValueOnce(Response.json({ text: '我在二号门等车' }));
  const mic = await startMic(fetch);
  mic.speak();
  mic.speak();
  await mic.recorder.stop();
  expect(mic.onError).not.toHaveBeenCalled();
  expect(mic.onText).toHaveBeenCalledWith('我在二号门等车');
  expect(mic.track.stop).toHaveBeenCalledTimes(1);
});

test('a failed final segment notifies the original stop without stopping a later recorder', async () => {
  const pending: ((response: Response) => void)[] = [];
  const onDrainError = vi.fn();
  const mic = await startMic(() => new Promise<Response>(resolve => pending.push(resolve)), onDrainError);
  mic.speak();
  mic.speak();
  const stopping = mic.recorder.stop();
  await vi.waitFor(() => expect(pending).toHaveLength(2));
  pending[0]!(Response.json({ text: '增加一个' }));
  pending[1]!(Response.json({ error: '最后一段无法识别' }, { status: 503 }));
  await stopping;
  expect(onDrainError).toHaveBeenCalledWith('最后一段无法识别');
  expect(mic.onError).not.toHaveBeenCalled();
  expect(mic.onText).toHaveBeenCalledWith('增加一个');
  expect(mic.track.stop).toHaveBeenCalledTimes(1);
});

test('bursts of speech wait for a recognizer slot and stop drains every segment in order', async () => {
  const pending: ((response: Response) => void)[] = [];
  const mic = await startMic(() => new Promise<Response>(resolve => pending.push(resolve)));
  mic.speak();
  mic.speak();
  mic.speak();
  const stopping = mic.recorder.stop();
  await vi.waitFor(() => expect(pending.length).toBeGreaterThanOrEqual(2));
  expect(pending).toHaveLength(2);
  pending[0]!(Response.json({ text: '先看车次' }));
  await vi.waitFor(() => expect(pending).toHaveLength(3));
  pending[2]!(Response.json({ text: '最后取号' }));
  pending[1]!(Response.json({ text: '再出门' }));
  await stopping;
  expect(mic.onText.mock.calls).toEqual([['先看车次'], ['再出门'], ['最后取号']]);
  expect(mic.onError).not.toHaveBeenCalled();
});
