import type { ActivityModalOptions } from './activity';
import type { BoardPhoto } from './types';
import { t } from './i18n';
import { showConfirmDialog } from './ui';

function previewPhoto(overlay: HTMLElement, button: HTMLButtonElement) {
  const image = button.querySelector('img');
  if (!image?.getAttribute('src') || overlay.querySelector('#act-photo-preview')) return;
  const dialog = document.createElement('dialog');
  dialog.id = 'act-photo-preview';
  dialog.setAttribute('aria-label', t('查看白板照片', 'Whiteboard photo'));
  dialog.style.cssText = 'max-width:93vw;max-height:93vh;border:none;border-radius:14px;padding:14px';
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = t('关闭预览', 'Close preview');
  close.onclick = () => dialog.close();
  const full = image.cloneNode() as HTMLImageElement;
  full.style.cssText = 'display:block;max-width:85vw;max-height:72vh;object-fit:contain;margin-bottom:10px';
  const name = document.createElement('span');
  name.textContent = image.alt;
  name.style.cssText = 'margin-left:12px;overflow-wrap:anywhere';
  dialog.append(full, close, name);
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (button.isConnected) button.focus();
    else overlay.querySelector<HTMLElement>('#act-photo-dropzone')?.focus();
  });
  overlay.append(dialog);
  dialog.showModal();
}

