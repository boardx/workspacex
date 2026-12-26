// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { setLang } from '../web/i18n';
import { attachRecordingControl } from '../web/recordingControl';
import { FacilitatorVoiceController, startPushToTalkRecording } from '../web/voice';
import { microphoneMenu, preferredMicrophoneId, refreshMicrophones } from '../web/workspaceDictation';

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.removeItem('aidt_preferred_mic_id');
  document.body.replaceChildren();
});

function mount() {
  const button = document.createElement('button');
  button.textContent = '访谈录音';
  const start = vi.fn();
  button.onclick = start;
  document.body.append(button);
  attachRecordingControl(button);
  const select = button.parentElement!.querySelector('select')!;
  return { button, start, select };
}

function choose(select: HTMLSelectElement, id: string) {
  select.value = id;
  select.dispatchEvent(new Event('change', { bubbles: true }));
}

test('standalone device discovery does not capture audio and shares the saved input with diagnostics', async () => {
  setLang('zh');
  const getUserMedia = vi.fn();
  const enumerateDevices = vi.fn(async () => [
    { deviceId: 'default', label: 'System', kind: 'audioinput' },
    { deviceId: 'cam', label: 'Camera', kind: 'videoinput' },
    { deviceId: 'usb', label: 'USB', kind: 'audioinput' },
    { deviceId: 'headset', label: '', kind: 'audioinput' },
  ]);
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia, enumerateDevices } });
  localStorage.setItem('aidt_preferred_mic_id', 'usb');
  const { button, start, select } = mount();
  attachRecordingControl(button);
  const diagnostic = microphoneMenu();
  diagnostic.id = 'mic-diag-select';
  document.body.append(diagnostic);
  await vi.waitFor(() => expect(select.value).toBe('usb'));
  expect(enumerateDevices).toHaveBeenCalledOnce();
  expect(Array.from(select.options, o => o.value)).toEqual(['', 'usb', 'headset']);
  expect(select.options[2]!.text).toContain('麦克风');
  expect(document.querySelectorAll('.recording-control')).toHaveLength(1);
  expect(document.getElementById('mic-diag-select')).toBe(diagnostic);
  expect(diagnostic.value).toBe('usb');
  choose(select, 'headset');
  expect(diagnostic.value).toBe('headset');
  expect(preferredMicrophoneId()).toBe('headset');
  choose(diagnostic, '');
  expect(select.value).toBe('');
  expect(localStorage.getItem('aidt_preferred_mic_id')).toBeNull();
  expect(getUserMedia).not.toHaveBeenCalled();
  expect(start).not.toHaveBeenCalled();
  expect(button.textContent).toBe('语音输入');
  expect(button.querySelector('svg')).not.toBeNull();
  expect(select.parentElement!.querySelector('svg')).not.toBeNull();
  button.click();
  expect(start).toHaveBeenCalledOnce();
});

test('locks the picker during capture and refreshes device labels when permission is available', async () => {
  const device = { deviceId: 'usb', kind: 'audioinput', label: '' };
  vi.stubGlobal('navigator', { mediaDevices: { enumerateDevices: async () => [device] } });
  const { select, button } = mount();
  await vi.waitFor(() => expect(select.length).toBe(2));
  button.classList.add('is-recording');
  await Promise.resolve();
  expect(select.disabled).toBe(true);
  expect(select.parentElement!.hidden).toBe(true);
  device.label = 'USB mic';
  button.classList.remove('is-recording');
  button.disabled = true;
  await Promise.resolve();
  expect(select.disabled).toBe(true);
  button.disabled = false;
  await vi.waitFor(() => expect(select.options[1]!.text).toBe('USB mic'));
  expect(select.disabled).toBe(false);
  button.dataset.recording = 'true';
  await Promise.resolve();
  expect(select.disabled).toBe(true);
  delete button.dataset.recording;
  await Promise.resolve();
  expect(select.disabled).toBe(false);
  expect(select.parentElement!.hidden).toBe(false);
});

test('standalone push-to-talk and facilitator capture both request the selected microphone', async () => {
  const denied = new DOMException('Permission denied', 'NotAllowedError');
  const getUserMedia = vi.fn().mockRejectedValue(denied);
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
  const onError = vi.fn();
  const facilitator = new FacilitatorVoiceController({ onLevel: vi.fn(), onState: vi.fn(), onError });
  localStorage.setItem('aidt_preferred_mic_id', 'usb');
  await expect(startPushToTalkRecording()).rejects.toBe(denied);
  await facilitator.start(true);
  expect(onError).toHaveBeenCalledOnce();
  expect(getUserMedia).toHaveBeenCalledTimes(2);
  for (const [constraints] of getUserMedia.mock.calls) {
    expect(constraints.audio.deviceId).toEqual({ ideal: 'usb' });
  }
  localStorage.removeItem('aidt_preferred_mic_id');
  await expect(startPushToTalkRecording()).rejects.toBe(denied);
  expect(getUserMedia.mock.lastCall![0].audio).not.toHaveProperty('deviceId');
});

test('embedded controls use the host device, ignoring stale focus refreshes after a change', async () => {
  const ports: MessagePort[] = [];
  const actions: string[] = [];
  vi.stubGlobal('parent', {
    postMessage(message: { action: string; deviceId?: string }, origin: string, channels?: MessagePort[]) {
      expect(origin).toBe(location.origin);
      actions.push(message.action);
      if (message.action === 'devices') ports.push(channels![0]!);
      if (message.action === 'select') expect(message.deviceId).toBe('usb');
    },
  });
  const { select, start } = mount();
  const other = mount().select;
  const reply = { devices: [{ deviceId: 'usb', label: 'USB' }], selected: null };
  ports[0]!.postMessage(reply);
  await vi.waitFor(() => expect(other.options.length).toBe(2));
  const refreshing = refreshMicrophones(other);
  choose(select, 'usb');
  ports[1]!.postMessage(reply);
  await refreshing;
  expect(other.value).toBe('usb');
  expect(actions).toEqual(['devices', 'devices', 'select']);
  expect(start).not.toHaveBeenCalled();
  expect(localStorage.getItem('aidt_preferred_mic_id')).toBeNull();
  ports.forEach(port => port.close());
});
