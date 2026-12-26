import { t } from './i18n';
import { microphoneMenu, refreshMicrophones } from './workspaceDictation';
import './recordingControl.css';

const paths = {
  mic: 'M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0ZM5 10v1a7 7 0 0 0 14 0v-1m-7 8v4',
  down: 'm6 9 6 6 6-6',
};

function icon(name: keyof typeof paths) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', paths[name]);
  svg.append(path);
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  return svg;
}

export function setRecordingState(button: HTMLButtonElement, active: boolean, label?: string) {
  button.classList.toggle('is-recording', active);
  const text = label ?? (active ? t('停止录音', 'Stop recording') : t('语音输入', 'Voice input'));
  const span = document.createElement('span');
  span.className = 'recording-label';
  span.textContent = text;
  button.replaceChildren(icon('mic'), span);
}

/** The device picker is a sibling so it never starts a recording or captures a press-to-talk gesture. */
export function attachRecordingControl(button: HTMLButtonElement, picker?: HTMLSelectElement): void {
  if (!button.parentElement || button.parentElement.classList.contains('recording-control')) return;
  const control = document.createElement('span');
  control.className = 'recording-control';
  const arrow = document.createElement('span');
  arrow.className = 'recording-device';
  const select = picker ?? microphoneMenu();
  arrow.append(icon('down'), select);
  button.replaceWith(control);
  control.append(button, arrow);
  setRecordingState(button, button.classList.contains('is-recording'));

  const sync = () => {
    const recording = button.matches('.is-recording, .is-cancel, .is-transcribing, [data-recording]:not([data-recording="false"])');
    const locked = recording || button.disabled;
    // Permission granted during capture can reveal device names for the first time.
    if (select.disabled && !locked) void refreshMicrophones(select);
    select.disabled = locked;
    arrow.hidden = recording;
    control.hidden = button.hidden;
  };
  sync();
  new MutationObserver(sync).observe(button, {
    attributes: true,
    attributeFilter: ['class', 'disabled', 'hidden', 'data-recording'],
  });
}
