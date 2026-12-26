import { hasWorkspaceHost, microphoneMenu, startWorkspaceDictation } from './workspaceDictation';
import { startPushToTalkRecording, type PushToTalkSession } from './voice';
import { showToast } from './ui';
import { isEn, t } from './i18n';

export let pttState: 'idle' | 'recording' | 'transcribing' = 'idle';

/** One composer owns the microphone, pending transcript and HUD timer until the next render. */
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
  // Push-to-Talk button (Hold to speak -> Release to transcribe & send to facilitator)
  const pttBtn = appEl.querySelector('#btn-ptt') as HTMLButtonElement | null;
  const pttHud = appEl.querySelector('#ptt-hud') as HTMLElement | null;
  const pttHudTime = appEl.querySelector('#ptt-hud-time') as HTMLElement | null;
  const pttHudTip = appEl.querySelector('#ptt-hud-tip') as HTMLElement | null;
  const pttHudBars = appEl.querySelector('#ptt-hud-bars') as HTMLElement | null;
  const pttHudCancel = appEl.querySelector('#ptt-hud-cancel') as HTMLButtonElement | null;
  if (pttBtn && pttHud) {
    if (hasWorkspaceHost()) pttBtn.after(microphoneMenu());
    let live: ReturnType<typeof startWorkspaceDictation> | null = null;
    let disposed = false;
    let confirmed = '';
    let failed = false;
    let pttSession: PushToTalkSession | null = null;
    let pttHolding = false;
    let pttLocked = false;
    let pttCancelled = false;
    let pttStartMs = 0;
    let pttTick: number | null = null;

    const pttLabelEl = pttBtn.querySelector('.ptt-btn-label') as HTMLElement | null;
    const setPttUi = (mode: 'idle' | 'recording' | 'locked' | 'cancel' | 'transcribing') => {
      pttBtn.classList.toggle('is-recording', mode === 'recording' || mode === 'locked');
      pttBtn.classList.toggle('is-cancel', mode === 'cancel');
      pttBtn.classList.toggle('is-transcribing', mode === 'transcribing');
      pttHud.hidden = mode === 'idle';
      pttHud.classList.toggle('is-cancel', mode === 'cancel');
      pttHud.classList.toggle('is-transcribing', mode === 'transcribing');
      if (pttHudCancel) pttHudCancel.hidden = mode === 'transcribing';
      if (pttLabelEl) {
        if (mode === 'locked') pttLabelEl.textContent = `⏹ ${t('停止并发送', 'Stop & Send')}`;
        else if (mode === 'recording') pttLabelEl.textContent = t('松开或再点发送', 'Release / Click to Send');
        else if (mode === 'cancel') pttLabelEl.textContent = t('松开取消', 'Release to Cancel');
        else if (mode === 'transcribing') pttLabelEl.textContent = t('识别中…', 'Transcribing…');
        else pttLabelEl.textContent = `🎙 ${t('语音说话', 'Voice')}`;
      }
      if (pttHudTip) {
        if (mode === 'cancel') pttHudTip.textContent = t('✕ 松开即可取消发送', '✕ Release to cancel');
        else if (mode === 'transcribing') pttHudTip.textContent = t('正在识别语音…', 'Transcribing voice…');
        else if (mode === 'locked') pttHudTip.textContent = t('正在连续录音 · 再次点击按钮停止并发送', 'Continuous recording · Click button again to send');
        else pttHudTip.textContent = t('单击保持连续录音 · 长按松开发送', 'Click for hands-free · Hold & release to send');
      }
      const stEl = document.getElementById('voice-state-text');
      if (stEl) stEl.textContent = formatVoiceState();
    };

    const stopPttTick = () => {
      if (pttTick !== null) {
        clearInterval(pttTick);
        pttTick = null;
      }
    };

    const finishRecording = async (forceCancel = false) => {
      pttHolding = false;
      pttLocked = false;
      stopPttTick();
      const sess = pttSession;
      pttSession = null;

      const stream = live;
      // Keep the port cancellable through the last ASR frame.
      if (forceCancel || pttCancelled) live = null;
      if (forceCancel || pttCancelled || (!sess && !stream)) {
        stream?.cancel();
        sess?.cancel();
        pttState = 'idle';
        setPttUi('idle');
        return;
      }

      const elapsed = Date.now() - pttStartMs;
      if (elapsed < 250) {
        live = null;
        stream?.cancel();
        sess?.cancel();
        pttState = 'idle';
        setPttUi('idle');
        showToast(t('说话时间太短，请再试一次', 'Recording too short, please try again'), 'warn');
        return;
      }

      pttState = 'transcribing';
      setPttUi('transcribing');
      try {
        let text = '';
        if (stream) {
          await stream.stop();
          live = null;
          if (disposed || failed) return;
          text = confirmed.trim();
        } else if (sess) {
          const { wavBase64 } = await sess.stopAndEncode();
          if (disposed) return;
          const data = await api<{ text?: string }>('/api/voice/transcribe', {
            method: 'POST',
            body: JSON.stringify({ audioBase64: wavBase64, lang: isEn() ? 'en' : 'zh' }),
          });
          text = (data?.text || '').trim();
        }
        if (disposed) return;
        pttState = 'idle';
        setPttUi('idle');
        if (!text) {
          showToast(t('未识别到清晰语音，请靠近麦克风重试', 'No clear speech detected — please try again'), 'warn');
          return;
        }
        const existing = input.value.trim();
        input.value = existing ? `${existing} ${text}` : text;
        await submit();
      } catch (err) {
        if (disposed) return;
        pttState = 'idle';
        setPttUi('idle');
        showToast((err as Error).message || t('语音识别失败，请重试', 'Voice transcription failed'), 'error');
      }
    };

    const startHold = async (ev: PointerEvent) => {
      if (disposed || busy() || pttState === 'transcribing') return;
      if (ev.button !== 0 && ev.pointerType === 'mouse') return;
      ev.preventDefault();
      // If already in continuous click-to-record mode, clicking again stops & sends!
      if (pttLocked) {
        await finishRecording(false);
        return;
      }
      if (pttHolding) return;
      try { pttBtn.setPointerCapture(ev.pointerId); } catch {}
      pttHolding = true;
      pttLocked = false;
      pttCancelled = false;
      pttStartMs = Date.now();
      pttState = 'recording';
      stopSpeaking();
      if (pttHudTime) pttHudTime.textContent = '0:00';
      setPttUi('recording');

      pttTick = window.setInterval(() => {
        if ((!pttHolding && !pttLocked) || !pttHudTime) return;
        const sec = Math.floor((Date.now() - pttStartMs) / 1000);
        pttHudTime.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
      }, 250);

      try {
        const meter = (lvl: number) => {
          if (!pttHudBars) return;
          const spans = pttHudBars.querySelectorAll('span');
          spans.forEach((sp, i) => {
            const wave = Math.max(0.18, Math.min(1, lvl * (0.7 + ((i % 3) * 0.25)) + 0.12));
            (sp as HTMLElement).style.transform = `scaleY(${wave.toFixed(2)})`;
          });
        };
        if (hasWorkspaceHost()) {
          confirmed = '';
          failed = false;
          live = startWorkspaceDictation({
            owner: pttBtn,
            onLevel: meter,
            onStatus: message => { if (pttHudTip) pttHudTip.textContent = message; },
            onText: text => { confirmed = [confirmed, text].filter(Boolean).join(' '); },
            onPartial: text => {
              if (pttHudTip && (text || confirmed)) pttHudTip.textContent = [confirmed, text].join(' ').trim();
            },
            onError: message => {
              failed = true;
              void finishRecording(true);
              if (confirmed && input.isConnected) input.value = [input.value, confirmed].filter(Boolean).join(' ');
              showToast(message, 'error');
            },
          });
          return;
        }
        const sess = await startPushToTalkRecording(meter);
        if (disposed || (!pttHolding && !pttLocked)) {
          sess.cancel();
          return;
        }
        pttSession = sess;
      } catch (err) {
        if (disposed) return;
        pttHolding = false;
        pttLocked = false;
        pttState = 'idle';
        stopPttTick();
        setPttUi('idle');
        showToast((err as Error).message || t('无法访问麦克风，请检查系统权限', 'Microphone permission denied'), 'error');
      }
    };

    const moveHold = (ev: PointerEvent) => {
      if (!pttHolding || pttLocked) return;
      const r = pttBtn.getBoundingClientRect();
      const pad = 48;
      const outside =
        ev.clientX < r.left - pad ||
        ev.clientX > r.right + pad ||
        ev.clientY < r.top - pad ||
        ev.clientY > r.bottom + pad;
      if (outside !== pttCancelled) {
        pttCancelled = outside;
        setPttUi(pttCancelled ? 'cancel' : 'recording');
      }
    };

    const endHold = async (ev: PointerEvent, forceCancel = false) => {
      if (!pttHolding) return;
      try { pttBtn.releasePointerCapture(ev.pointerId); } catch {}
      const elapsed = Date.now() - pttStartMs;
      // Quick click (< 500ms) inside button enters hands-free continuous recording mode!
      if (!forceCancel && !pttCancelled && elapsed < 500) {
        pttHolding = false;
        pttLocked = true;
        setPttUi('locked');
        return;
      }
      await finishRecording(forceCancel);
    };

    pttHudCancel?.addEventListener('click', (ev) => {
      ev.preventDefault();
      void finishRecording(true);
    });
    pttBtn.addEventListener('pointerdown', (ev) => { void startHold(ev); });
    pttBtn.addEventListener('pointermove', moveHold);
    pttBtn.addEventListener('pointerup', (ev) => { void endHold(ev, false); });
    pttBtn.addEventListener('pointercancel', (ev) => { void endHold(ev, true); });
    pttBtn.addEventListener('contextmenu', (ev) => ev.preventDefault());

    return () => {
      disposed = true;
      pttHolding = pttLocked = false;
      stopPttTick();
      live?.cancel();
      pttSession?.cancel();
      if (pttState !== 'idle' && !pttCancelled && !failed && confirmed) {
        input.value = [input.value, confirmed].filter(Boolean).join(' ');
      }
      pttState = 'idle';
    };
  }
}
