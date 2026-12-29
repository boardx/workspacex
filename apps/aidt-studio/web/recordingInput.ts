import { appendSpeech } from './inlineTranscript';
import { AUDIO_FILE_ACCEPT, transcribeAudioFile } from './activity';
import { t } from './i18n';
import { showToast } from './ui';

/** Fields on one card share a save action. Finish one upload before saving or recording again. */
export function createRecordingInputs(isCurrent: () => boolean, actions: HTMLButtonElement[]) {
  const controls = [...actions];
  let pending = false;

  return (target: HTMLTextAreaElement, label: string, mic?: HTMLButtonElement, buttonLabel?: string) => {
    const wrap = document.createElement('span');
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = AUDIO_FILE_ACCEPT;
    fileInput.hidden = true;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ghost';
    button.style.cssText = 'font-size:12px;padding:5px 9px;white-space:nowrap';
    const idle = buttonLabel || t('↑ 上传录音', '↑ Upload Audio');
    button.textContent = idle;
    button.setAttribute('aria-label', `${idle} · ${label}`);
    button.disabled = target.disabled || !isCurrent();
    controls.push(button);
    if (mic) controls.push(mic);

    // Never find a new target by selector after awaiting STT. A different interview
    // or workshop can render a field with the same id while a request is in flight.
    const current = () => target.isConnected && button.isConnected && !target.disabled && isCurrent();
    const canUpload = () => {
      if (pending || button.disabled || !current()) return false;
      if (controls.some(control => control.classList.contains('is-recording'))) {
        showToast(t('请先结束当前录音', 'Finish the current recording first'), 'warn');
        return false;
      }
      return true;
    };
    button.onclick = () => { if (canUpload()) fileInput.click(); };
    fileInput.onchange = async () => {
      const file = fileInput.files?.[0];
      fileInput.value = '';
      if (!file || !canUpload()) return;
      pending = true;
      target.setAttribute('aria-busy', 'true');
      const enabled = controls.filter(control => !control.disabled);
      for (const control of enabled) control.disabled = true;
      button.textContent = t('正在转写…', 'Transcribing…');
      try {
        const text = await transcribeAudioFile(file);
        if (!current()) return;
        target.value = appendSpeech(target.value, text);
        target.dispatchEvent(new Event('input', { bubbles: true }));
        showToast(t(`已转写至「${label}」，请核对`, `Transcribed to "${label}". Please review.`), 'ok');
      } catch (err) {
        if (current()) showToast((err as Error).message, 'error');
      } finally {
        pending = false;
        target.removeAttribute('aria-busy');
        button.textContent = idle;
        for (const control of enabled) control.disabled = false;
      }
    };
    wrap.append(button, fileInput);
    return wrap;
  };
}
