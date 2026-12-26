import { microphoneMenu, refreshMicrophones } from './workspaceDictation';
import './recordingControl.css';

/** Keep the original action and picker as siblings so selecting a device never starts recording. */
export function attachRecordingControl(button: HTMLButtonElement): void {
  if (!button.parentElement || button.parentElement.classList.contains('recording-control')) return;
  const control = document.createElement('span');
  control.className = 'recording-control';
  const arrow = document.createElement('span');
  arrow.className = 'recording-device';
  const select = microphoneMenu();
  arrow.append(select);
  button.replaceWith(control);
  control.append(button, arrow);

  const sync = () => {
    const recording = button.matches('.is-recording, [data-recording]:not([data-recording="false"])');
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
