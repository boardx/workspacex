import { AUDIO_FILE_ACCEPT, escHtml } from './activity';
import { t } from './i18n';
import { hasWorkspaceHost, microphoneMenu } from './workspaceDictation';

export const MAX_COMPOSER_IMAGES = 24;

const paths = {
  upload: 'M21 11.5 12.2 20.3a6 6 0 0 1-8.5-8.5l9.1-9.1a4 4 0 0 1 5.7 5.7l-9.1 9.1a2 2 0 0 1-2.8-2.8L15 6.3',
  image: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM3 17l5-5 4 4 5-6 4 5M9 8a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z',
  audio: 'M3 10v4m4.5-9v14M12 2v20m4.5-15v10M21 9v6',
  mic: 'M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0ZM5 10v1a7 7 0 0 0 14 0v-1m-7 8v4m-3 0h6',
  down: 'm6 9 6 6 6-6',
  cancel: 'm6 6 12 12M18 6 6 18',
  send: 'M12 20V4m-7 7 7-7 7 7',
};

function icon(name: keyof typeof paths) {
  return `<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
}

export function composerToolbar({ busy, audioBusy, status, imageCount, batchSize }: {
  busy: boolean;
  audioBusy: boolean;
  status: string;
  imageCount: number;
  batchSize: number;
}) {
  const disabled = busy || audioBusy ? 'disabled' : '';
  const imageDisabled = batchSize <= 0 || imageCount >= MAX_COMPOSER_IMAGES ? 'disabled' : disabled;
  const imageHint = batchSize <= 0
    ? t('当前模型不支持识图', 'Text-only model')
    : t(`每批处理 ${batchSize} 张，超出自动分批`, `Auto-batched in groups of ${batchSize}`);
  const uploadLabel = audioBusy ? t('正在转写…', 'Transcribing…') : t('上传', 'Upload');
  const recordingHint = t('单击录音，再点发送。长按松开发送，移开取消', 'Click to record, click again to send. Hold to talk, slide away to cancel.');
  return `<div class="composerbar">
    <div class="composer-upload">
      <button id="btn-composer-upload" type="button" aria-expanded="false" aria-controls="composer-upload-options" ${disabled}>
        ${icon('upload')} ${uploadLabel}
      </button>
      <div id="composer-upload-options" hidden>
        <button id="btn-composer-image" type="button" title="${imageHint}" ${imageDisabled}>
          ${icon('image')} ${batchSize > 0 ? t('添加图片', 'Add images') : imageHint}
          ${batchSize > 0 ? `<span>${imageCount}/${MAX_COMPOSER_IMAGES}</span>` : ''}
        </button>
        <button id="btn-composer-audio" type="button" title="${t('上传录音并转写，核对后发送', 'Transcribe a recording and review before sending')}" ${disabled}>
          ${icon('audio')} ${t('上传录音', 'Upload recording')}
        </button>
      </div>
      <input id="composer-image-input" type="file" accept="image/*,.heic,.heif" multiple hidden ${imageDisabled} />
      <input id="composer-audio-input" type="file" accept="${AUDIO_FILE_ACCEPT}" hidden ${disabled} />
    </div>
    <div class="ptt-meter" hidden>
      <span class="ptt-bars" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>
      <span id="ptt-time">0:00</span>
    </div>
    <small>${escHtml(status)}</small>
    <div class="composer-send-group">
      <button id="btn-ptt-cancel" type="button" title="${t('取消录音', 'Cancel recording')} (Esc)" aria-keyshortcuts="Escape" hidden>
        ${icon('cancel')} ${t('取消', 'Cancel')}
      </button>
      <div class="ptt-control">
        <button id="btn-ptt" class="ptt-btn" type="button" title="${recordingHint}" ${disabled}>
          ${icon('mic')} <span class="ptt-btn-label">${t('录音', 'Record')}</span>
        </button>
        ${hasWorkspaceHost() ? `<span class="ptt-device">${icon('down')}</span>` : ''}
      </div>
      <button id="btn-send" class="send-btn" type="button" aria-label="${t('发送消息', 'Send message')}" ${disabled}>${icon('send')}</button>
    </div>
  </div>`;
}

export function bindComposerToolbar(appEl: HTMLElement) {
  // The native select sits over just the chevron, outside the record button's pointer capture.
  appEl.querySelector('.ptt-device')?.append(microphoneMenu());
  const upload = appEl.querySelector<HTMLElement>('.composer-upload')!;
  const trigger = upload.querySelector<HTMLButtonElement>('#btn-composer-upload')!;
  const options = upload.querySelector<HTMLElement>('#composer-upload-options')!;
  const toggle = (open: boolean) => {
    options.hidden = !open;
    trigger.setAttribute('aria-expanded', String(open));
  };
  trigger.onclick = () => toggle(options.hidden);
  for (const kind of ['audio', 'image']) {
    const button = options.querySelector<HTMLButtonElement>(`#btn-composer-${kind}`)!;
    button.onclick = () => {
      toggle(false);
      trigger.focus();
      upload.querySelector<HTMLInputElement>(`#composer-${kind}-input`)!.click();
    };
  }
  upload.onkeydown = (event) => {
    if (event.key === 'Escape' && !options.hidden) {
      event.preventDefault();
      toggle(false);
      trigger.focus();
    }
  };
  const closeOutside = (event: Event) => {
    if (!options.hidden && !upload.contains(event.target as Node)) toggle(false);
  };
  document.addEventListener('pointerdown', closeOutside, true);
  document.addEventListener('focusin', closeOutside);
  return () => {
    document.removeEventListener('pointerdown', closeOutside, true);
    document.removeEventListener('focusin', closeOutside);
  };
}
