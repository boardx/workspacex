// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { startSenseVoiceLiveRecorder } from '../web/liveRecorder';
import { attachRecordingControl } from '../web/recordingControl';
import { confirmedVoiceInput, createVoiceAction } from '../web/voiceAction';

vi.mock('../web/liveRecorder', () => ({ startSenseVoiceLiveRecorder: vi.fn() }));
vi.mock('../web/ui', () => ({ showToast: vi.fn() }));

afterEach(() => {
  vi.clearAllMocks();
  document.body.replaceChildren();
});

function mount(input?: HTMLTextAreaElement) {
  const box = document.createElement('div');
  const submit = document.createElement('button');
  const onSpoken = vi.fn();
  const mic = createVoiceAction({ input, isCurrent: () => true, beforeStart: vi.fn(), onSpoken, lockActionsIn: box });
  if (input) box.append(input);
  box.append(mic, submit);
  document.body.append(box);
  attachRecordingControl(mic);
  function start() {
    let finish!: () => void;
    const drained = new Promise<void>(resolve => { finish = resolve; });
    vi.mocked(startSenseVoiceLiveRecorder).mockReturnValueOnce({ stop: () => drained });
    mic.click();
    return { ...vi.mocked(startSenseVoiceLiveRecorder).mock.lastCall![0], finish };
  }
  return { mic, submit, onSpoken, start, box };
}

test('a slide cannot be saved or regenerated from a provisional prompt, even while stopping', async () => {
  const prompt = document.createElement('textarea');
  prompt.value = '校园';
  const { start, submit, onSpoken, mic } = mount(prompt);
  const current = start();
  current.onText('教学楼');
  current.onPartial?.('门');
  expect(prompt.value).toBe('校园 教学楼 门');
  expect(confirmedVoiceInput(prompt)).toBe('校园 教学楼');
  expect(submit.disabled).toBe(true);
  mic.click();
  expect(submit.disabled).toBe(true);
  current.onText('门口');
  current.finish();
  await vi.waitFor(() => expect(submit.disabled).toBe(false));
  expect(prompt.value).toBe('校园 教学楼 门口');
  expect(onSpoken).toHaveBeenCalledOnce();
});

test('gallery retry uses the visible instructions, including typed corrections', async () => {
  const { start, box, mic, onSpoken } = mount();
  const first = start();
  first.onText('深蓝');
  first.onError?.('中断');
  first.finish();
  await vi.waitFor(() => expect(mic.disabled).toBe(false));
  expect(onSpoken).not.toHaveBeenCalled();
  const field = box.querySelector('textarea')!;
  expect(field.value).toBe('深蓝');
  field.value = '改成深蓝';
  const second = start();
  second.onText('增加圆角');
  mic.click();
  second.finish();
  await vi.waitFor(() => expect(onSpoken).toHaveBeenCalledWith('改成深蓝 增加圆角'));
});