// A photo operation returns the entire current round. Serialize mutations so a
// slower response cannot restore a deleted image or drop another upload.
export function mountActivityPhotos(
  overlay: HTMLElement, opts: ActivityModalOptions, thumbnail: (photo: BoardPhoto) => string
) {
  const photoCardEl = overlay.querySelector<HTMLElement>('#act-photo-card')!;
  const photoDropzoneEl = overlay.querySelector<HTMLElement>('#act-photo-dropzone')!;
  const photoStatusEl = overlay.querySelector<HTMLElement>('#act-photo-status')!;
  const photoCountEl = overlay.querySelector<HTMLElement>('#act-photo-count')!;
  const photoGridEl = overlay.querySelector<HTMLElement>('#act-photo-grid')!;
  const photoInputEl = overlay.querySelector<HTMLInputElement>('#act-photo-input')!;
  const retry = overlay.querySelector<HTMLButtonElement>('#act-btn-retry-photos')!;
  const exitButtons = overlay.querySelectorAll<HTMLButtonElement>('#act-btn-close, #act-btn-done');
  let photos = [...opts.existingPhotos];
  let frozen = false;
  let active = false;
  let failed: File[] = [];
  let failureRevision = 0;
  let pending = Promise.resolve();
  const current = () => overlay.isConnected && opts.isCurrent?.() !== false;

  const updateControls = () => {
    photoInputEl.disabled = frozen;
    photoDropzoneEl.setAttribute('aria-disabled', String(frozen));
    photoDropzoneEl.tabIndex = frozen ? -1 : 0;
    photoCardEl.setAttribute('aria-busy', String(active));
    // A batch can still be uploading after the round has been summarized.
    exitButtons.forEach(button => { button.disabled = active; });
    photoGridEl.querySelectorAll<HTMLButtonElement>('[data-act-del-photo]').forEach(btn => {
      btn.disabled = frozen || active;
    });
    retry.hidden = !failed.length;
    retry.disabled = frozen || active;
    retry.textContent = t(`重试失败的 ${failed.length} 张`, `Retry ${failed.length} failed photo(s)`);
  };
  const status = (message: string, kind: 'info' | 'ok' | 'error') => {
    photoStatusEl.hidden = false;
    photoStatusEl.textContent = message;
    photoStatusEl.className = 'activity-photo-status is-' + kind;
  };
  const queue = (task: () => Promise<void>) => {
    active = true;
    updateControls();
    const next = pending.then(async () => {
      if (current()) await task();
    }).finally(() => {
      if (next === pending) {
        active = false;
        updateControls();
      }
    });
    pending = next;
  };

  const render = () => {
    photoCountEl.textContent = t(`已上传 ${photos.length} 张`, `${photos.length} uploaded`);
    photoGridEl.innerHTML = photos.length ? photos.map(thumbnail).join('') :
      `<div class="activity-photo-empty">${t('暂未上传照片 · 可拖入照片或点击上方按钮选择上传', 'No photos yet · Drag & drop photos onto this card or click above to select')}</div>`;
    photoGridEl.querySelectorAll<HTMLButtonElement>('[data-act-preview]').forEach(btn => {
      btn.onclick = () => previewPhoto(overlay, btn);
    });
    photoGridEl.querySelectorAll<HTMLButtonElement>('[data-act-del-photo]').forEach(btn => {
      btn.onclick = async () => {
        const photo = photos.find(p => p.id === btn.dataset.actDelPhoto);
        const remove = opts.onDeletePhoto;
        if (!photo || !remove || active || frozen || !current()) return;
        btn.disabled = true;
        const confirmed = await showConfirmDialog(
          t('移除白板照片？', 'Remove whiteboard photo?'),
          t(`确认从本步骤移除「${photo.name}」？`, `Remove “${photo.name}” from this step?`), t('移除', 'Remove'), true);
        btn.disabled = active || frozen;
        if (!confirmed) return btn.focus();
        if (!btn.isConnected || active || frozen || !current()) return;
        queue(async () => {
          try {
            photos = await remove(photo.id);
            render();
            status(t('已移除白板照片', 'Photo removed'), 'ok');
            if (!frozen) photoDropzoneEl.focus();
          } catch (err) {
            status((err as Error).message || t('移除照片失败', 'Failed to remove photo'), 'error');
          }
        });
      };
    });
    updateControls();
  };
  render();

  const handlePhotoFiles = (rawFiles: File[]) => {
    if (!rawFiles.length || frozen || !current()) return;
    const files = rawFiles.filter(file => file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|heic|heif|tiff?)$/i.test(file.name));
    if (!files.length) {
      status(t('请选择或拖入图片文件（JPG / PNG / WebP / HEIC）', 'Select or drop images (JPG / PNG / WebP / HEIC)'), 'error');
      return;
    }
    if (active) status(t(`已排队 ${files.length} 张照片`, `Queued ${files.length} photo(s)`), 'info');
    queue(async () => {
      let count = 0;
      let lastError = '';
      for (const [index, file] of files.entries()) {
        if (!current()) return;
        status(t(`正在上传 ${index + 1}/${files.length} · ${file.name}`, `Uploading ${index + 1}/${files.length} · ${file.name}`), 'info');
        try {
          photos = await opts.onUploadPhoto(file);
          count++;
          render();
        } catch (err) {
          failed.push(file);
          failureRevision++;
          lastError = (err as Error).message;
        }
      }
      const skipped = rawFiles.length - files.length;
      const summary = t(`已上传 ${count} 张`, `Uploaded ${count} photo(s)`) +
        (skipped ? t(`，已跳过 ${skipped} 个非图片文件`, `. Skipped ${skipped} non-image file(s)`) : '');
      if (failed.length) {
        const names = failed.map(file => file.name).join(', ');
        status(summary + t(`，失败 ${failed.length} 张：${names}`, `. Failed (${failed.length}): ${names}`) +
          (lastError ? ' · ' + lastError : ''), 'error');
      } else {
        status(summary + (opts.serverTranscription
          ? t('，请在讨论区补充要点。', '. Add key points to your notes.')
          : t('（已排队识别文字）', ' (OCR queued)')), 'ok');
      }
    });
  };
  retry.onclick = () => {
    if (!current() || active || frozen) return;
    const files = failed;
    failed = [];
    handlePhotoFiles(files);
  };

  // Click / keyboard activation for file picker (works reliably in macOS WKWebView & all browsers)
  photoDropzoneEl.addEventListener('click', (ev) => {
    if (ev.target === photoInputEl) return;
    if (!photoInputEl.disabled) photoInputEl.click();
  });
  photoDropzoneEl.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      if (!photoInputEl.disabled) photoInputEl.click();
    }
  });

  photoInputEl.addEventListener('change', () => {
    const files = Array.from(photoInputEl.files || []);
    photoInputEl.value = '';
    if (!files.length) return;
    void handlePhotoFiles(files);
  });

  // Prevent accidental WKWebView file navigation anywhere on the modal overlay
  overlay.addEventListener('dragover', (ev) => {
    ev.preventDefault();
  });
  overlay.addEventListener('drop', (ev) => {
    ev.preventDefault();
  });

  // Drag & drop directly onto the entire photo card or dropzone
  let dragDepth = 0;
  const setDragActive = (active: boolean) => {
    photoCardEl.classList.toggle('is-dragover', active);
    photoDropzoneEl.classList.toggle('is-dragover', active);
  };
  photoCardEl.addEventListener('dragenter', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    if (photoInputEl.disabled) return;
    dragDepth += 1;
    setDragActive(true);
  });
  photoCardEl.addEventListener('dragover', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    if (photoInputEl.disabled) return;
    if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'copy';
    setDragActive(true);
  });
  photoCardEl.addEventListener('dragleave', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) setDragActive(false);
  });
  photoCardEl.addEventListener('drop', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    dragDepth = 0;
    setDragActive(false);
    const files = Array.from(ev.dataTransfer?.files || []);
    if (files.length) {
      void handlePhotoFiles(files);
    }
  });

  return {
    get ids() { return photos.map(photo => photo.id); },
    get failedRevision() { return failed.length ? failureRevision : 0; },
    get busy() { return active; },
    freeze() {
      frozen = true;
      updateControls();
      return pending;
    },
    unlock() {
      frozen = false;
      updateControls();
    },
  };
}
