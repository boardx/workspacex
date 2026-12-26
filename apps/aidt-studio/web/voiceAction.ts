import { t } from './i18n';
import { startSenseVoiceLiveRecorder, type LiveRecorderHandle } from './liveRecorder';
import { showToast } from './ui';

export function createVoiceAction(opts: {
  beforeStart: () => void;
  isCurrent: () => boolean;
  label?: string;
  purpose?: 'image' | 'feedback';
  lockDuringRecording?: HTMLButtonElement[];
  disabled?: boolean;
  onSpoken: (text: string) => void;
}): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'ghost proto-voice-opt-btn';
  const idleLabel = opts.label || t('🎤 语音优化', '🎤 Voice Tweak');
  btn.textContent = idleLabel;
  btn.disabled = Boolean(opts.disabled);
  const feedback = opts.purpose === 'feedback';
  const idleTitle = feedback
    ? t('点击录制用户反馈，再点一次将转写内容追加到本格', 'Click to record feedback, then click again to append the transcript to this field')
    : t('点击开始语音说出这张图的修改意见，再点一次自动优化重绘', 'Click to speak tweaks for this image, click again to regenerate');
  btn.title = idleTitle;

  let recHandle: LiveRecorderHandle | null = null;
  let captured = '';
  let partial = '';
  let status = '';
  let listening = false;
  let recording = false;
  let recordingError = '';
  let locked: HTMLButtonElement[] = [];
  const current = () => btn.isConnected && opts.isCurrent();
  let recTimerId: number | null = null;
  let recStartMs = 0;

  const stopTimer = () => {
    if (recTimerId !== null) {
      window.clearInterval(recTimerId);
      recTimerId = null;
    }
  };
  const renderRecLabel = () => {
    const sec = Math.floor((Date.now() - recStartMs) / 1000);
    const mm = Math.floor(sec / 60);
    const ss = String(sec % 60).padStart(2, '0');
    if (!listening) {
      btn.textContent = status;
      return;
    }
    const preview = [captured, partial].filter(Boolean).join(' ');
    const hint = feedback ? t('停止并追加', 'Stop & append') : t('停止并优化', 'Stop & apply');
    btn.textContent = preview
      ? `${hint} · ${preview.length > 10 ? '…' : ''}${preview.slice(-10)}`
      : `${hint} · ${mm}:${ss}`;
    btn.title = preview || hint;
  };

  const finishRecording = async () => {
    if (!recording) return;
    recording = false;
    stopTimer();
    btn.disabled = true;
    btn.textContent = t('⏳ 转写中…', '⏳ Transcribing…');
    try {
      await recHandle?.stop();
    } catch {
      recordingError ||= t('录音转写中断，请重试', 'Transcription interrupted. Please retry.');
    }
    recHandle = null;
    for (const control of locked) control.disabled = false;
    locked = [];
    if (!current()) return;
    const finalText = captured.trim();
    captured = '';
    btn.classList.remove('is-recording');
    btn.disabled = false;
    btn.textContent = idleLabel;
    btn.title = idleTitle;
    if (recordingError) {
      // Preserve feedback, but never redraw an image from incomplete instructions.
      if (feedback && finalText) opts.onSpoken(finalText);
      showToast(recordingError, 'error', 6000);
    } else if (finalText) {
      if (!feedback) {
        showToast(t(`🎙 已识别语音修改：「${finalText}」—— 正在按此重绘…`, `🎙 Heard tweak: "${finalText}" — regenerating…`), 'ok', 9000);
      }
      opts.onSpoken(finalText);
    } else {
      showToast(t('未识别到语音内容，请靠近麦克风重试', 'No speech detected — please try again'), 'warn', 5000);
    }
  };

  btn.addEventListener('click', async () => {
    if (recording) return finishRecording();

    opts.beforeStart();
    captured = partial = '';
    listening = false;
    status = t('正在开启麦克风…', 'Starting microphone…');
    recordingError = '';
    recording = true;
    recStartMs = Date.now();
    locked = opts.lockDuringRecording?.filter(control => control !== btn && !control.disabled) ?? [];
    for (const control of locked) control.disabled = true;
    btn.classList.add('is-recording');
    renderRecLabel();
    recTimerId = window.setInterval(() => {
      if (current()) renderRecLabel();
      else void finishRecording();
    }, 500);
    recHandle = startSenseVoiceLiveRecorder({
      owner: btn,
      onStatus: (message, active) => {
        listening = active;
        status = message;
        if (recording) renderRecLabel();
      },
      onPartial: text => {
        partial = text;
        if (recording) renderRecLabel();
      },
      onText: (chunk) => {
        const clean = chunk.trim();
        if (clean) {
          captured = captured ? `${captured}，${clean}` : clean;
          if (recording) renderRecLabel();
        }
      },
      onError: (errMsg) => {
        // A terminal error may arrive while the user's stop is still draining.
        recordingError = errMsg || t('麦克风录音启动失败', 'Microphone failed to start');
        void finishRecording();
      },
      onDrainError: message => { recordingError = message; },
    });
  });

  return btn;
}
