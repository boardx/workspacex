import { attachRecordingControl } from './recordingControl';
import type { createVoiceAction } from './voiceAction';
import { showConfirmDialog, showToast } from './ui';
import { t } from './i18n';
import type { StepState, Workshop } from './types';
import { isLocalStudioFrame } from './prototypeRuntime';
import './prototypeStudio.css';

type FluxModel = {
  id: string;
  totalBytes?: number;
  downloadedBytes?: number;
  availableDiskBytes?: number;
  requiredDiskBytes?: number;
  resumable?: boolean;
  provider?: string;
  sizeLabel?: string;
};

export function downloadSummary(model?: FluxModel): { text: string; low: boolean } {
  const size = (bytes: number) => `${(bytes / 1024 ** 3).toFixed(2)} GiB`;
  const total = model?.totalBytes;
  const left = total ? Math.max(0, total - (model?.downloadedBytes ?? 0)) : undefined;
  const free = model?.availableDiskBytes;
  const required = model?.requiredDiskBytes ?? left;
  const low = free != null && required != null && free < required;
  const amount = left ? t(`预计还需下载 ${size(left)}`, `Estimated download remaining ${size(left)}`)
    : model?.sizeLabel ? `FLUX.2 · ${model.sizeLabel}` : t('下载量待模型管理核实', 'Check download size in Models');
  const capacity = free != null
    ? t(`可用空间 ${size(free)}`, `${size(free)} available`)
    : t('可用空间未知，请检查模型目录所在磁盘', 'Check available space on the models disk');
  const resume = model?.resumable || model?.provider === 'flux2-klein-pack'
    ? t('支持断点续传', 'Resumable') : t('续传能力待核实', 'Resume support unknown');
  const reserve = required && required > 0 ? t(`需预留至少 ${size(required)}`, `Reserve at least ${size(required)}`) : '';
  return { text: [amount, reserve, capacity, resume,
    low ? t('剩余空间不足，请先上传现有原型图。', 'Low disk space. Upload an existing prototype instead.') : ''].filter(Boolean).join(' · '), low };
}

// Only trusted, local WorkspaceX frames can query desktop Core. A standalone
// engine has pack metadata but may not have a disk-space reading.
export async function addDownloadInfo(box: HTMLElement, catalog: FluxModel[]) {
  const download = box.querySelector<HTMLButtonElement>('[data-download-flux]');
  if (!download) return;
  download.className = 'ghost';
  const info = document.createElement('small');
  info.className = 'proto-pack-info';
  const flux = catalog.find(m => m.id === 'flux2-klein-4b');
  const update = (model?: FluxModel) => {
    const { text, low } = downloadSummary(model);
    info.textContent = text;
    info.classList.toggle('is-low', low);
    if (low) download.disabled = true;
  };
  update(flux);
  download.parentElement?.append(info);
  if (!isLocalStudioFrame()) return;
  try {
    const response = await fetch('/_core/models/status', {
      mode: 'same-origin', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(5000),
    });
    if (!response.ok || !info.isConnected) return;
    const status = await response.json();
    const current = status.catalog?.find((item: FluxModel) => item.id === 'flux2-klein-4b');
    if (status.ok && current) update({ ...flux, ...current });
  } catch { /* Offline or legacy Core: keep local pack information. */ }
}

export function importedPrototype(workshop: Workshop) {
  const source = workshop.steps[3];
  const selected = source?.top3Cards?.find(item => item.id === source.selectedTop3Id);
  const idea = source?.fields?.['一句话点子'] || selected?.title || source?.ideas?.seed || '';
  const title = idea.replace(/^(.+?)\s*[:：]\s*\1$/u, '$1');
  const context = workshop.steps[2]?.hmwChoice || workshop.steps[0]?.fields?.['具体场景'] || source?.fields?.['使用过程'];
  const summary = document.createElement('details');
  summary.className = 'proto-idea';
  const label = document.createElement('summary');
  label.textContent = title ? t(`已导入第 04 步 · ${title}`, `From Step 04 · ${title}`)
    : t('可从本步开始制作原型', 'Start prototyping here');
  const description = document.createElement('p');
  description.textContent = context || t('可上传截图、草图或输入原型用途。', 'Upload a screenshot or sketch, or describe the prototype.');
  summary.append(label, description);
  return summary;
}

