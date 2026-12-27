// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { openActivityTimerModal, type ActivityModalOptions } from '../web/activity';
import { setLang } from '../web/i18n';

const el = (name: string) => document.querySelector<HTMLElement>('#act-' + name)!;
const button = (name: string) => el('btn-' + name) as HTMLButtonElement;
const photo = (name: string) => ({ id: name, name, dataUrl: 'data:image/png;base64,AAAA' });
function open(options: Partial<ActivityModalOptions> = {}) {
  setLang('zh');
  const summary = vi.fn(async (_text: string, _duration: number, _title: string, _progress?: unknown, _ids?: string[]) => 'ok');
  openActivityTimerModal({
    stepIndex: 3, startPaused: true, existingPhotos: [], onUploadPhoto: async () => [], onSummarize: summary,
    ...options,
  });
  return summary;
}
function upload(...names: string[]) {
  const input = el('photo-input') as HTMLInputElement;
  const files = names.map(name => new File(['test'], name, { type: 'image/png' }));
  Object.defineProperty(input, 'files', { configurable: true, value: files });
  input.dispatchEvent(new Event('change'));
}
afterEach(() => {
  button('done')?.click();
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

test('coalesced callbacks count active time across a pause without a late mic start on timeout', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const now = vi.spyOn(performance, 'now').mockReturnValue(0);
  const start = vi.fn();
  const summary = open({ startPaused: false, silentPrefixSeconds: 480, durationSeconds: 1080, onBeforeStartRecording: start });
  now.mockReturnValue(100_700);
  button('pause').click();
  expect(el('clock').textContent).toBe('16:20');
  expect(el('hud-badge').textContent).toContain('06:20');
  now.mockReturnValue(200_700);
  button('pause').click();
  now.mockReturnValue(201_000);
  await vi.advanceTimersByTimeAsync(1000);
  expect(el('clock').textContent).toBe('16:19');
  now.mockReturnValue(1_200_000);
  await vi.advanceTimersByTimeAsync(1000);
  expect(summary).toHaveBeenCalledOnce();
  expect(summary.mock.calls[0]![1]).toBe(1080);
  expect(start).not.toHaveBeenCalled();
});

test('adding a minute clears both final countdown indicators', () => {
  open({ stepIndex: 0, durationSeconds: 30 });
  expect(el('photo-card').classList.contains('is-highlighted')).toBe(true);
  button('add-min').click();
  expect(el('clock').textContent).toBe('01:30');
  expect(el('photo-card').classList.contains('is-highlighted')).toBe(false);
  expect(el('foot-hint').textContent).not.toContain('30');
});

test('pausing stops voice guidance and explains that a silent microphone stays off', () => {
  const stop = vi.fn();
  open({ startPaused: false, silentPrefixSeconds: 480, startVoicePrompt: '速写', onStopVoice: stop });
  button('pause').click();
  expect(stop).toHaveBeenCalledOnce();
  expect(el('rec-label').textContent).toContain('麦克风仍关闭');
});

test('finish immediately locks timer controls, including early share, before awaiting callbacks', async () => {
  const summary = open({ startPaused: false, silentPrefixSeconds: 480 });
  button('finish').click();
  expect(button('start-share-now').hidden).toBe(true);
  for (const id of ['pause', 'finish', 'add-min']) expect(button(id).disabled).toBe(true);
  button('finish').click();
  await vi.waitFor(() => expect(summary).toHaveBeenCalledOnce());
});

test('retry saves only the latest notes without duplicate writes', async () => {
  vi.useFakeTimers();
  const save = vi.fn().mockRejectedValueOnce(Error('offline')).mockResolvedValue(undefined);
  open({ stepIndex: 2, onSaveTranscript: save });
  const notes = el('transcript') as HTMLTextAreaElement;
  notes.value = '访谈';
  notes.dispatchEvent(new Event('input'));
  await vi.advanceTimersByTimeAsync(1000);
  expect(button('retry-save').hidden).toBe(false);
  notes.value = '访谈原话';
  notes.dispatchEvent(new Event('input'));
  button('retry-save').click();
  await vi.advanceTimersByTimeAsync(1500);
  expect(save.mock.calls).toEqual([['访谈'], ['访谈原话']]);
  expect(button('retry-save').hidden).toBe(true);
});

test('all queued files are in the same round even if the first upload is slow', async () => {
  let release!: () => void;
  const slow = new Promise<void>(resolve => { release = resolve; });
  const names: string[] = [];
  const summary = open({ stepIndex: 4, onUploadPhoto: async file => {
    await slow;
    names.push(file.name);
    return names.map(photo);
  } });
  upload('a.png');
  upload('b.png');
  button('finish').click();
  await Promise.resolve();
  expect(summary).not.toHaveBeenCalled();
  expect(el('photo-dropzone').getAttribute('aria-disabled')).toBe('true');
  release();
  await vi.waitFor(() => expect(summary).toHaveBeenCalledOnce());
  expect(summary.mock.calls[0]![4]).toEqual(['a.png', 'b.png']);
});

test('Done, Close and Escape cannot discard queued photos added after summarizing', async () => {
  let release!: () => void;
  const slow = new Promise<void>(resolve => { release = resolve; });
  const names: string[] = [];
  const summary = open({ stepIndex: 4, onUploadPhoto: async file => {
    if (!names.length) await slow;
    names.push(file.name);
    return names.map(photo);
  } });
  button('finish').click();
  await vi.waitFor(() => expect(button('done').hidden).toBe(false));
  upload('first.png', 'second.png', 'third.png');
  await Promise.resolve();
  button('done').click();
  button('close')?.click();
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  expect(button('done')?.disabled).toBe(true);
  expect(button('close')?.disabled).toBe(true);
  release();
  await vi.waitFor(() => expect(button('done').disabled).toBe(false));
  expect(button('close').disabled).toBe(false);
  expect(names).toEqual(['first.png', 'second.png', 'third.png']);
  expect(summary).toHaveBeenCalledOnce();
  expect(summary.mock.calls[0]![4]).toEqual([]);
  button('done').click();
  expect(document.getElementById('activity-timer-overlay')).toBeNull();
});

test('timeout offers a failed-photo review and retries only the missing file', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const now = vi.spyOn(performance, 'now').mockReturnValue(0);
  const files = vi.fn().mockResolvedValueOnce([photo('a.png')]).mockRejectedValueOnce(Error('断网'))
    .mockResolvedValueOnce([photo('a.png'), photo('b.png')]);
  const summary = open({ stepIndex: 5, startPaused: false, durationSeconds: 30, silentPrefixSeconds: 10, onUploadPhoto: files });
  upload('a.png', 'b.png');
  now.mockReturnValue(31_000);
  await vi.advanceTimersByTimeAsync(1000);
  expect(summary).not.toHaveBeenCalled();
  expect(button('retry-photos').hidden).toBe(false);
  expect(el('photo-status').textContent).toContain('b.png');
  button('retry-photos').click();
  button('finish').click();
  await vi.advanceTimersByTimeAsync(1);
  expect(files.mock.calls.map(call => call[0].name)).toEqual(['a.png', 'b.png', 'b.png']);
  expect(summary.mock.calls[0]![4]).toEqual(['a.png', 'b.png']);
});

