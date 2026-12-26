import { t } from './i18n';
import { appendSpeech, InlineTranscript } from './inlineTranscript';
import { startSenseVoiceLiveRecorder, type LiveRecorderHandle } from './liveRecorder';
import { setRecordingState } from './recordingControl';
import { showToast } from './ui';

const activeDrafts = new WeakMap<HTMLTextAreaElement, InlineTranscript>();

export function confirmedVoiceInput(field: HTMLTextAreaElement) {
  return activeDrafts.get(field)?.committed ?? field.value;
}

export function createVoiceAction(opts: {
  beforeStart: () => void;
  isCurrent: () => boolean;
  input?: HTMLTextAreaElement;
  purpose?: 'image' | 'feedback';
  lockDuringRecording?: HTMLButtonElement[];
  lockActionsIn?: HTMLElement;
  disabled?: boolean;
  onSpoken: (text: string) => void;
}): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'proto-voice-opt-btn';
  btn.disabled = Boolean(opts.disabled);
  const feedback = opts.purpose === 'feedback';
  btn.title = feedback
    ? t('语音输入用户反馈', 'Dictate user feedback')
    : t('语音输入修改意见，停止后按意见重绘', 'Dictate changes. Stop to redraw.');

  // The UI and 3D galleries do not have a prompt editor until the user starts dictation.
  const field = opts.input ?? document.createElement('textarea');
  if (!opts.input) {
    field.className = 'voice-tweak-input';
    field.rows = 2;
    field.placeholder = t('说出修改意见…', 'Describe your changes…');
    field.setAttribute('aria-label', t('修改意见', 'Changes'));
  }
  const current = () => btn.isConnected && opts.isCurrent();
  let recorder: LiveRecorderHandle | undefined;
  let draft: InlineTranscript | undefined;
  let captured = '';
  let error = '';
  let locked: HTMLButtonElement[] = [];
  const detached = new MutationObserver(() => { if (!current()) void finish(); });
  field.addEventListener('input', () => draft?.edit(field.value));

  async function finish() {
    if (!recorder) return;
    const session = recorder;
    recorder = undefined;
    detached.disconnect();
    btn.disabled = true;
    setRecordingState(btn, true, t('转写中…', 'Transcribing…'));
    try {
      await session.stop();
    } catch {
      error ||= t('录音转写中断，请重试', 'Transcription interrupted. Please retry.');
    }
    for (const control of locked) control.disabled = false;
    locked = [];
    draft?.partial('', field);
    draft = undefined;
    activeDrafts.delete(field);
    if (!feedback) field.readOnly = false;
    // Persist final speech (including any confirmed before a later STT error) in the staged feedback draft.
    if (feedback && current() && captured) field.dispatchEvent(new Event('input'));
    if (!current()) return;
    btn.disabled = false;
    setRecordingState(btn, false);
    if (error) {
      // Keep confirmed input, but never regenerate an image from incomplete instructions.
      showToast(error, 'error', 6000);
    } else if (captured) {
      opts.onSpoken(opts.input ? captured : field.value.trim());
    } else {
      showToast(t('未识别到语音内容，请靠近麦克风重试', 'No speech detected — please try again'), 'warn');
    }
  }

  btn.addEventListener('click', () => {
    if (recorder) return void finish();
    opts.beforeStart();
    if (!opts.input) btn.closest('.recording-control')?.before(field);
    const details = field.closest('details');
    if (details) details.open = true;
    draft = new InlineTranscript(field.value);
    activeDrafts.set(field, draft);
    if (!feedback) field.readOnly = true;
    captured = error = '';
    const actions = opts.lockActionsIn
      ? Array.from(opts.lockActionsIn.querySelectorAll('button'))
      : opts.lockDuringRecording ?? [];
    locked = actions.filter(control => control !== btn && !control.disabled);
    for (const control of locked) control.disabled = true;
    setRecordingState(btn, true);
    detached.observe(document.body, { childList: true, subtree: true });
    recorder = startSenseVoiceLiveRecorder({
      owner: btn,
      onPartial: text => { if (current()) draft?.partial(text, field); },
      onText: chunk => {
        if (!current()) return;
        captured = appendSpeech(captured, chunk);
        draft?.commit(chunk, field);
      },
      onError: message => {
        error = message || t('麦克风录音启动失败', 'Microphone failed to start');
        void finish();
      },
      onDrainError: message => { error = message; },
    });
  });

  return btn;
}