export function prototypeNextLabel(step: StepState) {
  const current = step.prototypeGallery?.find(item => item.id === step.selectedPrototypeId);
  const version = current && step.prototypeScenario === 'app' ? ` · UI V${Number(current.version) || 1}` : '';
  return t(`进入第 06 步测试${version} →`, `Next: Step 06 Test${version} →`);
}

export function labelSyncedPictures(root: HTMLElement, step: StepState, board?: string | null) {
  const photos = step.boardPhotos ?? [];
  const versionLabel = (version: number, dataUrl: string) => {
    const label = document.createElement('small');
    const state = board?.includes(dataUrl) ? t('已同步', 'Synced') : t('待同步', 'Not synced');
    label.textContent = `UI V${version} · ${state}`;
    return label;
  };
  // Cloud groups keep UI uploads in the gallery only. Show a read-only
  // reference to the selected version without creating another photo.
  const pin = root.querySelector('#step-table-action-card');
  const selected = step.prototypeGallery?.find(item => item.id === step.selectedPrototypeId);
  pin?.querySelector('.proto-version-reference')?.remove();
  if (pin && step.prototypeScenario === 'app' && selected?.dataUrl &&
      !photos.some(photo => photo.dataUrl === selected.dataUrl)) {
    const strip = pin.querySelector('.board-photo-strip') ?? document.createElement('div');
    strip.classList.add('board-photo-strip');
    const chip = document.createElement('div');
    chip.className = 'board-photo-chip proto-synced-picture proto-version-reference';
    const image = document.createElement('img');
    image.alt = t('当前原型', 'Current prototype');
    image.src = selected.dataUrl;
    chip.append(image, versionLabel(selected.version, selected.dataUrl));
    strip.prepend(chip);
    if (!strip.parentElement) pin.append(strip);
  }
  root.querySelectorAll<HTMLButtonElement>('[data-del-board-photo]').forEach(button => {
    const photo = photos.find(item => item.id === button.dataset.delBoardPhoto);
    const version = step.prototypeGallery?.find(item => photo?.dataUrl && item.dataUrl === photo.dataUrl);
    if (!version || !button.parentElement) return;
    button.parentElement.classList.add('proto-synced-picture');
    button.before(versionLabel(version.version, version.dataUrl));
    button.textContent = t('从照片墙移除', 'Remove from photos');
    button.title = t('仅移除照片墙记录，保留原型版本', 'Remove the photo only. Keep the prototype version.');
  });
}

type GalleryHost = {
  escapeHtml(value: string): string;
  busy: boolean;
  blocked: boolean;
  weightsMissing?: boolean;
  uploadOnly: boolean;
  workspacePrototypes: boolean;
  curScenario: string;
  curStyle: string;
  current(): Workshop | null;
  generate(note: string): Promise<unknown>;
  compress(file: File, size: number): Promise<string>;
  open(src: string, title: string): void;
  voice(options: Omit<Parameters<typeof createVoiceAction>[0], 'isCurrent' | 'beforeStart'>): HTMLButtonElement;
  request(index: number, action: Record<string, unknown>, cards: number[]): Promise<unknown>;
};