test('photo removal can be cancelled and a stale confirmation cannot change a frozen round', async () => {
  const remove = vi.fn(async () => []);
  open({ existingPhotos: [photo('便签.png')], onDeletePhoto: remove });
  const del = document.querySelector<HTMLButtonElement>('[data-act-del-photo]')!;
  del.click();
  expect(document.querySelector('.modal-dialog')?.textContent).toContain('便签.png');
  document.querySelector<HTMLButtonElement>('[data-cancel]')!.click();
  await Promise.resolve();
  expect(remove).not.toHaveBeenCalled();
  del.click();
  button('finish').click();
  document.querySelector<HTMLButtonElement>('[data-ok]')!.click();
  await Promise.resolve();
  expect(remove).not.toHaveBeenCalled();
});

test('preview has a keyboard target, a readable name, and the original image', () => {
  open({ existingPhotos: [photo('草图.png')] });
  const btn = document.querySelector<HTMLButtonElement>('button[data-act-preview]')!;
  expect(btn.getAttribute('aria-label')).toContain('草图.png');
  expect(btn.tabIndex).toBe(0);
  expect(btn.querySelector('img')?.getAttribute('src')).toBe(photo('草图.png').dataUrl);
});

test('Tab stays in the timer and closing restores the launcher', () => {
  const trigger = document.createElement('button');
  document.body.append(trigger);
  trigger.focus();
  open({ startPaused: false, silentPrefixSeconds: 480 });
  expect(document.activeElement?.getAttribute('role')).toBe('dialog');
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true }));
  expect(document.activeElement).toBe(el('photo-dropzone'));
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
  expect(document.activeElement).toBe(button('mic-diag'));
  button('done').click();
  expect(document.activeElement).toBe(trigger);
});
