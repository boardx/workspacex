import { hasWorkspaceHost, startWorkspaceDictation } from './workspaceDictation';
import { startPushToTalkRecording, type PushToTalkSession } from './voice';
import { showToast } from './ui';
import { isEn, t } from './i18n';

export let pttState: 'idle' | 'recording' | 'transcribing' = 'idle';

interface Recording {
  draft: string;
  confirmed: string;
  started: number;
  pointerId?: number;
  mode: 'holding' | 'locked' | 'cancel' | 'transcribing';
  stream?: ReturnType<typeof startWorkspaceDictation>;
  local?: PushToTalkSession;
  timer?: number;
}

function transcript({ draft, confirmed }: Recording, partial = '') {
  const speech = [confirmed, partial].filter(Boolean).join(' ').trim();
  if (!speech) return draft;
  return draft + (draft && !/\s$/.test(draft) ? ' ' : '') + speech;
}

/** One composer owns the microphone and its provisional text until the next render. */
export function bindComposerDictation(
  appEl: HTMLElement,
  input: HTMLTextAreaElement,
  { busy, stopSpeaking, formatVoiceState, api, submit }: {
    busy: () => boolean;
    stopSpeaking: () => void;
    formatVoiceState: () => string;
    api: <T>(url: string, options: RequestInit) => Promise<T>;
    submit: () => Promise<void>;
  },
) {
  const button = appEl.querySelector<HTMLButtonElement>('#btn-ptt')!;
  const label = button.querySelector<HTMLElement>('.ptt-btn-label')!;
  const idleLabel = label.textContent ?? '';
  const idleTitle = button.title;
  const cancelButton = appEl.querySelector<HTMLButtonElement>('#btn-ptt-cancel')!;
  const send = appEl.querySelector<HTMLButtonElement>('#btn-send')!;
  const upload = appEl.querySelector<HTMLElement>('.composer-upload')!;
  const device = appEl.querySelector<HTMLElement>('.ptt-device');
  const meter = appEl.querySelector<HTMLElement>('.ptt-meter')!;
  const time = meter.querySelector<HTMLElement>('#ptt-time')!;
  const bars = meter.querySelectorAll<HTMLElement>('.ptt-bars i');
  const voiceState = appEl.querySelector<HTMLElement>('#voice-state-text');
  const removeImage = appEl.querySelectorAll<HTMLButtonElement>('.btn-remove-staged-img');
  let active: Recording | undefined;
  let disposed = false;

  function updateUi() {
    const mode = active?.mode;
    pttState = mode === 'transcribing' ? 'transcribing' : mode ? 'recording' : 'idle';
    input.readOnly = !!active;
    send.disabled = !!active || input.disabled;
    removeImage.forEach(btn => { btn.disabled = !!active; });
    cancelButton.hidden = meter.hidden = !active;
    upload.hidden = !!active;
    if (device) device.hidden = !!active;
    button.disabled = input.disabled || mode === 'transcribing';
    button.classList.toggle('is-recording', mode === 'holding' || mode === 'locked');
    button.classList.toggle('is-cancel', mode === 'cancel');
    button.classList.toggle('is-transcribing', mode === 'transcribing');
    switch (mode) {
      case 'locked': label.textContent = t('停止并发送', 'Stop & send'); break;
      case 'holding': label.textContent = t('松开发送', 'Release to send'); break;
      case 'cancel': label.textContent = t('松开取消', 'Release to cancel'); break;
      case 'transcribing': label.textContent = t('识别中…', 'Transcribing…'); break;
      default: label.textContent = idleLabel;
    }
    button.title = active ? label.textContent : idleTitle;
    if (voiceState) voiceState.textContent = formatVoiceState();
  }

  // Partial results are a preview only. Never feed them back into the saved draft.
  function preview(value: string) {
    if (input.value === value) return;
    input.value = value;
    input.scrollTop = input.scrollHeight;
  }

  function reset(recording: Recording, value: string) {
    // Cancelling the port also resolves stop(). Invalidate this run before either can resume.
    active = undefined;
    clearInterval(recording.timer);
    recording.stream?.cancel();
    recording.local?.cancel();
    preview(value);
    updateUi();
  }

  function cancel() {
    if (active) reset(active, active.draft);
  }

  function fail(recording: Recording, message: string) {
    if (active !== recording) return;
    reset(recording, transcript(recording));
    showToast(message, 'error');
  }

  async function finish(recording: Recording) {
    if (recording.mode === 'transcribing') return;
    if (recording.mode === 'cancel' || (!recording.stream && !recording.local)) return cancel();
    if (Date.now() - recording.started < 250) {
      cancel();
      showToast(t('说话时间太短，请再试一次', 'Recording too short, please try again'), 'warn');
      return;
    }

    clearInterval(recording.timer);
    recording.mode = 'transcribing';
    updateUi();
    try {
      if (recording.stream) {
        await recording.stream.stop();
      } else if (recording.local) {
        const { wavBase64 } = await recording.local.stopAndEncode();
        if (active !== recording) return;
        const data = await api<{ text?: string }>('/api/voice/transcribe', {
          method: 'POST',
          body: JSON.stringify({ audioBase64: wavBase64, lang: isEn() ? 'en' : 'zh' }),
        });
        recording.confirmed = data?.text?.trim() || '';
      }
    } catch (err) {
      fail(recording, (err as Error).message || t('语音识别失败，请重试', 'Voice transcription failed'));
      return;
    }
    if (active !== recording) return;
    reset(recording, transcript(recording));
    if (!recording.confirmed.trim()) {
      showToast(t('未识别到清晰语音，请靠近麦克风重试', 'No clear speech detected — please try again'), 'warn');
      return;
    }
    await submit();
  }

  async function start(pointer?: PointerEvent) {
    if (disposed || busy() || input.disabled || button.disabled) return;
    if (active) {
      if (active.mode === 'locked') await finish(active);
      return;
    }
    if (pointer) {
      try { button.setPointerCapture(pointer.pointerId); } catch {}
    }
    const recording: Recording = {
      draft: input.value, confirmed: '', started: Date.now(),
      mode: pointer ? 'holding' : 'locked', pointerId: pointer?.pointerId,
    };
    active = recording;
    stopSpeaking();
    updateUi();
    time.textContent = '0:00';
    recording.timer = window.setInterval(() => {
      const sec = Math.floor((Date.now() - recording.started) / 1000);
      time.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    }, 1000);
    const onLevel = (level: number) => {
      if (active !== recording) return;
      bars.forEach((bar, i) => {
        const height = Math.max(0.18, Math.min(1, level * (0.7 + (i % 3) * 0.25) + 0.12));
        bar.style.transform = `scaleY(${height.toFixed(2)})`;
      });
    };
    onLevel(0);
    try {
      if (hasWorkspaceHost()) {
        recording.stream = startWorkspaceDictation({
          owner: button, onLevel,
          onStatus: message => {
            if (active === recording && voiceState && recording.mode !== 'transcribing') voiceState.textContent = message;
          },
          onText: text => { recording.confirmed = [recording.confirmed, text].filter(Boolean).join(' '); },
          // Every update delivers addition first, then the current (possibly empty) partial.
          onPartial: text => {
            if (active === recording) preview(transcript(recording, text));
          },
          onError: message => fail(recording, message),
        });
      } else {
        const session = await startPushToTalkRecording(onLevel);
        if (active === recording) recording.local = session;
        else session.cancel();
      }
    } catch (err) {
      fail(recording, (err as Error).message || t('无法访问麦克风，请检查系统权限', 'Microphone permission denied'));
    }
  }

  function holding(event: PointerEvent) {
    if (!active || active.pointerId !== event.pointerId) return;
    if (active.mode === 'holding' || active.mode === 'cancel') return active;
  }

  function shouldCancel({ clientX: x, clientY: y }: PointerEvent) {
    // Pointer capture routes releases over Cancel back to the mic, even inside its touch tolerance.
    const target = cancelButton.getBoundingClientRect();
    if (target.width && x >= target.left && x <= target.right && y >= target.top && y <= target.bottom) return true;
    const r = button.getBoundingClientRect();
    const pad = 48;
    return x < r.left - pad || x > r.right + pad || y < r.top - pad || y > r.bottom + pad;
  }

  button.disabled ||= input.disabled;
  button.addEventListener('pointerdown', event => {
    if (event.button !== 0 || event.isPrimary === false) return;
    event.preventDefault();
    void start(event);
  });
  button.addEventListener('pointermove', event => {
    const recording = holding(event);
    if (!recording) return;
    const mode = shouldCancel(event) ? 'cancel' : 'holding';
    if (recording.mode !== mode) {
      recording.mode = mode;
      updateUi();
    }
  });
  button.addEventListener('pointerup', event => {
    const recording = holding(event);
    if (!recording) return;
    if (recording.mode === 'cancel' || shouldCancel(event)) return cancel();
    if (Date.now() - recording.started < 500) {
      recording.mode = 'locked';
      updateUi();
    } else {
      void finish(recording);
    }
  });
  button.addEventListener('pointercancel', event => { if (holding(event)) cancel(); });
  button.addEventListener('contextmenu', event => event.preventDefault());
  button.addEventListener('click', event => {
    if (event.detail === 0) void start(); // keyboard or assistive activation only
  });
  cancelButton.addEventListener('click', cancel);
  const onKey = (event: KeyboardEvent) => {
    if (active && event.key === 'Escape' && !event.isComposing && !event.defaultPrevented) {
      event.preventDefault();
      cancel();
    }
  };
  document.addEventListener('keydown', onKey);

  return () => {
    disposed = true;
    document.removeEventListener('keydown', onKey);
    // render() reads this value into the old step's draft immediately after disposal.
    if (active) reset(active, active.mode === 'cancel' ? active.draft : transcript(active));
  };
}