export function renderPrototypeGallery(box: HTMLElement, st: StepState, host: GalleryHost) {
  const { escapeHtml, busy, blocked, uploadOnly, workspacePrototypes, curScenario, curStyle } = host;
  const gallery = st.prototypeGallery || [];
  const owner = host.current()?.id;
  // ③ Generate button + upload fallback
  const secGen = document.createElement('div');
  secGen.style.cssText = 'padding-top:10px;border-top:1px solid var(--border);display:flex;flex-wrap:wrap;gap:8px;align-items:center';
  const heading = document.createElement('div');
  heading.className = 'proto-step-label';
  heading.textContent = uploadOnly && !workspacePrototypes ? t('② 上传原型', '② Upload Prototype') :
    t('③ 生成或上传原型', '③ Generate or Upload Prototype');
  box.append(heading);
  const genBtn = document.createElement('button');
  genBtn.type = 'button';
  genBtn.className = blocked || st.confirmed ? 'ghost' : 'accent';
  genBtn.textContent = blocked ? host.weightsMissing ? t('下载模型后生成', 'Download model to generate')
    : t('模型就绪后生成', 'Generation requires a ready model') : gallery.length
    ? t(`🎨 再生成一版原型图（V${gallery.length + 1}）`, `🎨 Generate Next Version (V${gallery.length + 1})`)
    : t('🎨 立即用本地模型生成原型图（V1）', '🎨 Generate Prototype with Local Model (V1)');
  genBtn.disabled = busy || blocked;
  genBtn.onclick = () => void host.generate('');
  if (!uploadOnly) secGen.append(genBtn);

  if (!uploadOnly && !blocked && curScenario === 'app') {
    const batchUiBtn = document.createElement('button');
    batchUiBtn.type = 'button';
    batchUiBtn.className = 'ghost';
    batchUiBtn.style.cssText = 'border:1px solid var(--border);background:#fff;color:var(--ink)';
    batchUiBtn.disabled = busy || blocked;
    batchUiBtn.textContent = t('📱 批量生成 3 页 UI（首页 / 核心页 / 结果页）', '📱 Generate 3 UI Screens');
    batchUiBtn.onclick = async () => {
      const screens = [
        t('首页总览界面：清晰展示核心入口、导航栏与关键指标卡片', 'Home overview screen with primary navigation and key cards'),
        t('核心交互操作界面：突出用户完成核心任务的主操作流程与表单/控件', 'Core interaction workflow screen focusing on the main user task'),
        t('结果反馈与详情界面：清晰展示完成状态、数据反馈与下一步建议', 'Result summary and feedback screen with clear status and next actions'),
      ];
      for (const note of screens) {
        await host.generate(note);
      }
    };
    secGen.append(batchUiBtn);
  }

  const uploadLabel = document.createElement('label');
  uploadLabel.className = 'table-act-btn' + ((blocked || (uploadOnly && !workspacePrototypes)) && !st.confirmed ? ' proto-upload-main' : '');
  uploadLabel.setAttribute('role', 'button');
  uploadLabel.setAttribute('aria-disabled', String(busy));
  uploadLabel.tabIndex = busy ? -1 : 0;
  uploadLabel.style.cursor = 'pointer';
  uploadLabel.textContent = t('上传现有原型图', 'Upload prototype image');
  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = 'image/*,.heic,.heif';
  fileInput.hidden = true;
  fileInput.disabled = busy;
  uploadLabel.onkeydown = (event) => {
    if (['Enter', ' '].includes(event.key)) {
      event.preventDefault();
      fileInput.click();
    }
  };
  fileInput.onchange = async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) {
      showToast(t('图片体积超过 20 MB，请压缩后重试', 'Image exceeds 20 MB; please compress and retry'), 'warn');
      return;
    }
    try {
      const dataUrl = await host.compress(file, 1600);
      if (!box.isConnected || host.current()?.id !== owner) return;
      const ok = await host.request(4, { action: 'upload_prototype_image', dataUrl, note: t('上传的原型图', 'Uploaded prototype') }, [6]);
      const workshop = host.current();
      if (!ok || workshop?.id !== owner) return;
      if (workshop?.steps[4]?.customPrototypeImage === dataUrl && workshop.artifacts.saved[6]?.includes(dataUrl)) {
        showToast(t('✓ 已上传原型图并同步右侧展板', '✓ Prototype uploaded and synced'), 'ok');
      }
    } catch (err) {
      showToast((err as Error).message || t('上传原型图片失败', 'Failed to upload prototype image'), 'error');
    }
  };
  uploadLabel.append(fileInput);
  const hint = document.createElement('small');
  hint.className = 'proto-upload-note';
  hint.textContent = t('界面截图或手绘照片 · PNG、JPEG、WebP 等浏览器可读图片 · 最大 20 MB',
    'UI screenshot or sketch · PNG, JPEG, WebP or another browser-readable image · 20 MB max');
  if (blocked) secGen.prepend(uploadLabel);
  else secGen.append(uploadLabel);
  secGen.append(hint);
  box.append(secGen);

  // ④ Prototype Version Gallery
  if (gallery.length > 0) {
    const secGal = document.createElement('div');
    secGal.style.cssText = 'margin-top:12px;padding-top:10px;border-top:1px solid var(--border)';
    secGal.innerHTML = `<div class="proto-step-label">${uploadOnly && !workspacePrototypes ? t(`③ 原型版本（共 ${gallery.length} 版）`, `③ Prototype versions (${gallery.length})`) : t(`④ 原型迭代版本画廊（共 ${gallery.length} 版 · 可继续在下方聊天框输入修改意见迭代）`, `④ Prototype Versions (${gallery.length} · iterate further in chat below)`)}</div>`;
    const grid = document.createElement('div');
    grid.className = 'proto-gallery-grid';
    gallery.forEach((ver) => {
      const isSelected = st.selectedPrototypeId === ver.id || (!st.selectedPrototypeId && ver.version === gallery.length);
      const card = document.createElement('article');
      card.className = `proto-ver-card ${isSelected ? 'is-selected' : ''}`;
      const elapsedLabel = ver.elapsedMs ? `${(ver.elapsedMs / 1000).toFixed(1)}s` : '';
      card.innerHTML = `
        <div class="proto-ver-img-wrap">
          <img src="${escapeHtml(ver.dataUrl)}" alt="${t(`原型 V${Number(ver.version) || 1}`, `Prototype V${Number(ver.version) || 1}`)}" />
          <span class="proto-ver-badge">V${Number(ver.version) || 1}</span>
          <span class="proto-ver-zoom" aria-hidden="true">🔍</span>
        </div>
        <div class="proto-ver-meta">
          <small>${escapeHtml(ver.note || `${ver.scenario || curScenario} · ${ver.style || curStyle}`)}${elapsedLabel ? ` · <span class="tabular-nums">${elapsedLabel}</span>` : ''}</small>
          ${
            ver.englishPrompt
              ? `<details class="proto-prompt-details"><summary>${t('查看提示词', 'Prompt')}</summary><p>${escapeHtml(ver.englishPrompt)}</p></details>`
              : ''
          }
        </div>
      `;
      card.querySelector('img')?.addEventListener('click', () => {
        host.open(ver.dataUrl, `${t(`原型版本 V${ver.version}`, `Prototype V${ver.version}`)}${ver.note ? ` · ${ver.note}` : ''}`);
      });
      const pickBtn = document.createElement('button');
      pickBtn.type = 'button';
      pickBtn.className = isSelected ? 'primary' : '';
      pickBtn.style.cssText = 'width:100%;margin-top:6px;font-size:12px;padding:6px 8px';
      pickBtn.textContent = isSelected
        ? st.confirmed ? t('✓ 已确认版本', '✓ Confirmed version') : t('✓ 当前预览版本', '✓ Current preview')
        : st.confirmed ? t(`切换至 V${ver.version}`, `Switch to V${ver.version}`) : t(`预览 V${ver.version}`, `Preview V${ver.version}`);
      pickBtn.disabled = busy || isSelected;
      pickBtn.onclick = async () => {
        if (st.confirmed && !await showConfirmDialog(
          t(`切换至 V${ver.version}？`, `Switch to V${ver.version}?`),
          t('已确认的图片保留在画廊。切换后请重新确认本步。如只想预览，请直接点图片。',
            'The confirmed image stays in the gallery. Confirm this step again after switching. Click an image to preview it.'),
          t('切换版本', 'Switch version'))) return;
        if (!box.isConnected || host.current()?.id !== owner) return;
        await host.request(4, { action: 'select_prototype_version', versionId: ver.id }, [6]);
      };
      const voiceUiBtn = host.voice({
        disabled: busy || blocked,
        onSpoken: (spoken) => {
          void host.generate(spoken);
        },
      });
      if (!uploadOnly && !blocked) card.append(voiceUiBtn);
      attachRecordingControl(voiceUiBtn);
      card.append(pickBtn);
      grid.append(card);
    });
    secGal.append(grid);
    box.append(secGal);
  }
}
