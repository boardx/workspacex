import { hasWorkspaceHost, microphoneMenu, startWorkspaceDictation } from './workspaceDictation';
import { projectGroup, groupRequest } from './projectGroupBridge';
import { createDrawingSetup } from './prototypeRuntime';
import { printWorkshop } from './browserPrint';
import './style.css';
import { resolveApiUrl, resolveMediaUrl, isEmbeddedRuntime } from './runtimeConfig';
import { marked } from 'marked';
import type { EngineStatus, ImageEngineStatus, SdParams, StepState, Workshop, WorkshopSummary } from './types';
import { open3DViewerModal } from './viewer3d';
import { buildIllustratedReportPdfHtml, computeReportStats } from './reportBuilder';
import { formatReportApiError, formatReportSourceNotice } from './reportProvenance';
import { openStepMethodModal, renderAcademyPage, renderAcademyConceptChipsHtml, bindAcademyConceptChips } from './academy';
import { narratorVoice, narratorSelectHtml, narratorSelectLightHtml, isCloudVoiceId, setCloudVoiceReady, isCloudVoiceReady, FacilitatorVoiceController, startPushToTalkRecording, type PushToTalkSession, type VoiceStatus } from './voice';
import {
  STEP_ACTIVITIES,
  AUDIO_FILE_ACCEPT,
  transcribeAudioFile,
  compressImageFileToDataUrl,
  detectTimerRequestFromText,
  getStepActivitySpec,
  openActivityTimerModal,
  recoverActivityTranscript,
  openMicDiagnosticsModal,
  startSenseVoiceLiveRecorder,
  type LiveRecorderHandle,
} from './activity';
import {
  ACTIVITY_SPEC_EN,
  AIDT_LOCALE_MESSAGE_TYPE,
  AIDT_LOCALE_READY_MESSAGE_TYPE,
  STEP_META_EN,
  getLang,
  getSpeechLocale,
  isEn,
  normalizeLangInput,
  setLang,
  t,
  tArtifactTitle,
  tEngineMsg,
  tField,
  tHwGpu,
  tHwReason,
  tHwRole,
  tHwTier,
  tModelDesc,
  tModelName,
  tScamper,
  tSizeLabel,
  type Lang,
} from './i18n';
import {
  CARD_TITLES,
  LOGO_HORIZONTAL,
  LOGO_WORKSPACEX,
  SCAMPER_METHODS,
  STEP_META,
  TEMPLATE_CSS,
  buildCardPdfHtml,
  buildCrazy8sPrintableHtml,
  materializeCard,
  numberQuestions,
} from './templates';
import { showConfirmDialog, showPromptDialog, showToast } from './ui';
import { createPersonaGeneration } from './personaGeneration';
import { createRecordingInputs } from './recordingInput';
import {
  getActiveAidtCloudPayload,
  getAidtGenerationStatus,
  injectCloudPolicyIntoSerializedBody,
  managedAidtRequest,
  withManagedJobWatch,
  installAidtCloudPolicyBridge,
  resolveCloudBlockedToastMessage,
  subscribeAidtCloudPayload,
} from './cloudBridge';

// --- Global App State ---
const isEmbeddedInWorkspaceX =
  typeof window !== 'undefined' && window.parent !== window;

interface WsxModelPolicySync {
  preset: string;
  label: string;
  model: string;
}

let wsxModelPolicy: WsxModelPolicySync | null = null;

function requestWorkspaceXModelManager(): void {
  if (typeof window === 'undefined' || !window.parent || window.parent === window) return;
  try {
    window.parent.postMessage({ type: 'wsx:open-model-manager' }, '*');
  } catch {}
}

let workshop: Workshop | null = null;
let workshops: WorkshopSummary[] = [];
let engineStatus: EngineStatus = {
  ok: false,
  port: 11434,
  models: [],
  activeModel: '',
  message: t('正在检查本地 Ollama 模型…', 'Checking local Ollama models…'),
};
let voiceStatus: VoiceStatus = {
  ok: false,
  mode: 'fallback-local-speech',
  port: 8088,
  model: 'MiniCPM-o 4.5 (4-bit · ~5.5GB)',
  duplex: false,
  message: t('正在检查内置 SenseVoice 离线语音服务…', 'Checking built-in SenseVoice offline voice service…'),
};
let voiceState: 'idle' | 'listening' | 'thinking' | 'speaking' = 'idle';
let voicePort = 8088;
interface FormaTemplate {
  id: string;
  name: string;
  nameEn: string;
  category: string;
  description: string;
  script: string;
}
let formaStatus: { ok: boolean; version?: string; message: string; templates: FormaTemplate[] } = {
  ok: false,
  message: t('正在检查内置 Forma 3D 建模引擎…', 'Checking built-in Forma 3D engine…'),
  templates: [],
};
let selectedSand3dTemplateId = '';
let selectedFormaOptionId = '';
let loadingFormaOptionsForWs = '';
let formaTweakDraft = '';
interface StagedImageAttachment {
  id: string;
  name: string;
  dataUrl: string;
}
const pendingComposerImages = new Map<number, StagedImageAttachment[]>();
function getComposerImages(stepIndex: number): StagedImageAttachment[] {
  return pendingComposerImages.get(stepIndex) || [];
}
function getMaxComposerImages(): number {
  if (typeof engineStatus.maxImages === 'number') return engineStatus.maxImages;
  return engineStatus.vision ? 3 : 0;
}
let appVersion = '2.2.52';
interface UpdateCheckInfo {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  platform: 'macos' | 'windows' | 'linux' | string;
  downloadUrl: string;
  filename: string;
  notes: string[];
  downloadPageUrl: string;
  downloadState?: {
    status: 'idle' | 'downloading' | 'ready' | 'error';
    downloadedBytes: number;
    totalBytes: number;
    percent: number;
    filePath: string;
    filename: string;
    error: string;
  };
}
let appUpdateInfo: UpdateCheckInfo | null = null;
let updatePollTimer: number | null = null;

async function checkForAppUpdate(manual = false) {
  try {
    const info = await api<UpdateCheckInfo>('/api/update/check');
    appUpdateInfo = info;
    if (info.currentVersion) appVersion = info.currentVersion;
    renderTopbar();
    if (manual) {
      if (info.hasUpdate) {
        openUpdateModal();
      } else {
        showToast(t(`✓ 当前已是最新版本 v${appVersion}`, `✓ You're up to date (v${appVersion})`), 'ok');
      }
    }
  } catch {
    if (manual) {
      showToast(t('检查更新失败，请检查网络或访问官网 workspacex.cn/zh/aidt/', 'Update check failed. Please check network.'), 'warn');
    }
  }
}

function formatBytesMb(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function openUpdateModal() {
  document.getElementById('aidt-update-modal-overlay')?.remove();
  const info = appUpdateInfo;
  if (!info) return;

  const overlay = document.createElement('div');
  overlay.id = 'aidt-update-modal-overlay';
  overlay.className = 'update-modal-overlay';

  const isMac = info.platform === 'macos';
  const isWin = info.platform === 'windows';
  const platLabel = isMac ? 'macOS (Apple Silicon)' : isWin ? 'Windows x64' : info.platform;
  const notesHtml = (info.notes && info.notes.length > 0
    ? info.notes
    : [t('包含最新功能优化与稳定性修复，建议立即升级。', 'Includes the latest improvements and stability fixes.')]
  )
    .map((n) => `<li>${escapeHtml(n)}</li>`)
    .join('');

  overlay.innerHTML = `
    <div class="update-modal" role="dialog" aria-modal="true">
      <div class="update-modal-head">
        <div>
          <strong style="font-size:17px;color:var(--ink)">${t('🎉 发现 AIDT 新版本', '🎉 New AIDT Version Available')}</strong>
          <div style="font-size:12.5px;color:var(--muted);margin-top:3px">${t(`适用于 ${platLabel} · 保留全部本地模型与数据，无需重新下载模型`, `For ${platLabel} · Preserves all local AI models & workshops`)}</div>
        </div>
        <button type="button" class="ghost" id="upd-btn-close" style="font-size:16px;padding:2px 8px">×</button>
      </div>
      <div class="update-modal-body">
        <div class="update-ver-row">
          <span class="update-ver-chip">${t('当前版本', 'Current')} v${escapeHtml(info.currentVersion)}</span>
          <span style="color:var(--muted);font-weight:700">→</span>
          <span class="update-ver-chip new">${t('最新版本', 'Latest')} v${escapeHtml(info.latestVersion)}</span>
        </div>
        <div>
          <div style="font-size:12.5px;font-weight:700;color:var(--muted);margin-bottom:6px">${t('本次更新亮点', "What's New")}</div>
          <ul class="update-notes">${notesHtml}</ul>
        </div>
        <div id="upd-progress-wrap" class="update-progress-wrap" hidden>
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:12.5px;font-weight:600">
            <span id="upd-status-text">${t('准备下载安装包…', 'Preparing download…')}</span>
            <span id="upd-pct-text" class="tabular-nums">0%</span>
          </div>
          <div class="update-progress-track"><div id="upd-progress-fill" class="update-progress-fill" style="width:0%"></div></div>
          <small id="upd-bytes-text" style="color:var(--muted)"></small>
        </div>
        <div id="upd-done-tip" style="display:none;padding:10px 12px;border-radius:10px;background:#e8f7f1;border:1px solid #b5e3d4;color:#0a7a61;font-size:13px;line-height:1.55"></div>
        <div id="upd-err-tip" style="display:none;padding:10px 12px;border-radius:10px;background:#fdf0ee;border:1px solid #f2c3bc;color:#b83a3a;font-size:13px;line-height:1.55"></div>
      </div>
      <div class="update-modal-foot">
        <a href="${escapeHtml(info.downloadPageUrl || 'https://workspacex.cn/zh/aidt/')}" target="_blank" rel="noopener" style="font-size:12.5px;color:var(--muted);text-decoration:underline">${t('🌐 前往官网下载页', '🌐 Open Download Page')}</a>
        <div style="display:flex;gap:8px;align-items:center">
          <button type="button" id="upd-btn-reveal" hidden>${t('📂 打开所在文件夹', '📂 Show in Folder')}</button>
          <button type="button" class="primary" id="upd-btn-action">${t('🚀 一键下载并启动升级', '🚀 Download & Upgrade Now')}</button>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  const closeModal = () => {
    if (updatePollTimer !== null) {
      window.clearInterval(updatePollTimer);
      updatePollTimer = null;
    }
    overlay.remove();
  };

  overlay.querySelector('#upd-btn-close')?.addEventListener('click', closeModal);
  overlay.addEventListener('click', (ev) => {
    if (ev.target === overlay) closeModal();
  });

  const progWrap = overlay.querySelector('#upd-progress-wrap') as HTMLElement;
  const statusTxt = overlay.querySelector('#upd-status-text') as HTMLElement;
  const pctTxt = overlay.querySelector('#upd-pct-text') as HTMLElement;
  const fillEl = overlay.querySelector('#upd-progress-fill') as HTMLElement;
  const bytesTxt = overlay.querySelector('#upd-bytes-text') as HTMLElement;
  const doneTip = overlay.querySelector('#upd-done-tip') as HTMLElement;
  const errTip = overlay.querySelector('#upd-err-tip') as HTMLElement;
  const actionBtn = overlay.querySelector('#upd-btn-action') as HTMLButtonElement;
  const revealBtn = overlay.querySelector('#upd-btn-reveal') as HTMLButtonElement;

  let launchedOnce = false;
  const launchInstaller = async (reveal = false) => {
    try {
      await api('/api/update/install', { method: 'POST', body: JSON.stringify({ reveal }) });
      if (!reveal) {
        actionBtn.disabled = true;
        actionBtn.textContent = t('⏳ 正在自动安装并重启…', '⏳ Installing & Restarting…');
        doneTip.style.display = 'block';
        doneTip.innerHTML = t(
          '<strong>✓ 正在全自动安装新版并重启 AIDT！</strong><br/>无需手动退出、无需拖拽或点击「下一步」，系统将在 <b>3–10 秒</b>内自动替换新版并重新打开（所有本地模型与工作坊数据 100% 自动保留）。',
          '<strong>✓ Installing update & restarting AIDT automatically!</strong><br/>No manual quit, drag, or wizard clicks needed — AIDT will replace itself and relaunch in <b>3–10 seconds</b> (all local AI models & workshops are preserved).'
        );
      }
    } catch (err) {
      errTip.style.display = 'block';
      errTip.textContent = (err as Error).message || t('无法自动打开安装包，请点击「打开所在文件夹」手动运行', 'Unable to launch installer automatically');
    }
  };

  const applyDownloadState = (st: NonNullable<UpdateCheckInfo['downloadState']>) => {
    if (st.status === 'downloading') {
      progWrap.hidden = false;
      errTip.style.display = 'none';
      statusTxt.textContent = t(`正在高速下载 ${st.filename || info.filename}…`, `Downloading ${st.filename || info.filename}…`);
      pctTxt.textContent = `${st.percent}%`;
      fillEl.style.width = `${st.percent}%`;
      bytesTxt.textContent =
        st.totalBytes > 0
          ? `${formatBytesMb(st.downloadedBytes)} / ${formatBytesMb(st.totalBytes)}`
          : formatBytesMb(st.downloadedBytes);
      actionBtn.disabled = true;
      actionBtn.textContent = t(`⏳ 下载中 (${st.percent}%)…`, `⏳ Downloading (${st.percent}%)…`);
    } else if (st.status === 'ready') {
      progWrap.hidden = false;
      errTip.style.display = 'none';
      statusTxt.textContent = t('✓ 安装包下载完成并校验完整', '✓ Download complete');
      pctTxt.textContent = '100%';
      fillEl.style.width = '100%';
      bytesTxt.textContent = st.filePath ? `${t('保存位置：', 'Saved to: ')}${st.filePath}` : '';
      actionBtn.disabled = false;
      actionBtn.textContent = t('🚀 一键自动安装并重启', '🚀 Install & Restart Now');
      revealBtn.hidden = false;
      if (updatePollTimer !== null) {
        window.clearInterval(updatePollTimer);
        updatePollTimer = null;
      }
      if (!launchedOnce) {
        launchedOnce = true;
        void launchInstaller(false);
      }
    } else if (st.status === 'error') {
      progWrap.hidden = true;
      errTip.style.display = 'block';
      errTip.textContent = st.error || t('下载失败，请重试或点击左下角前往官网下载', 'Download failed, please retry or use the website link');
      actionBtn.disabled = false;
      actionBtn.textContent = t('🔄 重试下载', '🔄 Retry Download');
      if (updatePollTimer !== null) {
        window.clearInterval(updatePollTimer);
        updatePollTimer = null;
      }
    }
  };

  const startPolling = () => {
    if (updatePollTimer !== null) window.clearInterval(updatePollTimer);
    updatePollTimer = window.setInterval(async () => {
      try {
        const st = await api<NonNullable<UpdateCheckInfo['downloadState']>>('/api/update/status');
        if (appUpdateInfo) appUpdateInfo.downloadState = st;
        applyDownloadState(st);
      } catch {}
    }, 600);
  };

  if (info.downloadState && info.downloadState.status !== 'idle') {
    applyDownloadState(info.downloadState);
    if (info.downloadState.status === 'downloading') startPolling();
  }

  revealBtn.addEventListener('click', () => void launchInstaller(true));

  actionBtn.addEventListener('click', async () => {
    if (appUpdateInfo?.downloadState?.status === 'ready') {
      void launchInstaller(false);
      return;
    }
    if (!info.downloadUrl) {
      window.open(info.downloadPageUrl || 'https://workspacex.cn/zh/aidt/', '_blank');
      return;
    }
    errTip.style.display = 'none';
    doneTip.style.display = 'none';
    actionBtn.disabled = true;
    actionBtn.textContent = t('⏳ 正在启动下载…', '⏳ Starting download…');
    try {
      const st = await api<NonNullable<UpdateCheckInfo['downloadState']>>('/api/update/download', {
        method: 'POST',
        body: JSON.stringify({ url: info.downloadUrl, filename: info.filename }),
      });
      if (appUpdateInfo) appUpdateInfo.downloadState = st;
      applyDownloadState(st);
      if (st.status === 'downloading') startPolling();
    } catch (err) {
      errTip.style.display = 'block';
      errTip.textContent = (err as Error).message || t('无法启动下载', 'Failed to start download');
      actionBtn.disabled = false;
      actionBtn.textContent = t('🔄 重试下载', '🔄 Retry Download');
    }
  });
}
let storyboardGenStatus = '';
let storyboardGenProgress = { current: 0, total: 0 };
let storyboardCancelRequested = false;
let storyboardUsePrevRef = false;
let storyboardCountDraft: number | null = null;
let sbFocusIdx = 0;
let storyboardGeneratingIdx: number | null = null;
const sbEdits = new Map<string, { title: string; desc: string; prompt: string }>();
let pptGenStatus = '';
let pptGenProgress = { current: 0, total: 0 };
let pptCancelRequested = false;
let pptCountDraft: number | null = null;
type Sand3dSearchItem = {
  id: string;
  name: string;
  dataset: string;
  family: string;
  parts: number;
  joints: number;
  loc: number;
  hasGlb: boolean;
  imageUrl: string;
  glbUrl: string;
  hfDatasetUrl: string;
};
let sand3dSearchQuery = '';
let sand3dResolvedQuery = '';
let sand3dSearchTotal = 0;
let sand3dSearchLoading = false;
let sand3dSearchError = '';
let sand3dSearchForWs = '';
let sand3dSearchItems: Sand3dSearchItem[] = [];
let selectedSand3dRef: Sand3dSearchItem | null = null;
let formaBaseTab: 'ai' | 'sand3d' = 'ai';
let step4Stage: 'crazy8' | 'brainstorm' | 'scamper' | 'converge' = 'crazy8';
let llmTestState: { testing: boolean; ok?: boolean; text: string } = { testing: false, text: '' };
let imageTestState: { testing: boolean; ok?: boolean; text: string; dataUrl?: string } = { testing: false, text: '' };
let imageStatus: ImageEngineStatus & {
  sdcppReady?: boolean;
  zImageWeightsReady?: boolean;
  zImageReady?: boolean;
  flux2WeightsReady?: boolean;
  flux2Ready?: boolean;
  sd15Ready?: boolean;
  activeBackend?: string;
} = {
  ok: false,
  port: 8090,
  model: 'FLUX.2 Klein 4B Q4 (stable-diffusion.cpp)',
  device: '',
  message: t('正在检查 FLUX.2 Klein 4B Q4 本地生图引擎…', 'Checking local FLUX.2 Klein 4B Q4 image engine…'),
};
let imagePort = 8090;
const IMAGE_BACKEND_STORAGE_KEY = 'aidt_image_backend_v1';
let imageBackend: 'flux2-klein-4b' = 'flux2-klein-4b';
function saveImageBackend(_v: string) {
  imageBackend = 'flux2-klein-4b';
  try {
    localStorage.setItem(IMAGE_BACKEND_STORAGE_KEY, 'flux2-klein-4b');
  } catch {}
}

// Persisted SD Generation Parameters
const SD_PARAMS_STORAGE_KEY = 'aidt_sd_params_v1';
const DEFAULT_SD_PARAMS: SdParams = {
  steps: 4,
  guidanceScale: 1.0,
  sizePreset: 'auto',
  aspectRatio: '16:9',
  outputMegapixels: '0.5',
  outputFormat: 'png',
  goFast: true,
  seed: 42,
  promptPrefix: '',
  negativePrompt: '',
};
const VALID_SIZE_PRESETS: ReadonlyArray<SdParams['sizePreset']> = [
  'auto',
  '768x512',
  '512x768',
  '768x768',
  '512x512',
];

function loadSdParams(): SdParams {
  try {
    const raw = localStorage.getItem(SD_PARAMS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SD_PARAMS };
    const parsed = JSON.parse(raw) as Partial<SdParams>;
    const steps =
      typeof parsed.steps === 'number' && Number.isFinite(parsed.steps)
        ? Math.max(4, Math.min(12, Math.round(parsed.steps)))
        : DEFAULT_SD_PARAMS.steps;
    const guidanceScale =
      typeof parsed.guidanceScale === 'number' && Number.isFinite(parsed.guidanceScale)
        ? Math.max(1.0, Math.min(8.0, Math.round(parsed.guidanceScale * 2) / 2))
        : DEFAULT_SD_PARAMS.guidanceScale;
    const sizePreset =
      typeof parsed.sizePreset === 'string' &&
      (VALID_SIZE_PRESETS as ReadonlyArray<string>).includes(parsed.sizePreset)
        ? (parsed.sizePreset as SdParams['sizePreset'])
        : DEFAULT_SD_PARAMS.sizePreset;
    const seed =
      typeof parsed.seed === 'number' && Number.isFinite(parsed.seed) && parsed.seed >= 0
        ? Math.floor(parsed.seed)
        : null;
    const aspectRatio = (['16:9', '4:3', '3:2', '1:1', '9:16'].includes(String(parsed.aspectRatio)) ? parsed.aspectRatio : '16:9') as SdParams['aspectRatio'];
    const outputMegapixels = (['0.25', '0.5', '1'].includes(String(parsed.outputMegapixels)) ? parsed.outputMegapixels : '0.5') as SdParams['outputMegapixels'];
    const outputFormat: 'png' = 'png';
    const goFast = typeof parsed.goFast === 'boolean' ? parsed.goFast : true;
    const finalSeed = parsed.seed === undefined ? 42 : seed;
    const promptPrefix = typeof parsed.promptPrefix === 'string' ? parsed.promptPrefix : '';
    const negativePrompt = typeof parsed.negativePrompt === 'string' ? parsed.negativePrompt : '';
    return { steps, guidanceScale, sizePreset, aspectRatio, outputMegapixels, outputFormat, goFast, seed: finalSeed, promptPrefix, negativePrompt };
  } catch {
    return { ...DEFAULT_SD_PARAMS };
  }
}

function saveSdParams(p: SdParams) {
  sdParams = { ...p };
  try {
    localStorage.setItem(SD_PARAMS_STORAGE_KEY, JSON.stringify(sdParams));
  } catch {}
}

function resolveAspectMpDimensions(aspectRatio: string = '16:9', mpStr: string = '0.5'): { width: number; height: number } {
  const mp = Math.max(0.25, Math.min(1.0, Number(mpStr) || 0.5));
  const [rw, rh] = aspectRatio === '4:3' ? [4, 3] : aspectRatio === '3:2' ? [3, 2] : aspectRatio === '1:1' ? [1, 1] : aspectRatio === '9:16' ? [9, 16] : [16, 9];
  const totalPx = mp * 1_000_000;
  const rawW = Math.sqrt(totalPx * (rw / rh));
  const rawH = rawW * (rh / rw);
  const snap64 = (n: number) => Math.max(256, Math.min(1280, Math.round(n / 64) * 64));
  return { width: snap64(rawW), height: snap64(rawH) };
}

function buildSdParamsPayload(): Record<string, unknown> {
  const ar = sdParams.aspectRatio || '16:9';
  const mp = sdParams.outputMegapixels || '0.5';
  const goFast = sdParams.goFast !== false;
  const dims = resolveAspectMpDimensions(ar, mp);
  const payload: Record<string, unknown> = {
    steps: sdParams.steps,
    guidanceScale: sdParams.guidanceScale,
    seed: sdParams.seed,
    aspectRatio: ar,
    outputMegapixels: mp,
    outputFormat: 'png',
    goFast,
    width: dims.width,
    height: dims.height,
    promptPrefix: sdParams.promptPrefix.trim(),
    negativePrompt: sdParams.negativePrompt.trim(),
    backend: imageBackend,
  };
  return payload;
}

function activeImageEngineMeta(): {
  kind: 'flux2' | 'zimage' | 'sd15';
  title: string;
  shortName: string;
  isDistilled: boolean;
  defaultSteps: number;
  minSteps: number;
  maxSteps: number;
  stepsHint: string;
  defaultCfg: number;
  maxCfg: number;
  cfgStep: number;
  cfgHint: string;
  fastSteps: number;
  balSteps: number;
  hiSteps: number;
} {
  const effectiveKind: 'flux2' | 'zimage' | 'sd15' = 'flux2';
  if (effectiveKind === 'flux2') {
    return {
      kind: 'flux2',
      title: t('FLUX.2 Klein 4B Q4 (stable-diffusion.cpp)', 'FLUX.2 Klein 4B Q4 (stable-diffusion.cpp)'),
      shortName: 'FLUX.2 Klein 4B',
      isDistilled: true,
      defaultSteps: 4,
      minSteps: 2,
      maxSteps: 8,
      stepsHint: t('FLUX.2 Klein 推荐 4 步（M1 16G 约 18–25 秒直出）', 'FLUX.2 Klein: 4 steps recommended (~20s on M1 16GB)'),
      defaultCfg: 1.0,
      maxCfg: 2.5,
      cfgStep: 0.1,
      cfgHint: t('蒸馏模型推荐 CFG 1.0（无需双倍推理，速度翻倍）', 'Distilled model: CFG 1.0 recommended (2x faster)'),
      fastSteps: 3,
      balSteps: 4,
      hiSteps: 6,
    };
  }
  if (effectiveKind === 'zimage') {
    return {
      kind: 'zimage',
      title: t('Z-Image-Turbo Q4 (Metal 加速)', 'Z-Image-Turbo Q4 (Metal)'),
      shortName: 'Z-Image-Turbo',
      isDistilled: true,
      defaultSteps: 4,
      minSteps: 4,
      maxSteps: 10,
      stepsHint: t('Z-Image-Turbo 推荐 4–6 步（M1 16G 建议 4 步提速）', 'Z-Image-Turbo: 4–6 steps recommended (4 steps for M1)'),
      defaultCfg: 1.0,
      maxCfg: 2.5,
      cfgStep: 0.1,
      cfgHint: t('Turbo 蒸馏模型推荐 CFG 1.0（速度翻倍）', 'Turbo distilled model: CFG 1.0 recommended (2x faster)'),
      fastSteps: 4,
      balSteps: 4,
      hiSteps: 6,
    };
  }
  return {
    kind: 'sd15',
    title: t('SD 1.5 + LCM 加速', 'SD 1.5 + LCM'),
    shortName: 'SD 1.5 + LCM',
    isDistilled: false,
    defaultSteps: 6,
    minSteps: 4,
    maxSteps: 12,
    stepsHint: t('LCM 推荐 4–8 步（M1 16G 推荐 4 步快速出图）', 'Recommended 4–8 for LCM (4 steps for fast M1)'),
    defaultCfg: 1.8,
    maxCfg: 8.0,
    cfgStep: 0.5,
    cfgHint: t('LCM 推荐 1.5–2.5', 'Recommended 1.5–2.5 for LCM'),
    fastSteps: 4,
    balSteps: 6,
    hiSteps: 8,
  };
}

function renderSdParamsCardHtml(prefix: string): string {
  const p = sdParams;
  const eng = activeImageEngineMeta();
  const displaySteps = Math.max(eng.minSteps, Math.min(eng.maxSteps, eng.isDistilled && p.steps > eng.maxSteps ? eng.defaultSteps : p.steps));
  const displayCfg = eng.isDistilled && p.guidanceScale > eng.maxCfg ? eng.defaultCfg : p.guidanceScale;
  return `
    <div class="card-box sd-params-card" id="${prefix}-panel" style="margin-top:12px">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px">
        <strong style="font-size:14px">${t(`⚙️ ${eng.shortName} 生成参数配置`, `⚙️ ${eng.shortName} Generation Parameters`)}</strong>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          <button type="button" class="field-pill" data-sd-preset="fast" style="cursor:pointer">${t('⚡ M1 极速草图', '⚡ M1 Fast')}</button>
          <button type="button" class="field-pill" data-sd-preset="balanced" style="cursor:pointer">${t('⚖️ 均衡推荐', '⚖️ Balanced')}</button>
          <button type="button" class="field-pill" data-sd-preset="storyboard" style="cursor:pointer">${t('🎞️ 精细故事板', '🎞️ High-Res Storyboard')}</button>
          <span id="${prefix}-saved-badge" style="font-size:12px;color:var(--ok);opacity:0;transition:opacity .2s">${t('✓ 已自动保存', '✓ Auto-saved')}</span>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px">
        <label style="display:flex;flex-direction:column;gap:4px;font-size:12.5px">
          <span style="display:flex;justify-content:space-between;align-items:center">
            <strong>${t('推理步数 (Steps)', 'Inference Steps')}</strong>
            <span id="${prefix}-steps-val" style="font-variant-numeric:tabular-nums;color:var(--accent);font-weight:700">${displaySteps}</span>
          </span>
          <input id="${prefix}-steps" type="range" min="${eng.minSteps}" max="${eng.maxSteps}" step="1" value="${displaySteps}" />
          <small style="color:var(--muted)">${eng.stepsHint}</small>
        </label>
        <label style="display:flex;flex-direction:column;gap:4px;font-size:12.5px">
          <span style="display:flex;justify-content:space-between;align-items:center">
            <strong>${t('引导强度 (CFG)', 'Guidance Scale (CFG)')}</strong>
            <span id="${prefix}-cfg-val" style="font-variant-numeric:tabular-nums;color:var(--accent);font-weight:700">${displayCfg.toFixed(1)}</span>
          </span>
          <input id="${prefix}-cfg" type="range" min="1.0" max="${eng.maxCfg}" step="${eng.cfgStep}" value="${displayCfg}" />
          <small style="color:var(--muted)">${eng.cfgHint}</small>
        </label>
        <label style="display:flex;flex-direction:column;gap:4px;font-size:12.5px">
          <strong>${t('画幅比例 (aspect_ratio)', 'Aspect Ratio')}</strong>
          <select id="${prefix}-aspect" style="padding:6px 8px;border:1px solid var(--border);border-radius:8px;background:#fff">
            <option value="16:9" ${(p.aspectRatio || '16:9') === '16:9' ? 'selected' : ''}>16:9 (${t('故事板默认宽屏', 'Storyboard Default')})</option>
            <option value="4:3" ${p.aspectRatio === '4:3' ? 'selected' : ''}>4:3</option>
            <option value="3:2" ${p.aspectRatio === '3:2' ? 'selected' : ''}>3:2</option>
            <option value="1:1" ${p.aspectRatio === '1:1' ? 'selected' : ''}>1:1</option>
            <option value="9:16" ${p.aspectRatio === '9:16' ? 'selected' : ''}>9:16</option>
          </select>
        </label>
        <label style="display:flex;flex-direction:column;gap:4px;font-size:12.5px">
          <strong>${t('输出像素 (output_megapixels)', 'Output Megapixels')}</strong>
          <select id="${prefix}-mp" style="padding:6px 8px;border:1px solid var(--border);border-radius:8px;background:#fff">
            <option value="0.5" ${(p.outputMegapixels || '0.5') === '0.5' ? 'selected' : ''}>0.5 MP（${t('日常推荐 · 960×512', 'Daily Default · 960×512')}）</option>
            <option value="0.25" ${p.outputMegapixels === '0.25' ? 'selected' : ''}>0.25 MP（${t('只看构图极速 · 640×384', 'Fast Layout · 640×384')}）</option>
            <option value="1" ${p.outputMegapixels === '1' ? 'selected' : ''}>1.0 MP（${t('细线更清晰 · 1280×768', 'Crisp Fine Lines · 1280×768')}）</option>
          </select>
        </label>
        <label style="display:flex;flex-direction:column;gap:4px;font-size:12.5px">
          <strong>${t('输出格式 & 极速模式', 'Format & Go Fast')}</strong>
          <div style="display:flex;gap:8px;align-items:center">
            <select id="${prefix}-format" style="padding:6px 8px;border:1px solid var(--border);border-radius:8px;background:#fff;width:88px">
              <option value="png" selected>PNG</option>
            </select>
            <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;font-size:12px;margin:0;white-space:nowrap">
              <input id="${prefix}-gofast" type="checkbox" ${p.goFast !== false ? 'checked' : ''} />
              <span>go_fast (${p.goFast !== false ? '4 steps' : '6 steps'})</span>
            </label>
          </div>
          <small style="color:var(--muted)">${t('固定 seed（如 42）可对比 go_fast 开关的手部与轮廓细节', 'Keep seed fixed (e.g. 42) to compare go_fast ON vs OFF')}</small>
        </label>
        <label style="display:flex;flex-direction:column;gap:4px;font-size:12.5px">
          <strong>${t('随机种子 (Seed)', 'Random Seed')}</strong>
          <div style="display:flex;gap:6px;align-items:center">
            <input id="${prefix}-seed" type="number" min="0" step="1" value="${p.seed !== null ? p.seed : ''}" placeholder="${t('留空为随机', 'Empty = Random')}" style="flex:1;min-width:0;padding:6px 8px;border:1px solid var(--border);border-radius:8px;background:#fff" />
            <button type="button" id="${prefix}-seed-rand" title="${t('生成随机种子', 'Generate random seed')}" style="padding:5px 8px">🎲</button>
            <button type="button" id="${prefix}-seed-clear" title="${t('清空（恢复随机）', 'Clear (use random)')}" style="padding:5px 8px">✕</button>
          </div>
        </label>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px;margin-top:10px">
        <label style="display:flex;flex-direction:column;gap:4px;font-size:12.5px">
          <strong>${t('自定义正向风格词 · 可选', 'Custom Style Prompt Boost · Optional')}</strong>
          <input id="${prefix}-prefix" type="text" value="${escapeHtml(p.promptPrefix)}" placeholder="${t('例如：minimalist black ink line art', 'e.g. minimalist black ink line art')}" style="padding:6px 8px;border:1px solid var(--border);border-radius:8px;background:#fff" />
        </label>
        ${
          eng.isDistilled
            ? `<div style="display:flex;flex-direction:column;justify-content:center;gap:4px;font-size:12px;color:var(--muted);background:#f8fafc;border:1px dashed var(--border);border-radius:8px;padding:8px 10px">
                <strong>⚡ ${eng.shortName} ${t('M1 极速提示', 'M1 Speed Tip')}</strong>
                <span>${t('已默认启用 CPU 权重卸载（--offload-to-cpu）与 CFG 1.0 单通道加速，16GB Mac 不会卡顿换页。', 'CPU offload (--offload-to-cpu) & CFG 1.0 single-pass enabled automatically for smooth 16GB M1 speed.')}</span>
              </div>`
            : `<label style="display:flex;flex-direction:column;gap:4px;font-size:12.5px">
                <strong>${t('自定义反向排除词 · 可选', 'Custom Negative Prompt · Optional')}</strong>
                <input id="${prefix}-neg" type="text" value="${escapeHtml(p.negativePrompt)}" placeholder="${t('例如：dark, 3d render, text, watermark', 'e.g. dark, 3d render, text, watermark')}" style="padding:6px 8px;border:1px solid var(--border);border-radius:8px;background:#fff" />
              </label>`
        }
      </div>
      <div class="actions" style="margin-top:10px;justify-content:flex-end">
        <button type="button" id="${prefix}-reset">${t('↺ 恢复该引擎推荐参数', '↺ Reset Engine Defaults')}</button>
      </div>
    </div>
  `;
}

function bindSdParamsControls(root: HTMLElement, prefix: string, onReset?: () => void) {
  const stepsEl = root.querySelector(`#${prefix}-steps`) as HTMLInputElement | null;
  const stepsValEl = root.querySelector(`#${prefix}-steps-val`) as HTMLElement | null;
  const cfgEl = root.querySelector(`#${prefix}-cfg`) as HTMLInputElement | null;
  const cfgValEl = root.querySelector(`#${prefix}-cfg-val`) as HTMLElement | null;
  const sizeEl = root.querySelector(`#${prefix}-size`) as HTMLSelectElement | null;
  const aspectEl = root.querySelector(`#${prefix}-aspect`) as HTMLSelectElement | null;
  const mpEl = root.querySelector(`#${prefix}-mp`) as HTMLSelectElement | null;
  const goFastEl = root.querySelector(`#${prefix}-gofast`) as HTMLInputElement | null;
  const seedEl = root.querySelector(`#${prefix}-seed`) as HTMLInputElement | null;
  const seedRandBtn = root.querySelector(`#${prefix}-seed-rand`) as HTMLButtonElement | null;
  const seedClearBtn = root.querySelector(`#${prefix}-seed-clear`) as HTMLButtonElement | null;
  const prefixEl = root.querySelector(`#${prefix}-prefix`) as HTMLInputElement | null;
  const negEl = root.querySelector(`#${prefix}-neg`) as HTMLInputElement | null;
  const resetBtn = root.querySelector(`#${prefix}-reset`) as HTMLButtonElement | null;
  const savedBadge = root.querySelector(`#${prefix}-saved-badge`) as HTMLElement | null;

  let badgeTimer: number | null = null;
  const flashSaved = () => {
    if (!savedBadge) return;
    savedBadge.style.opacity = '1';
    if (badgeTimer !== null) clearTimeout(badgeTimer);
    badgeTimer = window.setTimeout(() => {
      savedBadge.style.opacity = '0';
      badgeTimer = null;
    }, 1400);
  };

  stepsEl?.addEventListener('input', () => {
    const eng = activeImageEngineMeta();
    const val = Math.max(eng.minSteps, Math.min(eng.maxSteps, Math.round(Number(stepsEl.value) || eng.defaultSteps)));
    if (stepsValEl) stepsValEl.textContent = String(val);
    saveSdParams({ ...sdParams, steps: val });
    flashSaved();
  });

  root.querySelectorAll<HTMLButtonElement>('[data-sd-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const eng = activeImageEngineMeta();
      const preset = btn.dataset.sdPreset;
      const next: SdParams =
        preset === 'fast'
          ? { ...sdParams, steps: eng.fastSteps, guidanceScale: eng.isDistilled ? 1.0 : 1.5, outputMegapixels: '0.25', goFast: true, sizePreset: '512x512' }
          : preset === 'storyboard'
            ? { ...sdParams, steps: eng.hiSteps, guidanceScale: eng.isDistilled ? 1.0 : 2.0, outputMegapixels: '1', goFast: false, sizePreset: eng.isDistilled ? '768x512' : '768x768' }
            : { ...sdParams, steps: eng.balSteps, guidanceScale: eng.defaultCfg, outputMegapixels: '0.5', goFast: true, sizePreset: 'auto' };
      saveSdParams(next);
      if (stepsEl) stepsEl.value = String(next.steps);
      if (stepsValEl) stepsValEl.textContent = String(next.steps);
      if (cfgEl) cfgEl.value = String(next.guidanceScale);
      if (cfgValEl) cfgValEl.textContent = next.guidanceScale.toFixed(1);
      if (sizeEl) sizeEl.value = next.sizePreset;
      if (mpEl) mpEl.value = next.outputMegapixels || '0.5';
      if (goFastEl) goFastEl.checked = next.goFast !== false;
      flashSaved();
    });
  });

  cfgEl?.addEventListener('input', () => {
    const eng = activeImageEngineMeta();
    const raw = Number(cfgEl.value) || eng.defaultCfg;
    const val = eng.isDistilled
      ? Math.max(1.0, Math.min(eng.maxCfg, Math.round(raw * 10) / 10))
      : Math.max(1.0, Math.min(8.0, Math.round(raw * 2) / 2));
    if (cfgValEl) cfgValEl.textContent = val.toFixed(1);
    saveSdParams({ ...sdParams, guidanceScale: val });
    flashSaved();
  });

  aspectEl?.addEventListener('change', () => {
    saveSdParams({ ...sdParams, aspectRatio: aspectEl.value as SdParams['aspectRatio'] });
    flashSaved();
  });
  mpEl?.addEventListener('change', () => {
    saveSdParams({ ...sdParams, outputMegapixels: mpEl.value as SdParams['outputMegapixels'] });
    flashSaved();
  });
  goFastEl?.addEventListener('change', () => {
    const gf = goFastEl.checked;
    const nextSteps = gf ? 4 : 6;
    saveSdParams({ ...sdParams, goFast: gf, steps: nextSteps });
    if (stepsEl) stepsEl.value = String(nextSteps);
    if (stepsValEl) stepsValEl.textContent = String(nextSteps);
    flashSaved();
  });
  sizeEl?.addEventListener('change', () => {
    const val = sizeEl.value as SdParams['sizePreset'];
    if ((VALID_SIZE_PRESETS as ReadonlyArray<string>).includes(val)) {
      saveSdParams({ ...sdParams, sizePreset: val });
      flashSaved();
    }
  });

  seedEl?.addEventListener('input', () => {
    const raw = seedEl.value.trim();
    const parsed = raw === '' ? null : Math.max(0, Math.floor(Number(raw)));
    saveSdParams({ ...sdParams, seed: parsed !== null && Number.isFinite(parsed) ? parsed : null });
    flashSaved();
  });

  seedRandBtn?.addEventListener('click', () => {
    const nextSeed = Math.floor(Math.random() * 2147483647);
    if (seedEl) seedEl.value = String(nextSeed);
    saveSdParams({ ...sdParams, seed: nextSeed });
    flashSaved();
  });

  seedClearBtn?.addEventListener('click', () => {
    if (seedEl) seedEl.value = '';
    saveSdParams({ ...sdParams, seed: null });
    flashSaved();
  });

  prefixEl?.addEventListener('input', () => {
    saveSdParams({ ...sdParams, promptPrefix: prefixEl.value });
    flashSaved();
  });

  negEl?.addEventListener('input', () => {
    saveSdParams({ ...sdParams, negativePrompt: negEl.value });
    flashSaved();
  });

  resetBtn?.addEventListener('click', () => {
    saveSdParams({ ...DEFAULT_SD_PARAMS });
    showToast(t('已恢复 SD 默认生成参数', 'SD generation parameters reset to defaults'), 'ok');
    if (onReset) {
      onReset();
    }
  });
}

let sdParams: SdParams = loadSdParams();

function stepTitleByIdx(idx: number): string {
  return isEn() && STEP_META_EN[idx] ? STEP_META_EN[idx].title : STEP_META[idx]?.title || '';
}
function stepSubtitleByIdx(idx: number): string {
  return isEn() && STEP_META_EN[idx] ? STEP_META_EN[idx].subtitle : STEP_META[idx]?.subtitle || '';
}

let autoSpeakReplies = true;
let autoIntroVoice = true;
let drawerOpen = false;
let imageTestPromptDraft = '';
let busy = false;
let page = -2; // -2: lobby, -1: overview, 0..5: steps 01..06, 6: review, 7: step 07 report, 8: local models
let renderedPage: number | null = null;
let selectedCard = 0;
let editingCard = false;
let dirtyCard = false;
let reportEditing = false;
let reportGeneration: 'model' | 'template' | null = null;
let reportDraftMarkdown: string | null = null;
let reportDirty = false;
let lobbySearch = '';
let facilitatorCompact = typeof window !== 'undefined' && window.innerHeight <= 860;

// Unsent user input drafts (preserved across re-renders & voice/status updates)
const composerDrafts: Record<number, string> = {};
const fieldDrafts: Record<string, string> = {};
const TRACKED_FIELD_IDS = ['discovery-scene', 'discovery-behavior', 'fact-input'] as const;

function clearAllInputDrafts() {
  step4Stage = 'crazy8';
  reportEditing = false;
  reportDraftMarkdown = null;
  reportDirty = false;
  for (const key of Object.keys(composerDrafts)) {
    delete composerDrafts[Number(key)];
  }
  for (const key of Object.keys(fieldDrafts)) {
    delete fieldDrafts[key];
  }
}

function isUserTypingInChat(): boolean {
  if (document.activeElement?.id === 'chat-input') return true;
  const chatEl = document.getElementById('chat-input') as HTMLTextAreaElement | null;
  if (chatEl && chatEl.value.trim().length > 0) return true;
  if ((composerDrafts[page] || '').trim().length > 0) return true;
  return false;
}

// Local Model Manager state
interface ModelCatalogItem {
  id: string;
  name: string;
  category?: string;
  provider?: string;
  description?: string;
  size?: string | number;
  sizeLabel?: string;
  sizeBytes?: number;
  estimatedBytes?: number;
  recommended?: boolean;
  hardwareRecommended?: boolean;
  installed?: boolean;
  builtin?: boolean;
  builtIn?: boolean;
  status?: string;
  resumable?: boolean;
  progress?: number;
  percent?: number;
  downloadedBytes?: number;
  totalBytes?: number;
  downloadedMB?: number;
  totalMB?: number;
  speedBps?: number;
  speedMBps?: number;
  speed?: number;
  currentFile?: string;
  filename?: string;
  error?: string;
  message?: string;
}

interface HardwareRecommendedEntry {
  role: 'llm' | 'voice' | 'image';
  roleLabel: string;
  id: string;
  name: string;
  sizeLabel: string;
  reason: string;
}

interface HardwareRecommendation {
  os: string;
  arch: string;
  isAppleSilicon: boolean;
  cpuBrand: string;
  cpuCores: number;
  memoryGb: number;
  gpuSummary: string;
  tier: string;
  tierLabel: string;
  recommendedModelId: string;
  recommendedModelName: string;
  recommendedModelSize: string;
  recommendedVoiceModelId?: string;
  recommendedImageModelId?: string;
  recommendedModels?: HardwareRecommendedEntry[];
  secondaryModelId?: string;
  reason: string;
}

let modelCatalog: ModelCatalogItem[] = [];
let hardwareInfo: HardwareRecommendation | null = null;
let onboardingFirstLaunch = false;
let voiceInterimText = '';
let pendingUserMessage: { stepIndex: number; text: string; progressMsg?: string; progressPct?: number } | null = null;
let facilitatorSpeechSpeed = 1;
try {
  const savedSpeed = Number(localStorage.getItem('aidt_speech_speed_v1'));
  if (savedSpeed >= 0.8 && savedSpeed <= 1.25) facilitatorSpeechSpeed = savedSpeed;
} catch {}
let modelsLoading = false;
let modelsError = '';
let selectedMirror = 'https://hf-mirror.com';
let modelsPollTimerId: number | null = null;
const modelActionBusy: Record<string, boolean> = {};

// Crazy 8s timer state (8 panels x 60s)
let crazySeconds = 480;
let crazyTimerId: number | null = null;

// Step 02 post-interview live recording & magic-wand hint state
let step2SubStage: 'interview' | 'card' | null = null;
let interviewRecording = false;
let interviewRecSeconds = 0;
let interviewRecTimerId: number | null = null;
let interviewNativeSpeechActive = false;
let interviewPrevNativeHandler: any = null;
let interviewRecognition: any = null;
let interviewBaseTranscript = '';
let interviewTranscriptDraft: string | null = null;
let step2LiveRecorder: LiveRecorderHandle | null = null;
const step2QuoteHintById = new Map<string, { quote: string; reason: string; aiPowered: boolean }>();
const step2DiscoveryUnlockedIds = new Set<string>();
let step2MagicBusy = false;
let step2AudioUploadBusy = false;
let composerAudioBusy = false;
let step2DocUploadBusy = false;
let step3PortraitBusy = false;
let step3PortraitBusyId: string | null = null;
let step3IteratingPersonaId: string | null = null;
const personaGeneration = createPersonaGeneration({
  current: () => workshop,
  disabled: () => busy || step3PortraitBusy,
  setBusy: (value) => { busy = value; render(); },
  replace: (next) => { workshop = next; },
  generate: async (id, count, append) => {
    const res = await api<{ workshop: Workshop }>(`/api/workshops/${id}/steps/2/action`, {
      method: 'POST',
      body: JSON.stringify({ action: 'synthesize_personas', count, append, engine: currentEnginePayload() }),
    });
    return res.workshop;
  },
  sync: (source) => postMaterializedArtifacts(source, 2, [3]),
});
let shouldScrollConvToBottom = false;
// A pending response for one participant must never cancel or replace another's notes.
const transcriptWrites = new Map<string, { timer?: number; writing?: Promise<boolean> }>();
let step2Stopping: Promise<void> = Promise.resolve();
const autoPersonaPhotoAttempted = new Set<string>();

function getSavedRightPanePct(): number {
  try {
    const raw = Number(localStorage.getItem('aidt_right_pane_pct_v2'));
    if (Number.isFinite(raw) && raw >= 22 && raw <= 62) return raw;
  } catch {}
  return 30;
}

function bindStageResizer() {
  const work = appEl.querySelector('.stage-work') as HTMLElement | null;
  const handle = appEl.querySelector('#stage-resizer') as HTMLElement | null;
  if (!work || !handle) return;
  const savedPct = getSavedRightPanePct();
  work.style.setProperty('--right-pane-pct', `${savedPct}%`);
  if (handle.dataset.bound === '1') return;
  handle.dataset.bound = '1';

  handle.addEventListener('dblclick', () => {
    work.style.setProperty('--right-pane-pct', '30%');
    try {
      localStorage.setItem('aidt_right_pane_pct_v2', '30');
    } catch {}
  });

  handle.addEventListener('pointerdown', (ev: PointerEvent) => {
    ev.preventDefault();
    document.body.classList.add('is-resizing-split');
    let latestPct = getSavedRightPanePct();

    const onMove = (e: PointerEvent) => {
      const rect = work.getBoundingClientRect();
      if (rect.width <= 0) return;
      const rightPx = rect.right - e.clientX;
      latestPct = Math.round(Math.max(22, Math.min(62, (rightPx / rect.width) * 100)) * 10) / 10;
      work.style.setProperty('--right-pane-pct', `${latestPct}%`);
    };

    const onUp = () => {
      document.body.classList.remove('is-resizing-split');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      try {
        localStorage.setItem('aidt_right_pane_pct_v2', String(latestPct));
      } catch {}
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  });
}

function formatDuration(totalSeconds: number): string {
  const mm = String(Math.floor(totalSeconds / 60)).padStart(2, '0');
  const ss = String(totalSeconds % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function stopInterviewRecording(updateUi = false) {
  interviewRecording = false;
  if (step2LiveRecorder) {
    const h = step2LiveRecorder;
    step2LiveRecorder = null;
    step2Stopping = h.stop();
  }
  if (interviewRecTimerId !== null) {
    clearInterval(interviewRecTimerId);
    interviewRecTimerId = null;
  }
  if (interviewNativeSpeechActive) {
    interviewNativeSpeechActive = false;
    try {
      (window as any).webkit?.messageHandlers?.aidtSpeech?.postMessage({ action: 'stop' });
    } catch {}
    if (interviewPrevNativeHandler) {
      (window as any).__aidtNativeSpeechEvent = interviewPrevNativeHandler;
    } else {
      try {
        delete (window as any).__aidtNativeSpeechEvent;
      } catch {}
    }
    interviewPrevNativeHandler = null;
  }
  if (interviewRecognition) {
    const rec = interviewRecognition;
    interviewRecognition = null;
    try {
      rec.onend = null;
      rec.onerror = null;
      rec.onresult = null;
      rec.stop();
    } catch {
      // ignore recognition stop errors
    }
  }
  if (updateUi) {
    const btn = document.getElementById('btn-interview-rec') as HTMLButtonElement | null;
    if (btn) {
      btn.textContent = t('🎙️ 开始访谈录音', '🎙️ Start Interview Recording');
      btn.classList.remove('accent');
    }
  }
}

function compressImageToDataUrl(file: File, maxDim = 1400): Promise<string> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        let { naturalWidth: w, naturalHeight: h } = img;
        if (!w || !h) {
          URL.revokeObjectURL(objectUrl);
          reject(new Error(t('无法读取图片尺寸', 'Unable to read image dimensions')));
          return;
        }
        if (Math.max(w, h) > maxDim) {
          const scale = maxDim / Math.max(w, h);
          w = Math.max(1, Math.round(w * scale));
          h = Math.max(1, Math.round(h * scale));
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          reject(new Error(t('浏览器不支持画布压缩', 'Browser does not support canvas compression')));
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        URL.revokeObjectURL(objectUrl);
        resolve(dataUrl);
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error(t('图片加载失败，请重试其他图片文件', 'Failed to load image, please try another file')));
    };
    img.src = objectUrl;
  });
}

const topbarEl = document.getElementById('topbar') as HTMLElement;
const drawerEl = document.getElementById('engine-drawer') as HTMLElement;
const appEl = document.getElementById('app') as HTMLElement;

function injectActiveLangIntoWorkshopBody(
  url: string,
  method: string | undefined,
  rawBody: BodyInit | null | undefined
): BodyInit | null | undefined {
  if ((method ?? 'GET').toUpperCase() !== 'POST') return rawBody;
  if (!/^\/(?:_aidt\/)?api\/workshops\/[^/]+\/(?:steps\/\d+\/|report\/generate)/i.test(url.trim())) {
    return rawBody;
  }
  if (rawBody === undefined || rawBody === null) {
    return JSON.stringify({ engine: { lang: getLang() } });
  }
  if (typeof rawBody !== 'string') return rawBody;
  try {
    const parsed = JSON.parse(rawBody) as Record<string, unknown>;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const existingEngine =
        parsed.engine && typeof parsed.engine === 'object' && !Array.isArray(parsed.engine)
          ? (parsed.engine as Record<string, unknown>)
          : null;
      if (!existingEngine) {
        parsed.engine = { lang: getLang() };
      } else if (!existingEngine.lang) {
        existingEngine.lang = getLang();
      }
      return JSON.stringify(parsed);
    }
  } catch {}
  return rawBody;
}

// --- API Helpers ---
async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const isSlow = /\/report\/generate|\/image\/generate|\/generate-image|\/generate-storyboard-frame|\/generate-3d|\/image\/test|\/voice-duplex|\/steps\/2\/action/.test(url);
  // A managed turn may pause for a user decision before producing its answer.
  const timeoutMs = projectGroup && isSlow && options?.method === 'POST' ? 1_800_000 : getActiveAidtCloudPayload()?.modelId === 'workspacex-cloud' && options?.method === 'POST'
    ? 360_000 : isSlow ? 300_000 : 180_000;
  const tid = window.setTimeout(() => controller.abort(), timeoutMs);
  const langInjectedBody = injectActiveLangIntoWorkshopBody(url, options?.method, options?.body);
  const nextBody = injectCloudPolicyIntoSerializedBody(url, options?.method, langInjectedBody);
  try {
    const path = resolveApiUrl(url);
    const init = {
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      ...options,
      ...(nextBody !== undefined ? { body: nextBody } : {}),
    };
    const res = await (groupRequest(url, init) ?? managedAidtRequest(path, init) ?? fetch(path, init));
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const blockedMsg = resolveCloudBlockedToastMessage(res.status, data);
      if (blockedMsg) {
        window.setTimeout(() => {
          const stack = document.getElementById('aidt-toast-stack');
          if (!stack || !Array.from(stack.children).some((el) => el.textContent?.includes(blockedMsg))) {
            showToast(blockedMsg, 'warn', 15000);
          }
        }, 0);
        throw new Error(blockedMsg);
      }
      throw new Error(data?.error || t(`请求失败 (${res.status})`, `Request failed (${res.status})`));
    }
    return data as T;
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      // Only requests carrying the cloud policy are eligible for remote inference.
      if (nextBody !== langInjectedBody) {
        throw new Error(t('云端请求超时，请检查网络连接后重试。', 'Cloud request timed out. Check your connection and try again.'));
      }
      throw new Error(
        t(
          '本地模型响应超时，请稍后重试或在「模型管理」切换更轻量的模型。',
          'Local LLM timed out. Please retry or switch to a lighter model in Models.'
        )
      );
    }
    throw err;
  } finally {
    window.clearTimeout(tid);
  }
}

function useNativeMacPdfSave(): boolean {
  const ua = navigator.userAgent;
  if (!isEmbeddedInWorkspaceX || !/Macintosh/.test(ua) || !/AppleWebKit/.test(ua)) return false;
  // WKWebView normally omits Safari's product token. A Tauri host may customize its UA.
  if (!/(?:Safari|Chrome|Chromium|CriOS|Edg)\//.test(ua)) return true;
  try {
    return '__TAURI_INTERNALS__' in window.parent || '__TAURI__' in window.parent;
  } catch {
    return false;
  }
}

async function downloadPdfFromHtml(
  html: string,
  filename: string,
  format: 'a4-landscape' | 'a4-portrait' | 'a1-landscape',
  statusEl?: HTMLElement | null
) {
  if (statusEl) statusEl.textContent = t('正在生成 PDF…', 'Generating PDF…');
  try {
    if (engineStatus.mode === 'cloud-web') {
      await printWorkshop(html, filename);
      const notice = t('在打印对话框中选择「另存为 PDF」。', 'Choose Save as PDF in the print dialog.');
      if (statusEl) statusEl.textContent = notice;
      else showToast(notice, 'ok');
      return;
    }
    const saveToDownloads = useNativeMacPdfSave();
    const res = await fetch(resolveApiUrl('/api/export/pdf'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ html, filename, format, workshopId: workshop?.id, saveToDownloads: saveToDownloads || undefined }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data?.error || t(`导出 PDF 失败 (${res.status})`, `PDF export failed (${res.status})`));
    }
    const blob = await res.blob();
    if (await blob.slice(0, 5).text() !== '%PDF-') {
      throw new Error(t('服务器未返回有效的 PDF，请重试。', 'The server did not return a valid PDF.'));
    }
    if (saveToDownloads) {
      // Wry can hang on a synthetic download click. Only the engine can confirm a disk write.
      let path = '';
      try {
        path = decodeURIComponent(res.headers.get('X-AIDT-PDF-Path') || '');
      } catch { /* A malformed path cannot confirm where the file was saved. */ }
      if (!/^(?:~)?\/.+\.pdf$/i.test(path)) {
        throw new Error(t('无法确认 PDF 已保存，请检查下载和项目文件夹。', 'Could not confirm the PDF was saved. Check Downloads and the project folder.'));
      }
      const notice = t(`✓ PDF 已保存至 ${path}`, `✓ PDF saved to ${path}`);
      if (statusEl) statusEl.textContent = notice;
      showToast(notice, 'ok', 12000);
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    if (statusEl) statusEl.textContent = t(`✓ 已下载 ${filename}`, `✓ Downloaded ${filename}`);
  } catch (err) {
    const msg = (err as Error).message || t('导出 PDF 失败', 'PDF export failed');
    if (statusEl) statusEl.textContent = t(`导出失败：${msg}`, `Export failed: ${msg}`);
    throw err;
  }
}

// The managed model accepts text and transcripts. Its prototype visuals
// must come from uploads, including when the local image engine is installed.
function prototypeRequiresUpload(): boolean {
  return engineStatus.mode === 'cloud-web' || getActiveAidtCloudPayload()?.modelId === 'workspacex-cloud';
}

function currentEnginePayload() {
  const port = workshop?.engine.port || engineStatus.port || 11434;
  if (!engineStatus.ok) {
    return { port, model: '', lang: getLang() };
  }
  const preferred = workshop?.engine.model || '';
  const installedNames = engineStatus.models.map((m) => m.name);
  const resolved =
    preferred && installedNames.includes(preferred)
      ? preferred
      : engineStatus.activeModel || installedNames[0] || preferred;
  return { port, model: resolved, lang: getLang() };
}

function isUnlocked(n: number): boolean {
  if (n === -2 || n === 8 || n === 9) return true;
  // All 7 workshop steps are freely accessible in any order (e.g., start directly from Step 04 or Step 05)
  return Boolean(workshop);
}

function stageCanConfirm(idx: number, st: StepState): boolean {
  if (st.confirmed) return true;
  if (idx === 0) {
    // Step 01: Must have actively selected a proposition before "Confirm Step Output" appears.
    return Boolean(st.chosen?.trim() && st.ready);
  }
  if (idx === 1) {
    const anyDone = Boolean(
      st.interviews?.some((r) => Boolean(r.selectedQuote?.trim() && (r.behavior?.trim() || r.context?.trim())))
    );
    return Boolean(st.ready && (anyDone || (st.fields['一句原话'] && (st.fields['当时情境'] || st.fields['观察到的行为']))));
  }
  if (idx === 2) {
    return Boolean(st.personaChosen && st.hmwChoice && STEP_META[2].required.every((k) => st.fields[k]));
  }
  if (idx === 3) {
    // Step 04: Must have selected a Top Idea before confirming Ideate.
    return Boolean(st.selectedTop3Id?.trim());
  }
  if (idx === 4) {
    const hasFields = Boolean(st.fields['原型用途'] && st.fields['展示图说明']);
    const hasVisual = Boolean(
      (st.forma3dGallery && st.forma3dGallery.length > 0) ||
        (st.prototypeGallery && st.prototypeGallery.length > 0) ||
        st.storyboardFrames?.some((frame) => frame.dataUrl) ||
        st.customPrototypeImage ||
        (st.boardPhotos && st.boardPhotos.length > 0) ||
        (st.prototypeImage !== null &&
          st.prototypeImage !== undefined &&
          (st.prototypeImage !== 2 || st.storyApproved))
    );
    return Boolean((st.canConfirm || hasFields) && hasVisual);
  }
  if (idx === 5) {
    const hasGoal = Boolean(st.fields['测试目标']?.trim());
    const hasFeedback = Boolean(
      st.feedbackGrid || st.fields['测试发现']?.trim() || st.fields['现场反馈']?.trim()
    );
    return Boolean(st.ready && hasGoal && hasFeedback);
  }
  return false;
}

// --- Engine Controls ---
const voiceController = new FacilitatorVoiceController({
  onLevel: (level) => {
    const bars = document.querySelectorAll<HTMLElement>('.voice-meter span');
    const multipliers = [0.6, 1.0, 0.8, 1.1, 0.65];
    bars.forEach((bar, i) => {
      const h = Math.max(4, Math.min(18, Math.round(4 + level * 16 * multipliers[i % multipliers.length])));
      bar.style.height = `${h}px`;
    });
  },
  onState: (next) => {
    voiceState = next;
    if (next !== 'listening') voiceInterimText = '';
    const label = document.getElementById('voice-state-text');
    if (label) label.textContent = formatVoiceState();
  },
  onInterimTranscript: (text) => {
    voiceInterimText = text;
    const label = document.getElementById('voice-state-text');
    if (label) label.textContent = formatVoiceState();
  },
  onAudioTurn: async (wavBase64) => {
    if (!workshop || page < 0 || page > 5) return;
    if (voiceStatus.sttReady || voiceStatus.mode === 'sensevoice-local') {
      const stt = await api<{ ok: boolean; text: string }>('/api/voice/stt', {
        method: 'POST',
        body: JSON.stringify({ audioBase64: wavBase64 }),
      });
      const transcript = (stt.text || '').trim();
      if (!transcript) return;
      const res = await api<{ workshop: Workshop; reply?: string; generateDiscoveryCard?: boolean }>(
        `/api/workshops/${workshop.id}/steps/${page}/message`,
        {
          method: 'POST',
          body: JSON.stringify({ message: transcript, engine: currentEnginePayload() }),
        }
      );
      workshop = res.workshop;
      if (res.generateDiscoveryCard) {
        await syncMaterializedArtifacts(1, [2]);
      }
      render();
      if (res.reply && autoSpeakReplies && !document.getElementById('activity-timer-overlay')) {
        await voiceController.speakText(res.reply, facilitatorSpeechSpeed);
      }
      if (res.reply) maybeAutoTriggerTimerFromReply(page, res.reply);
      return;
    }
    const res = await api<{
      workshop: Workshop;
      reply: string;
      replyAudioBase64?: string;
      mimeType?: string;
    }>(`/api/workshops/${workshop.id}/steps/${page}/voice-duplex`, {
      method: 'POST',
      body: JSON.stringify({ audioBase64: wavBase64, voicePort }),
    });
    workshop = res.workshop;
    render();
    if (res.reply && autoSpeakReplies && !document.getElementById('activity-timer-overlay')) {
      await voiceController.speakText(res.reply, facilitatorSpeechSpeed);
    }
    if (res.reply) maybeAutoTriggerTimerFromReply(page, res.reply);
  },
  onTranscriptTurn: async (text) => {
    if (!workshop || page < 0 || page > 5) return;
    const res = await api<{ workshop: Workshop; reply?: string; generateDiscoveryCard?: boolean }>(
      `/api/workshops/${workshop.id}/steps/${page}/message`,
      {
        method: 'POST',
        body: JSON.stringify({ message: text, engine: currentEnginePayload() }),
      }
    );
    workshop = res.workshop;
    if (res.generateDiscoveryCard) {
      await syncMaterializedArtifacts(1, [2]);
    }
    render();
    if (res.reply && autoSpeakReplies && !document.getElementById('activity-timer-overlay')) {
      await voiceController.speakText(res.reply, facilitatorSpeechSpeed);
    }
    if (res.reply) maybeAutoTriggerTimerFromReply(page, res.reply);
  },
  onError: (msg) => {
    showToast(msg, 'error');
  },
});

let pttState: 'idle' | 'recording' | 'transcribing' = 'idle';

function formatVoiceState(): string {
  if (pttState === 'recording') {
    return t('正在录音 · 松开发送，移开取消', 'Recording · Release to send, slide away to cancel');
  }
  if (pttState === 'transcribing') {
    return t('SenseVoice 语音识别中…', 'Transcribing with SenseVoice…');
  }
  if (voiceState === 'thinking') {
    return t('引导师正在思考回复…', 'Facilitator is thinking…');
  }
  if (voiceState === 'speaking') {
    return t('引导师正在语音播报…', 'Facilitator is speaking…');
  }
  return t(
    '按住下方「按住说话」按钮，发语音给引导师回答',
    'Hold "Hold to Talk" below to send a voice message to the facilitator'
  );
}

function prewarmTtsText(text: string) {
  if (engineStatus.mode === 'cloud-web') return;
  const clean = text.replace(/[#*`>_~✓•📌🎙📷✨⚠⏱]/g, '').trim();
  if (!clean) return;
  // Silently warm server TTS cache in background so Activity Modal plays immediately with 0 wait
  void fetch(resolveApiUrl('/api/voice/tts'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: clean, voice: narratorVoice() }),
  }).catch(() => {});
}

function playStepOpeningVoice(stepTarget: number) {
  const stepNum = stepTarget === 7 ? 7 : stepTarget + 1;
  if (stepNum < 1 || stepNum > 7) return;
  const v = narratorVoice();
  if (isEn() || isCloudVoiceId(v)) {
    const intro = getStepOpeningText(stepNum - 1);
    if (intro) void voiceController.speakText(intro, facilitatorSpeechSpeed);
  } else {
    const ext = v === 'dylan' || v === 'vivian' ? 'wav' : 'm4a';
    void voiceController.playAudioUrl(resolveMediaUrl(`/assets/audio/q5-${v}-${stepNum}.${ext}`), facilitatorSpeechSpeed);
  }
  // Pre-warm the current step's activity start prompt in the background for instant playback
  const spec = getStepActivitySpec(stepTarget);
  if (spec?.startVoicePrompt) {
    window.setTimeout(() => prewarmTtsText(spec.startVoicePrompt), 600);
  }
}

async function uploadBoardPhotoForStep(stepIdx: number, file: File) {
  if (!workshop || stepIdx < 0 || stepIdx > 5) return [];
  const dataUrl = await compressImageFileToDataUrl(file);
  const res = await api<{ workshop: Workshop }>(`/api/workshops/${workshop.id}/steps/${stepIdx}/action`, {
    method: 'POST',
    body: JSON.stringify({
      action: 'upload_board_photo',
      dataUrl,
      name: file.name || t('白板便利贴照片.jpg', 'whiteboard-photo.jpg'),
    }),
  });
  workshop = res.workshop;
  if (stepIdx === 1) {
    await syncMaterializedArtifacts(1, [2]);
  }
  render();
  showToast(
    t(
      `已上传线下白板/便利贴照片：${file.name || '照片'}`,
      `Uploaded whiteboard photo: ${file.name || 'photo'}`
    ),
    'ok'
  );
  return workshop.steps[stepIdx]?.boardPhotos || [];
}

interface ActivityRoundOverrides {
  title?: string;
  guideTip?: string;
  photoPrompt?: string;
  startVoicePrompt?: string;
  endVoicePrompt?: string;
  silentPrefixSeconds?: number;
  phaseSwitchVoicePrompt?: string;
  startPaused?: boolean;
}

function getStep4RoundConfig(round: 'crazy8' | 'brainstorm' | 'scamper'): { seconds: number } & ActivityRoundOverrides {
  if (round === 'crazy8') {
    return {
      seconds: 1080,
      silentPrefixSeconds: 480,
      title: t('第 1 轮 · 18 分钟 Crazy 8s（前 8 分钟静默速写 + 后 10 分钟分享贴白板）', 'Round 1 · 18-Min Crazy 8s (8m Silent Sketch + 10m Share & Post)'),
      guideTip: t(
        '每人拿一张 A4 纸对折三次得到 8 个格子，围绕本轮 HMW 挑战把 8 格填满（每格 1 个 idea、约 1 分钟 1 格，注意把握时间）；8 分钟后每人轮流分享想法并贴到白板上（后 10 分钟自动开启录音）。',
        'Fold A4 three times into 8 panels. Fill all 8 panels (~1 min/panel) targeting your HMW challenge. After 8 min, share aloud for 10 min and post to the whiteboard.'
      ),
      photoPrompt: t(
        '可拍下每位同学的八宫格草图上传，另请把主要点子记录在本轮讨论区。',
        'Snap and upload each student’s A4 Crazy 8s worksheet (multiple photos supported).'
      ),
      startVoicePrompt: t(
        '欢迎进入第 1 轮 Crazy 8s！请每位同学先拿一张 A4 纸对折三次，得到 8 个格子。接下来 8 分钟为静默独立速写时间，请围绕我们的 HMW 挑战把 8 个格子全部填满，每格画 1 个不同的点子，大约 1 分钟画 1 格，注意把握时间。8 分钟结束时我会语音提醒大家进入 10 分钟小组分享，并把想法贴到白板上。',
        'Welcome to Round 1 Crazy 8s! Fold an A4 sheet three times into 8 panels. Spend 8 quiet minutes filling all 8 panels (~1 min each) for your HMW challenge, then 10 minutes sharing and posting to the whiteboard.'
      ),
      phaseSwitchVoicePrompt: t(
        '8 分钟静默速写时间到！现在进入 10 分钟小组轮流分享环节，请各位同学依次讲解自己的八宫格点子并贴到白板上，系统已自动开启高精度录音记录所有核心想法。',
        '8 minutes of silent sketching are up! Now share your ideas aloud for 10 minutes and post them to the whiteboard — recording has started automatically.'
      ),
      endVoicePrompt: t(
        '第 1 轮 Crazy 8s 结束！请把八宫格纸拍照上传，我将为你们总结第 1 轮讨论的所有核心点子。',
        'Round 1 Crazy 8s is complete! Upload your A4 sheets so I can summarize all core ideas from Round 1.'
      ),
    };
  }
  if (round === 'brainstorm') {
    return {
      seconds: 1800,
      title: t('第 2 轮 · 30 分钟团队白板便利贴头脑风暴（IDEO 原则）', 'Round 2 · 30-Min Whiteboard Sticky-Note Brainstorming (IDEO Rules)'),
      guideTip: t(
        'IDEO 头脑风暴核心原则：① 延迟评判（绝不批评否定） ② 鼓励狂野点子 ③ 在他人点子上延伸组合 ④ 紧扣 HMW 主题 ⑤ 一次只说一个 ⑥ 追求数量、用便利贴贴满白板。',
        'IDEO Rules: ① Defer judgment ② Encourage wild ideas ③ Build on others’ ideas ④ Stay focused on HMW ⑤ One conversation at a time ⑥ Go for quantity on sticky notes.'
      ),
      photoPrompt: t(
        '请拍下小组的「白板便利贴头脑风暴墙」上传（支持多角度多张拍照），完整留存所有便利贴与原始讨论资料。',
        'Snap and upload photos of your whiteboard sticky-note wall (multiple angles supported).'
      ),
      startVoicePrompt: t(
        '欢迎进入第 2 轮 30 分钟团队白板便利贴头脑风暴！请牢记 IDEO 头脑风暴核心原则：第一，延迟评判，不要批评或否定任何想法；第二，鼓励狂野和大胆的点子；第三，多在同伴的点子上做延伸与组合；第四，紧扣我们的 HMW 挑战、用便利贴贴在白板上追求数量。现在开始！',
        'Welcome to Round 2: 30-minute whiteboard sticky-note brainstorming! Remember IDEO rules: defer judgment, encourage wild ideas, build on others’ ideas, stay focused on HMW, and go for quantity.'
      ),
      endVoicePrompt: t(
        '第 2 轮 30 分钟白板便利贴头脑风暴时间到！请拍下白板便利贴照片上传，我马上统计总结本轮全部核心点子。总结完成后，你们可以选择是否进入第 3 轮 SCAMPER 深化发散，或直接投票选出 Top 3。',
        'Round 2 is complete! Upload photos of your sticky-note wall for the core ideas summary, then decide whether to run Round 3 SCAMPER or vote for Top 3.'
      ),
    };
  }
  return {
    seconds: 600,
    title: t('第 3 轮 · 10 分钟 SCAMPER 创意深度拓展', 'Round 3 · 10-Min SCAMPER Idea Expansion'),
    guideTip: t(
      '围绕 SCAMPER 七大维度（S 替代 / C 合并 / A 改造 / M 修改 / P 他用 / E 消除 / R 重排）对前两轮高潜力点子进行二次升级与跨界组合。',
      'Challenge and upgrade your best ideas using SCAMPER (Substitute, Combine, Adapt, Modify, Put to another use, Eliminate, Reverse).'
    ),
    photoPrompt: t(
      '请拍下小组新增的「SCAMPER 拓展便利贴与升级草图」上传，完善最终候选创意池。',
      'Upload photos of your new SCAMPER expansion stickies and upgraded sketches.'
    ),
    startVoicePrompt: t(
      '欢迎进入第 3 轮 SCAMPER 创意深化发散！请大家运用替代、合并、改造、放大缩小、其他用途、消除和重排七个维度，把前两轮最有潜力的点子再往前推进一步，录音已自动开启。',
      'Welcome to Round 3 SCAMPER! Push your strongest ideas further across all 7 SCAMPER lenses.'
    ),
    endVoicePrompt: t(
      '第 3 轮 SCAMPER 拓展时间到！请整理本轮点子，再投票选出前三名，按排名记录下来。',
      'Round 3 SCAMPER is complete! Next, hold an offline vote for your top 3 ideas and upload one photo of them together.'
    ),
  };
}

function launchStepActivityTimer(
  stepIdx: number,
  customSeconds?: number,
  autoTriggeredByAI = false,
  overrides?: ActivityRoundOverrides
) {
  if (!workshop || stepIdx < 0 || stepIdx > 5) return;
  const ownerId = workshop.id;
  const isCurrent = () => workshop?.id === ownerId && page === stepIdx;
  const spec = getStepActivitySpec(stepIdx);
  const st = workshop.steps[stepIdx];
  const durationSeconds = customSeconds || spec.defaultSeconds;
  const mins = Math.max(1, Math.round(durationSeconds / 60));
  const title =
    overrides?.title ||
    (customSeconds
      ? t(`${mins} 分钟小组限时头脑风暴与共创`, `${mins}-Min Team Brainstorm & Co-Creation`)
      : spec.title);

  // Opening a timer must not erase an interrupted discussion or mutate the workshop.
  const priorPhotoIds = new Set((st.boardPhotos || []).map((p) => p.id));

  openActivityTimerModal({
    stepIndex: stepIdx,
    isCurrent,
    title,
    guideTip: overrides?.guideTip || spec.guideTip,
    photoPrompt: overrides?.photoPrompt || spec.photoPrompt,
    startVoicePrompt: overrides?.startVoicePrompt || spec.startVoicePrompt,
    endVoicePrompt: overrides?.endVoicePrompt || spec.endVoicePrompt,
    silentPrefixSeconds: overrides?.silentPrefixSeconds,
    phaseSwitchVoicePrompt: overrides?.phaseSwitchVoicePrompt,
    durationSeconds,
    autoTriggeredByAI,
    startPaused: overrides?.startPaused,
    initialTranscript: recoverActivityTranscript(st),
    serverTranscription: engineStatus.mode === 'cloud-web',
    existingPhotos: [],
    onBeforeStartRecording: () => {
      voiceController.stopSpeaking();
      if (voiceController.isActive()) {
        voiceController.stop();
      }
    },
    onSaveTranscript: async (transcript) => {
      if (!isCurrent()) return;
      const res = await api<{ workshop: Workshop }>(`/api/workshops/${ownerId}/steps/${stepIdx}/action`, {
        method: 'POST',
        body: JSON.stringify({
          action: 'save_activity_transcript',
          transcript,
        }),
      });
      if (isCurrent()) workshop = res.workshop;
    },
    onUploadPhoto: async (file) => {
      const all = await uploadBoardPhotoForStep(stepIdx, file);
      return all.filter((p) => !priorPhotoIds.has(p.id));
    },
    onDeletePhoto: async (photoId) => {
      if (!workshop) return [];
      const res = await api<{ workshop: Workshop }>(`/api/workshops/${workshop.id}/steps/${stepIdx}/action`, {
        method: 'POST',
        body: JSON.stringify({ action: 'delete_board_photo', photoId }),
      });
      workshop = res.workshop;
      render();
      return (workshop.steps[stepIdx]?.boardPhotos || []).filter((p) => !priorPhotoIds.has(p.id));
    },
    onSummarize: async (transcript, elapsedSeconds, actTitle, onProgress, roundPhotoIds) => {
      if (!workshop || !isCurrent()) return '';
      const startRes = await api<{ workshop?: Workshop; jobId?: string; async?: boolean }>(
        `/api/workshops/${workshop.id}/steps/${stepIdx}/action`,
        {
          method: 'POST',
          body: JSON.stringify({
            action: 'summarize_activity',
            transcript,
            durationSeconds: elapsedSeconds,
            activityTitle: actTitle,
            filterPhotos: true,
            roundPhotoIds: roundPhotoIds || [],
            engine: currentEnginePayload(),
            asyncJob: true,
          }),
        }
      );
      let finalWs = startRes.workshop;
      let summaryText = '';
      if (startRes.jobId) {
        const done = await pollAsyncJobWithProgress<{ workshop: Workshop; summary?: string }>(
          startRes.jobId,
          onProgress,
          1_800_000
        );
        finalWs = done.workshop;
        summaryText = done.summary || '';
      }
      if (!isCurrent()) return '';
      if (finalWs) {
        workshop = finalWs;
        render();
      }
      const logs = workshop?.steps[stepIdx]?.activityLogs || [];
      const latest = logs[logs.length - 1];
      return {
        summary: summaryText || latest?.summary || t('已将讨论记录归档至本步对话中。', 'Discussion saved to this step.'),
        aiPowered: latest?.aiPowered,
      };
    },
    onSpeakReminder: (reminderText) => {
      if (autoSpeakReplies) {
        void voiceController.speakText(reminderText, facilitatorSpeechSpeed);
      }
    },
    onStopVoice: () => {
      voiceController.stopSpeaking();
    },
    isVoiceSpeaking: () => voiceController.isSpeaking(),
  });
}

function maybeAutoTriggerTimerFromReply(stepIdx: number, reply: string) {
  if (stepIdx < 0 || stepIdx > 5) return;
  if (document.getElementById('activity-timer-overlay')) return;
  // Never hijack the screen with a blocking timer modal in text-only chat or after the step already has artifacts/photos/candidates
  if (!voiceController.isActive()) return;
  const st = workshop?.steps[stepIdx];
  if (
    !st ||
    st.confirmed ||
    st.ready ||
    (stepIdx === 0 && (st.candidates?.length || 0) > 0) ||
    (st.boardPhotos?.length || 0) > 0 ||
    (st.activityLogs?.length || 0) > 0
  ) {
    return;
  }
  const detected = detectTimerRequestFromText(reply);
  if (!detected) return;
  showToast(
    t(
      `AI 引导师已为你自动启动 ${detected.minutes} 分钟小组计时与录音`,
      `AI Facilitator started a ${detected.minutes}-min team timer & recording`
    ),
    'ok'
  );
  setTimeout(() => {
    if (!document.getElementById('activity-timer-overlay') && page === stepIdx) {
      if (stepIdx === 3) {
        const cfg = getStep4RoundConfig(step4Stage === 'brainstorm' ? 'brainstorm' : step4Stage === 'scamper' ? 'scamper' : 'crazy8');
        launchStepActivityTimer(3, detected.durationSeconds || cfg.seconds, true, cfg);
      } else {
        launchStepActivityTimer(stepIdx, detected.durationSeconds, true);
      }
    }
  }, 650);
}

async function refreshVoiceEngine() {
  try {
    voiceStatus = await api<VoiceStatus>(`/api/voice/status?port=${encodeURIComponent(voicePort)}`);
  } catch {
    voiceStatus = {
      ok: false,
      mode: 'fallback-local-speech',
      port: voicePort,
      model: 'MiniCPM-o 4.5 (4-bit · ~5.5GB)',
      duplex: false,
      message: t(
        `未检测到 127.0.0.1:${voicePort} 的 MiniCPM-o 4.5 (4-bit) 服务`,
        `MiniCPM-o 4.5 (4-bit) service not detected on 127.0.0.1:${voicePort}`
      ),
    };
  }
  renderTopbar();
  if (drawerOpen) renderDrawer();
}

async function startMiniCpmVoice() {
  if (busy) return;
  busy = true;
  renderTopbar();
  if (drawerOpen) renderDrawer();
  try {
    voiceStatus = await api<VoiceStatus>('/api/voice/start', {
      method: 'POST',
      body: JSON.stringify({ port: voicePort }),
    });
  } catch (err) {
    showToast((err as Error).message, 'error');
  } finally {
    busy = false;
    renderTopbar();
    if (drawerOpen) renderDrawer();
  }
}

let imageBootstrapPollTimer: number | null = null;

function ensureImageBootstrapPoll() {
  if (!imageStatus.installing) {
    if (imageBootstrapPollTimer !== null) {
      window.clearInterval(imageBootstrapPollTimer);
      imageBootstrapPollTimer = null;
    }
    return;
  }
  if (imageBootstrapPollTimer !== null) return;
  imageBootstrapPollTimer = window.setInterval(async () => {
    try {
      const st = await api<ImageEngineStatus>(`/api/image/status?port=${encodeURIComponent(imagePort)}`);
      imageStatus = st;
      renderTopbar();
      if (drawerOpen) renderDrawer();
      if (page === 4 && !editingCard && !dirtyCard) render();
      if (!st.installing) {
        if (imageBootstrapPollTimer !== null) {
          window.clearInterval(imageBootstrapPollTimer);
          imageBootstrapPollTimer = null;
        }
        if (st.ok) {
          showToast(t('本地图片引擎已自动配置并就绪', 'Local image engine configured and ready'), 'ok');
        }
      }
    } catch {}
  }, 3000);
}

const { drawingBlocked, drawingStatusLabel, drawingSetupActions, bindDrawingSetup } = createDrawingSetup({
  get status() { return imageStatus; },
  get busy() { return busy; },
  isLocal: () => wsxModelPolicy?.preset === 'local-only' && engineStatus.mode !== 'cloud-web' && !getActiveAidtCloudPayload(),
  refresh: refreshImageEngine,
  render: renderDrawingStatus,
  openModels() {
    drawerOpen = false;
    renderDrawer();
    if (isEmbeddedInWorkspaceX) requestWorkspaceXModelManager();
    else void go(8);
  },
});

function renderDrawingStatus() {
  if (drawerOpen) renderDrawer();
  if (page === 4 && !editingCard && !dirtyCard) render();
}

async function refreshImageEngine() {
  try {
    imageStatus = await api<ImageEngineStatus>(`/api/image/status?port=${encodeURIComponent(imagePort)}`, { cache: 'no-store' });
  } catch {
    imageStatus = {
      ok: false,
      port: imagePort,
      model: 'FLUX.2 Klein 4B Q4',
      device: '',
      message: t('无法检查本地绘图引擎，请重试。', 'Unable to check the local drawing engine. Please try again.'),
    };
  }
  ensureImageBootstrapPoll();
  renderTopbar();
  renderDrawingStatus();
}

async function startLocalImageEngine() {
  if (busy) return;
  busy = true;
  renderTopbar();
  if (drawerOpen) renderDrawer();
  try {
    imageStatus = await api<ImageEngineStatus>('/api/image/start', {
      method: 'POST',
      body: JSON.stringify({ port: imagePort }),
    });
    if (imageStatus.installing) {
      ensureImageBootstrapPoll();
      showToast(
        t(
          '正在后台自动创建隔离环境并安装图片引擎依赖，请稍候…',
          'Auto-installing local image engine dependencies in background…'
        ),
        'ok'
      );
    }
  } catch (err) {
    showToast((err as Error).message, 'error');
  } finally {
    busy = false;
    renderTopbar();
    if (drawerOpen) renderDrawer();
    if (page === 4 && !editingCard && !dirtyCard) render();
  }
}

async function refreshEngine() {
  const port = workshop?.engine.port || engineStatus.port || 11434;
  const pref = workshop?.engine.model || '';
  try {
    engineStatus = await api<EngineStatus>(
      `/api/engine/status?port=${encodeURIComponent(port)}&model=${encodeURIComponent(pref)}`
    );
    voiceController.useDeviceSpeech = engineStatus.mode === 'cloud-web';
    if (workshop && engineStatus.activeModel && !engineStatus.models.some((m) => m.name === workshop!.engine.model)) {
      workshop.engine.model = engineStatus.activeModel;
    }
  } catch {
    engineStatus = {
      ok: false,
      port,
      models: [],
      activeModel: '',
      message: t(
        `未检测到 127.0.0.1:${port} 上的本地 Ollama`,
        `Local Ollama not detected on 127.0.0.1:${port}`
      ),
    };
  }
  renderTopbar();
  if (drawerOpen) renderDrawer();
}

async function startLocalOllama() {
  if (busy) return;
  busy = true;
  renderTopbar();
  if (drawerOpen) renderDrawer();
  try {
    const port = workshop?.engine.port || 11434;
    engineStatus = await api<EngineStatus>('/api/engine/start', {
      method: 'POST',
      body: JSON.stringify({ port }),
    });
    voiceController.useDeviceSpeech = engineStatus.mode === 'cloud-web';
    if (workshop && engineStatus.activeModel) {
      workshop.engine.model = engineStatus.activeModel;
      await api(`/api/workshops/${workshop.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ engine: workshop.engine }),
      });
    }
  } catch (err) {
    showToast((err as Error).message, 'error');
  } finally {
    busy = false;
    renderTopbar();
    if (drawerOpen) renderDrawer();
  }
}

// --- Navigation ---

function getStepOpeningTexts(): string[] {
  return [
    t(
      '大家好，欢迎来到第一步：理解与提出问题。请每人拿起桌上的便利贴，先写下你们想研究的目标用户、具体场景和遇到的问题，贴到大白板上讨论一下。准备好了，就直接告诉我目标用户是谁吧。',
      'Welcome to Step 1: Understand and Frame the Problem. Grab three sticky notes each and write down the target user, the specific context, and the core problem. Stick them on the board, discuss briefly, and tell me who your target user is.'
    ),
    t(
      '现在进入第二步：共情用户。我们先一起把访谈提纲定下来。请大家在白板上讨论一下，你们打算采访哪位对象，最想了解他哪方面的真实经历，直接说给我听就好。',
      'Welcome to Step 2: Empathize with Users. Let us craft your interview guide first. Discuss who you plan to interview and what real stories you want to uncover, then share them with me.'
    ),
    t(
      '欢迎来到第三步：综合与定义。请大家站到白板前，把刚才的访谈便利贴归类一下，看看哪些行为和痛点反复出现。先给这位典型用户起个名字，并告诉我他的核心需求吧。',
      'Welcome to Step 3: Synthesize and Define. Cluster your interview sticky notes on the board to spot repeating patterns and pain points. Give your typical user a name and tell me their core need.'
    ),
    t(
      '现在是最好玩的第四步：创意发散。请每人拿一张纸折成八格，点击开始八分钟倒计时，每分钟画一个点子，先追求数量，不评判好坏。画完后把便利贴贴到白板上，我们逐个分享。',
      'Welcome to Step 4: Ideate! Fold a sheet of paper into eight panels and start the eight-minute Crazy 8s timer — sketch one idea per minute without judging. Then post them on the board and share.'
    ),
    t(
      '进入第五步：制作原型。请大家利用桌上的纸笔、便利贴或白板，把刚才投票选出的点子画成别人一眼能看懂的草图。先告诉我，这个原型准备给谁看，希望对方理解什么。',
      'Welcome to Step 5: Prototype. Turn your winning idea into a quick, testable sketch, storyboard, UI screen, or 3D model. Tell me who will test it and what you want them to understand.'
    ),
    t(
      '欢迎来到第六步：测试与迭代。请先在白板上画一个大田字格，作为四格反馈表，并告诉我，你们这一轮最想验证的唯一测试目标是什么。确认后，我们可以先导出测试问题清单。',
      'Welcome to Step 6: Test and Iterate. Draw a four-quadrant feedback grid on the board and tell me the single hypothesis you most want to validate in this round.'
    ),
    t(
      '现在进入成果汇报。请分享你们的设计过程和收获，我会帮你们把六步成果整理成一份图文报告。',
      'Welcome to the Final Report. Share your team takeaways and pilot results, and I will help assemble your six-chapter design thinking report.'
    ),
  ];
}

function getStepOpeningText(zeroBasedIdx: number): string {
  return getStepOpeningTexts()[zeroBasedIdx] || '';
}

type CloudVoiceStatus = { configured: boolean; source?: string; masked?: string; model?: string };
let cloudVoiceStatus: CloudVoiceStatus = { configured: isCloudVoiceReady() };
let cloudVoiceSaving = false;
let cloudIntroPrewarmed = false;

async function refreshCloudVoiceStatus() {
  try {
    const st = await api<CloudVoiceStatus>('/api/voice/cloud');
    cloudVoiceStatus = st;
    setCloudVoiceReady(Boolean(st.configured));
    if (st.configured && !cloudIntroPrewarmed && isCloudVoiceId(narratorVoice())) {
      cloudIntroPrewarmed = true;
      // Warm the on-disk cloud TTS cache for all step intros so they play instantly
      const intros = getStepOpeningTexts();
      intros.forEach((txt, i) => window.setTimeout(() => prewarmTtsText(txt), 1500 + i * 900));
    }
  } catch {}
}

let lastWorkPage: number | null = null;

async function go(target: number) {
  if (!workshop && target !== 8 && target !== -2) return;
  if (page !== 8 && page !== 9 && (target === 8 || target === 9)) lastWorkPage = page;
  if (
    dirtyCard &&
    !(await showConfirmDialog(
      t('未保存的编辑', 'Unsaved Changes'),
      t('当前模板还有未保存的编辑，确定离开？', 'You have unsaved edits on the current card. Leave anyway?'),
      t('确定离开', 'Leave'),
      true
    ))
  ) {
    return;
  }
  if (crazyTimerId !== null) {
    clearInterval(crazyTimerId);
    crazyTimerId = null;
  }
  if (target !== 8) {
    stopModelsPolling();
  }
  step2SubStage = null;
  stopInterviewRecording(false);
  interviewTranscriptDraft = null;
  voiceController.stopSpeaking();
  if (!isUnlocked(target)) {
    page = -1;
    location.hash = 'overview';
    render();
    return;
  }
  if (target === -2) {
    if (projectGroup) {
      window.parent.postMessage({ type: 'wsx:aidt-group-exit' }, window.location.origin);
      return;
    }
    // Always refresh Team Lobby list so 7/7 completion, reportConfirmed, and filters are 100% live
    if (workshop) {
      const idxInList = workshops.findIndex((w) => w.id === workshop!.id);
      if (idxInList !== -1) {
        workshops[idxInList] = {
          ...workshops[idxInList],
          title: workshop.title,
          teamName: workshop.teamName,
          members: workshop.members,
          confirmedCount: workshop.steps.filter((s) => s.confirmed).length,
          reportConfirmed: Boolean(workshop.report?.confirmed),
          updatedAt: workshop.updatedAt || new Date().toISOString(),
        };
      }
    }
    try {
      const listRes = await api<{ workshops: WorkshopSummary[] }>('/api/workshops');
      if (Array.isArray(listRes.workshops)) workshops = listRes.workshops;
    } catch {}
  }
  if (target >= 0 && target <= 5 && workshop) {
    try {
      const res = await api<{ workshop: Workshop }>(`/api/workshops/${workshop.id}/steps/${target}/enter`, {
        method: 'POST',
      });
      workshop = res.workshop;
    } catch (err) {
      showToast((err as Error).message, 'error');
      page = -1;
      render();
      return;
    }
  }
  page = target;
  editingCard = false;
  dirtyCard = false;
  if (target >= 0 && target <= 5) {
    selectedCard = STEP_META[target].cardIndexes[0];
    location.hash = `step-${target + 1}`;
  } else if (target === 7) {
    location.hash = 'step-7';
  } else if (target === 6) {
    location.hash = 'review';
  } else if (target === 8) {
    location.hash = 'models';
  } else if (target === -2) {
    location.hash = 'lobby';
  } else if (target === -1) {
    location.hash = 'overview';
  } else {
    location.hash = '';
  }
  render();
  window.scrollTo(0, 0);
  if (target === 8) {
    void refreshModelsCatalog(true);
  }
  if (autoSpeakReplies && autoIntroVoice && ((target >= 0 && target <= 5) || target === 7)) {
    playStepOpeningVoice(target);
  }
}

// --- Topbar & Engine Drawer ---
let isPointerPressed = false;
let deferredTopbarRender = false;
let deferredModelsRender = false;

window.addEventListener('pointerdown', () => {
  isPointerPressed = true;
}, true);
const releasePointerGuard = () => {
  if (!isPointerPressed) return;
  isPointerPressed = false;
  window.setTimeout(() => {
    if (isPointerPressed) return;
    if (deferredTopbarRender) {
      deferredTopbarRender = false;
      renderTopbar();
    }
    if (deferredModelsRender) {
      deferredModelsRender = false;
      if (page === 8) updateModelsBodyOrRender();
    }
  }, 60);
};
window.addEventListener('pointerup', releasePointerGuard, true);
window.addEventListener('pointercancel', releasePointerGuard, true);

const APP_ZOOM_STEPS = [80, 90, 100, 110, 120, 130, 140, 150] as const;
const APP_ZOOM_STORAGE_KEY = 'aidt_ui_zoom_pct_v1';
let appZoomPct: number = (() => {
  try {
    const raw = Number(localStorage.getItem(APP_ZOOM_STORAGE_KEY));
    if (Number.isFinite(raw) && raw >= 80 && raw <= 150) return Math.round(raw / 10) * 10;
  } catch {}
  return 100;
})();

function applyAppZoom(pct: number, persist = true) {
  const clamped = Math.max(80, Math.min(150, Math.round(pct / 10) * 10));
  appZoomPct = clamped;
  document.documentElement.style.setProperty('--aidt-zoom', String(clamped / 100));
  if (persist) {
    try {
      localStorage.setItem(APP_ZOOM_STORAGE_KEY, String(clamped));
    } catch {}
  }
  const pctBtn = document.getElementById('btn-zoom-reset');
  const outBtn = document.getElementById('btn-zoom-out') as HTMLButtonElement | null;
  const inBtn = document.getElementById('btn-zoom-in') as HTMLButtonElement | null;
  if (pctBtn) pctBtn.textContent = `${clamped}%`;
  if (outBtn) outBtn.disabled = clamped <= 80;
  if (inBtn) inBtn.disabled = clamped >= 150;
}

function stepAppZoom(delta: -1 | 1) {
  const idx = APP_ZOOM_STEPS.indexOf(appZoomPct as (typeof APP_ZOOM_STEPS)[number]);
  const curIdx = idx >= 0 ? idx : APP_ZOOM_STEPS.indexOf(100);
  const nextIdx = Math.max(0, Math.min(APP_ZOOM_STEPS.length - 1, curIdx + delta));
  applyAppZoom(APP_ZOOM_STEPS[nextIdx]);
}

function installZoomGuards() {
  applyAppZoom(appZoomPct, false);
  if ((window as unknown as { __aidtZoomGuardsBound?: boolean }).__aidtZoomGuardsBound) return;
  (window as unknown as { __aidtZoomGuardsBound?: boolean }).__aidtZoomGuardsBound = true;

  // Block default browser/webview Ctrl/Cmd + Wheel & trackpad pinch-zoom events
  window.addEventListener(
    'wheel',
    (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
      }
    },
    { passive: false, capture: true }
  );
  for (const evName of ['gesturestart', 'gesturechange', 'gestureend']) {
    window.addEventListener(
      evName,
      (e: Event) => {
        e.preventDefault();
      },
      { passive: false, capture: true }
    );
  }
  // Intercept Cmd/Ctrl +/-/0 and route to our safe in-app zoom instead of buggy native WebView zoom
  window.addEventListener(
    'keydown',
    (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key;
      const code = e.code;
      if (key === '+' || key === '=' || code === 'Equal' || code === 'NumpadAdd') {
        e.preventDefault();
        stepAppZoom(1);
      } else if (key === '-' || key === '_' || code === 'Minus' || code === 'NumpadSubtract') {
        e.preventDefault();
        stepAppZoom(-1);
      } else if (key === '0' || code === 'Digit0' || code === 'Numpad0') {
        e.preventDefault();
        applyAppZoom(100);
      }
    },
    { capture: true }
  );
}
installZoomGuards();

function renderTopbar() {
  if (isPointerPressed) {
    deferredTopbarRender = true;
    return;
  }
  document.body.dataset.aidtBusy = busy ? '1' : '0';
  const activeCloud = getActiveAidtCloudPayload();
  const policy = isEmbeddedInWorkspaceX ? wsxModelPolicy : null;
  // Plan A's policy names a default. The workshop may use another installed model.
  const activeModelName = currentEnginePayload().model;
  const localPlan = policy?.preset === 'local-only' || policy?.label === 'A';
  const wsxPolicyPillText = projectGroup && engineStatus.mode === 'cloud-web'
    ? t('模板引导', 'Guided templates')
    : projectGroup && !localPlan
    ? `${t('本地', 'Local')} · ${activeModelName || t('未连接', 'Offline')}`
    : localPlan
    ? `A · ${activeModelName || t('未连接', 'Offline')}`
    : policy?.model && policy.label && !policy.label.includes(policy.model)
      ? `${policy.label} · ${policy.model}`
      : policy?.label || policy?.model;
  const dotState = busy
    ? 'busy'
    : activeCloud || (!projectGroup && !localPlan && wsxPolicyPillText) || engineStatus.ok
      ? 'ok'
      : 'off';
  const teamOrTitle = workshop ? workshop.teamName?.trim() || workshop.title : '';
  const engineShort = busy
    ? t('推理中…', 'Thinking…')
    : activeCloud
      ? t(`授权云模型 · ${activeCloud.modelId}`, `Authorized Cloud · ${activeCloud.modelId}`)
      : wsxPolicyPillText
        ? wsxPolicyPillText
        : engineStatus.ok
          ? activeModelName || 'Local AI'
          : t('未连接', 'Offline');

  const DT_MINI_STAGES = [
    { short: t('理解', 'Understand'), cls: 'hex-understand' },
    { short: t('共情', 'Empathize'), cls: 'hex-empathize' },
    { short: t('定义', 'Define'), cls: 'hex-define' },
    { short: t('创意', 'Ideate'), cls: 'hex-ideate' },
    { short: t('原型', 'Prototype'), cls: 'hex-prototype' },
    { short: t('测试', 'Test'), cls: 'hex-test' },
  ];

  const inStepFlow = workshop && ((page >= 0 && page <= 5) || page === 7);
  const miniHexDockHtml = inStepFlow
    ? `<nav class="dt-topbar-hex-dock" aria-label="${t('当前设计思维步骤', 'Design Thinking Progress')}">
        ${DT_MINI_STAGES.map((stMeta, i) => {
          const st = workshop!.steps[i];
          const isCur = page === i;
          const isDone = Boolean(st?.confirmed);
          const open = isUnlocked(i);
          return `<button type="button" class="dt-mini-hex ${stMeta.cls} ${isCur ? 'is-current' : isDone ? 'is-done' : ''}" data-top-step="${i}" ${!open ? 'disabled' : ''} title="0${i + 1} · ${escapeHtml(stepTitleByIdx(i))}">
            <span class="dt-mini-hex-shape"><i>${isDone && !isCur ? '✓' : `0${i + 1}`}</i></span>
            <span class="dt-mini-hex-lbl">${stMeta.short}</span>
          </button>`;
        }).join('')}
        <button type="button" class="dt-mini-report ${page === 7 ? 'is-current' : workshop!.report.confirmed ? 'is-done' : ''}" data-top-step="7" ${!isUnlocked(7) ? 'disabled' : ''} title="${t('07 · 项目报告', '07 · Report')}">07 ${t('报告', 'Report')}</button>
      </nav>`
    : '';

  const hasDownloadingModel = modelCatalog.some((m) => m.status === 'downloading');

  topbarEl.innerHTML = `
    <div class="topbar-left">
      <div class="brand-lockup" id="nav-home" title="${t('返回小组大厅', 'Back to Teams')}">
        <img src="${LOGO_HORIZONTAL}" alt="${t('中国传媒大学 设计思维学院', 'CUC School of Design Thinking')}" />
        <span class="brand-x-sep">×</span>
        <div class="partner-lockup">
          <img src="${LOGO_WORKSPACEX}" alt="WorkspaceX" />
        </div>
      </div>
      ${workshop && page !== -2 && page !== 8 && page !== 9 ? `<button type="button" class="topbar-back-btn" id="bc-back" title="${escapeHtml(page === -1 ? t('返回项目列表', 'Back to Projects') : t('返回项目总览', 'Back to Overview'))}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3L5 8l5 5"/></svg><span>${page === -1 ? t('项目列表', 'Projects') : t('总览', 'Overview')}</span></button>` : ''}
      ${(page === 8 || page === 9) ? `<button type="button" class="topbar-back-btn" id="bc-back-generic" title="${t('返回', 'Back')}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3L5 8l5 5"/></svg><span>${t('返回', 'Back')}</span></button>` : ''}
    </div>
    ${miniHexDockHtml}
    <div class="topbar-right">
      ${
        appUpdateInfo?.hasUpdate
          ? `<button class="update-pill" id="btn-open-update" type="button">⬆️ v${escapeHtml(appUpdateInfo.latestVersion)}</button>`
          : ''
      }
      ${workshop && page !== -2 ? `<button id="btn-overview" class="topbar-clean-btn ${page === -1 ? 'is-active' : ''}">${t('总览', 'Overview')}</button>` : ''}
      ${workshop && page !== -2 ? `<button id="btn-review" class="topbar-clean-btn ${page === 6 ? 'is-active' : ''}">${t('成果', 'Artifacts')}</button>` : ''}
      <button class="engine-pill topbar-clean-btn" id="btn-toggle-drawer" data-aidt-cloud-mode="${activeCloud ? 'explicit-cloud' : 'local'}" type="button" title="${activeCloud ? escapeHtml(`${activeCloud.provider} · ${activeCloud.modelId}`) : t('本地引擎与模型状态', 'Local AI Engine')}">
        <span class="engine-dot" data-state="${dotState}"></span>
        <span${activeCloud ? ` id="aidt-cloud-mode-pill" data-cloud-model="${escapeHtml(activeCloud.modelId)}"` : ''}>${escapeHtml(engineShort)}</span>
      </button>
      <div class="topbar-zoom-group" role="group" aria-label="${t('文字缩放', 'Text Zoom')}">
        <button type="button" id="btn-zoom-out" class="topbar-zoom-btn" title="${t('缩小界面文字 (⌘/Ctrl -)', 'Zoom Out (⌘/Ctrl -)')}" ${appZoomPct <= 80 ? 'disabled' : ''}>−</button>
        <button type="button" id="btn-zoom-reset" class="topbar-zoom-pct tabular-nums" title="${t('点击恢复默认 100% (⌘/Ctrl 0)', 'Reset to 100% (⌘/Ctrl 0)')}">${appZoomPct}%</button>
        <button type="button" id="btn-zoom-in" class="topbar-zoom-btn" title="${t('放大界面文字 (⌘/Ctrl +)', 'Zoom In (⌘/Ctrl +)')}" ${appZoomPct >= 150 ? 'disabled' : ''}>+</button>
      </div>
      <div class="topbar-more-wrap">
        <button type="button" class="topbar-clean-btn topbar-more-btn" id="btn-more-menu" aria-label="${t('更多选项', 'More')}">···</button>
        <div class="topbar-more-menu" id="topbar-more-menu" hidden>
          <button type="button" id="btn-lobby">${t('🏠 小组大厅', '🏠 Teams')}</button>
          <button type="button" id="btn-models">${hasDownloadingModel ? t('📦 模型管理（下载中）', '📦 Models (Downloading)') : t('📦 模型管理', '📦 Models')}</button>
          <button type="button" id="btn-learn">${t('📚 学习中心', '📚 Learning Hub')}</button>
          <button type="button" id="btn-lang-toggle">${t('🌐 Switch to English', '🌐 切换为中文')}</button>
          <div class="topbar-more-sep"></div>
          <button type="button" id="btn-check-update">${t(`检查更新 · v${escapeHtml(appVersion)}`, `Check Update · v${escapeHtml(appVersion)}`)}</button>
        </div>
      </div>
    </div>
  `;

  const moreMenu = topbarEl.querySelector('#topbar-more-menu') as HTMLElement | null;
  const closeMore = () => {
    if (moreMenu) moreMenu.hidden = true;
  };
  topbarEl.querySelector('#btn-more-menu')?.addEventListener('click', (ev) => {
    ev.stopPropagation();
    if (moreMenu) moreMenu.hidden = !moreMenu.hidden;
  });
  if (!(window as unknown as { __aidtMoreMenuBound?: boolean }).__aidtMoreMenuBound) {
    (window as unknown as { __aidtMoreMenuBound?: boolean }).__aidtMoreMenuBound = true;
    const closeAnyMoreMenu = (ev: Event) => {
      const menu = document.getElementById('topbar-more-menu');
      if (!menu || menu.hidden) return;
      const wrap = menu.closest('.topbar-more-wrap');
      if (wrap && ev.target instanceof Node && wrap.contains(ev.target)) return;
      menu.hidden = true;
    };
    document.addEventListener('pointerdown', closeAnyMoreMenu, true);
    window.addEventListener('blur', () => { const m = document.getElementById('topbar-more-menu'); if (m) m.hidden = true; });
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') { const m = document.getElementById('topbar-more-menu'); if (m) m.hidden = true; } });
  }

  topbarEl.querySelectorAll<HTMLButtonElement>('[data-top-step]').forEach((btn) => {
    btn.addEventListener('click', () => go(Number(btn.dataset.topStep)));
  });
  topbarEl.querySelector('#btn-check-update')?.addEventListener('click', (ev) => {
    ev.stopPropagation();
    closeMore();
    void checkForAppUpdate(true);
  });
  topbarEl.querySelector('#btn-open-update')?.addEventListener('click', () => {
    openUpdateModal();
  });
  topbarEl.querySelector('#btn-lang-toggle')?.addEventListener('click', () => {
    closeMore();
    applyStudioLanguage(isEn() ? 'zh' : 'en', { notifyParent: true });
  });
  topbarEl.querySelector('#nav-home')?.addEventListener('click', () => go(-2));
  topbarEl.querySelector('#bc-back')?.addEventListener('click', () => go(page === -1 ? -2 : -1));
  topbarEl.querySelector('#bc-back-generic')?.addEventListener('click', () => go(workshop && lastWorkPage !== null ? lastWorkPage : -2));
  topbarEl.querySelector('#btn-lobby')?.addEventListener('click', () => { closeMore(); go(-2); });
  topbarEl.querySelector('#btn-overview')?.addEventListener('click', () => go(-1));
  topbarEl.querySelector('#btn-review')?.addEventListener('click', () => go(6));
  topbarEl.querySelector('#btn-learn')?.addEventListener('click', () => { closeMore(); go(9); });
  topbarEl.querySelector('#btn-models')?.addEventListener('click', () => {
    closeMore();
    if (isEmbeddedInWorkspaceX) {
      requestWorkspaceXModelManager();
      return;
    }
    go(8);
  });
  topbarEl.querySelector('#btn-zoom-out')?.addEventListener('click', () => stepAppZoom(-1));
  topbarEl.querySelector('#btn-zoom-reset')?.addEventListener('click', () => applyAppZoom(100));
  topbarEl.querySelector('#btn-zoom-in')?.addEventListener('click', () => stepAppZoom(1));
  topbarEl.querySelector('#btn-toggle-drawer')?.addEventListener('click', () => {
    if (isEmbeddedInWorkspaceX) {
      requestWorkspaceXModelManager();
      return;
    }
    drawerOpen = !drawerOpen;
    drawerEl.hidden = !drawerOpen;
    if (drawerOpen) renderDrawer();
  });
}

function renderDrawer() {
  drawerEl.hidden = !drawerOpen;
  if (!drawerOpen || !workshop) return;
  const models = engineStatus.models;
  const curModel = workshop.engine.model || engineStatus.activeModel;
  const modelOptions = models.length
    ? models
        .map(
          (m) =>
            `<option value="${escapeHtml(m.name)}" ${m.name === curModel ? 'selected' : ''}>${escapeHtml(m.name)} (${(m.size / 1e9).toFixed(1)} GB)</option>`
        )
        .join('')
    : `<option value="${escapeHtml(curModel || 'qwen3.5:4b')}">${escapeHtml(curModel || 'qwen3.5:4b')}${t('（未检测到）', ' (Not detected)')}</option>`;

  drawerEl.innerHTML = `
    <div class="engine-modal-dialog" role="dialog" aria-modal="true" aria-label="${t('本地引擎与工作坊配置', 'Local AI Engine & Workshop Settings')}">
      <div class="engine-modal-head">
        <h2>⚙️ ${t('本地 AI 引擎与工作坊配置', 'Local AI Engine & Workshop Settings')}</h2>
        <button type="button" id="engine-modal-close" class="engine-modal-close" aria-label="${t('关闭', 'Close')}">✕</button>
      </div>
      <div class="drawer-grid">
      <div class="drawer-card">
        <h3>
          <span>${t('本地模型引擎（Ollama · 仅本机回环）', 'Local LLM Engine (Ollama · Loopback Only)')}</span>
          <small style="color:${engineStatus.ok ? 'var(--ok)' : 'var(--muted)'}">${escapeHtml(tEngineMsg(engineStatus.message))}</small>
        </h3>
        <div class="form-row">
          <label>
            ${t('本地模型', 'Local Model')}
            <select id="eng-model">${modelOptions}</select>
          </label>
          <label>
            ${t('本机端口', 'Local Port')}
            <input id="eng-port" type="number" min="1" max="65535" value="${workshop.engine.port || 11434}" style="width:100px;min-width:90px" />
          </label>
          <button id="eng-start" class="${engineStatus.ok ? 'ghost' : 'accent'}" ${busy || engineStatus.ok ? 'disabled' : ''}>${engineStatus.ok ? t('✓ Ollama 运行中', '✓ Ollama Running') : t('启动本地 Ollama', 'Start Local Ollama')}</button>
          <button id="eng-check" ${busy ? 'disabled' : ''}>${t('检查模型', 'Check Models')}</button>
          <button id="eng-test" class="ghost" ${busy || llmTestState.testing ? 'disabled' : ''}>${llmTestState.testing ? t('⏳ 测试中…', '⏳ Testing…') : t('🧪 测试对话', '🧪 Test LLM')}</button>
        </div>
        ${llmTestState.text ? `<p class="drawer-note" style="margin-top:6px;padding:6px 10px;border-radius:8px;background:${llmTestState.ok ? '#ecfdf5' : '#fef2f2'};color:${llmTestState.ok ? '#065f46' : '#991b1b'}">${escapeHtml(llmTestState.text)}</p>` : ''}
        <p class="drawer-note">${t('纯本地隐私架构：强制使用 127.0.0.1 回环地址与 OLLAMA_NO_CLOUD=1，不连接远程云端模型，工作坊数据全部保存在本机。', 'Local-first privacy architecture: uses 127.0.0.1 loopback with OLLAMA_NO_CLOUD=1. All workshop data stays on your device.')}</p>
        <hr style="border:0;border-top:1px solid var(--border);margin:14px 0" />
        <h3>
          <span>${t('实时全双工语音模型 · MiniCPM-o 4.5 (4-bit)', 'Real-Time Duplex Voice · MiniCPM-o 4.5 (4-bit)')}</span>
          <small style="color:${voiceStatus.ok ? 'var(--ok)' : 'var(--muted)'}">${voiceStatus.ok ? t('已连接全双工', 'Duplex Connected') : t('兜底模式可用', 'Fallback Ready')}</small>
        </h3>
        <div class="form-row">
          <label>
            ${t('端到端全双工方案', 'End-to-End Duplex Engine')}
            <input type="text" value="${t('MiniCPM-o 4.5 (4-bit · 约 5.5GB)', 'MiniCPM-o 4.5 (4-bit · ~5.5GB)')}" readonly style="min-width:220px;background:var(--surface)" />
          </label>
          <label>
            ${t('语音端口', 'Voice Port')}
            <input id="voice-port" type="number" min="1" max="65535" value="${voicePort}" style="width:92px;min-width:84px" />
          </label>
          <button id="voice-start" class="${voiceStatus.ok ? 'ghost' : 'primary'}" ${busy || voiceStatus.ok ? 'disabled' : ''}>${voiceStatus.ok ? t('✓ 语音引擎已就绪', '✓ Voice Ready') : t('启动 MiniCPM-o 4.5', 'Start MiniCPM-o 4.5')}</button>
          <button id="voice-check" ${busy ? 'disabled' : ''}>${t('检查语音引擎', 'Check Voice')}</button>
        </div>
        <p class="drawer-note">${escapeHtml(tEngineMsg(voiceStatus.message))}. ${t('硬件要求：8GB+ 显存显卡 或 Apple Silicon Mac (16GB+)，配置说明见', 'Requires 8GB+ VRAM GPU or Apple Silicon Mac (16GB+). Setup guide:')} <code>voice/README.md</code>.</p>
        <hr style="border:0;border-top:1px solid var(--border);margin:14px 0" />
        <h3>
          <span>${t('本地语音播报（免费版 · 100% 离线）', 'Local Voice Narration (Free · 100% Offline)')}</span>
          <small style="color:var(--ok)">${t('本地模型就绪', 'Local Model Ready')}</small>
        </h3>
        <div class="form-row">
          <label>
            ${t('本地播报音色', 'Local Narrator Voice')}
            ${narratorSelectLightHtml('drawer-narrator')}
          </label>
          <button id="cloud-voice-preview" class="ghost" type="button">${t('▶ 试听', '▶ Preview')}</button>
        </div>
        <p class="drawer-note">${t('免费本地版仅使用本机离线语音模型，无需也绝不在本地保存任何云端 API Key，所有语音数据 100% 留在本地设备。', 'Free local edition uses built-in offline local voice models only. No cloud API key is required or stored anywhere on your device.')}</p>
        <hr style="border:0;border-top:1px solid var(--border);margin:14px 0" />
        <h3>
          <span>${t('本地图片引擎 · ', 'Local Image Engine · ')}${escapeHtml(activeImageEngineMeta().title)}</span>
          <small style="color:${imageStatus.ok ? 'var(--ok)' : imageStatus.installing ? 'var(--accent)' : 'var(--muted)'}">${imageStatus.ok ? `${t('已连接', 'Connected')}${imageStatus.device ? ` · ${escapeHtml(imageStatus.device)}` : ''}` : imageStatus.installing ? t('自动配置中…', 'Auto-installing…') : t('未启动', 'Offline')}</small>
        </h3>
        <div class="form-row">
          <div style="display:flex;align-items:center;gap:8px;padding:7px 12px;border-radius:10px;border:1px solid var(--border);background:#f8fafc;font-size:13px;font-weight:600;color:var(--ink)">
            <span>⚡ FLUX.2 Klein 4B Q4</span>
            <span style="font-size:12px;font-weight:600;color:${imageStatus.flux2Ready ? 'var(--ok)' : 'var(--warn)'}">${drawingStatusLabel()}</span>
          </div>
          ${drawingSetupActions()}
          ${imageStatus.flux2Ready ? `<button data-check-image ${busy ? 'disabled' : ''}>${t('检查图片引擎', 'Check Image')}</button>` : ''}
        </div>
        <div class="form-row" style="margin-top:8px">
          <input id="image-test-prompt" type="text" value="${escapeHtml(imageTestPromptDraft)}" placeholder="${t('输入测试提示词（支持中英文，留空用默认图），例：极简铅笔线条速写，老人扶着浴室扶手', 'Enter a test prompt (leave blank for default)…')}" style="flex:1;min-width:220px" />
          <button id="image-test" class="primary" ${busy || imageTestState.testing || imageStatus.installing || drawingBlocked() ? 'disabled' : ''}>${imageTestState.testing ? t('⏳ 测试生图中…', '⏳ Generating…') : t('🧪 测试生图', '🧪 Test Image')}</button>
        </div>
        ${
          imageTestState.text
            ? `<div style="margin-top:8px;padding:8px 10px;border-radius:8px;background:${imageTestState.ok ? '#ecfdf5' : '#fef2f2'};color:${imageTestState.ok ? '#065f46' : '#991b1b'};font-size:12px;display:flex;gap:10px;align-items:center">
                ${imageTestState.dataUrl ? `<img id="image-test-preview" src="${escapeHtml(imageTestState.dataUrl)}" alt="Test image" title="${t('点击放大查看', 'Click to zoom')}" style="width:112px;height:112px;object-fit:cover;border-radius:8px;border:1px solid rgba(0,0,0,0.14);flex-shrink:0;cursor:zoom-in" />` : ''}
                <div style="flex:1;min-width:0">
                  <div>${escapeHtml(imageTestState.text)}</div>
                  ${
                    imageTestState.dataUrl
                      ? `<div style="margin-top:6px;display:flex;gap:8px;flex-wrap:wrap">
                          <a href="${imageTestState.dataUrl}" download="aidt-test-image.png" style="display:inline-flex;align-items:center;gap:4px;font-size:12px;padding:4px 10px;text-decoration:none;border:1px solid var(--border);border-radius:8px;background:#fff;color:var(--ink);font-weight:500">⬇ ${t('下载测试图片', 'Download Image')}</a>
                        </div>`
                      : ''
                  }
                </div>
              </div>`
            : ''
        }
        <p class="drawer-note">${escapeHtml(drawingBlocked() ? drawingStatusLabel() : tEngineMsg(imageStatus.message))}. ${t('支持 4–6 步快速本地生成原型主图与九宫格故事板，配置说明见', 'Supports fast 4–6 step local prototype & storyboard generation. Setup guide:')} <code>image-engine/README.md</code>.</p>
        <details style="margin-top:10px">
          <summary style="cursor:pointer;font-size:13px;font-weight:600;color:var(--ink)">${t(`⚙️ 配置 ${activeImageEngineMeta().shortName} 生成参数（步数 / CFG / 尺寸 / 种子 / 提示词）`, `⚙️ Configure ${activeImageEngineMeta().shortName} Parameters (Steps / CFG / Size / Seed / Prompts)`)}</summary>
          ${renderSdParamsCardHtml('drawer-sd')}
        </details>
        <div class="actions" style="margin-top:12px;padding-top:12px;border-top:1px solid var(--border)">
          <button id="drawer-open-models" class="primary" type="button">${t('📦 打开本地模型管理（下载 / 断点续传）', '📦 Open Local Model Manager (Download / Resume)')}</button>
        </div>
      </div>
    </div>
    </div>
  `;

  drawerEl.querySelector('#engine-modal-close')?.addEventListener('click', () => {
    drawerOpen = false;
    renderDrawer();
  });
  drawerEl.onclick = (e) => {
    if (e.target === drawerEl) {
      drawerOpen = false;
      renderDrawer();
    }
  };
  if (!(window as unknown as { __aidtEscBound?: boolean }).__aidtEscBound) {
    (window as unknown as { __aidtEscBound?: boolean }).__aidtEscBound = true;
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && drawerOpen) {
        drawerOpen = false;
        renderDrawer();
      }
    });
  }

  bindSdParamsControls(drawerEl, 'drawer-sd', () => renderDrawer());

  drawerEl.querySelector('#cloud-voice-preview')?.addEventListener('click', () => {
    voiceController.stopSpeaking();
    void voiceController.speakText(t('大家好，我是你们的设计思维引导师，我们一起开始今天的工作坊吧。', 'Hi everyone, I am your design thinking facilitator. Let us begin today’s workshop.'), facilitatorSpeechSpeed);
  });
  drawerEl.querySelector('#cloud-voice-save')?.addEventListener('click', async () => {
    const input = drawerEl.querySelector('#cloud-voice-key') as HTMLInputElement | null;
    const key = input?.value.trim() || '';
    if (!key) {
      input?.focus();
      return;
    }
    cloudVoiceSaving = true;
    renderDrawer();
    try {
      cloudVoiceStatus = await api<CloudVoiceStatus>('/api/voice/cloud', { method: 'POST', body: JSON.stringify({ apiKey: key }) });
      setCloudVoiceReady(Boolean(cloudVoiceStatus.configured));
      showToast(t('✓ 百炼语音已连接，播报已切换为高品质语音', '✓ Bailian voice connected'), 'ok');
    } catch (err) {
      showToast((err as Error).message, 'error', 6000);
    } finally {
      cloudVoiceSaving = false;
      renderDrawer();
      render();
    }
  });
  drawerEl.querySelector('#cloud-voice-clear')?.addEventListener('click', async () => {
    try {
      cloudVoiceStatus = await api<CloudVoiceStatus>('/api/voice/cloud', { method: 'POST', body: JSON.stringify({ apiKey: '' }) });
      setCloudVoiceReady(Boolean(cloudVoiceStatus.configured));
    } catch {}
    renderDrawer();
    render();
  });

  drawerEl.querySelector('#eng-start')?.addEventListener('click', startLocalOllama);
  drawerEl.querySelector('#voice-start')?.addEventListener('click', async () => {
    voicePort = Number((drawerEl.querySelector('#voice-port') as HTMLInputElement).value || 8088);
    await startMiniCpmVoice();
  });
  drawerEl.querySelector('#voice-check')?.addEventListener('click', async () => {
    voicePort = Number((drawerEl.querySelector('#voice-port') as HTMLInputElement).value || 8088);
    await refreshVoiceEngine();
  });
  drawerEl.querySelector('#image-start')?.addEventListener('click', async () => {
    imagePort = Number((drawerEl.querySelector('#image-port') as HTMLInputElement).value || 8090);
    await startLocalImageEngine();
  });
  bindDrawingSetup(drawerEl);
  drawerEl.querySelector('#eng-check')?.addEventListener('click', async () => {
    const portVal = Number((drawerEl.querySelector('#eng-port') as HTMLInputElement).value || 11434);
    const modelVal = (drawerEl.querySelector('#eng-model') as HTMLSelectElement).value;
    workshop!.engine.port = portVal;
    workshop!.engine.model = modelVal;
    await api(`/api/workshops/${workshop!.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ engine: workshop!.engine }),
    });
    await Promise.all([refreshEngine(), refreshVoiceEngine(), refreshImageEngine()]);
  });

  drawerEl.querySelector('#eng-model')?.addEventListener('change', async (e) => {
    const val = (e.target as HTMLSelectElement).value;
    workshop!.engine.model = val;
    await api(`/api/workshops/${workshop!.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ engine: workshop!.engine }),
    });
    renderTopbar();
  });

  drawerEl.querySelector('#eng-test')?.addEventListener('click', async () => {
    const port = Number((drawerEl.querySelector('#eng-port') as HTMLInputElement)?.value) || 11434;
    const model = (drawerEl.querySelector('#eng-model') as HTMLSelectElement)?.value || workshop?.engine.model || '';
    llmTestState = { testing: true, text: t('正在向本地 Ollama 发送测试对话…', 'Testing local Ollama inference…') };
    renderDrawer();
    try {
      const res = await api<{ ok: boolean; model: string; elapsedMs: number; reply: string }>('/api/engine/test', {
        method: 'POST',
        body: JSON.stringify({ port, model }),
      });
      llmTestState = {
        testing: false,
        ok: true,
        text: t(
          `✓ 模型正常（${res.model} · ${res.elapsedMs}ms）：${res.reply}`,
          `✓ LLM OK (${res.model} · ${res.elapsedMs}ms): ${res.reply}`
        ),
      };
    } catch (err) {
      llmTestState = {
        testing: false,
        ok: false,
        text: t(`✗ 模型测试失败：${(err as Error).message}`, `✗ LLM test failed: ${(err as Error).message}`),
      };
    }
    renderDrawer();
  });

  drawerEl.querySelector('#image-test-prompt')?.addEventListener('input', (ev) => {
    imageTestPromptDraft = (ev.target as HTMLInputElement).value;
  });
  drawerEl.querySelector('#image-test-prompt')?.addEventListener('keydown', (ev) => {
    if ((ev as KeyboardEvent).key === 'Enter') {
      ev.preventDefault();
      (drawerEl.querySelector('#image-test') as HTMLButtonElement | null)?.click();
    }
  });
  drawerEl.querySelector('#image-test-preview')?.addEventListener('click', () => {
    if (imageTestState.dataUrl) {
      openImageLightbox(imageTestState.dataUrl, imageTestPromptDraft || t('图片引擎测试结果', 'Image Engine Test Result'));
    }
  });
  drawerEl.querySelector('#image-test')?.addEventListener('click', async () => {
    const port = Number((drawerEl.querySelector('#image-port') as HTMLInputElement)?.value) || imagePort || 8090;
    const promptInput = drawerEl.querySelector('#image-test-prompt') as HTMLInputElement | null;
    if (promptInput) imageTestPromptDraft = promptInput.value.trim();
    imageTestState = { testing: true, text: t(`正在使用 ${activeImageEngineMeta().shortName} 生成测试图…`, `Generating test image with ${activeImageEngineMeta().shortName}…`) };
    renderDrawer();
    try {
      type ImageTestResult = { ok: boolean; isBlack: boolean; dataUrl: string; elapsedMs: number; model: string; device: string; message: string; jobId?: string };
      const sdPayload = buildSdParamsPayload();
      const initRes = await api<ImageTestResult>('/api/image/test', {
        method: 'POST',
        body: JSON.stringify({
          port,
          imageBackend,
          prompt: imageTestPromptDraft,
          asyncJob: true,
          ...sdPayload,
        }),
      });
      const res = initRes.jobId
        ? await pollAsyncJobWithProgress<ImageTestResult>(initRes.jobId, undefined, 300_000)
        : initRes;
      imageTestState = {
        testing: false,
        ok: res.ok && !res.isBlack,
        dataUrl: res.dataUrl,
        text: res.ok && !res.isBlack
          ? t(
              `✓ 生图正常（${res.device || 'local'} · ${(res.elapsedMs / 1000).toFixed(1)}s）：${res.message}`,
              `✓ Image OK (${res.device || 'local'} · ${(res.elapsedMs / 1000).toFixed(1)}s): ${res.message}`
            )
          : t(`✗ ${res.message}`, `✗ ${res.message}`),
      };
    } catch (err) {
      imageTestState = {
        testing: false,
        ok: false,
        text: t(`✗ 生图测试失败：${(err as Error).message}`, `✗ Image test failed: ${(err as Error).message}`),
      };
    }
    renderDrawer();
  });

  drawerEl.querySelector('#ws-save-title')?.addEventListener('click', async () => {
    const title = (drawerEl.querySelector('#ws-title-input') as HTMLInputElement).value.trim();
    if (!title) return;
    const res = await api<{ workshop: Workshop; workshops: WorkshopSummary[] }>(`/api/workshops/${workshop!.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ title }),
    });
    workshop = res.workshop;
    workshops = res.workshops;
    renderTopbar();
    renderDrawer();
    render();
  });

  drawerEl.querySelector('#drawer-open-models')?.addEventListener('click', () => {
    drawerOpen = false;
    drawerEl.hidden = true;
    if (isEmbeddedInWorkspaceX) {
      requestWorkspaceXModelManager();
      return;
    }
    void go(8);
  });

  drawerEl.querySelector('#ws-new')?.addEventListener('click', async () => {
    const title = await showPromptDialog(
      t('新建工作坊', 'New Workshop'),
      t('请输入新工作坊名称：', 'Enter a name for the new workshop:'),
      t(`设计思维工作坊 · 第 ${workshops.length + 1} 轮`, `Design Thinking Workshop · Round ${workshops.length + 1}`),
      t('输入工作坊名称', 'Workshop name')
    );
    if (!title) return;
    const res = await api<{ workshop: Workshop; workshops: WorkshopSummary[] }>('/api/workshops', {
      method: 'POST',
      body: JSON.stringify({ title, engine: workshop!.engine }),
    });
    workshop = res.workshop;
    workshops = res.workshops;
    step2SubStage = null;
  stopInterviewRecording(false);
    interviewTranscriptDraft = null;
    clearAllInputDrafts();
    page = -1;
    renderTopbar();
    renderDrawer();
    render();
  });

  drawerEl.querySelectorAll('[data-load-ws]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-load-ws');
      if (!id) return;
      const res = await api<{ workshop: Workshop }>(`/api/workshops/${id}`);
      workshop = res.workshop;
      step2SubStage = null;
  stopInterviewRecording(false);
      interviewTranscriptDraft = null;
      clearAllInputDrafts();
      page = -1;
      renderTopbar();
      renderDrawer();
      render();
    });
  });
}

// --- Artifact Card Preview / Edit / Export ---
async function syncMaterializedArtifacts(stepIndex: number, cardIndexes: number[]) {
  if (!workshop) return;
  const source = workshop;
  const synced = await postMaterializedArtifacts(source, stepIndex, cardIndexes);
  if (workshop === source) workshop = synced;
}

async function postMaterializedArtifacts(source: Workshop, stepIndex: number, cardIndexes: number[]) {
  const payload = cardIndexes.map((cardIndex) => {
    const html = materializeCard(source, stepIndex, cardIndex);
    source.artifacts.drafts[cardIndex] = html;
    source.artifacts.saved[cardIndex] = html;
    return { index: cardIndex, html };
  });
  const res = await api<{ workshop: Workshop }>(`/api/workshops/${source.id}/steps/${stepIndex}/action`, {
    method: 'POST',
    body: JSON.stringify({ action: 'sync_artifacts', artifacts: payload }),
  });
  return res.workshop;
}

function formatStructuredReportHtml(raw: string): string {
  const lines = String(raw || '').split('\n');
  let html = '';
  let inList = false;
  const closeList = () => {
    if (inList) {
      html += '</ul>';
      inList = false;
    }
  };
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      closeList();
      continue;
    }
    if (/^#{1,4}\s+/.test(line)) {
      closeList();
      const heading = line.replace(/^#{1,4}\s+/, '');
      html += `<h5 class="s4-report-h">${escapeHtml(heading)}</h5>`;
    } else if (/^[-*•]\s+/.test(line) || /^\d+[.、]\s+/.test(line)) {
      if (!inList) {
        html += '<ul class="s4-report-list">';
        inList = true;
      }
      const body = line.replace(/^([-*•]|\d+[.、])\s+/, '');
      html += `<li>${escapeHtml(body).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')}</li>`;
    } else {
      closeList();
      html += `<p class="s4-report-p">${escapeHtml(line).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')}</p>`;
    }
  }
  closeList();
  return html;
}

function speakVotingGuide() {
  const guide = workshop?.steps[3]?.ideas.requiresVoteNotes
    ? t('小组投票后，请按得票顺序写下前三名的点子。照片可以留作参考。生成卡片后，选一个点子进入原型制作。', 'Enter your three ideas in vote order. Photos are optional. Create the cards and choose one to prototype.')
    : t('请小组投票选出前三名的点子，放在一起拍照上传。生成三张卡片后，选一个点子进入原型制作。', 'Vote for your top three ideas and upload one photo of all three. Choose one idea card to prototype.');
  void voiceController.speakText(guide, facilitatorSpeechSpeed);
}

// Both panels must commit the same card and confirm its materialized sheet.
async function selectStep4Idea(cardId: string) {
  if (!workshop || busy || !cardId) return;
  const current = workshop.steps[3];
  const picked = current.top3Cards?.find(card => card.id === cardId);
  const draft = picked && fieldDrafts[`s4-idea-${workshop.id}-${picked.rank}`];
  if (current.ideas.requiresVoteNotes && draft !== undefined && draft.trim() !== picked?.rawInput) {
    showToast(t('点子文字已修改，请重新生成卡片后再选。', 'Notes changed. Recreate the cards before selecting.'), 'warn');
    return;
  }
  if (current.selectedTop3Id === cardId && current.confirmed) return go(4);
  const source = workshop;
  const path = `/api/workshops/${source.id}/steps/3/action`;
  busy = true;
  render();
  try {
    const selected = await api<{ workshop: Workshop }>(path, {
      method: 'POST', body: JSON.stringify({ action: 'select_top3_idea_card', cardId }),
    });
    if (selected.workshop.steps[3]?.selectedTop3Id !== cardId) {
      throw new Error(t('未保存所选创意，请重试。', 'The selected idea was not saved. Please retry.'));
    }
    const synced = await postMaterializedArtifacts(selected.workshop, 3, [5]);
    const artifacts = [{ index: 5, html: synced.artifacts.drafts[5] || synced.artifacts.saved[5] || '' }];
    const result = await api<{ workshop: Workshop }>(path, {
      method: 'POST', body: JSON.stringify({ action: 'confirm_step', artifacts }),
    });
    if (workshop?.id !== source.id) return;
    workshop = result.workshop;
    if (!workshop.steps[3]?.confirmed) throw new Error(t('创意尚未确认，请重试。', 'Idea not confirmed. Please retry.'));
    showToast(t('✓ 第 04 步已完成，可以进入第 05 步制作原型。', '✓ Idea confirmed. Continue to Step 05.'), 'ok');
  } catch (err) {
    showToast((err as Error).message || t('选定创意原型失败', 'Failed to select prototype'), 'error');
  } finally {
    busy = false;
    render();
  }
}

function renderStep4RightWorkbenchHtml(): string {
  if (!workshop) return '';
  const st = workshop.steps[3];
  const logs = st?.activityLogs || [];
  const cards = (st?.top3Cards || []).filter((c) => Boolean((c.title || c.description || '').trim()));
  const selectedId = st?.selectedTop3Id || '';

  const reportsHtml = logs.length
    ? `
      <section class="s4-right-section">
        <div class="s4-right-head">
          <strong>📋 ${t(`头脑风暴轮次总结报告（共 ${logs.length} 轮）`, `Brainstorming Round Reports (${logs.length})`)}</strong>
          <small>${t('每轮录音结束后自动沉淀', 'Auto-generated after each recording round')}</small>
        </div>
        <div class="s4-round-reports">
          ${logs
            .map((log, i) => {
              const mins = Math.max(1, Math.round((log.durationSeconds || 60) / 60));
              const timeStr = log.timestamp ? new Date(log.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
              const logPhotoIds: string[] = Array.isArray((log as any).photoIds) ? (log as any).photoIds : [];
              const allBoardPhotos = st?.boardPhotos || [];
              const roundPhotos = logPhotoIds.length
                ? allBoardPhotos.filter((p) => logPhotoIds.includes(p.id))
                : i === 0 && logs.length === 1
                  ? allBoardPhotos
                  : [];
              const roundPhotosHtml = roundPhotos.length
                ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin:8px 0 6px;padding:8px;background:#faf8f4;border-radius:8px;border:1px solid var(--border)">
                    ${roundPhotos
                      .map(
                        (p) => `<div class="s4-round-photo-thumb" data-lightbox-src="${escapeHtml(p.dataUrl)}" data-lightbox-title="${escapeHtml(t(`第 ${i + 1} 轮 · ${p.name}`, `Round ${i + 1} · ${p.name}`))}" style="cursor:zoom-in;display:flex;flex-direction:column;align-items:center;gap:3px;width:82px" title="${t('点击查看大图', 'Click to zoom')}">
                          <img src="${escapeHtml(p.dataUrl)}" alt="${escapeHtml(p.name)}" style="width:82px;height:60px;object-fit:cover;border-radius:6px;border:1px solid var(--border);background:#fff;display:block" />
                          <span style="font-size:10px;color:var(--muted);max-width:82px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(p.name)}</span>
                        </div>`
                      )
                      .join('')}
                  </div>`
                : '';
              return `
                <details class="s4-round-report" ${i === logs.length - 1 ? 'open' : ''}>
                  <summary>
                    <span class="s4-round-badge">${t(`第 ${i + 1} 轮`, `Round ${i + 1}`)}</span>
                    <span class="s4-round-title">${escapeHtml(log.title || t('小组头脑风暴', 'Team Brainstorm'))}${log.aiPowered === false ? t(' · 仅录音摘录', ' · Transcript excerpts only') : ''}</span>
                    <span class="s4-round-meta">${mins} ${t('分钟', 'min')}${roundPhotos.length ? ` · 📷 ${roundPhotos.length}` : ''}${timeStr ? ` · ${timeStr}` : ''}</span>
                  </summary>
                  ${roundPhotosHtml}
                  <div class="s4-round-body">${formatStructuredReportHtml(log.summary || '')}</div>
                </details>
              `;
            })
            .join('')}
        </div>
      </section>
    `
    : `
      <section class="s4-right-section is-empty">
        <div class="s4-right-head">
          <strong>📋 ${t('头脑风暴轮次总结报告', 'Brainstorming Round Reports')}</strong>
        </div>
        <p class="s4-right-hint">${t('完成左侧任意一轮（Crazy 8s / 30 分钟头脑风暴 / SCAMPER）录音并点击「结束并 AI 总结」后，每一轮的结构化总结报告都会自动沉淀在这里。', 'Complete any recording round on the left and click "Finish & Summarize" — each round’s structured report will appear here.')}</p>
      </section>
    `;

  const hasBrainstormRound =
    logs.length > 0 ||
    (st.crazy8Sheets?.length || 0) > 0 ||
    (st.ideas?.sketches?.length || 0) > 0 ||
    (st.notes?.length || 0) > 0;
  const hasStickyPhoto =
    (st.boardPhotos?.length || 0) > 0 ||
    (st.crazy8Sheets || []).some((s) => Boolean(s.dataUrl));
  const canGenerateTop3 = cards.length > 0 || (!st.ideas.requiresVoteNotes && hasBrainstormRound && hasStickyPhoto);

  const protoCardsHtml =
    cards.length > 0
      ? `
        <div class="s4-proto-grid">
          ${cards
            .slice(0, 3)
            .map((c, idx) => {
              const isSel = selectedId === c.id;
              return `
                <article class="s4-proto-card ${isSel ? 'is-selected' : ''}">
                  <div class="s4-proto-top">
                    <span class="s4-proto-rank">${t(`候选原型 0${idx + 1}`, `Prototype 0${idx + 1}`)}</span>
                    ${c.source ? `<span class="s4-proto-source">${escapeHtml(c.source)}</span>` : ''}
                    ${isSel ? `<span class="s4-proto-picked">✓ ${t('已选定', 'Selected')}</span>` : ''}
                  </div>
                  ${c.photoDataUrl ? `<img class="s4-proto-thumb" src="${escapeHtml(c.photoDataUrl)}" alt="${escapeHtml(c.title || '')}" />` : ''}
                  <h4 class="s4-proto-title">${escapeHtml(c.title || t(`候选创意原型 ${idx + 1}`, `Idea Prototype ${idx + 1}`))}</h4>
                  <div class="s4-proto-field"><span>${t('核心原型概念', 'Core Concept')}</span><p>${escapeHtml(c.description || c.rawInput || '—')}</p></div>
                  <div class="s4-proto-field"><span>${t('典型使用场景', 'Usage Scenario')}</span><p>${escapeHtml(c.usageScenario || '—')}</p></div>
                  <div class="s4-proto-meta-row">
                    <div><span>${t('回应 HMW', 'HMW Fit')}</span><p>${escapeHtml(c.hmwFit || '—')}</p></div>
                    <div><span>${t('验证目标', 'Validation Goal')}</span><p>${escapeHtml(c.validationGoal || '—')}</p></div>
                  </div>
                  <div class="s4-proto-actions">
                    <button type="button" class="${isSel ? 'primary' : 'accent'} s4-btn-pick-proto" data-pick-right-proto="${escapeHtml(c.id)}" ${busy || (st.ideas.requiresVoteNotes && st.confirmed && !isSel) ? 'disabled' : ''}>
                      ${isSel ? t('✓ 已选定 · 手动前往第 05 步原型制作 →', '✓ Selected · Go to Step 05 →') : t('✅ 选定此创意作为最终方案', '✅ Select This Idea')}
                    </button>
                  </div>
                </article>
              `;
            })
            .join('')}
        </div>
      `
      : st.ideas.requiresVoteNotes
        ? `<p class="s4-right-hint">${t('投票后，在左侧「④ 投票 Top 3」按排名填写 3 条点子。照片可选，网页版只根据填写的文字整理卡片。', 'In Top 3, enter three ideas in vote order. Photos are optional and saved for reference only.')}</p>`
      : canGenerateTop3
        ? `<p class="s4-right-hint">${t('已收集到头脑风暴记录与白板/便利贴照片！点击上方按钮，AI 将综合所有轮次成果，在此生成 3 个候选创意原型供小组挑选。', 'Brainstorming records & board photos are ready! Click above to synthesize 3 Idea Prototypes for your team to pick from.')}</p>`
        : `<p class="s4-right-hint">${t('请先在左侧完成 Crazy 8s、白板头脑风暴或 SCAMPER 讨论，并上传白板 / 便利贴拍照后，此处将自动解锁「一键生成 3 个候选创意原型」。', 'Complete Crazy 8s, Brainstorm, or SCAMPER on the left and upload a sticky-note/whiteboard photo to unlock 3 Idea Prototype generation here.')}</p>`;

  return `
    ${reportsHtml}
    <section class="s4-right-section ${canGenerateTop3 ? '' : 'is-empty'}">
      <div class="s4-right-head">
        <strong>🎯 ${t('三个候选创意原型（选 1 个进入第 05 步）', 'Top 3 Idea Prototypes (Pick 1 for Step 05)')}</strong>
        ${
          canGenerateTop3 && !(st.ideas.requiresVoteNotes && st.confirmed)
            ? `<button type="button" class="primary s4-btn-gen-protos" id="btn-s4-right-gen-protos" ${busy ? 'disabled' : ''}>
                ${cards.length > 0 ? t('🔄 重新提炼 3 个原型', '🔄 Regenerate 3 Prototypes') : t('✨ 一键生成 3 个候选创意原型', '✨ Generate 3 Idea Prototypes')}
              </button>`
            : ''
        }
      </div>
      ${protoCardsHtml}
    </section>
  `;
}

function renderArtifactPanelHtml(indexes: number[], stepIdx?: number): string {
  const step4Workbench = stepIdx === 3 ? renderStep4RightWorkbenchHtml() : '';
  if (!indexes.length && !step4Workbench) {
    return `
      <section class="panel artifact-panel">
        <div class="artifactbar"><span>${t('◇ 产物模板', '◇ Artifact Templates')}</span></div>
        <div class="artifact-empty-blueprint">
          <div class="aeb-icon">◇</div>
          <strong>${stepIdx === 0 ? t('本步将产出：1-1 问题方向卡', 'Output: Card 1-1 Problem Direction') : stepIdx === 1 ? t('本步将产出：2-1 访谈提纲 + 2-2 用户发现卡', 'Outputs: 2-1 Guide + 2-2 Discovery Cards') : stepIdx === 2 ? t('本步将产出：3-1 用户画像卡 + 3-2 HMW 问题卡', 'Outputs: 3-1 Personas + 3-2 HMW Card') : stepIdx === 4 ? t('本步将产出：5-1 多形态原型展示板', 'Output: 5-1 Prototype Board') : stepIdx === 5 ? t('本步将产出：6-1 测试清单 + 6-2 四象限反馈表', 'Outputs: 6-1 Checklist + 6-2 Feedback Grid') : t('本步标准卡片预览区', 'Standard Artifact Card Area')}</strong>
          <p>${t('按左侧「下一步」引导完成讨论或生成后，可编辑与可导出 PDF 的标准卡片将实时同步到这里。', 'Follow the Next-Step guide on the left — your editable, print-ready PDF cards will appear here automatically.')}</p>
        </div>
      </section>
    `;
  }
  return `
    <section class="panel artifact-panel">
      <div class="artifactbar">
        <span>${stepIdx === 3 ? t('◇ 头脑风暴报告与 3 个候选创意原型', '◇ Brainstorming Reports & 3 Idea Prototypes') : t('◇ 产物模板', '◇ Artifact Templates')}</span>
        <small style="color:var(--muted);font-weight:400">${stepIdx === 3 ? t('每轮自动总结 · 右侧直接挑选 1 个原型继续', 'Per-round reports · Pick 1 prototype to continue') : t('支持在线微调与 A4/A1 印刷级导出', 'Inline editable · A4/A1 print-ready PDF')}</small>
      </div>
      ${step4Workbench}
      ${indexes
        .map(
          (i) => `
        <section class="artifact-item" data-artifact="${i}">
          <div class="artifact-head">
            <strong class="artifact-title">${escapeHtml(tArtifactTitle(CARD_TITLES[i]))}</strong>
            <button data-edit="${i}">${t('编辑', 'Edit')}</button>
            <button data-save="${i}" class="primary" ${editingCard && selectedCard === i ? '' : 'hidden'}>${t('保存编辑', 'Save')}</button>
            <button data-pdf="${i}" class="${editingCard && selectedCard === i ? '' : 'primary'}">${t('导出 PDF', 'Export PDF')}</button>
          </div>
          <div class="status-line" role="status"></div>
          <div class="artifact-scale"><iframe class="artifact-frame" title="${escapeHtml(tArtifactTitle(CARD_TITLES[i]))}${t('预览', ' Preview')}" scrolling="no"></iframe></div>
        </section>
      `
        )
        .join('')}
    </section>
  `;
}

function mountArtifactIframes() {
  if (!workshop) return;
  appEl.querySelectorAll<HTMLElement>('[data-artifact]').forEach((item) => {
    const idx = Number(item.dataset.artifact);
    const frame = item.querySelector('iframe') as HTMLIFrameElement;
    const statusEl = item.querySelector('.status-line') as HTMLElement;
    const html = workshop!.artifacts.drafts[idx] || workshop!.artifacts.saved[idx];
    if (!html) return;

    const editable = editingCard && idx === selectedCard;
    const srcHash = `${editable ? '1' : '0'}:${html.length}:${html.slice(0, 64)}:${html.slice(-64)}`;
    if (frame.dataset.srcHash !== srcHash) {
      frame.dataset.srcHash = srcHash;
      const markup = html.replaceAll('contenteditable="true"', `contenteditable="${editable}"`);
      frame.onload = () => {
        const doc = frame.contentDocument;
        if (!doc) return;
        // Fit-to-width: render the card at a comfortable design width and scale it down
        // so it stays legible when the output panel is narrow (default 1/3 of the screen).
        const ARTIFACT_DESIGN_W = 780;
        const wrap = frame.parentElement as HTMLElement | null;
        const resizeFrame = () => {
          const avail = Math.max(240, wrap?.clientWidth || frame.clientWidth || ARTIFACT_DESIGN_W);
          const designW = Math.max(ARTIFACT_DESIGN_W, avail);
          const scale = avail / designW;
          frame.style.width = `${designW}px`;
          frame.style.transformOrigin = '0 0';
          frame.style.transform = scale < 0.999 ? `scale(${scale})` : '';
          const articles = Array.from(doc.querySelectorAll('article'));
          let h = 420;
          if (articles.length > 0) {
            const lastBottom = Math.ceil(articles[articles.length - 1].getBoundingClientRect().bottom + 24);
            const bodyH = Math.ceil((doc.body?.scrollHeight || 0) + 16);
            h = Math.max(420, lastBottom, bodyH);
          }
          frame.style.height = h + 'px';
          if (wrap) wrap.style.height = `${Math.ceil(h * scale)}px`;
        };
        resizeFrame();
        if (wrap && 'ResizeObserver' in window) {
          let lastW = 0;
          const ro = new ResizeObserver(() => {
            if (!frame.isConnected) { ro.disconnect(); return; }
            if (Math.abs(wrap.clientWidth - lastW) < 2) return;
            lastW = wrap.clientWidth;
            requestAnimationFrame(resizeFrame);
          });
          ro.observe(wrap);
        }
        if (idx === 6) {
          doc.querySelectorAll<HTMLButtonElement>('.proto-filter-chip').forEach((btn) => {
            btn.addEventListener('click', () => {
              const targetType = btn.dataset.protoFilter || 'all';
              doc.querySelectorAll<HTMLButtonElement>('.proto-filter-chip').forEach((b) => {
                b.classList.toggle('is-active', b === btn);
              });
              doc.querySelectorAll<HTMLElement>('.proto-section').forEach((sec) => {
                const sType = sec.dataset.protoType || '';
                sec.classList.toggle('is-hidden', targetType !== 'all' && sType !== targetType);
              });
              requestAnimationFrame(resizeFrame);
            });
          });
          doc.querySelectorAll<HTMLImageElement>('img[data-zoom-caption]').forEach((img) => {
            img.addEventListener('click', () => {
              if (img.src) openImageLightbox(img.src, img.dataset.zoomCaption || img.alt || '');
            });
          });
        }
        doc.addEventListener('input', () => {
          dirtyCard = true;
          statusEl.textContent = t(
            '有未保存的修改（保存上游卡片会将下游标为待复核）',
            'Unsaved changes (saving an upstream card marks downstream steps for review)'
          );
        });
      };
      if (projectGroup) frame.sandbox.add('allow-same-origin');
      frame.srcdoc =
        `<!doctype html><meta charset="utf-8"><style>${TEMPLATE_CSS}` +
        `body{background:#fff}article{width:96%;aspect-ratio:auto;min-height:420px;margin:8px auto;padding:3.5%;gap:12px}` +
        `h1{font-size:24px}.brand-logo{height:38px}[contenteditable="true"]{outline:1.5px dashed #b83a3a;border-radius:4px}</style>` +
        markup;
    }

      const saveBtn = item.querySelector(`[data-save="${idx}"]`) as HTMLButtonElement | null;
      const pdfBtn = item.querySelector(`[data-pdf="${idx}"]`) as HTMLButtonElement | null;
      if (saveBtn) saveBtn.hidden = !(editingCard && selectedCard === idx);
      if (pdfBtn) pdfBtn.classList.toggle('primary', !(editingCard && selectedCard === idx));
      if (item.dataset.bound === '1') return;
    item.dataset.bound = '1';

    item.querySelector(`[data-edit="${idx}"]`)?.addEventListener('click', async () => {
      if (editingCard && selectedCard === idx) return;
      if (
        dirtyCard &&
        !(await showConfirmDialog(
          t('未保存的编辑', 'Unsaved Changes'),
          t('当前模板还有未保存的编辑，确定切换编辑其他卡片？', 'You have unsaved edits on the current card. Switch to another card?'),
          t('确定切换', 'Switch'),
          true
        ))
      ) {
        return;
      }
      selectedCard = idx;
      editingCard = true;
      dirtyCard = false;
      mountArtifactIframes();
      statusEl.textContent = t(
        '已开启编辑模式，可直接点击右侧卡片字段修改',
        'Edit mode active — click any field in the card to edit directly'
      );
    });

    item.querySelector(`[data-save="${idx}"]`)?.addEventListener('click', async () => {
      if (!editingCard || selectedCard !== idx) return;
      const doc = frame.contentDocument;
      const articles = Array.from(doc?.querySelectorAll('article') || []);
      if (!articles.length) return;
      const savedHtml = articles
        .map((a) => {
          const clone = a.cloneNode(true) as HTMLElement;
          clone.querySelectorAll('[contenteditable]').forEach((el) => el.setAttribute('contenteditable', 'true'));
          return clone.outerHTML;
        })
        .join('\n');
      const res = await api<{ workshop: Workshop; ownerStep: number }>(
        `/api/workshops/${workshop!.id}/artifacts/${idx}`,
        {
          method: 'PUT',
          body: JSON.stringify({ html: savedHtml }),
        }
      );
      workshop = res.workshop;
      editingCard = false;
      dirtyCard = false;
      if (page === 6 && res.ownerStep >= 0) {
        page = res.ownerStep;
      }
      showToast(
        t(
          '已保存卡片修改；如涉及上游产物变更，后续步骤已自动标记「待复核」。',
          'Card saved. Downstream steps have been marked for review if upstream content changed.'
        ),
        'ok'
      );
      render();
      const s = appEl.querySelector(`[data-artifact="${idx}"] .status-line`);
      if (s) {
        s.textContent = t(
          '模板已保存。下游步骤已保留旧稿并标为「待复核」，需重新确认本步。',
          'Saved. Downstream drafts are preserved and marked for review; please re-confirm this step.'
        );
      }
    });

    item.querySelector(`[data-pdf="${idx}"]`)?.addEventListener('click', async (e) => {
      if (dirtyCard) {
        statusEl.textContent = t('请先保存编辑，再导出 PDF', 'Please save edits before exporting PDF');
        return;
      }
      const btn = e.currentTarget as HTMLButtonElement | null;
      const savedHtml = workshop!.artifacts.saved[idx] || workshop!.artifacts.drafts[idx] || '';
      if (!savedHtml) return;
      const cardTitle = tArtifactTitle(CARD_TITLES[idx]);

      // Extract strictly independent 1-item-per-page printable units (works for Prototype Board, Discovery Cards, Persona Cards, etc.)
      const parser = new DOMParser();
      const parsedDoc = parser.parseFromString(`<!doctype html><body>${savedHtml}</body>`, 'text/html');
      const printableUnits: Array<{
        id: string;
        label: string;
        badge: string;
        articleHtml: string;
        isStoryboard: boolean;
        sbCount: number;
      }> = [];

      if (idx === 6) {
        const baseArt = parsedDoc.querySelector('article');
        const sections = Array.from(parsedDoc.querySelectorAll('.proto-section'));
        if (baseArt && sections.length >= 1) {
          const headerHtml = baseArt.querySelector('header')?.outerHTML || '';
          const ruleHtml = baseArt.querySelector('.rule')?.outerHTML || '<div class="rule"></div>';
          const purposeHtml = baseArt.querySelector('.gallery-purpose')?.outerHTML || '';
          const footerHtml = baseArt.querySelector('footer')?.outerHTML || '';

          sections.forEach((sec, sIdx) => {
            const typePill = sec.querySelector('.proto-type-pill')?.textContent?.trim() || '';
            const secTitle = sec.querySelector('.proto-section-head h3')?.textContent?.trim() || `${t('原型', 'Prototype')} #${sIdx + 1}`;
            const multiCards = Array.from(sec.querySelectorAll('.proto-multi-card'));
            const isSb = Boolean(sec.querySelector('.storyboard-frames-grid')) || sec.classList.contains('is-storyboard');

            // If this section is a multi-version UI/3D grid with 2+ versions, split EACH version onto its own dedicated page!
            if (!isSb && multiCards.length >= 2) {
              multiCards.forEach((mc, mIdx) => {
                const verLabel = mc.querySelector('.proto-multi-meta strong, .proto-multi-meta b')?.textContent?.trim() || `V${mIdx + 1}`;
                const singleSec = sec.cloneNode(false) as HTMLElement;
                singleSec.classList.remove('is-hidden');
                const headClone = sec.querySelector('.proto-section-head')?.cloneNode(true) as HTMLElement | null;
                if (headClone) {
                  const h3 = headClone.querySelector('h3');
                  if (h3) h3.textContent = `${secTitle} · ${verLabel}`;
                  singleSec.append(headClone);
                }
                const wrap = parsedDoc.createElement('div');
                wrap.style.cssText = 'display:flex;justify-content:center;align-items:center;width:100%';
                const mcClone = mc.cloneNode(true) as HTMLElement;
                mcClone.style.cssText = 'width:100%;max-width:860px;margin:0 auto';
                const img = mcClone.querySelector('img');
                if (img) img.style.maxHeight = '440px';
                wrap.append(mcClone);
                singleSec.append(wrap);
                const artHtml = `<article id="card7-p${printableUnits.length + 1}" data-title="${escapeHtml(cardTitle)}">${headerHtml}${ruleHtml}<main class="gallery">${purposeHtml}<div class="gallery-images">${singleSec.outerHTML}</div></main>${footerHtml}</article>`;
                printableUnits.push({
                  id: `proto-${sIdx}-${mIdx}`,
                  label: `${typePill || secTitle} · ${verLabel}`,
                  badge: typePill || t('原型', 'Proto'),
                  articleHtml: artHtml,
                  isStoryboard: false,
                  sbCount: 0,
                });
              });
            } else {
              const secClone = sec.cloneNode(true) as HTMLElement;
              secClone.classList.remove('is-hidden');
              const sbCount = secClone.querySelectorAll('.storyboard-frame-card').length || 6;
              const artHtml = `<article id="card7-p${printableUnits.length + 1}" data-title="${escapeHtml(cardTitle)}">${headerHtml}${ruleHtml}<main class="gallery">${purposeHtml}<div class="gallery-images">${secClone.outerHTML}</div></main>${footerHtml}</article>`;
              printableUnits.push({
                id: `proto-${sIdx}`,
                label: secTitle,
                badge: typePill || (isSb ? 'Storyboard' : t('原型', 'Proto')),
                articleHtml: artHtml,
                isStoryboard: isSb,
                sbCount,
              });
            }
          });
        }
      } else {
        const arts = Array.from(parsedDoc.querySelectorAll('article'));
        if (arts.length >= 2) {
          arts.forEach((art, aIdx) => {
            const h1 = art.querySelector('header h1')?.textContent?.trim() || `${cardTitle} #${aIdx + 1}`;
            printableUnits.push({
              id: `card-${aIdx}`,
              label: h1,
              badge: `#${aIdx + 1}`,
              articleHtml: art.outerHTML,
              isStoryboard: false,
              sbCount: 0,
            });
          });
        }
      }

      // If there are 2+ printable pages/prototypes, open the Apple Print Selection & Live Preview Modal!
      if (printableUnits.length >= 2) {
        const existingModal = document.getElementById('print-preview-modal');
        if (existingModal) existingModal.remove();
        const selectedIds = new Set(printableUnits.map((u) => u.id));
        let activeUnitIdx = 0;

        const overlay = document.createElement('div');
        overlay.id = 'print-preview-modal';
        overlay.className = 'print-modal-overlay';
        overlay.innerHTML = `
          <div class="print-modal-dialog" role="dialog" aria-modal="true">
            <div class="print-modal-head">
              <div>
                <strong>🖨 ${escapeHtml(cardTitle)} · ${t('打印挑选与分页预览', 'Select & Preview Pages to Print')}</strong>
                <div class="print-modal-sub">${t(`共 ${printableUnits.length} 项，每项严格独立打印为 1 页（绝不合并）`, `${printableUnits.length} items — strictly 1 item per printed page`)}</div>
              </div>
              <button type="button" class="engine-modal-close" id="pm-close" aria-label="${t('关闭', 'Close')}">✕</button>
            </div>
            <div class="print-modal-body">
              <aside class="print-modal-list">
                <div class="pm-list-bar">
                  <button type="button" id="pm-sel-all">${t('全选', 'All')}</button>
                  <button type="button" id="pm-sel-none">${t('全不选', 'None')}</button>
                </div>
                <div class="pm-items" id="pm-items"></div>
              </aside>
              <div class="print-modal-preview">
                <div class="pm-preview-label" id="pm-preview-label"></div>
                <iframe id="pm-preview-frame" class="pm-preview-frame" title="Print Preview"></iframe>
              </div>
            </div>
            <div class="print-modal-foot">
              <span id="pm-count-hint" class="pm-count-hint"></span>
              <div style="display:flex;gap:8px">
                <button type="button" id="pm-cancel">${t('取消', 'Cancel')}</button>
                <button type="button" class="primary" id="pm-export"></button>
              </div>
            </div>
          </div>
        `;
        document.body.appendChild(overlay);

        const itemsBox = overlay.querySelector('#pm-items') as HTMLElement;
        const previewFrame = overlay.querySelector('#pm-preview-frame') as HTMLIFrameElement;
        const previewLabel = overlay.querySelector('#pm-preview-label') as HTMLElement;
        const countHint = overlay.querySelector('#pm-count-hint') as HTMLElement;
        const exportBtn = overlay.querySelector('#pm-export') as HTMLButtonElement;

        const updatePreview = () => {
          const u = printableUnits[activeUnitIdx] || printableUnits[0];
          if (!u) return;
          previewLabel.textContent = `${t('单页预览', 'Page Preview')} · ${u.label}`;
          const { html } = buildCardPdfHtml({
            cardIndex: idx,
            cardTitle: u.label,
            articleHtml: u.articleHtml,
            isStoryboardProto: u.isStoryboard,
            storyboardCount: u.sbCount,
          });
          if (projectGroup) previewFrame.sandbox.add('allow-same-origin');
          previewFrame.srcdoc = html;
        };

        const renderList = () => {
          itemsBox.innerHTML = printableUnits
            .map(
              (u, i) => `
              <div class="pm-item ${i === activeUnitIdx ? 'is-active' : ''}" data-pm-idx="${i}">
                <input type="checkbox" data-pm-chk="${u.id}" ${selectedIds.has(u.id) ? 'checked' : ''} />
                <span class="pm-badge">${escapeHtml(u.badge)}</span>
                <span class="pm-name">${escapeHtml(u.label)}</span>
              </div>`
            )
            .join('');
          itemsBox.querySelectorAll<HTMLElement>('.pm-item').forEach((row) => {
            row.addEventListener('click', (ev) => {
              if ((ev.target as HTMLElement).tagName === 'INPUT') return;
              activeUnitIdx = Number(row.dataset.pmIdx || 0);
              renderList();
              updatePreview();
            });
          });
          itemsBox.querySelectorAll<HTMLInputElement>('input[data-pm-chk]').forEach((chk) => {
            chk.addEventListener('change', () => {
              const id = chk.dataset.pmChk!;
              if (chk.checked) selectedIds.add(id);
              else selectedIds.delete(id);
              updateFooter();
            });
          });
          updateFooter();
        };

        const updateFooter = () => {
          const n = selectedIds.size;
          countHint.textContent = t(`已选 ${n} / ${printableUnits.length} 项（将导出 ${n} 页独立 PDF）`, `${n} / ${printableUnits.length} selected (${n} independent PDF pages)`);
          exportBtn.textContent = t(`🖨 导出已选 ${n} 页 PDF`, `🖨 Export ${n} Page(s) PDF`);
          exportBtn.disabled = n === 0;
        };

        const closeModal = () => overlay.remove();
        overlay.querySelector('#pm-close')?.addEventListener('click', closeModal);
        overlay.querySelector('#pm-cancel')?.addEventListener('click', closeModal);
        overlay.addEventListener('click', (ev) => { if (ev.target === overlay) closeModal(); });
        overlay.querySelector('#pm-sel-all')?.addEventListener('click', () => {
          printableUnits.forEach((u) => selectedIds.add(u.id));
          renderList();
        });
        overlay.querySelector('#pm-sel-none')?.addEventListener('click', () => {
          selectedIds.clear();
          renderList();
        });
        exportBtn.addEventListener('click', async () => {
          const chosen = printableUnits.filter((u) => selectedIds.has(u.id));
          if (!chosen.length) return;
          exportBtn.disabled = true;
          exportBtn.textContent = t('正在生成分页 PDF…', 'Generating PDF…');
          const combinedHtml = chosen.map((u) => u.articleHtml).join('\n');
          const anySb = chosen.some((u) => u.isStoryboard);
          const maxSb = chosen.reduce((m, u) => Math.max(m, u.sbCount || 0), 6);
          const { html: fullHtml, format } = buildCardPdfHtml({
            cardIndex: idx,
            cardTitle,
            articleHtml: combinedHtml,
            isStoryboardProto: anySb,
            storyboardCount: maxSb,
          });
          try {
            await downloadPdfFromHtml(fullHtml, `${cardTitle}.pdf`, format, statusEl);
            closeModal();
          } catch (err) {
            showToast((err as Error).message, 'error');
            exportBtn.disabled = false;
            updateFooter();
          }
        });

        renderList();
        updatePreview();
        return;
      }

      const isStoryboardProto =
        idx === 6 &&
        (savedHtml.includes('storyboard-frames-grid') ||
          (workshop!.steps[4]?.prototypeScenario === 'storyboard' &&
            (workshop!.steps[4]?.storyboardFrames?.length || 0) > 0));
      const sbCount = isStoryboardProto ? (workshop!.steps[4]?.storyboardFrames?.length || 6) : 0;
      const singleArticleHtml = printableUnits.length === 1 ? printableUnits[0].articleHtml : savedHtml;
      const { html: fullHtml, format } = buildCardPdfHtml({
        cardIndex: idx,
        cardTitle,
        articleHtml: singleArticleHtml,
        isStoryboardProto,
        storyboardCount: sbCount,
      });
      const filename = `${cardTitle}.pdf`;
      if (btn) btn.disabled = true;
      try {
        await downloadPdfFromHtml(fullHtml, filename, format, statusEl);
      } catch (err) {
        if (!statusEl) showToast((err as Error).message, 'error');
      } finally {
        if (btn) btn.disabled = false;
      }
    });
  });
}

function formatUpdatedDate(iso: string): string {
  if (!iso) return t('刚刚更新', 'Just now');
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}`;
}

// --- Team & Project Lobby Page ---
let lobbyFilter: 'all' | 'active' | 'done' = 'all';

let lobbyTagFilter = '';

const DT_STEP_COLORS: Array<[string, string]> = [
  ['#4f46e5', '#6366f1'],
  ['#2563eb', '#60a5fa'],
  ['#16a34a', '#22c55e'],
  ['#ea580c', '#f59e0b'],
  ['#e11d48', '#f97316'],
  ['#991b1b', '#dc2626'],
];

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Deterministic, on-brand default project cover (6-step palette + hexagon motif). */
function defaultCoverDataUri(seed: string, label: string): string {
  const h = hashString(seed || label || 'aidt');
  const [c1, c2] = DT_STEP_COLORS[h % DT_STEP_COLORS.length];
  const glyph = escapeHtml((label || 'A').trim().charAt(0) || 'A');
  const hex = (cx: number, cy: number, r: number, op: number) => {
    const pts = Array.from({ length: 6 }, (_, k) => {
      const a = (Math.PI / 3) * k + Math.PI / 6;
      return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`;
    }).join(' ');
    return `<polygon points="${pts}" fill="#ffffff" fill-opacity="${op}"/>`;
  };
  const ox = (h >> 4) % 120;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs><rect width="640" height="360" fill="url(#g)"/>${hex(470 + ox / 3, 90, 120, 0.12)}${hex(560, 260, 80, 0.1)}${hex(120 - ox / 4, 300, 90, 0.08)}${hex(330, 40, 46, 0.1)}<text x="54" y="226" font-family="PingFang SC, -apple-system, sans-serif" font-size="150" font-weight="800" fill="#ffffff" fill-opacity="0.92">${glyph}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function renderHexProgressHtml(done: number, total = 6): string {
  const items = Array.from({ length: total }, (_, i) => {
    const on = i < done;
    return `<svg class="hexp-cell ${on ? 'is-on' : ''}" viewBox="0 0 24 26" aria-hidden="true"><polygon points="12,1 23,7 23,19 12,25 1,19 1,7"/>${on ? '<path d="M7.5 13.2l3 3 6-6.4" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>' : `<text x="12" y="16.6" text-anchor="middle">${i + 1}</text>`}</svg>`;
  }).join('');
  return `<div class="hexp" title="${t(`已完成 ${done} / ${total} 步`, `${done} / ${total} steps done`)}">${items}<span class="hexp-label tabular-nums">${done}/${total}</span></div>`;
}

function splitMembers(raw?: string): string[] {
  return (raw || '')
    .split(/[,，、;；\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function allLobbyTags(): string[] {
  const set = new Map<string, number>();
  for (const w of workshops) for (const tg of w.tags || []) set.set(tg, (set.get(tg) || 0) + 1);
  return [...set.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
}

function renderLobbyTeamGridHtml(list: WorkshopSummary[], query: string): string {
  if (!list.length) {
    return query || lobbyFilter !== 'all' || lobbyTagFilter
      ? `<p class="models-empty">${t('未找到符合条件的项目。', 'No matching projects found.')}</p>`
      : `<div class="lobby-empty"><p>${t('还没有项目。点击右上角「新建项目」开始你的第一次设计思维工作坊。', 'No projects yet. Click “New Project” to start your first workshop.')}</p></div>`;
  }
  return `<div class="team-grid">
    ${list
      .map((w) => {
        const isActive = w.id === workshop?.id;
        const title = w.title || w.teamName || t('未命名项目', 'Untitled');
        const team = w.teamName?.trim() && w.teamName.trim() !== title ? w.teamName.trim() : '';
        const done = Math.min(6, w.confirmedCount);
        const members = splitMembers(w.members);
        const cover = (w.coverUrl ? resolveApiUrl(w.coverUrl) : '') || defaultCoverDataUri(w.id, title);
        const tags = (w.tags || []).slice(0, 4);
        return `
          <article class="team-card pcard ${isActive ? 'active' : ''}" data-team-id="${escapeHtml(w.id)}">
            <div class="pcard-cover" data-card-enter="${escapeHtml(w.id)}">
              <img src="${escapeHtml(cover)}" alt="" loading="lazy" />
              ${w.reportConfirmed ? `<span class="pcard-badge">${t('✓ 已成稿', '✓ Report Done')}</span>` : isActive ? `<span class="pcard-badge is-current">${t('当前', 'Active')}</span>` : ''}
            </div>
            <div class="pcard-body">
              <h3 class="pcard-title" data-card-enter="${escapeHtml(w.id)}" title="${escapeHtml(title)}">${escapeHtml(title)}</h3>
              ${team ? `<div class="pcard-team">${escapeHtml(team)}</div>` : ''}
              ${
                members.length
                  ? `<div class="pcard-members">${members
                      .slice(0, 4)
                      .map((m) => `<span class="pcard-member"><i style="background:${DT_STEP_COLORS[hashString(m) % 6][0]}">${escapeHtml(m.charAt(0))}</i>${escapeHtml(m)}</span>`)
                      .join('')}${members.length > 4 ? `<span class="pcard-member more">+${members.length - 4}</span>` : ''}</div>`
                  : `<div class="pcard-members is-empty">${t('未填写成员', 'No members yet')}</div>`
              }
              ${tags.length ? `<div class="pcard-tags">${tags.map((tg) => `<button type="button" class="pcard-tag" data-tag-pick="${escapeHtml(tg)}">#${escapeHtml(tg)}</button>`).join('')}</div>` : ''}
              <div class="pcard-foot">
                ${renderHexProgressHtml(done)}
                <span class="team-updated">${escapeHtml(formatUpdatedDate(w.updatedAt))}</span>
              </div>
              <div class="team-card-actions pcard-actions">
                <button type="button" class="primary" data-enter-ws="${escapeHtml(w.id)}">${t('进入', 'Open')}</button>
                <button type="button" class="ghost" data-rename-ws="${escapeHtml(w.id)}">${t('编辑', 'Edit')}</button>
                <button type="button" class="ghost team-delete-btn" data-delete-ws="${escapeHtml(w.id)}">${t('删除', 'Delete')}</button>
              </div>
            </div>
          </article>
        `;
      })
      .join('')}
  </div>`;
}

async function fileToResizedDataUrl(file: File, maxSide = 1280): Promise<string> {
  const raw: string = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ''));
    r.onerror = () => reject(new Error(t('读取图片失败', 'Failed to read image')));
    r.readAsDataURL(file);
  });
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error(t('图片格式不支持', 'Unsupported image')));
    img.src = raw;
  });
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.88);
}

/** New / Edit project modal: name, team, members, tags, cover (default · AI-generate · upload). */
function openProjectModal(editId?: string) {
  const existing = editId ? workshops.find((w) => w.id === editId) : undefined;
  document.getElementById('project-modal')?.remove();
  const overlay = document.createElement('div');
  overlay.id = 'project-modal';
  overlay.className = 'pm-overlay';
  let tags: string[] = [...(existing?.tags || [])];
  let coverData: string | null = null; // data URL chosen in this session
  let coverCleared = false;
  let generating = false;
  const seed = existing?.id || `new-${Date.now()}`;
  const suggestions = allLobbyTags();

  overlay.innerHTML = `
    <div class="pm-dialog" role="dialog" aria-modal="true">
      <div class="pm-head">
        <h2>${existing ? t('编辑项目', 'Edit Project') : t('新建项目', 'New Project')}</h2>
        <button type="button" class="pm-close" data-pm-close aria-label="${t('关闭', 'Close')}">✕</button>
      </div>
      <div class="pm-body">
        <div class="pm-cover">
          <div class="pm-cover-frame" id="pm-cover-frame">
            <img id="pm-cover-img" alt="" />
            <div class="pm-cover-loading" id="pm-cover-loading" hidden><span class="pm-spinner"></span><em id="pm-cover-loading-text">${t('正在用本地图片模型生成封面…', 'Generating cover with local image model…')}</em></div>
          </div>
          <div class="pm-cover-actions">
            <button type="button" class="primary" id="pm-gen">${t('✨ AI 生成封面', '✨ Generate with AI')}</button>
            <button type="button" class="ghost" id="pm-upload">${t('上传图片', 'Upload')}</button>
            <button type="button" class="ghost" id="pm-reset">${t('默认封面', 'Default')}</button>
            <input type="file" id="pm-file" accept="image/*" hidden />
          </div>
          <p class="pm-hint" id="pm-cover-hint">${t('默认封面会根据项目名称自动生成；也可以让 AI 按名称画一张。', 'A default cover is generated from the name; or let AI draw one.')}</p>
        </div>
        <div class="pm-fields">
          <label class="pm-field">
            <span>${t('项目名称', 'Project Name')} <em>*</em></span>
            <input id="pm-title" type="text" maxlength="80" placeholder="${t('例如：校园静音自习舱', 'e.g., Quiet Study Pods on Campus')}" value="${escapeHtml(existing?.title || '')}" />
          </label>
          <label class="pm-field">
            <span>${t('小组名称', 'Team Name')}</span>
            <input id="pm-team" type="text" maxlength="40" placeholder="${t('例如：第 1 组 · 静谧空间', 'e.g., Team 1')}" value="${escapeHtml(existing?.teamName || '')}" />
          </label>
          <label class="pm-field">
            <span>${t('小组成员', 'Members')}</span>
            <input id="pm-members" type="text" placeholder="${t('用逗号或空格分隔，例如：张三、李四、王五', 'Comma separated, e.g., Alice, Bob')}" value="${escapeHtml(existing?.members || '')}" />
          </label>
          <div class="pm-field">
            <span>${t('标签', 'Tags')}</span>
            <div class="pm-tags" id="pm-tags">
              <input id="pm-tag-input" type="text" maxlength="16" placeholder="${t('输入标签后回车', 'Type and press Enter')}" />
            </div>
            ${suggestions.length ? `<div class="pm-tag-suggest">${suggestions.slice(0, 10).map((s) => `<button type="button" class="pm-tag-sug" data-sug="${escapeHtml(s)}">#${escapeHtml(s)}</button>`).join('')}</div>` : ''}
          </div>
        </div>
      </div>
      <div class="pm-foot">
        <button type="button" class="ghost" data-pm-close>${t('取消', 'Cancel')}</button>
        <button type="button" class="accent" id="pm-submit">${existing ? t('保存', 'Save') : t('创建并进入 →', 'Create & Open →')}</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);

  const $ = <T extends HTMLElement>(sel: string) => overlay.querySelector(sel) as T;
  const titleInput = $<HTMLInputElement>('#pm-title');
  const coverImg = $<HTMLImageElement>('#pm-cover-img');
  const tagBox = $<HTMLDivElement>('#pm-tags');
  const tagInput = $<HTMLInputElement>('#pm-tag-input');
  const genBtn = $<HTMLButtonElement>('#pm-gen');

  const refreshCover = () => {
    if (coverData) coverImg.src = coverData;
    else if (existing?.coverUrl && !coverCleared) coverImg.src = resolveApiUrl(existing.coverUrl);
    else coverImg.src = defaultCoverDataUri(seed, titleInput.value.trim() || t('新项目', 'New'));
  };
  const renderTags = () => {
    tagBox.querySelectorAll('.pm-tag').forEach((el) => el.remove());
    tags.forEach((tg, i) => {
      const chip = document.createElement('span');
      chip.className = 'pm-tag';
      chip.innerHTML = `#${escapeHtml(tg)}<button type="button" aria-label="remove">×</button>`;
      chip.querySelector('button')!.addEventListener('click', () => {
        tags.splice(i, 1);
        renderTags();
      });
      tagBox.insertBefore(chip, tagInput);
    });
  };
  const addTag = (raw: string) => {
    const v = raw.trim().replace(/^#/, '').slice(0, 16);
    if (v && !tags.includes(v) && tags.length < 8) tags.push(v);
    renderTags();
  };
  const close = () => {
    overlay.remove();
    document.removeEventListener('keydown', onKey, true);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && !generating) {
      e.stopPropagation();
      close();
    }
  };
  document.addEventListener('keydown', onKey, true);
  overlay.addEventListener('pointerdown', (e) => {
    if (e.target === overlay && !generating) close();
  });
  overlay.querySelectorAll('[data-pm-close]').forEach((b) => b.addEventListener('click', close));
  titleInput.addEventListener('input', () => {
    if (!coverData && (coverCleared || !existing?.coverUrl)) refreshCover();
  });
  tagInput.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ',' || e.key === '，') && tagInput.value.trim()) {
      e.preventDefault();
      addTag(tagInput.value);
      tagInput.value = '';
    } else if (e.key === 'Backspace' && !tagInput.value && tags.length) {
      tags.pop();
      renderTags();
    }
  });
  tagInput.addEventListener('blur', () => {
    window.setTimeout(() => {
      if (tagInput.value.trim()) {
        addTag(tagInput.value);
        tagInput.value = '';
      }
    }, 0);
  });
  overlay.querySelectorAll<HTMLButtonElement>('[data-sug]').forEach((b) =>
    b.addEventListener('click', () => addTag(b.dataset.sug || ''))
  );

  $('#pm-upload').addEventListener('click', () => $<HTMLInputElement>('#pm-file').click());
  $<HTMLInputElement>('#pm-file').addEventListener('change', async (e) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    try {
      coverData = await fileToResizedDataUrl(f);
      refreshCover();
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  });
  $('#pm-reset').addEventListener('click', () => {
    coverData = null;
    coverCleared = true;
    refreshCover();
  });
  genBtn.addEventListener('click', async () => {
    const name = titleInput.value.trim();
    if (!name) {
      titleInput.focus();
      showToast(t('请先填写项目名称，AI 会根据名称生成封面', 'Enter a project name first'), 'error');
      return;
    }
    generating = true;
    genBtn.disabled = true;
    $('#pm-cover-loading').hidden = false;
    try {
      type R = { ok: boolean; isBlack?: boolean; dataUrl: string; message: string; jobId?: string };
      const tagsHint = tags.length ? ` (${tags.join(', ')})` : '';
      const prompt = isEn()
        ? `modern colorful editorial illustration specifically depicting "${name}"${tagsHint}, rich vibrant scene clearly showing the theme of ${name}, full-bleed composition, warm natural lighting, design portfolio cover artwork, edge-to-edge color, no text, no watermark`
        : `现代精致彩色编辑插画，核心主题：${name}${tagsHint}，画面内容必须紧扣「${name}」的具体场景与核心元素，温暖鲜明配色，完整饱满构图，无文字`;
      const init = await api<R>('/api/image/test', {
        method: 'POST',
        body: JSON.stringify({
          port: imagePort,
          imageBackend,
          projectName: name,
          projectTags: tags,
          ollamaModel: workshop?.engine.model || engineStatus.activeModel || '',
          ollamaPort: currentOllamaPort(),
          prompt,
          steps: 4,
          width: 512,
          height: 320,
          asyncJob: true,
        }),
      });
      const res = init.jobId ? await pollAsyncJobWithProgress<R>(init.jobId, undefined, 300_000) : init;
      if (!res.ok || res.isBlack || !res.dataUrl) throw new Error(res.message || t('生成失败', 'Generation failed'));
      coverData = res.dataUrl;
      refreshCover();
    } catch (err) {
      showToast(t(`封面生成失败：${(err as Error).message}（请在模型管理中安装图片模型）`, `Cover generation failed: ${(err as Error).message}`), 'error');
    } finally {
      generating = false;
      genBtn.disabled = false;
      $('#pm-cover-loading').hidden = true;
    }
  });

  $('#pm-submit').addEventListener('click', async () => {
    const title = titleInput.value.trim();
    if (!title) {
      titleInput.focus();
      return;
    }
    if (tagInput.value.trim()) addTag(tagInput.value);
    const payload: Record<string, unknown> = {
      title,
      teamName: $<HTMLInputElement>('#pm-team').value.trim(),
      members: $<HTMLInputElement>('#pm-members').value.trim(),
      tags,
    };
    if (coverData) payload.coverImage = coverData;
    else if (coverCleared && existing) payload.coverImage = '';
    const btn = $<HTMLButtonElement>('#pm-submit');
    btn.disabled = true;
    try {
      if (existing) {
        const res = await api<{ workshop: Workshop; workshops: WorkshopSummary[] }>(`/api/workshops/${existing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        workshops = res.workshops;
        if (workshop?.id === existing.id) workshop = res.workshop;
        close();
        render();
      } else {
        const res = await api<{ workshop: Workshop; workshops: WorkshopSummary[] }>('/api/workshops', {
          method: 'POST',
          body: JSON.stringify({ ...payload, engine: currentEnginePayload() }),
        });
        workshop = res.workshop;
        workshops = res.workshops;
        step2SubStage = null;
        stopInterviewRecording(false);
        interviewTranscriptDraft = null;
        clearAllInputDrafts();
        close();
        await go(-1);
      }
    } catch (err) {
      showToast((err as Error).message, 'error');
      btn.disabled = false;
    }
  });

  renderTags();
  refreshCover();
  window.setTimeout(() => titleInput.focus(), 30);
}

function renderLobby() {
  const query = lobbySearch.trim().toLowerCase();
  const isWorkshopDone = (w: WorkshopSummary) => w.confirmedCount >= 6 && Boolean(w.reportConfirmed);
  const doneCount = workshops.filter(isWorkshopDone).length;
  const activeCount = workshops.length - doneCount;
  const tagList = allLobbyTags();
  if (lobbyTagFilter && !tagList.includes(lobbyTagFilter)) lobbyTagFilter = '';
  const filterList = (q: string) =>
    workshops.filter((w) => {
      if (lobbyFilter === 'done' && !isWorkshopDone(w)) return false;
      if (lobbyFilter === 'active' && isWorkshopDone(w)) return false;
      if (lobbyTagFilter && !(w.tags || []).includes(lobbyTagFilter)) return false;
      if (!q) return true;
      return `${w.teamName || ''} ${w.title || ''} ${w.members || ''} ${(w.tags || []).join(' ')}`.toLowerCase().includes(q);
    });
  const filteredWorkshops = filterList(query);

  appEl.className = 'lobby-wrap';
  appEl.innerHTML = `
    <div class="lobby-top">
      <div class="lobby-top-main">
        <span class="hero-tag">${t('中国传媒大学 · 设计思维学院 · Powered by WorkspaceX', 'CUC School of Design Thinking · Powered by WorkspaceX')}</span>
        <h1>${t('我的项目', 'My Projects')}</h1>
        <p class="lobby-top-sub">${t(`共 ${workshops.length} 个项目 · 进行中 ${activeCount} · 已完成 ${doneCount}`, `${workshops.length} projects · ${activeCount} in progress · ${doneCount} done`)}</p>
      </div>
      <div class="lobby-top-actions">
        <button type="button" class="ghost lobby-learn-btn" id="lobby-open-academy">${t('📚 学习中心', '📚 Learning Hub')}</button>
        <button type="button" class="accent lobby-new-btn" id="btn-lobby-new">${t('＋ 新建项目', '＋ New Project')}</button>
      </div>
    </div>

    <section class="lobby-teams-section">
      <div class="lobby-filterbar">
        <div class="lobby-tag-row" role="tablist">
          <button type="button" class="lobby-tag-chip ${lobbyTagFilter ? '' : 'active'}" data-tag-filter="">${t('全部标签', 'All Tags')}</button>
          ${
            tagList.length > 0
              ? tagList.map((tg) => `<button type="button" class="lobby-tag-chip ${lobbyTagFilter === tg ? 'active' : ''}" data-tag-filter="${escapeHtml(tg)}">#${escapeHtml(tg)}</button>`).join('')
              : `<span class="lobby-tag-empty-hint">${t('暂无子标签（新建或编辑项目时可添加标签）', 'No sub-tags yet (add tags when creating or editing a project)')}</span>`
          }
        </div>
        <div class="lobby-filter-controls">
          <div class="lobby-filter-pills">
            <button type="button" class="field-pill ${lobbyFilter === 'all' ? 'active' : ''}" data-lobby-filter="all">${t('全部', 'All')}</button>
            <button type="button" class="field-pill ${lobbyFilter === 'active' ? 'active' : ''}" data-lobby-filter="active">${t('进行中', 'In Progress')}</button>
            <button type="button" class="field-pill ${lobbyFilter === 'done' ? 'active' : ''}" data-lobby-filter="done">${t('已完成', 'Completed')}</button>
          </div>
          <div class="lobby-search-wrap">
            <input id="lobby-search" class="lobby-search-input" type="text" placeholder="${t('搜索项目、小组、成员或标签…', 'Search projects, teams, members, tags…')}" value="${escapeHtml(lobbySearch)}" />
            <button type="button" id="btn-lobby-search-clear" class="lobby-search-clear" ${lobbySearch ? '' : 'hidden'} title="${t('清空搜索', 'Clear search')}">✕</button>
          </div>
        </div>
      </div>
      <div id="lobby-teams-list">
        ${renderLobbyTeamGridHtml(filteredWorkshops, query)}
      </div>
    </section>
  `;

  const bindLobbyCardActions = () => {
    const listRoot = appEl.querySelector('#lobby-teams-list');
    if (!listRoot) return;
    listRoot.querySelectorAll<HTMLElement>('[data-card-enter]').forEach((el) => {
      el.addEventListener('click', () => {
        const id = el.dataset.cardEnter;
        if (!id) return;
        listRoot.querySelector<HTMLButtonElement>(`[data-enter-ws="${id}"]`)?.click();
      });
    });
    listRoot.querySelectorAll<HTMLButtonElement>('[data-tag-pick]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        lobbyTagFilter = btn.dataset.tagPick || '';
        render();
      });
    });
    listRoot.querySelectorAll<HTMLButtonElement>('[data-enter-ws]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.enterWs;
        if (!id) return;
        btn.disabled = true;
        try {
          const res = await api<{ workshop: Workshop }>(`/api/workshops/${id}`);
          workshop = res.workshop;
          step2SubStage = null;
          stopInterviewRecording(false);
          interviewTranscriptDraft = null;
          clearAllInputDrafts();
          if (drawerOpen) renderDrawer();
          await go(-1);
        } catch (err) {
          showToast((err as Error).message, 'error');
          btn.disabled = false;
        }
      });
    });
    listRoot.querySelectorAll<HTMLButtonElement>('[data-rename-ws]').forEach((btn) => {
      btn.addEventListener('click', () => openProjectModal(btn.dataset.renameWs));
    });
    listRoot.querySelectorAll<HTMLButtonElement>('[data-delete-ws]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.deleteWs;
        const target = workshops.find((item) => item.id === id);
        if (!id || !target) return;
        const label = target.title || target.teamName || '';
        if (
          !(await showConfirmDialog(
            t('删除项目', 'Delete Project'),
            t(`确定删除「${label}」及其全部工作坊进度吗？此操作不可恢复。`, `Delete "${label}" and all of its workshop progress? This cannot be undone.`),
            t('确认删除', 'Delete')
          ))
        )
          return;
        try {
          const res = await api<{ workshops: WorkshopSummary[] }>(`/api/workshops/${id}`, { method: 'DELETE' });
          workshops = res.workshops;
          if (workshop?.id === id) {
            workshop = null;
            if (workshops.length) {
              const first = await api<{ workshop: Workshop }>(`/api/workshops/${workshops[0].id}`);
              workshop = first.workshop;
            }
          }
          if (drawerOpen) renderDrawer();
          render();
        } catch (err) {
          showToast((err as Error).message, 'error');
        }
      });
    });
  };

  appEl.querySelector('#lobby-open-academy')?.addEventListener('click', () => void go(9));
  appEl.querySelector('#btn-lobby-new')?.addEventListener('click', () => openProjectModal());

  const searchInput = appEl.querySelector('#lobby-search') as HTMLInputElement | null;
  const clearBtn = appEl.querySelector('#btn-lobby-search-clear') as HTMLButtonElement | null;
  const updateFilteredListOnly = () => {
    const q = lobbySearch.trim().toLowerCase();
    const listEl = appEl.querySelector('#lobby-teams-list');
    if (listEl) listEl.innerHTML = renderLobbyTeamGridHtml(filterList(q), q);
    if (clearBtn) clearBtn.hidden = !lobbySearch;
    bindLobbyCardActions();
  };
  searchInput?.addEventListener('input', () => {
    lobbySearch = searchInput.value;
    updateFilteredListOnly();
  });
  clearBtn?.addEventListener('click', () => {
    lobbySearch = '';
    if (searchInput) {
      searchInput.value = '';
      searchInput.focus();
    }
    updateFilteredListOnly();
  });
  const syncLobbyFilterButtons = () => {
    appEl.querySelectorAll<HTMLButtonElement>('[data-lobby-filter]').forEach((b) => {
      b.classList.toggle('active', (b.dataset.lobbyFilter || 'all') === lobbyFilter);
    });
    appEl.querySelectorAll<HTMLButtonElement>('[data-tag-filter]').forEach((b) => {
      b.classList.toggle('active', (b.dataset.tagFilter || '') === lobbyTagFilter);
    });
  };
  appEl.querySelectorAll<HTMLButtonElement>('[data-lobby-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = (btn.dataset.lobbyFilter as 'all' | 'active' | 'done') || 'all';
      if (next === lobbyFilter) return;
      lobbyFilter = next;
      syncLobbyFilterButtons();
      updateFilteredListOnly();
    });
  });
  appEl.querySelectorAll<HTMLButtonElement>('[data-tag-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.tagFilter || '';
      if (next === lobbyTagFilter) return;
      lobbyTagFilter = next;
      syncLobbyFilterButtons();
      updateFilteredListOnly();
    });
  });
  bindLobbyCardActions();
}

// --- Overview Page ---
function renderOverview() {
  if (!workshop) return;
  const icons = [
    '<circle cx="12" cy="12" r="9"/><path d="m15 9-2 5-5 2 2-5z"/>',
    '<circle cx="10" cy="7" r="4"/><path d="M2 21v-2a8 8 0 0 1 16 0v2M17 4a4 4 0 0 1 0 8m2 2a7 7 0 0 1 3 6"/>',
    '<path d="M8 3H4a1 1 0 0 0-1 1v4m13-5h4a1 1 0 0 1 1 1v4M3 16v4a1 1 0 0 0 1 1h4m13-5v4a1 1 0 0 1-1 1h-4M7 12h10"/>',
    '<path d="M9 18h6m-5 4h4m3-7a7 7 0 1 0-10 0l2 2h6z"/>',
    '<path d="m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5"/>',
    '<path d="M21 4v5h-5M3 20v-5h5M4 10a8 8 0 0 1 14-5l3 4M3 15l3 4a8 8 0 0 0 14-5"/>',
  ];

  const confirmedCount = workshop.steps.filter((s) => s.confirmed).length;
  const completedTotalSteps = confirmedCount + (workshop.report.confirmed ? 1 : 0);
  const teamLabel = workshop.teamName?.trim() || workshop.title;
  const showProjectSub = Boolean(workshop.teamName?.trim() && workshop.title && workshop.title !== workshop.teamName.trim());

  const firstUnconfirmed = workshop.steps.findIndex((s, i) => !s.confirmed && isUnlocked(i));
  const nextStepTarget = firstUnconfirmed !== -1 ? firstUnconfirmed : 7;
  const nextStepNum = firstUnconfirmed !== -1 ? firstUnconfirmed + 1 : 7;
  const nextStepLabel =
    firstUnconfirmed !== -1
      ? t(`继续第 0${nextStepNum} 步 →`, `Continue Step 0${nextStepNum} →`)
      : workshop.report.confirmed
        ? t('查看第 07 步报告 →', 'View Step 07 Report →')
        : t('继续第 07 步 →', 'Continue Step 07 →');

  const stepperNodes = STEP_META.map((_meta, i) => {
    const st = workshop!.steps[i];
    const open = isUnlocked(i);
    const stateCls = st.confirmed
      ? 'done'
      : st.needsReview
        ? 'warn'
        : i === nextStepTarget
          ? 'active'
          : '';
    return `<button type="button" class="stepper-node ${stateCls}" data-step="${i}" ${!open ? 'disabled' : ''}><span>0${i + 1}</span><span>${escapeHtml(stepTitleByIdx(i))}</span></button>`;
  });
  const step7Open = isUnlocked(7);
  const step7Cls = workshop.report.confirmed
    ? 'done'
    : step7Open && workshop.report.markdown
      ? 'warn'
      : nextStepTarget === 7
        ? 'active'
        : '';
  stepperNodes.push(
    `<button type="button" class="stepper-node ${step7Cls}" data-step="7" ${!step7Open ? 'disabled' : ''}><span>07</span><span>${t('生成项目报告', 'Project Report')}</span></button>`
  );

  const DT_HEX_STAGES = [
    { en: 'Understand', zh: t('理解', 'Understand'), cls: 'hex-understand' },
    { en: 'Empathize', zh: t('共情', 'Empathize'), cls: 'hex-empathize' },
    { en: 'Define', zh: t('定义', 'Define'), cls: 'hex-define' },
    { en: 'Ideate', zh: t('创意', 'Ideate'), cls: 'hex-ideate' },
    { en: 'Prototype', zh: t('原型', 'Prototype'), cls: 'hex-prototype' },
    { en: 'Test', zh: t('测试', 'Test'), cls: 'hex-test' },
  ];

  const activeWhisperIdx = nextStepTarget >= 0 && nextStepTarget <= 5 ? nextStepTarget : 5;
  const nextStepTitle =
    nextStepTarget <= 5
      ? `0${nextStepTarget + 1} · ${DT_HEX_STAGES[nextStepTarget].zh}（${DT_HEX_STAGES[nextStepTarget].en}）`
      : t('07 · 生成完整图文项目报告', '07 · Illustrated Project Report');
  const nextStepActionDesc = (() => {
    if (nextStepTarget === 0) return t('梳理目标用户、具体场景与核心痛点，选定 1 个设计命题并确认命题卡。', 'Frame target user, context & pain point, pick 1 proposition and confirm.');
    if (nextStepTarget === 1) return t('先确定访谈大纲，再执行用户访谈并完成用户发现卡。', 'Confirm interview guide, conduct user interviews, and complete Discovery Cards.');
    if (nextStepTarget === 2) return t('基于访谈综合用户画像并迭代完善，再定义开放式 HMW 设计挑战。', 'Synthesize & refine user personas, then define your HMW challenge.');
    if (nextStepTarget === 3) return t('依次完成 Crazy 8s、白板风暴与 SCAMPER，拍照投票选出最佳方案。', 'Run Crazy 8s, Brainstorm & SCAMPER, upload board photos and pick top idea.');
    if (nextStepTarget === 4 && prototypeRequiresUpload()) return t('创建故事板并上传草图，或上传 UI 原型图，再核对展示板。', 'Create a storyboard and upload sketches, or upload a UI prototype and review the board.');
    if (nextStepTarget === 4) return t('选择故事板、UI 界面或 3D 实体形态，生成可验证原型并同步至展示板。', 'Build a Storyboard, UI, or 3D prototype for real user testing.');
    if (nextStepTarget === 5) return t('设定测试目标，邀请真实用户试用原型并记录四象限反馈与改进项。', 'Set test goal, observe real users, and log 4-quadrant feedback & improvements.');
    return t('核验前 6 步全部产物，一键整合生成六章图文项目报告并导出 PDF。', 'Synthesize Steps 01–06 into a complete 6-chapter illustrated PDF report.');
  })();

  appEl.className = 'overview overview-apple';
  appEl.innerHTML = `
    <header class="apple-overview-head">
      <div class="apple-overview-title">
        <h1>${escapeHtml(showProjectSub ? workshop.title : teamLabel)}</h1>
        <p>${escapeHtml(teamLabel)}${workshop.members ? ` · ${escapeHtml(workshop.members)}` : ''} · ${t(`已完成 ${completedTotalSteps} / 7 步`, `${completedTotalSteps} / 7 completed`)}</p>
        <div class="ov-progress-track" aria-hidden="true"><div class="ov-progress-fill" style="width:${Math.round((completedTotalSteps / 7) * 100)}%"></div></div>
      </div>
    </header>

    <section class="dt-apple-canvas" aria-label="${t('设计思维六步可视化流程', 'Design Thinking Visual Flow')}">
      <div class="dt-honeycomb-flow is-flat">
        ${STEP_META.map((_meta, i) => {
          const st = workshop!.steps[i];
          const open = isUnlocked(i);
          const hex = DT_HEX_STAGES[i] || DT_HEX_STAGES[0];
          const isCurNext = i === nextStepTarget;
          const stateCls = st.confirmed
            ? 'is-done'
            : st.needsReview
              ? 'is-warn'
              : isCurNext
                ? 'is-next'
                : !open
                  ? 'is-locked'
                  : '';
          const badgeText = st.confirmed
            ? `0${i + 1} ✓`
            : isCurNext
              ? t(`0${i + 1} · 当前`, `0${i + 1} · Now`)
              : st.needsReview
                ? `0${i + 1} !`
                : `0${i + 1}`;
          return `
            <div class="dt-hex-slot ${i % 2 === 1 ? 'is-low' : 'is-high'} ${stateCls}">
              <button type="button" class="dt-hex-btn ${hex.cls} ${stateCls}" data-step="${i}" ${!open ? `disabled` : ''}>
                <span class="dt-hex-num">${badgeText}</span>
                <span class="dt-hex-en">${hex.en}</span>
                <span class="dt-hex-zh">${hex.zh}</span>
              </button>
            </div>
          `;
        }).join('')}
      </div>

      <div class="ov-next-card">
        <div class="ov-next-info">
          <div class="ov-next-eyebrow">${t('当前进度 · 下一步动作', 'CURRENT STEP · WHAT TO DO NEXT')}</div>
          <div class="ov-next-title">${escapeHtml(nextStepTitle)}</div>
          <p class="ov-next-desc">${escapeHtml(nextStepActionDesc)}</p>
        </div>
        <button type="button" class="primary ov-next-btn" id="ov-next-go">${nextStepLabel}</button>
      </div>
    </section>

    <div class="dt-apple-report-row">
      <button type="button" class="dt-apple-report-pill ${workshop.report.confirmed ? 'is-done' : ''}" data-step="7" ${!isUnlocked(7) ? 'disabled' : ''}>
        <span class="dt-apple-report-dot">07</span>
        <span>${workshop.report.confirmed ? t('查看并导出项目报告（PDF）', 'View & Export Project Report (PDF)') : t('生成完整图文项目报告（PDF）', 'Generate Illustrated Project Report (PDF)')}</span>
        <span class="dt-apple-report-arrow">→</span>
      </button>
    </div>
  `;

  appEl.querySelector('#hero-switch-team')?.addEventListener('click', () => go(-2));
  appEl.querySelector('#hero-continue')?.addEventListener('click', () => go(nextStepTarget));
  appEl.querySelector('#ov-next-go')?.addEventListener('click', () => go(nextStepTarget));
  appEl.querySelector('#hero-review')?.addEventListener('click', () => go(6));
  appEl.querySelectorAll<HTMLButtonElement>('[data-step]').forEach((btn) => {
    btn.addEventListener('click', () => go(Number(btn.dataset.step)));
  });
}

function createPerImageVoiceOptimizeButton(opts: {
  label?: string;
  purpose?: 'image' | 'feedback';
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
  let recording = false;
  let recordingError = '';
  const ownerId = workshop?.id;
  const step = page;
  const current = () => btn.isConnected && workshop?.id === ownerId && page === step;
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
    const preview = captured.trim();
    const recordingLabel = feedback
      ? t(`⏹ 正在录音 ${mm}:${ss} · 点击停止并追加`, `⏹ Recording ${mm}:${ss} · Stop & append`)
      : t(`⏹ 正在录音 ${mm}:${ss} · 说完点此优化`, `⏹ Recording ${mm}:${ss} · Stop`);
    btn.innerHTML = `<span class="rec-dot" style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#fff;margin-right:6px;vertical-align:middle"></span>${recordingLabel}`;
    if (preview) {
      btn.title = t(`已实时识别：「${preview}」`, `Heard: "${preview}"`);
    }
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

    voiceController.stopSpeaking();
    if (voiceController.isActive()) voiceController.stop();
    captured = '';
    recordingError = '';
    recording = true;
    recStartMs = Date.now();
    btn.classList.add('is-recording');
    renderRecLabel();
    recTimerId = window.setInterval(() => {
      if (current()) renderRecLabel();
      else void finishRecording();
    }, 500);
    showToast(feedback
      ? t('🎙 正在录制用户反馈，再点一次按钮将转写内容追加到本格。', '🎙 Recording feedback… click again to append the transcript to this field.')
      : t('🎙 正在录音中（按钮闪烁红点）：请直接说出修改要求，说完再点一次按钮…', '🎙 Recording… speak your tweak, then click Stop'), 'ok', 6000);
    recHandle = startSenseVoiceLiveRecorder({
      owner: btn,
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


/** Keep a button's width constant while its label cycles through states (prevents neighbours from jumping). */
function lockButtonWidth(btn: HTMLButtonElement, labels: string[]) {
  const prev = btn.textContent;
  const prevMin = btn.style.minWidth;
  btn.style.minWidth = '';
  let maxW = btn.getBoundingClientRect().width;
  for (const l of labels) {
    btn.textContent = l;
    maxW = Math.max(maxW, btn.getBoundingClientRect().width);
  }
  btn.textContent = prev;
  btn.style.minWidth = maxW > 0 ? `${Math.ceil(maxW)}px` : prevMin;
  btn.style.justifyContent = 'center';
  btn.style.textAlign = 'center';
}

function openImageLightbox(src: string, title: string) {
  document.getElementById('aidt-lightbox')?.remove();
  const box = document.createElement('div');
  box.id = 'aidt-lightbox';
  box.className = 'activity-overlay aidt-lightbox-top';
  box.tabIndex = -1;
  box.innerHTML = `
    <div style="max-width:92vw;max-height:90vh;background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,.35);display:flex;flex-direction:column;">
      <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 16px;border-bottom:1px solid var(--border);gap:12px;flex-shrink:0;">
        <strong style="font-size:14px;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escapeHtml(title)}">${escapeHtml(title)}</strong>
        <button type="button" class="ghost" id="lb-close" style="flex-shrink:0;white-space:nowrap;cursor:pointer;">${t('✕ 关闭', '✕ Close')}</button>
      </div>
      <div style="padding:12px;background:#18181b;display:grid;place-items:center;overflow:auto;flex:1;min-height:0;">
        <img src="${escapeHtml(src)}" alt="${escapeHtml(title)}" style="max-width:86vw;max-height:76vh;object-fit:contain;border-radius:6px;" />
      </div>
    </div>
  `;
  const close = () => {
    box.remove();
    document.removeEventListener('keydown', onEsc, true);
  };
  const onEsc = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  };
  box.addEventListener('click', (e) => {
    if (e.target === box) close();
  });
  document.addEventListener('keydown', onEsc, true);
  const closeBtn = box.querySelector('#lb-close') as HTMLButtonElement | null;
  closeBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    close();
  });
  document.body.appendChild(box);
  // Move focus out of any artifact iframe so Escape key always closes the lightbox
  window.setTimeout(() => {
    closeBtn?.focus({ preventScroll: true });
  }, 0);
}

// --- Review Page ---
function renderReview() {
  if (!workshop) return;
  const indexes: number[] = [];
  STEP_META.forEach((m, stepIdx) => {
    if (!workshop!.steps[stepIdx].confirmed) return;
    for (const ci of m.cardIndexes) {
      if (!workshop!.artifacts.saved[ci]) {
        const html = materializeCard(workshop!, stepIdx, ci);
        workshop!.artifacts.saved[ci] = html;
        workshop!.artifacts.drafts[ci] = html;
      }
      indexes.push(ci);
    }
  });
  if (indexes.length && !indexes.includes(selectedCard)) {
    selectedCard = indexes[0];
  }

  const allBoardPhotos: Array<{ stepLabel: string; name: string; dataUrl: string }> = [];
  STEP_META.forEach((_m, stepIdx) => {
    const list = workshop!.steps[stepIdx].boardPhotos || [];
    for (const p of list) {
      allBoardPhotos.push({
        stepLabel: `${t(`第 0${stepIdx + 1} 步`, `Step 0${stepIdx + 1}`)} · ${stepTitleByIdx(stepIdx)}`,
        name: p.name,
        dataUrl: p.dataUrl,
      });
    }
  });

  const galleryHtml = allBoardPhotos.length
    ? `
      <section style="margin-top:28px;padding-top:20px;border-top:1px solid var(--border);">
        <h2 style="margin:0 0 12px;font-size:18px;">${t(`📷 线下白板与便利贴共创照片墙（${allBoardPhotos.length} 张）`, `📷 Whiteboard & Sticky-Note Gallery (${allBoardPhotos.length})`)}</h2>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:14px;">
          ${allBoardPhotos
            .map(
              (p, i) => `
            <figure style="margin:0;background:#fff;border:1px solid var(--border);border-radius:12px;overflow:hidden;cursor:pointer;" data-review-photo="${i}">
              <img src="${escapeHtml(p.dataUrl)}" alt="${escapeHtml(p.name)}" style="width:100%;height:136px;object-fit:cover;display:block;" />
              <figcaption style="padding:8px 10px;font-size:12px;color:var(--muted);">
                <strong style="display:block;color:var(--ink);margin-bottom:2px;">${escapeHtml(p.stepLabel)}</strong>
                <span>${escapeHtml(p.name)}</span>
              </figcaption>
            </figure>
          `
            )
            .join('')}
        </div>
      </section>
    `
    : '';

  appEl.className = 'review-wrap';
  appEl.innerHTML = `
    <div class="review-head">
      <h1>${t('成果回顾', 'Artifacts Review')}</h1>
      <p>${t(`查看、微调并导出本轮已确认的 AIDT 标准卡片（共 ${indexes.length} 份已确认产物${allBoardPhotos.length ? ` · ${allBoardPhotos.length} 张线下白板照片` : ''}）。`, `Review, edit, and export confirmed AIDT standard artifact cards (${indexes.length} confirmed${allBoardPhotos.length ? ` · ${allBoardPhotos.length} whiteboard photos` : ''}).`)}</p>
    </div>
    ${renderArtifactPanelHtml(indexes)}
    ${galleryHtml}
  `;
  if (indexes.length) mountArtifactIframes();
  appEl.querySelectorAll<HTMLElement>('[data-review-photo]').forEach((el) => {
    el.addEventListener('click', () => {
      const p = allBoardPhotos[Number(el.dataset.reviewPhoto)];
      if (p) openImageLightbox(p.dataUrl, `${p.stepLabel} · ${p.name}`);
    });
  });
}

// --- Step 01..06 Stage Workspace ---
function renderStage() {
  if (!workshop) return;
  const generation = getAidtGenerationStatus(engineStatus.ok && engineStatus.mode !== 'cloud-web');
  const idx = page;
  const meta = STEP_META[idx];
  const metaEn = STEP_META_EN[idx];
  const stepTitle = isEn() && metaEn ? metaEn.title : meta.title;
  const stepSubtitle = isEn() && metaEn ? metaEn.subtitle : meta.subtitle;
  const stepPrompt = isEn() && metaEn ? metaEn.prompt : meta.prompt;
  const stepTableAction = isEn() && metaEn ? metaEn.tableAction : meta.tableAction;
  const st = workshop.steps[idx];

  const hasStep5ProtoContent =
    idx === 4 &&
    Boolean(
      (st.storyboardFrames && st.storyboardFrames.length > 0) ||
        (st.forma3dGallery && st.forma3dGallery.length > 0) ||
        (st.prototypeGallery && st.prototypeGallery.length > 0) ||
        st.customPrototypeImage
    );

  // Auto-materialize live preview cards whenever step materials are ready so right panel never stays blank!
  // Step 05 stays intentionally empty on entry until the user generates or uploads a prototype.
  const shouldPreviewCards =
    idx === 4
      ? hasStep5ProtoContent
      : stageCanConfirm(idx, st) ||
        (idx === 2 && Boolean(st.personaChosen)) ||
        (idx === 5 && st.ready);
  if (shouldPreviewCards) {
    for (const ci of meta.cardIndexes) {
      if (idx === 1 && ci === 2 && !st.fields['一句原话'] && !st.fields['当时情境'] && !st.discoveryPhoto) {
        continue;
      }
      if (idx === 2 && ci === 4 && !st.hmwChoice) {
        continue;
      }
      if (!workshop.artifacts.saved[ci]) {
        const html = materializeCard(workshop, idx, ci);
        workshop.artifacts.saved[ci] = html;
        workshop.artifacts.drafts[ci] = html;
      }
    }
  }
  const savedIndexes =
    idx === 4 && !hasStep5ProtoContent
      ? []
      : meta.cardIndexes.filter((i) => Boolean(workshop!.artifacts.saved[i]));

  const ideaPhaseLabels: Record<string, string> = {
    sketch: t('速写点子', 'Sketch Ideas'),
    scamper: t('改造点子', 'SCAMPER Variants'),
    usage: t('用户怎么一步步使用', 'How Users Use It Step-by-Step'),
    test: t('最想验证什么', 'Key Hypothesis to Test'),
  };
  const nextFieldRaw =
    idx === 3
      ? ideaPhaseLabels[st.ideas.phase] || t('按卡片提示操作', 'Follow card instructions')
      : (idx === 1 && st.ready ? ['一句原话', '当时情境'] : meta.required).find((k) => !st.fields[k]) ||
        '';
  const nextField =
    idx === 3
      ? nextFieldRaw
      : nextFieldRaw
        ? tField(nextFieldRaw)
        : t('核对本轮内容', 'Review step details');

  const voiceLive = voiceController.isActive();

  interface StepSubtaskItem {
    id: string;
    label: string;
    done: boolean;
    action: string;
    showTimer?: boolean;
    timerLabel?: string;
  }

  const buildStepSubtasks = (): StepSubtaskItem[] => {
    if (idx === 0) {
      const hasPain = Boolean(
        st.candidates?.length ||
          st.chosen ||
          (st.fields['目标用户'] && st.fields['具体场景'] && st.fields['遇到的问题'])
      );
      return [
        {
          id: 's1-pain',
          label: t('梳理痛点背景', 'Frame Problem'),
          done: hasPain,
          action: t(
            '先讨论并输入「目标用户」「具体场景」和「遇到的问题」，AI 将帮你们提炼 3 个候选命题。',
            'Share Target User, Context, and Core Problem so AI can craft 3 candidate propositions.'
          ),
          showTimer: true,
          timerLabel: t('⏱ 5 分钟小组讨论 · 梳理痛点', '⏱ 5-Min Discussion · Frame Problem'),
        },
        {
          id: 's1-choose',
          label: t('选定设计命题', 'Pick Proposition'),
          done: Boolean(st.chosen),
          action: t(
            '对比下方 3 个候选命题，可语音补充想法重新迭代，选定 1 个最聚焦的命题。',
            'Compare the 3 candidate propositions below (iterate if needed) and pick the sharpest one.'
          ),
        },
        {
          id: 's1-confirm',
          label: t('确认命题卡', 'Confirm Card'),
          done: Boolean(st.confirmed),
          action: t(
            '核对右侧 1-1 设计命题卡无误后，点击下方「确认本步成果」进入第 02 步。',
            'Review Card 1-1 on the right, then click Confirm below to enter Step 02.'
          ),
        },
      ];
    }
    if (idx === 1) {
      const interviews = st.interviews || [];
      const hasInterviewData = interviews.some((r) =>
        Boolean(r.transcript?.trim() || r.selectedQuote?.trim() || r.behavior?.trim())
      );
      const doneCards = interviews.filter((r) =>
        Boolean(r.selectedQuote?.trim() && (r.behavior?.trim() || r.context?.trim()))
      ).length;
      return [
        {
          id: 's2-guide',
          label: t('确定访谈大纲', 'Interview Guide'),
          done: Boolean(st.ready),
          action: t(
            '先明确采访对象与最想了解的问题，核对右侧 2-1 访谈提纲后点击「确认访谈提纲」。',
            'Define who to interview and what to learn, then confirm Card 2-1 before interviewing.'
          ),
          showTimer: true,
          timerLabel: t('⏱ 5 分钟小组讨论 · 制定访谈大纲', '⏱ 5-Min Brainstorm · Interview Guide'),
        },
        {
          id: 's2-interview',
          label: t('执行用户访谈', 'Run Interviews'),
          done: hasInterviewData,
          action: t(
            '点击下方「+ 新建访谈对象」，为每位受访者现场录音或上传语音 / 文档记录。',
            'Click "+ Add Participant" below to record live audio or upload interview transcripts/files.'
          ),
          showTimer: true,
          timerLabel: t('🎙 8 分钟录音访谈（实时转录）', '🎙 8-Min Live Interview Recording'),
        },
        {
          id: 's2-discovery',
          label: t('制作用户发现卡', 'Discovery Cards'),
          done: doneCards > 0,
          action: t(
            '为每位受访者提炼「用户引言」「学生观察」并配图，生成右侧 2-2 用户发现卡。',
            'Fill in User Quote, Student Observation, and photo for each participant to build Card 2-2.'
          ),
        },
        {
          id: 's2-confirm',
          label: t('确认进入定义', 'Confirm & Next'),
          done: Boolean(st.confirmed),
          action: t(
            `右侧已汇总 ${doneCards} 张用户发现卡！可继续「+ 新建访谈对象」，或直接确认进入第 03 步。`,
            `${doneCards} Discovery Card(s) ready on the right. Add more interviewees or confirm for Step 03.`
          ),
        },
      ];
    }
    if (idx === 2) {
      const candLen = (st.personaCandidates || []).length;
      const isPersonaDone = Boolean(st.personaConfirmed || st.hmwChoice || st.confirmed);
      return [
        {
          id: 's3-synth',
          label: t('综合用户画像', 'Synthesize Personas'),
          done: candLen > 0 || isPersonaDone,
          action: t(
            '基于第 02 步访谈洞察，一键综合出典型用户画像卡片（本阶段专注打磨用户画像）。',
            'Generate typical user personas from your Step 02 interview findings first.'
          ),
        },
        {
          id: 's3-refine',
          label: t('完善并确认画像', 'Refine Personas'),
          done: isPersonaDone,
          action: t(
            `逐张审阅下方平铺的 ${candLen || ''} 位用户画像，生成或上传肖像、按需迭代，满意后再确认进入 HMW。`,
            'Review all personas below, generate/upload portraits and iterate any details, then confirm.'
          ),
          showTimer: true,
          timerLabel: t('🎙 5 分钟小组讨论 · 完善用户画像', '🎙 5-Min Discussion · Refine Personas'),
        },
        {
          id: 's3-hmw',
          label: t('定义 HMW 问题', 'Define HMW'),
          done: Boolean(st.hmwChoice),
          action: t(
            '围绕已确认的用户画像，用「我们如何能够……」写出 HMW 原稿，AI 将提供 3 个开放式改写供定稿。',
            'Draft an open-ended "How might we..." challenge grounded in your confirmed personas.'
          ),
          showTimer: true,
          timerLabel: t('⏱ 5 分钟小组讨论 · 提炼 HMW', '⏱ 5-Min Discussion · Refine HMW'),
        },
        {
          id: 's3-confirm',
          label: t('确认定义成果', 'Confirm Step 03'),
          done: Boolean(st.confirmed),
          action: t(
            '用户画像卡（3-1）与 HMW 问题定义卡（3-2）已齐备，核对右侧无误后确认进入第 04 步。',
            'Persona Card (3-1) and HMW Card (3-2) are ready on the right. Confirm to enter Step 04.'
          ),
        },
      ];
    }
    if (idx === 3) {
      const hasSelected = Boolean(st.selectedTop3Id);
      return [
        {
          id: 's4-crazy8',
          label: t('Crazy 8s 草图', 'Crazy 8s'),
          done: step4Stage !== 'crazy8',
          action: t(
            '8 分钟每人静默画出 8 个点子草图，再轮流讲解并上传本轮草图照片。',
            '8 minutes silent sketching (8 ideas each), then share and upload your sketch photo.'
          ),
          showTimer: true,
          timerLabel: t('⏱ 开启第 1 轮（8 分钟静默 + 10 分钟分享）', '⏱ Start Round 1 (8m Sketch + 10m Share)'),
        },
        {
          id: 's4-brainstorm',
          label: t('白板便利贴风暴', 'Brainstorm'),
          done: step4Stage === 'scamper' || step4Stage === 'converge' || Boolean(st.confirmed),
          action: t(
            '30 分钟白板便利贴风暴（延迟评判、鼓励狂野、延伸他人点子），完成后拍照上传。',
            '30-min whiteboard brainstorm (defer judgment, build on others), then upload photo.'
          ),
          showTimer: true,
          timerLabel: t('🎙 开启第 2 轮 30 分钟风暴', '🎙 Start Round 2 Brainstorm (30m)'),
        },
        {
          id: 's4-scamper',
          label: t('SCAMPER 深化', 'SCAMPER'),
          done: step4Stage === 'converge' || Boolean(st.confirmed),
          action: t(
            '用 SCAMPER 7 维度升级高潜力点子（可选），或直接跳过进入线下投票 Top 3。',
            'Push top ideas further with SCAMPER (optional), or skip straight to Top-3 voting.'
          ),
          showTimer: true,
          timerLabel: t('🎙 开启第 3 轮 SCAMPER（10 分钟）', '🎙 Start Round 3 SCAMPER (10m)'),
        },
        {
          id: 's4-converge',
          label: t('投票选定方案', 'Vote & Pick'),
          done: Boolean(st.confirmed),
          action: hasSelected
            ? t(
                '已选定推进原型的最佳点子！核对右侧点子卡片无误后，点击下方「确认本步成果」进入第 05 步。',
                'Top idea selected! Review on the right and click Confirm below to enter Step 05.'
              )
            : st.ideas.requiresVoteNotes
              ? t('按投票排名填写 3 条点子，生成卡片后选择 1 个进入原型制作。', 'Enter your top 3 ideas in vote order and pick one to prototype.')
              : t(
                '把票数最多的 3 个最佳点子摆在一起拍 1 张合照上传，生成 3 张点子卡片并选定 1 个。',
                'Upload 1 photo of your top 3 voted ideas to generate 3 Idea Cards, then pick 1.'
              ),
          showTimer: !hasSelected,
          timerLabel: t('🔊 语音提醒小组线下投票 Top 3', '🔊 Speak Top-3 Voting Reminder'),
        },
      ];
    }
    if (idx === 4) {
      const uploadOnly = prototypeRequiresUpload();
      const hasPlan = Boolean(
        (st.storyboardFrames?.length || 0) > 0 ||
          (st.storyboardGallery?.length || 0) > 0 ||
          (st.prototypeGallery?.length || 0) > 0 ||
          (st.forma3dGallery?.length || 0) > 0 ||
          st.customPrototypeImage
      );
      const hasVisual = Boolean(
        st.storyboardFrames?.some((f) => f.dataUrl) ||
          st.storyboardGallery?.some((d) => d.frames?.some((f) => f.dataUrl)) ||
          (st.prototypeGallery?.length || 0) > 0 ||
          (st.forma3dGallery?.length || 0) > 0 ||
          st.customPrototypeImage
      );
      return [
        {
          id: 's5-plan',
          label: t('选择原型形态', 'Choose Format'),
          done: hasPlan,
          action: uploadOnly ? t('选择故事板或 UI 界面原型。', 'Choose Storyboard or UI Prototype.') : t(
            '选择 Storyboard 故事板、UI 界面或 3D 实体原型，并先生成首版故事线 / 原型方案。',
            'Choose Storyboard, UI Prototype, or 3D Product Prototype and generate your first draft.'
          ),
        },
        {
          id: 's5-build',
          label: uploadOnly ? t('上传原型画面', 'Upload Visuals') : t('生成原型画面', 'Build Visuals'),
          done: hasVisual,
          action: uploadOnly ? t('在故事板中逐格上传草图，或在 UI 界面原型中上传图片。', 'Upload sketches by frame or upload a UI prototype image.') : t(
            '一键生成简化钢笔画分镜、UI 界面或 3D 实体模型（支持多类型、多版本同步展示在右侧）。',
            'Generate simplified pen-ink storyboard panels, UI screens, or 3D models — multiple prototypes sync on the right.'
          ),
          showTimer: true,
          timerLabel: t('⏱ 开始 15 分钟原型制作计时', '⏱ Start 15-Min Prototyping Timer'),
        },
        {
          id: 's5-confirm',
          label: t('确认原型展示板', 'Confirm Board'),
          done: Boolean(st.confirmed),
          action: uploadOnly ? t('核对右侧原型展示板，确认后进入测试。', 'Review and confirm the board before testing.') : t(
            '核对右侧原型展示板（支持单图语音优化与分页预览打印），确认后进入第 06 步测试。',
            'Review your Prototype Board on the right (voice-refine images or print per page), then confirm.'
          ),
        },
      ];
    }
    // idx === 5 (Test)
    return [
      {
        id: 's6-goal',
        label: t('设定测试目标', 'Set Test Goal'),
        done: Boolean(st.fields['测试目标']),
        action: t(
          '先在下方写下本轮用户测试最想验证的 1 个核心问题或假设。',
          'State the 1 core assumption or question you want real users to validate.'
        ),
      },
      {
        id: 's6-feedback',
        label: t('现场测试记反馈', 'Run User Test'),
        done: Boolean(st.feedbackGrid || st.fields['测试发现']),
        action: t(
          '邀请真实用户操作原型，如实记录有效之处、卡点、疑问与新点子，生成四象限反馈表（6-2）。',
          'Observe real users testing your prototype and capture feedback for the 4-quadrant grid.'
        ),
        showTimer: true,
        timerLabel: t('🎙 10 分钟用户测试录音', '🎙 10-Min User Test Recording'),
      },
      {
        id: 's6-confirm',
        label: t('定改进并确认', 'Confirm & Improve'),
        done: Boolean(st.confirmed),
        action: t(
          '核对右侧测试清单与四象限反馈表，定下优先改进措施即可确认完成进入第 07 步。',
          'Review your Feedback Grid on the right, lock in priority improvements, and confirm.'
        ),
      },
    ];
  };

  const subtasks = buildStepSubtasks().map((s) => (st.confirmed ? { ...s, done: true } : s));
  const doneSubtaskCount = subtasks.filter((s) => s.done).length;
  const activeSubtask = subtasks.find((s) => !s.done) || null;
  const showPinByDefault = Boolean(activeSubtask && !st.confirmed);
  const initialPinTask = activeSubtask || subtasks[subtasks.length - 1];

  const taskFlowDockHtml = `
    <div class="task-strip-wrap task-flow-dock" id="task-flow-dock">
      <div class="field-pills" role="group" aria-label="${t('本步子任务进度', 'Step subtasks')}">
        <span class="task-strip-badge ${doneSubtaskCount === subtasks.length ? 'is-all-done' : ''}">${t('本步任务', 'Tasks')} ${doneSubtaskCount}/${subtasks.length}</span>
        ${subtasks
          .map((item, sIdx) => {
            const isCurrent = activeSubtask?.id === item.id;
            const cls = item.done ? 'done' : isCurrent ? 'current' : 'todo';
            const chevron = sIdx < subtasks.length - 1 ? '<span class="fp-flow-sep" aria-hidden="true">›</span>' : '';
            return `<button type="button" class="field-pill ${cls} ${showPinByDefault && isCurrent ? 'is-pin-target' : ''}" data-subtask-id="${escapeHtml(item.id)}" data-subtask-idx="${sIdx}" title="${escapeHtml(item.action)}">
              <span class="fp-dot">${item.done ? '✓' : isCurrent ? '●' : '○'}</span>
              <span>${escapeHtml(item.label)}</span>
            </button>${chevron}`;
          })
          .join('')}
        <span class="academy-inline-chips" title="${t('边做边学：点开即看一分钟方法短视频', 'Learn as you go: 1-minute method videos')}">${renderAcademyConceptChipsHtml(idx, 3)}</span>
      </div>
      <div class="linked-pin-card" id="step-table-action-card" ${showPinByDefault ? '' : 'hidden'} data-pin-subtask="${escapeHtml(initialPinTask?.id || '')}">
        <span class="linked-pin-arrow" aria-hidden="true"></span>
        <div class="linked-pin-head">
          <div class="linked-pin-text" id="linked-pin-text">
            <span class="linked-pin-tag">${initialPinTask?.done ? t('✓ 已完成', '✓ Done') : t('📌 下一步', '📌 Next')} · ${escapeHtml(initialPinTask?.label || '')}</span>
            <span class="linked-pin-desc">${escapeHtml(initialPinTask?.action || '')}</span>
          </div>
          <button type="button" class="linked-pin-close" id="btn-close-linked-pin" title="${t('收起提示', 'Hide tip')}" aria-label="${t('收起提示', 'Hide tip')}">✕</button>
        </div>
        <div class="linked-pin-actions" id="linked-pin-actions">
          <button type="button" class="table-act-btn primary-soft" id="btn-step-activity-timer" ${initialPinTask?.showTimer ? '' : 'hidden'}>
            ${escapeHtml(initialPinTask?.timerLabel || t('⏱ 开始小组讨论计时', '⏱ Start Team Timer'))}${st.boardPhotos?.length ? ` · 📷 ${st.boardPhotos.length}` : ''}
          </button>
          <button type="button" class="table-act-btn subtle-guide" id="btn-step-method-guide">
            ${t('💡 本步方法微课', '💡 Method Guide')}
          </button>
        </div>
        ${
          st.boardPhotos?.length
            ? `<div class="board-photo-strip">
                ${st.boardPhotos
                  .map(
                    (p) => `
                  <div class="board-photo-chip" title="${escapeHtml(p.name)}">
                    <img src="${escapeHtml(p.dataUrl)}" alt="${escapeHtml(p.name)}" />
                    <button type="button" class="board-photo-del" data-del-board-photo="${escapeHtml(p.id)}" title="${t('移除照片', 'Remove photo')}">×</button>
                  </div>`
                  )
                  .join('')}
              </div>`
            : ''
        }
      </div>
    </div>`;

  const isSpeakingOrPtt = voiceState === 'speaking' || pttState === 'recording';
  const chatPanelInnerHtml = `
        <div class="facilitator-bar is-apple ${isSpeakingOrPtt ? 'is-live' : ''}">
          <div class="facilitator-apple-left">
            <div class="voice-meter ${isSpeakingOrPtt ? 'is-live' : ''}" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span></div>
            <div class="facilitator-apple-title">
              <strong>${t('现场引导师', 'Facilitator')}</strong>
              <span id="voice-state-text" class="facilitator-apple-sub">${escapeHtml(formatVoiceState())}</span>
            </div>
          </div>
          <div class="facilitator-apple-actions">
            ${
              voiceState === 'speaking'
                ? `<button id="btn-voice-stop-speak" type="button" class="fac-primary-btn voice-live">⏹ ${t('停止播报', 'Stop')}</button>`
                : `<button id="btn-voice-replay-top" type="button" class="fac-primary-btn">🔊 ${t('重播本步引导', 'Replay Intro')}</button>`
            }
            <button id="btn-voice-mute-toggle" type="button" class="fac-icon-btn ${autoSpeakReplies ? '' : 'is-muted'}" title="${autoSpeakReplies ? t('语音播报已开启（点击静音）', 'Voice replies ON (click to mute)') : t('语音播报已静音（点击开启）', 'Voice replies muted (click to unmute)')}">${autoSpeakReplies ? '🔊' : '🔇'}</button>
            <div class="fac-settings-wrap">
              <button id="btn-fac-settings" type="button" class="fac-icon-btn" title="${t('语音与麦克风设置', 'Voice & Mic Settings')}">⚙</button>
              <div class="fac-settings-menu" id="fac-settings-menu" hidden>
                <div class="fac-menu-label">${t('播报音色', 'Narrator Voice')}</div>
                <div class="fac-menu-select-wrap">${narratorSelectHtml()}</div>
                <div class="fac-menu-sep"></div>
                <button id="btn-voice-intro" type="button" class="fac-menu-item">🔊 ${t('重播本步开场引导', 'Replay Step Intro')}</button>
                <button id="btn-voice-auto-intro" type="button" class="fac-menu-item">✨ ${t('开场语音：', 'Auto Intro: ')}${autoIntroVoice ? t('开', 'ON') : t('关', 'OFF')}</button>
                <button id="btn-voice-speed" type="button" class="fac-menu-item">⏩ ${t('语速：', 'Speed: ')}${facilitatorSpeechSpeed === 0.92 ? t('从容', 'Calm') : facilitatorSpeechSpeed === 1.0 ? t('标准', 'Normal') : t('轻快', 'Fast')}</button>
                <div class="fac-menu-sep"></div>
                <button id="btn-mic-diagnostics" type="button" class="fac-menu-item">🩺 ${t('麦克风与录音测试', 'Mic & STT Diagnostics')}</button>
              </div>
            </div>
          </div>
        </div>
        ${taskFlowDockHtml}
        <div class="conversation" id="conversation">
          <div class="turn">
            <div class="turn-head">
              <span class="avatar">AI</span>
              <strong>AIDT · ${escapeHtml(stepTitle)}</strong>
              <span class="ai-badge">${getActiveAidtCloudPayload() ? t('已选择云模型', 'Cloud selected') : engineStatus.mode === 'cloud-web' ? t('工作坊模板引导', 'Guided templates') : engineStatus.ok ? t('本地模型在线', 'Local AI Online') : t('离线模板模式', 'Offline Template Mode')}</span>
            </div>
            ${
              idx === 1
                ? !st.ready
                  ? `<p>${t(
                      '欢迎来到共情用户！这一步我们拆成两件简单的事，先只做<strong>第 1 件事：一起拟定一份访谈提纲</strong>。',
                      'Welcome to Empathize! Let’s take it one step at a time — first, <strong>draft your Interview Guide</strong>.'
                    )}</p>
                    <small style="color:var(--muted)">${t(
                      '请在下方向我介绍你们打算采访哪类用户、最想了解什么问题（或直接点上方开启 5 分钟小组讨论），我来帮你们生成访谈提纲。',
                      'Tell me below who you plan to interview and what you want to learn (or start the 5-min brainstorm above) to generate your guide.'
                    )}</small>`
                  : `<p>${t(
                      '访谈提纲（2-1）已就绪！现在请进入<strong>第 2 件事：采访真实用户并制作用户发现卡</strong>。',
                      'Your Interview Guide (2-1) is ready! Now <strong>interview real users and create 1 Discovery Card per participant</strong>.'
                    )}</p>
                    <small style="color:var(--muted)">${t(
                      '点击下方「+ 新建访谈对象」，为每位受访者录音、上传录音文件或上传文本，再填好他的用户发现卡（右侧会实时展示全部发现卡）。',
                      'Click "+ Add Participant" below to record or upload audio/text for each interviewee, then fill in their Discovery Card.'
                    )}</small>`
                : idx === 2
                  ? !(st.personaConfirmed || st.hmwChoice || st.confirmed)
                    ? `<p>${t(
                        '欢迎来到综合与定义！我们先专注做好<strong>第 1 件事：基于前序访谈综合并完善用户画像</strong>。',
                        'Welcome to Define! Let’s focus on <strong>Step 1: Synthesize & Refine Your User Personas</strong> first.'
                      )}</p>
                      <small style="color:var(--muted)">${t(
                        '下方将把所有生成的用户画像全部平铺展示，每张画像卡片内都可直接生成/上传头像并点击「迭代此画像」打磨细节；全部满意后再确认进入下一阶段。',
                        'All generated personas are displayed side-by-side below. Generate/upload portraits or iterate any card directly, then confirm when ready.'
                      )}</small>`
                    : `<p>${t(
                        '用户画像已确认！现在进入<strong>第 2 件事：定义 How Might We（我们如何能够……）设计挑战</strong>。',
                        'User Personas confirmed! Now let’s move to <strong>Step 2: Define Your "How Might We..." Challenge</strong>.'
                      )}</p>
                      <small style="color:var(--muted)">${t(
                        '请围绕已确认的用户画像，在下方输入框发送一条「我们如何能够……」HMW 原稿，我会提供 3 个开放式改写版本供小组选定。',
                        'Draft a "How might we..." statement below; AI will suggest 3 open-ended rewrites for your team to pick.'
                      )}</small>`
                  : `<p>${escapeHtml(stepSubtitle)}<br>${t('最终产出：', 'Deliverables: ')}${meta.cardIndexes.map((i) => tArtifactTitle(CARD_TITLES[i])).join(isEn() ? ', ' : '、')}</p>
            <p>${escapeHtml(stepPrompt)}</p>
            ${
              idx === 3
                ? `<small style="color:var(--muted)">${t('按下方 ① → ② → (③) → ④ 顺序推进，每轮结束自动在右侧沉淀核心点子总结报告。', 'Follow ① → ② → (③) → ④ below; each round’s core ideas summary is saved automatically on the right.')}</small>`
                : ''
            }`
            }
          </div>
          ${
            st.needsReview && !st.confirmed
              ? `<div class="card-box warn-box"><strong>${t('⚠ 上游成果已修改', '⚠ Upstream Output Changed')}</strong><p>${t('本步旧稿已保留。请复核右侧产物与对话记录，确认无误后点击「确认本步成果」重新解锁后续步骤。', 'Your previous draft is preserved. Please review the cards and conversation, then click "Confirm Step Output" to unlock subsequent steps.')}</p></div>`
              : ''
          }
          <div id="handoff-slot"></div>
          <div id="notes-slot"></div>
          <div id="guide-slot"></div>
          ${busy && !pendingUserMessage ? `<div class="ai-thinking-bar">✦ ${generation.thinking}</div>` : ''}
          <div class="actions confirmation" ${!stageCanConfirm(idx, st) ? 'hidden' : ''}>
            <button class="primary" id="btn-confirm-step" ${st.confirmed || busy ? 'disabled' : ''}>
              ${st.confirmed ? t('✓ 本步已确认', '✓ Step Confirmed') : st.needsReview ? t('重新确认本步成果', 'Re-confirm Step Output') : t('确认本步成果', 'Confirm Step Output')}
            </button>
            ${st.confirmed ? `<button id="btn-next-step">${idx < 5 ? t(`进入第 0${idx + 2} 步 →`, `Next: Step 0${idx + 2} →`) : t('进入第 07 步生成报告 →', 'Next: Step 07 Report →')}</button>` : ''}
            ${st.confirmed ? `<button id="btn-back-home">${t('返回工作坊总览', 'Back to Overview')}</button>` : ''}
          </div>
        </div>
        <div class="composer" id="chat-composer">
          <div class="ptt-hud" id="ptt-hud" hidden>
            <div class="ptt-hud-bars" id="ptt-hud-bars" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span></div>
            <span class="ptt-hud-time tabular-nums" id="ptt-hud-time">0:00</span>
            <span class="ptt-hud-tip" id="ptt-hud-tip">${t('正在连续录音 · 再次点击发送', 'Recording · Click again to send')}</span>
            <button id="ptt-hud-cancel" type="button" class="ghost" style="margin-left:auto;padding:2px 8px;font-size:11.5px">${t('取消', 'Cancel')}</button>
          </div>
          <div class="composer-drop-overlay" aria-hidden="true">
            <span>📎 ${t('松开鼠标即可添加图片附件（支持多张，超过模型单批上限将自动分批识别）', 'Drop images here to attach (auto-batched when exceeding model per-call limit)')}</span>
          </div>
          ${(() => {
            const staged = getComposerImages(idx);
            if (!staged.length) return '';
            const batchCap = Math.max(1, getMaxComposerImages());
            const batches = Math.ceil(staged.length / batchCap);
            return `<div class="composer-attachments" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding:6px 8px 4px;border-bottom:1px solid var(--border)">
              ${
                batches > 1
                  ? `<div style="width:100%;font-size:11px;color:#9a3412;background:#fff7ed;border:1px solid #fed7aa;border-radius:6px;padding:3px 8px">📦 ${t(`已添加 ${staged.length} 张图片，将自动分 ${batches} 批识别（当前模型每批最多 ${batchCap} 张），全程展示进度`, `${staged.length} images attached — will auto-process in ${batches} batches (${batchCap}/batch) with live progress`)}</div>`
                  : ''
              }
              ${staged
                .map(
                  (img) => `<div style="position:relative;display:inline-flex;align-items:center;gap:6px;background:#f7f5f0;border:1px solid var(--border);border-radius:8px;padding:3px 6px 3px 3px">
                    <img src="${escapeHtml(img.dataUrl)}" alt="${escapeHtml(img.name)}" style="width:42px;height:42px;object-fit:cover;border-radius:6px;display:block" />
                    <span style="font-size:11px;max-width:96px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--ink)" title="${escapeHtml(img.name)}">${escapeHtml(img.name)}</span>
                    <button type="button" class="btn-remove-staged-img" data-img-id="${escapeHtml(img.id)}" aria-label="${t('移除图片', 'Remove image')}" style="border:none;background:rgba(0,0,0,.65);color:#fff;width:18px;height:18px;border-radius:999px;font-size:11px;line-height:1;cursor:pointer;padding:0;display:inline-flex;align-items:center;justify-content:center">×</button>
                  </div>`
                )
                .join('')}
            </div>`;
          })()}
          <textarea id="chat-input" data-step="${idx}" aria-label="${t('发送消息给 AIDT', 'Send message to AIDT')}" placeholder="${t('输入小组讨论内容或粘贴图片…（Enter 发送，Shift+Enter 换行）', 'Type discussion or paste images… (Enter to send)')}" ${busy ? 'disabled' : ''}></textarea>
          <div class="composerbar" style="flex-wrap:wrap">
            <div style="display:flex;align-items:center;gap:6px">
              ${(() => {
                const maxImgs = getMaxComposerImages();
                const curCount = getComposerImages(idx).length;
                if (maxImgs <= 0) {
                  return `<span style="font-size:11px;color:var(--muted);padding:4px 8px;border:1px dashed var(--border);border-radius:8px" title="${t('当前模型仅支持纯文本，切换至 Qwen3.5 4B / 9B 等多模态模型即可上传图片附件', 'Current model is text-only. Switch to Qwen3.5 4B/9B for image attachments.')}">📷 ${t('当前模型不支持识图', 'Text-only model')}</span>`;
                }
                const full = curCount >= 24;
                return `<label class="ghost" style="cursor:${busy || full ? 'not-allowed' : 'pointer'};opacity:${full ? '0.6' : '1'};display:inline-flex;align-items:center;gap:4px;font-size:12px;padding:6px 10px;border-radius:8px;border:1px solid var(--border);margin:0" title="${t(`最多可上传 24 张图片，当前已添加 ${curCount} 张；当前模型每批处理 ${maxImgs} 张，超出将自动分批识别`, `Up to 24 images (${curCount} attached); auto-batched in chunks of ${maxImgs} for active model`)}">
                  📷 ${curCount > 0 ? t(`已添图片 (${curCount}/24)`, `Images (${curCount}/24)`) : t('添加图片 (0/24)', 'Add Images (0/24)')}
                  <input id="composer-image-input" type="file" accept="image/*,.heic,.heif" multiple hidden ${busy || full ? 'disabled' : ''} />
                </label>`;
              })()}
            </div>
            <small>${busy ? generation.calling : `AIDT · ${escapeHtml(stepTitle)}`}</small>
            <div class="composer-send-group">
              <input id="composer-audio-input" type="file" accept="${AUDIO_FILE_ACCEPT}" hidden />
              <button id="btn-composer-audio" class="ghost" type="button" style="font-size:12px;padding:6px 10px" title="${t('上传录音并转写，核对后发送', 'Transcribe a recording and review before sending')}">${composerAudioBusy ? t('正在转写…', 'Transcribing…') : t('↑ 上传录音', '↑ Upload Audio')}</button>
              <button id="btn-ptt" class="ptt-btn" type="button" aria-label="${t('语音输入发给引导师', 'Voice input to facilitator')}" title="${t('单击开始连续录音（再点发送），也支持长按松开发送', 'Click to start/stop recording, or hold and release to send')}" ${busy || composerAudioBusy ? 'disabled' : ''}>
                <span class="ptt-btn-dot" aria-hidden="true"></span>
                <span class="ptt-btn-label">🎙 ${t('语音说话', 'Voice')}</span>
              </button>
              <button id="btn-send" class="send-btn" type="button" aria-label="${t('发送消息', 'Send message')}" ${busy ? 'disabled' : ''}>↑</button>
            </div>
          </div>
        </div>
  `;

  // Preserve scroll positions across re-renders so button clicks never make the UI jump!
  const prevConvEl =
    renderedPage === idx && appEl.classList.contains('stage')
      ? (appEl.querySelector('#conversation') as HTMLElement | null)
      : null;
  const prevScroll = prevConvEl ? { top: prevConvEl.scrollTop, sig: prevConvEl.dataset.sig || '' } : null;
  const prevArtifactEl =
    renderedPage === idx && appEl.classList.contains('stage')
      ? (appEl.querySelector('.artifact-panel') as HTMLElement | null)
      : null;
  const prevArtifactScroll = prevArtifactEl ? prevArtifactEl.scrollTop : null;

  const existingChatPanel = renderedPage === idx && appEl.classList.contains('stage')
    ? (appEl.querySelector('.chat-panel') as HTMLElement | null)
    : null;
  const existingArtifactIndexes = existingChatPanel
    ? Array.from(appEl.querySelectorAll<HTMLElement>('[data-artifact]')).map((el) => Number(el.dataset.artifact))
    : [];
  const canReuseArtifactPanel =
    idx !== 3 &&
    Boolean(existingChatPanel) &&
    savedIndexes.length > 0 &&
    existingArtifactIndexes.length === savedIndexes.length &&
    existingArtifactIndexes.every((v, i) => v === savedIndexes[i]);

  if (canReuseArtifactPanel && existingChatPanel) {
    existingChatPanel.innerHTML = chatPanelInnerHtml;
  } else {
    appEl.className = 'stage';
    appEl.innerHTML = `
    <div class="stage-work">
      <section class="panel chat-panel">
        ${chatPanelInnerHtml}
      </section>
      <div class="stage-resizer" id="stage-resizer" role="separator" aria-orientation="vertical" title="${t('拖动调整左右面板宽度（双击恢复默认）', 'Drag to resize panels (double-click to reset)')}"></div>
      ${renderArtifactPanelHtml(savedIndexes, idx)}
    </div>
  `;
  }
  bindStageResizer();

  // Bind Step 04 right-panel "Generate 3 Idea Prototypes" & "Pick 1 Prototype -> Step 05" actions
  if (idx === 3) {
    appEl.querySelector('#btn-s4-right-gen-protos')?.addEventListener('click', async () => {
      if (!workshop || busy) return;
      const left = appEl.querySelector<HTMLButtonElement>('#btn-gen-top3-cards');
      if (left) return left.click();
      const wsId = workshop.id;
      busy = true;
      render();
      try {
        const res = await api<{ workshop?: Workshop; jobId?: string }>(
          `/api/workshops/${wsId}/steps/3/action`,
          {
            method: 'POST',
            body: JSON.stringify({
              action: 'generate_top3_idea_cards',
              rawInputs: [],
              engine: currentEnginePayload(),
              asyncJob: true,
            }),
          }
        );
        if (res.jobId) {
          const done = await pollAsyncJobWithProgress<{ workshop: Workshop }>(res.jobId, undefined, 600_000);
          workshop = done.workshop;
        } else if (res.workshop) {
          workshop = res.workshop;
        }
        showToast(t('✓ 已生成 3 个候选创意原型，请在右侧挑选 1 个继续！', '✓ Generated 3 Idea Prototypes — pick 1 on the right!'), 'ok');
      } catch (err) {
        showToast((err as Error).message || t('生成候选创意原型失败', 'Failed to generate prototypes'), 'error');
      } finally {
        busy = false;
        render();
      }
    });

    appEl.querySelectorAll<HTMLButtonElement>('[data-pick-right-proto]').forEach((btn) => {
      btn.addEventListener('click', () => selectStep4Idea(btn.dataset.pickRightProto || ''));
    });
  }

  // 0. Step Activity Timer bindings (photo upload lives inside the timer/recording modal)
  appEl.querySelector('#btn-step-activity-timer')?.addEventListener('click', () => {
    if (idx === 1 && !st.ready) {
      launchStepActivityTimer(1, 300, false, {
        title: t('第 1 环 · 5 分钟小组讨论：制定访谈提纲', 'Phase 1 · 5-Min Team Brainstorm: Interview Guide'),
        guideTip: t('目标：设计出能挖出真实痛点的开放式问题。请小组讨论列出 5–8 个核心问题，多问「为什么」和「最近一次真实经历」。', 'Goal: Craft 5–8 open-ended interview questions focusing on real stories and why.'),
        startVoicePrompt: t(
          '欢迎进入第 2 步第 1 环，制定访谈提纲！本轮目标是设计出能挖出真实痛点的开放式访谈问题。请小组一起讨论最想问用户的 5 到 8 个问题，多问为什么和最近一次的真实经历，少问是非题。5 分钟倒计时和录音已自动开启，讨论完我帮你们整理标准访谈提纲！',
          'Welcome to Step 2 Phase 1: Interview Guide! Your goal is to craft 5 to 8 open-ended questions about real user stories. The 5-minute timer and recording have started.'
        ),
        endVoicePrompt: t('5 分钟讨论结束！我马上根据讨论整理标准访谈提纲。', '5-minute brainstorm complete! Generating your interview guide now.'),
      });
    } else if (idx === 2) {
      const isHmwPhase = Boolean(st.personaConfirmed || st.hmwChoice || st.confirmed);
      if (!isHmwPhase) {
        launchStepActivityTimer(2, 300, false, {
          title: t('5 分钟小组讨论 · 综合与完善用户画像', '5-Min Team Discussion · Refine User Personas'),
          guideTip: t('目标：对照第 02 步访谈发现，核对每位用户画像的身份、痛点与需求是否真实贴切，记下需要迭代修改的点。', 'Goal: Review synthesized personas against Step 02 interviews and note refinements.'),
          startVoicePrompt: t(
            '现在开始 5 分钟用户画像讨论！请小组成员对照刚才的访谈发现，一起看看生成的每位典型用户画像是否真实、痛点是否抓准、有哪些细节需要调整。5 分钟倒计时和录音已开启！',
            'Starting a 5-minute user persona discussion! Review each generated persona against your interview findings.'
          ),
          endVoicePrompt: t('5 分钟画像讨论结束！现在可以点击对应画像卡片内的「迭代此画像」按钮更新内容。', 'Discussion complete! Click Iterate on any persona card to refine it.'),
        });
      } else {
        launchStepActivityTimer(2, 300, false, {
          title: t('5 分钟小组讨论 · 提炼 HMW 设计挑战', '5-Min Team Discussion · Craft HMW Statement'),
          guideTip: t('目标：围绕已确认的用户画像，用「我们如何能够帮【用户】在【场景】克服【阻碍】……」拼出开放式 HMW 问题。', 'Goal: Craft an open-ended "How might we..." challenge grounded in your confirmed personas.'),
          startVoicePrompt: t(
            '现在开始 5 分钟 HMW 问题定义讨论！请大家围绕已经确认的用户画像，不要预设具体方案，一起用「我们如何能够……」的句式提炼最核心的设计挑战。5 分钟倒计时和录音已开启！',
            'Starting a 5-minute HMW discussion! Frame an open-ended "How might we..." challenge without jumping to solutions.'
          ),
          endVoicePrompt: t('5 分钟 HMW 讨论结束！请把你们的 HMW 原稿发到下方输入框，我帮你们生成 3 个优化版本。', 'Discussion complete! Send your HMW draft below for 3 AI rewrites.'),
        });
      }
    } else if (idx === 3) {
      if (step4Stage === 'converge') {
        speakVotingGuide();
        return;
      }
      const roundKey: 'crazy8' | 'brainstorm' | 'scamper' =
        step4Stage === 'brainstorm' ? 'brainstorm' : step4Stage === 'scamper' ? 'scamper' : 'crazy8';
      const cfg = getStep4RoundConfig(roundKey);
      launchStepActivityTimer(3, cfg.seconds, false, cfg);
    } else {
      launchStepActivityTimer(idx);
    }
  });
  bindAcademyConceptChips(appEl);
  appEl.querySelector('#btn-step-method-guide')?.addEventListener('click', () => {
    openStepMethodModal(idx, () => void go(9));
  });
  appEl.querySelectorAll<HTMLImageElement>('.board-photo-chip img').forEach((img) => {
    img.style.cursor = 'zoom-in';
    img.addEventListener('click', () => {
      openImageLightbox(img.src, img.alt || t('线下白板与便利贴照片', 'Whiteboard & Sticky-Note Photo'));
    });
  });
  appEl.querySelectorAll<HTMLElement>('.s4-round-photo-thumb').forEach((el) => {
    el.addEventListener('click', () => {
      const src = el.dataset.lightboxSrc || '';
      if (src) openImageLightbox(src, el.dataset.lightboxTitle || t('轮次白板照片', 'Round Board Photo'));
    });
  });
  appEl.querySelectorAll<HTMLButtonElement>('[data-del-board-photo]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!workshop) return;
      const photoId = btn.dataset.delBoardPhoto || '';
      if (!photoId) return;
      try {
        const res = await api<{ workshop: Workshop }>(`/api/workshops/${workshop.id}/steps/${idx}/action`, {
          method: 'POST',
          body: JSON.stringify({ action: 'delete_board_photo', photoId }),
        });
        workshop = res.workshop;
        render();
      } catch (err) {
        showToast((err as Error).message || t('删除照片失败', 'Failed to delete photo'), 'error');
      }
    });
  });

  // 1. Previous-step reference handoff
  const handoffSlot = appEl.querySelector('#handoff-slot') as HTMLElement;
  if (idx > 0) {
    const prevFields = workshop.steps[idx - 1].fields;
    const entries = Object.entries(prevFields).filter(([, v]) => Boolean(v));
    const details = document.createElement('details');
    details.className = 'card-box handoff-ref-details';
    details.open = false;
    details.innerHTML = `<summary>${t(`上一步参考资料 · 第 0${idx} 步`, `Previous Step Reference · Step 0${idx}`)} ${escapeHtml(stepTitleByIdx(idx - 1))} <span style="font-weight:400;color:var(--muted);font-size:11.5px">${t('（点击展开）', '(Click to expand)')}</span></summary>${entries
      .map(([k, v]) => `<p><strong>${escapeHtml(tField(k))}${t('：', ': ')}</strong>${escapeHtml(v)}</p>`)
      .join('')}`;
    handoffSlot.append(details);
  }
  if (idx === 1 && workshop.steps[0].chosen) {
    const p = document.createElement('div');
    p.className = 'card-box';
    p.innerHTML = `<strong>${t('本轮命题', 'Chosen Proposition')}</strong><p>${escapeHtml(workshop.steps[0].chosen)}</p>`;
    handoffSlot.append(p);
  }
  if (idx === 3 && workshop.steps[2].hmwChoice) {
    const p = document.createElement('div');
    p.className = 'card-box';
    p.innerHTML = `<strong>${t('本轮固定 HMW', 'Locked HMW Statement')}</strong><p style="color:var(--accent);font-weight:600">${escapeHtml(workshop.steps[2].hmwChoice)}</p>`;
    handoffSlot.append(p);
  }

  // 2. Chat history (+ optimistic sent bubble & AI typing indicator when sending)
  const notesSlot = appEl.querySelector('#notes-slot') as HTMLElement;
  const stepBoardPhotos = st.boardPhotos || [];
  for (const n of st.notes) {
    const userP = document.createElement('p');
    userP.className = 'bubble';
    userP.textContent = n.value;
    // If this bubble references an uploaded board photo, attach a clickable thumbnail to open full-screen!
    const matchedPhoto = stepBoardPhotos.find((p) => p.name && n.value.includes(p.name));
    if (matchedPhoto?.dataUrl) {
      const thumbWrap = document.createElement('div');
      thumbWrap.style.cssText = 'margin-top:6px;display:inline-flex;align-items:center;gap:8px;padding:4px 8px;background:rgba(255,255,255,0.85);border:1px solid var(--border);border-radius:8px;cursor:zoom-in';
      thumbWrap.title = t('点击查看大图', 'Click to view full image');
      thumbWrap.innerHTML = `<img src="${escapeHtml(matchedPhoto.dataUrl)}" alt="${escapeHtml(matchedPhoto.name)}" style="width:56px;height:42px;object-fit:cover;border-radius:5px;display:block" /><span style="font-size:11.5px;color:var(--accent);font-weight:600">🔍 ${t('点击查看原图', 'View Photo')}</span>`;
      thumbWrap.addEventListener('click', () => openImageLightbox(matchedPhoto.dataUrl, matchedPhoto.name));
      userP.append(document.createElement('br'), thumbWrap);
    }
    notesSlot.append(userP);

    const aiDiv = document.createElement('div');
    aiDiv.className = 'turn';
    aiDiv.innerHTML = `
      <div class="turn-head">
        <strong>AIDT · ${escapeHtml(stepTitle)}</strong>
        ${n.aiPowered ? `<span class="ai-badge">${t('模型生成', 'AI generated')}</span>` : ''}
      </div>
      <p>${escapeHtml(n.reply)}</p>
    `;
    notesSlot.append(aiDiv);
  }
  if (pendingUserMessage && pendingUserMessage.stepIndex === idx) {
    const optBubble = document.createElement('p');
    optBubble.className = 'bubble is-optimistic';
    optBubble.textContent = pendingUserMessage.text;
    notesSlot.append(optBubble);

    const typingDiv = document.createElement('div');
    typingDiv.className = 'turn ai-typing-turn';
    const progPct = pendingUserMessage.progressPct;
    const progMsg = pendingUserMessage.progressMsg;
    typingDiv.innerHTML = `
      <div class="turn-head">
        <span class="avatar">AI</span>
        <strong>AIDT · ${escapeHtml(stepTitle)}</strong>
        <span class="ai-badge" id="ai-typing-badge">${progPct !== undefined ? `${Math.round(progPct)}%` : t('正在思考…', 'Thinking…')}</span>
      </div>
      <div class="typing-dots">
        <span></span><span></span><span></span>
        <em id="ai-typing-progress-msg">${escapeHtml(progMsg || generation.message)}</em>
      </div>
      ${
        progPct !== undefined
          ? `<div class="ai-progress-track"><div class="ai-progress-fill" id="ai-typing-progress-fill" style="width:${Math.max(4, Math.min(100, Math.round(progPct)))}%"></div></div>`
          : `<div class="ai-progress-track" id="ai-typing-progress-track" hidden><div class="ai-progress-fill" id="ai-typing-progress-fill" style="width:0%"></div></div>`
      }
    `;
    notesSlot.append(typingDiv);
  }

  // 3. Step-specific interactive Skill cards
  const guideSlot = appEl.querySelector('#guide-slot') as HTMLElement;
  renderStepGuideCards(guideSlot, idx, st);

  // 4. Bind Apple facilitator voice controls, interactive task guide pills & composer events
  const facSettingsBtn = appEl.querySelector('#btn-fac-settings') as HTMLButtonElement | null;
  const facSettingsMenu = appEl.querySelector('#fac-settings-menu') as HTMLElement | null;
  facSettingsBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (facSettingsMenu) facSettingsMenu.hidden = !facSettingsMenu.hidden;
  });
  if (facSettingsMenu) {
    facSettingsMenu.addEventListener('click', (e) => e.stopPropagation());
    document.addEventListener(
      'click',
      () => {
        if (facSettingsMenu && !facSettingsMenu.hidden) facSettingsMenu.hidden = true;
      },
      { once: true }
    );
  }
  appEl.querySelector('#btn-mic-diagnostics')?.addEventListener('click', () => {
    if (facSettingsMenu) facSettingsMenu.hidden = true;
    openMicDiagnosticsModal();
  });
  bindStageResizer();

  // Linked Task Strip <-> Contextual Pin Callout with dynamic upward pointer arrow
  const taskDockEl = appEl.querySelector('#task-flow-dock') as HTMLElement | null;
  const linkedPinCard = appEl.querySelector('#step-table-action-card') as HTMLElement | null;
  const linkedPinText = appEl.querySelector('#linked-pin-text') as HTMLElement | null;
  const linkedTimerBtn = appEl.querySelector('#btn-step-activity-timer') as HTMLButtonElement | null;
  const subtaskPills = Array.from(appEl.querySelectorAll<HTMLButtonElement>('.field-pill[data-subtask-id]'));

  const positionLinkedPinArrow = (targetPill: HTMLElement | null) => {
    if (!linkedPinCard || !targetPill || linkedPinCard.hidden) return;
    const cardRect = linkedPinCard.getBoundingClientRect();
    const pillRect = targetPill.getBoundingClientRect();
    if (cardRect.width <= 0 || pillRect.width <= 0) return;
    const rawX = pillRect.left + pillRect.width / 2 - cardRect.left;
    const clampedX = Math.max(18, Math.min(cardRect.width - 18, rawX));
    linkedPinCard.style.setProperty('--pin-arrow-x', `${Math.round(clampedX)}px`);
  };

  let focusedSubtaskId = showPinByDefault ? initialPinTask?.id || '' : '';

  const syncLinkedPinToSubtask = (targetId: string) => {
    if (!linkedPinCard || !linkedPinText) return;
    const task = subtasks.find((s) => s.id === targetId);
    const pill = subtaskPills.find((p) => p.dataset.subtaskId === targetId) || null;
    if (!task || !pill) return;
    focusedSubtaskId = targetId;
    linkedPinCard.hidden = false;
    linkedPinCard.dataset.pinSubtask = targetId;
    subtaskPills.forEach((p) => p.classList.toggle('is-pin-target', p === pill));
    linkedPinText.innerHTML = `
      <span class="linked-pin-tag">${task.done ? t('✓ 已完成', '✓ Done') : t('📌 下一步', '📌 Next')} · ${escapeHtml(task.label)}</span>
      <span class="linked-pin-desc">${escapeHtml(task.action)}</span>
    `;
    if (linkedTimerBtn) {
      if (task.showTimer) {
        linkedTimerBtn.hidden = false;
        linkedTimerBtn.textContent = `${task.timerLabel || t('⏱ 开始小组讨论计时', '⏱ Start Team Timer')}${st.boardPhotos?.length ? ` · 📷 ${st.boardPhotos.length}` : ''}`;
      } else {
        linkedTimerBtn.hidden = true;
      }
    }
    requestAnimationFrame(() => positionLinkedPinArrow(pill));
  };

  subtaskPills.forEach((pill) => {
    pill.addEventListener('click', () => {
      const id = pill.dataset.subtaskId || '';
      if (!id || !linkedPinCard) return;
      if (!linkedPinCard.hidden && focusedSubtaskId === id) {
        linkedPinCard.hidden = true;
        focusedSubtaskId = '';
        subtaskPills.forEach((p) => p.classList.remove('is-pin-target'));
        return;
      }
      syncLinkedPinToSubtask(id);
    });
  });

  appEl.querySelector('#btn-close-linked-pin')?.addEventListener('click', () => {
    if (!linkedPinCard) return;
    linkedPinCard.hidden = true;
    focusedSubtaskId = '';
    subtaskPills.forEach((p) => p.classList.remove('is-pin-target'));
  });

  if (showPinByDefault && initialPinTask) {
    const initPill = subtaskPills.find((p) => p.dataset.subtaskId === initialPinTask.id) || subtaskPills[0] || null;
    requestAnimationFrame(() => positionLinkedPinArrow(initPill));
  }
  if (taskDockEl && typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => {
      if (!focusedSubtaskId || !linkedPinCard || linkedPinCard.hidden) return;
      const pill = subtaskPills.find((p) => p.dataset.subtaskId === focusedSubtaskId) || null;
      positionLinkedPinArrow(pill);
    });
    ro.observe(taskDockEl);
  }
  appEl.querySelector('#btn-voice-replay-top')?.addEventListener('click', () => {
    playStepOpeningVoice(idx);
  });
  appEl.querySelector('#btn-voice-mute-toggle')?.addEventListener('click', () => {
    autoSpeakReplies = !autoSpeakReplies;
    if (!autoSpeakReplies) {
      voiceController.stopSpeaking();
    }
    showToast(
      autoSpeakReplies
        ? t('已开启引导师语音播报', 'Facilitator voice replies ON')
        : t('已静音引导师语音播报', 'Facilitator voice replies muted'),
      'ok'
    );
    render();
  });
  appEl.querySelector('#btn-voice-intro')?.addEventListener('click', () => {
    playStepOpeningVoice(idx);
  });
  appEl.querySelector('#btn-voice-auto-intro')?.addEventListener('click', () => {
    autoIntroVoice = !autoIntroVoice;
    render();
  });
  appEl.querySelector('#btn-voice-speed')?.addEventListener('click', () => {
    facilitatorSpeechSpeed =
      facilitatorSpeechSpeed === 0.92 ? 1.0 : facilitatorSpeechSpeed === 1.0 ? 1.08 : 0.92;
    try {
      localStorage.setItem('aidt_speech_speed_v1', String(facilitatorSpeechSpeed));
    } catch {}
    showToast(
      t(
        `已切换引导师语速为：${facilitatorSpeechSpeed === 0.92 ? '从容 (0.92x)' : facilitatorSpeechSpeed === 1.0 ? '标准 (1.0x)' : '轻快 (1.08x)'}`,
        `Facilitator speech speed: ${facilitatorSpeechSpeed === 0.92 ? 'Calm (0.92x)' : facilitatorSpeechSpeed === 1.0 ? 'Normal (1.0x)' : 'Fast (1.08x)'}`
      ),
      'ok'
    );
    render();
  });
  appEl.querySelector('#btn-voice-stop-speak')?.addEventListener('click', () => {
    voiceController.stopSpeaking();
  });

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
      live = null;
      if (forceCancel || pttCancelled || (!sess && !stream)) {
        stream?.cancel();
        sess?.cancel();
        pttState = 'idle';
        setPttUi('idle');
        return;
      }

      const elapsed = Date.now() - pttStartMs;
      if (elapsed < 250) {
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
          if (!pttBtn.isConnected || failed) return;
          text = confirmed.trim();
        } else if (sess) {
          const { wavBase64 } = await sess.stopAndEncode();
          const data = await api<{ text?: string }>('/api/voice/transcribe', {
            method: 'POST',
            body: JSON.stringify({ audioBase64: wavBase64, lang: isEn() ? 'en' : 'zh' }),
          });
          text = (data?.text || '').trim();
        }
        if (!pttBtn.isConnected) return;
        pttState = 'idle';
        setPttUi('idle');
        if (!text) {
          showToast(t('未识别到清晰语音，请靠近麦克风重试', 'No clear speech detected — please try again'), 'warn');
          return;
        }
        const liveInput = appEl.querySelector('#chat-input') as HTMLTextAreaElement | null;
        if (liveInput) {
          const existing = liveInput.value.trim();
          liveInput.value = existing ? `${existing} ${text}` : text;
          await submitStepMessage(idx, liveInput, { fromVoice: true });
        }
      } catch (err) {
        pttState = 'idle';
        setPttUi('idle');
        showToast((err as Error).message || t('语音识别失败，请重试', 'Voice transcription failed'), 'error');
      }
    };

    const startHold = async (ev: PointerEvent) => {
      if (busy || pttState === 'transcribing') return;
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
      voiceController.stopSpeaking();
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
        if (!pttHolding && !pttLocked) {
          sess.cancel();
          return;
        }
        pttSession = sess;
      } catch (err) {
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
  }

  const input = appEl.querySelector('#chat-input') as HTMLTextAreaElement;
  const sendBtn = appEl.querySelector('#btn-send') as HTMLButtonElement;
  const composerImgInput = appEl.querySelector('#composer-image-input') as HTMLInputElement | null;

  const stageComposerImageFiles = async (files: File[]) => {
    if (busy) return;
    const maxImgs = getMaxComposerImages();
    if (maxImgs <= 0) {
      showToast(
        t(
          '当前模型不支持识图，请在右上角切换至 Qwen3.5 4B / 9B 等多模态模型后再添加图片附件。',
          'Active model is text-only. Switch to Qwen3.5 4B/9B to attach images.'
        ),
        'warn',
        4000
      );
      return;
    }
    const MAX_COMPOSER_TOTAL = 24;
    const existing = getComposerImages(idx);
    const remaining = MAX_COMPOSER_TOTAL - existing.length;
    if (remaining <= 0) {
      showToast(
        t(`单条消息最多可添加 ${MAX_COMPOSER_TOTAL} 张图片附件。`, `Up to ${MAX_COMPOSER_TOTAL} images per message.`),
        'warn'
      );
      return;
    }
    const isImgFile = (f: File) =>
      (f.type && f.type.startsWith('image/')) || /\.(png|jpe?g|webp|gif|bmp|heic|heif|tiff?)$/i.test(f.name || '');
    const allImgs = files.filter(isImgFile);
    if (!allImgs.length) {
      if (files.length) showToast(t('请拖入图片文件（JPG / PNG / WebP / HEIC）', 'Please drop image files'), 'warn');
      return;
    }
    const validFiles = allImgs.slice(0, remaining);
    if (allImgs.length > remaining) {
      showToast(
        t(`已保留前 ${remaining} 张图片（单次最多 ${MAX_COMPOSER_TOTAL} 张）。`, `Kept first ${remaining} image(s) (max ${MAX_COMPOSER_TOTAL}).`),
        'warn'
      );
    }
    for (const file of validFiles) {
      try {
        const dataUrl = await compressImageFileToDataUrl(file);
        if (!dataUrl) continue;
        const cur = getComposerImages(idx);
        if (cur.length >= MAX_COMPOSER_TOTAL) break;
        pendingComposerImages.set(idx, [
          ...cur,
          { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name: file.name || t(`图片${cur.length + 1}.jpg`, `image-${cur.length + 1}.jpg`), dataUrl },
        ]);
      } catch {
        showToast(t(`读取图片「${file.name}」失败，已跳过`, `Failed to read "${file.name}"`), 'warn');
      }
    }
    const afterCount = getComposerImages(idx).length;
    if (afterCount > maxImgs) {
      const batches = Math.ceil(afterCount / maxImgs);
      showToast(
        t(
          `已添加 ${afterCount} 张图片，发送后将自动分 ${batches} 批识别（每批 ${maxImgs} 张）`,
          `Attached ${afterCount} images — will auto-process in ${batches} batches (${maxImgs}/batch)`
        ),
        'ok',
        4000
      );
    }
    render();
  };

  appEl.querySelectorAll<HTMLButtonElement>('.btn-remove-staged-img').forEach((btn) => {
    btn.addEventListener('click', () => {
      const imgId = btn.dataset.imgId;
      pendingComposerImages.set(
        idx,
        getComposerImages(idx).filter((x) => x.id !== imgId)
      );
      render();
    });
  });

  composerImgInput?.addEventListener('change', () => {
    const list = composerImgInput.files ? Array.from(composerImgInput.files) : [];
    if (list.length) void stageComposerImageFiles(list);
    composerImgInput.value = '';
  });
  input?.addEventListener('paste', (ev) => {
    const items = ev.clipboardData?.items;
    if (!items) return;
    const imgFiles: File[] = [];
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) imgFiles.push(f);
      }
    }
    if (imgFiles.length) {
      ev.preventDefault();
      void stageComposerImageFiles(imgFiles);
    }
  });
  const composerEl = appEl.querySelector('#chat-composer') as HTMLElement | null;
  if (composerEl) {
    let compDragDepth = 0;
    const hasFiles = (ev: DragEvent) =>
      Boolean(ev.dataTransfer?.types && (Array.from(ev.dataTransfer.types).includes('Files') || ev.dataTransfer.files?.length));
    composerEl.addEventListener('dragenter', (ev) => {
      if (!hasFiles(ev)) return;
      ev.preventDefault();
      ev.stopPropagation();
      compDragDepth += 1;
      composerEl.classList.add('is-dragover');
    });
    composerEl.addEventListener('dragover', (ev) => {
      if (!hasFiles(ev)) return;
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'copy';
      composerEl.classList.add('is-dragover');
    });
    composerEl.addEventListener('dragleave', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      compDragDepth = Math.max(0, compDragDepth - 1);
      if (compDragDepth === 0) composerEl.classList.remove('is-dragover');
    });
    composerEl.addEventListener('drop', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      compDragDepth = 0;
      composerEl.classList.remove('is-dragover');
      const list = ev.dataTransfer?.files ? Array.from(ev.dataTransfer.files) : [];
      if (list.length) {
        void stageComposerImageFiles(list);
      }
    });
  }

  // Disable composer in Step 04 only during pure button-selection phases (vote/ready), NOT in 'start'!
  if (idx === 3 && !['start', 'sketch', 'scamper', 'usage', 'test'].includes(st.ideas.phase)) {
    input.disabled = true;
    sendBtn.disabled = true;
  } else if (idx === 3 && st.ideas.phase === 'start') {
    input.placeholder = t(
      '直接输入第 1 个创意点子即可开始 Crazy 8s，或点击上方「开始限时速写」…',
      'Type your first idea to start Crazy 8s, or click "Start Timer" above…'
    );
  }

  const audioBtn = appEl.querySelector<HTMLButtonElement>('#btn-composer-audio')!;
  const audioFile = appEl.querySelector<HTMLInputElement>('#composer-audio-input')!;
  const ownerId = workshop.id;
  const isCurrent = () => workshop?.id === ownerId && page === idx;
  if (composerAudioBusy) sendBtn.disabled = true;
  audioBtn.disabled = input.disabled || composerAudioBusy;
  audioBtn.onclick = () => {
    if (pttState === 'idle') audioFile.click();
    else showToast(t('请先结束当前录音', 'Finish the current recording first'), 'warn');
  };
  audioFile.onchange = async () => {
    const file = audioFile.files?.[0];
    audioFile.value = '';
    if (!file || busy || composerAudioBusy || pttState !== 'idle' || !isCurrent() || input.disabled) return;
    composerAudioBusy = true;
    render();
    try {
      const text = await transcribeAudioFile(file);
      // Status updates can replace the composer, so use the current draft, never the old DOM.
      const draft = appEl.querySelector<HTMLTextAreaElement>('#chat-input');
      if (!isCurrent() || !draft || draft.dataset.step !== String(idx)) return;
      draft.value = draft.value.trim() ? `${draft.value.trim()}\n${text}` : text;
      draft.dispatchEvent(new Event('input'));
      showToast(t('录音已转写，请核对后发送。', 'Audio transcribed. Review before sending.'));
    } catch (err) {
      if (isCurrent()) showToast((err as Error).message, 'error');
    } finally {
      composerAudioBusy = false;
      render();
    }
  };

  const send = () => submitStepMessage(idx, input);
  sendBtn.addEventListener('click', send);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      send();
    }
  });

  appEl.querySelector('#btn-confirm-step')?.addEventListener('click', async () => {
    if (!workshop || busy || !stageCanConfirm(idx, st) || st.confirmed) return;
    if (dirtyCard) {
      showToast(t('请先保存右侧模板修改', 'Please save edits on the artifact card first'), 'warn');
      return;
    }
    busy = true;
    renderTopbar();
    try {
      const cardList = meta.cardIndexes.map((cardIndex) => ({
        index: cardIndex,
        html: workshop!.artifacts.saved[cardIndex] || materializeCard(workshop!, idx, cardIndex),
      }));
      const res = await api<{ workshop: Workshop }>(`/api/workshops/${workshop.id}/steps/${idx}/action`, {
        method: 'POST',
        body: JSON.stringify({ action: 'confirm_step', artifacts: cardList }),
      });
      workshop = res.workshop;
    } finally {
      busy = false;
      renderTopbar();
      render();
    }
  });

  appEl.querySelector('#btn-next-step')?.addEventListener('click', () => go(idx < 5 ? idx + 1 : 7));
  appEl.querySelector('#btn-back-home')?.addEventListener('click', () => go(-1));

  if (savedIndexes.length) mountArtifactIframes();

  const conv = appEl.querySelector('#conversation') as HTMLElement;
  const convSig = `${idx}:${st.notes?.length || 0}:${pendingUserMessage ? 1 : 0}`;
  if (shouldScrollConvToBottom) {
    conv.scrollTop = conv.scrollHeight;
  } else if (!prevScroll) {
    // On first entry to a step: stay at top for Prototype Studio or when there are no chat replies yet so headers are never clipped
    conv.scrollTop = idx === 4 || (st.notes?.length || 0) === 0 ? 0 : conv.scrollHeight;
  } else {
    conv.scrollTop = prevScroll.top;
  }
  shouldScrollConvToBottom = false;
  conv.dataset.sig = convSig;
  if (prevArtifactScroll !== null) {
    const newArtifactEl = appEl.querySelector('.artifact-panel') as HTMLElement | null;
    if (newArtifactEl) newArtifactEl.scrollTop = prevArtifactScroll;
  }
}

// Prevent accidental Finder/browser file drops from navigating away in macOS WKWebView
window.addEventListener('dragover', (ev) => {
  if (ev.dataTransfer?.types?.includes('Files')) ev.preventDefault();
});
window.addEventListener('drop', (ev) => {
  if (ev.dataTransfer?.types?.includes('Files')) ev.preventDefault();
});

// Reusable inline text + voice iteration panel for regenerating/iterating options across all steps
const iterDraftByKey = new Map<string, string>();
let activeIterSpeechStop: (() => Promise<boolean>) | null = null;

function createOptionIterationPanel(opts: {
  draftKey: string;
  title?: string;
  placeholder: string;
  buttonLabel: string;
  submitTriggers?: (HTMLButtonElement | null)[];
  disabled?: boolean;
  onSubmit: (feedback: string) => void | Promise<unknown>;
}): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'iter-panel';

  if (opts.title) {
    const head = document.createElement('div');
    head.className = 'iter-panel-head';
    head.textContent = opts.title;
    wrap.append(head);
  }

  const ta = document.createElement('textarea');
  ta.className = 'iter-textarea';
  ta.rows = 2;
  ta.placeholder = opts.placeholder;
  ta.value = iterDraftByKey.get(opts.draftKey) || '';
  ta.disabled = Boolean(opts.disabled);
  ta.addEventListener('input', () => {
    iterDraftByKey.set(opts.draftKey, ta.value);
  });

  const actions = document.createElement('div');
  actions.className = 'iter-actions';

  const micBtn = document.createElement('button');
  micBtn.type = 'button';
  micBtn.className = 'iter-mic-btn';
  micBtn.textContent = t('🎙 语音输入想法', '🎙 Voice Input');
  micBtn.disabled = Boolean(opts.disabled);

  let localRec = false;
  let liveHandle: LiveRecorderHandle | null = null;
  let draining: Promise<boolean> | null = null;
  let recordingError = '';
  const ownerId = workshop?.id;
  const step = page;
  const current = () => wrap.isConnected && workshop?.id === ownerId && page === step;
  const preview = document.createElement('div');
  preview.className = 'iter-panel-head';
  preview.setAttribute('role', 'status');

  const stopLocalSpeech = (): Promise<boolean> => {
    // Stop, submit and switching recorders must all wait on the same last segment.
    if (!localRec) return draining ?? Promise.resolve(true);
    localRec = false;
    micBtn.disabled = true;
    micBtn.textContent = t('⏳ 转写中…', '⏳ Transcribing…');
    const h = liveHandle;
    liveHandle = null;
    draining = Promise.resolve().then(() => h?.stop()).catch(() => {
      recordingError ||= t('录音转写中断，请重试', 'Transcription interrupted. Please retry.');
    }).then(() => {
      if (activeIterSpeechStop === stopLocalSpeech) activeIterSpeechStop = null;
      draining = null;
      preview.remove();
      micBtn.classList.remove('is-recording');
      micBtn.disabled = Boolean(opts.disabled);
      micBtn.style.minWidth = '';
      micBtn.textContent = t('🎙 语音输入想法', '🎙 Voice Input');
      if (recordingError && current()) showToast(recordingError, 'error');
      return !recordingError;
    });
    return draining;
  };

  micBtn.addEventListener('click', async () => {
    if (localRec) {
      void stopLocalSpeech();
      return;
    }
    const previous = activeIterSpeechStop;
    if (previous) {
      micBtn.disabled = true;
      await previous();
      micBtn.disabled = false;
      if (!current() || activeIterSpeechStop || busy) return;
    }
    voiceController.stopSpeaking();
    if (voiceController.isActive()) voiceController.stop();

    recordingError = '';
    localRec = true;
    activeIterSpeechStop = stopLocalSpeech;
    micBtn.classList.add('is-recording');
    lockButtonWidth(micBtn, [
      t('⏹ 停止录音 · 识别中', '⏹ Stop · Listening'),
      `⏹ ${t('停止录音', 'Stop')} · ${t('录音中', 'Recording')}`,
      `⏹ ${t('停止录音', 'Stop')} · ${t('转写中…', 'Transcribing…')}`,
      t('🎙 语音输入想法', '🎙 Voice Input'),
    ]);
    micBtn.textContent = t('⏹ 停止录音 · 识别中', '⏹ Stop · Listening');
    liveHandle = startSenseVoiceLiveRecorder({
      owner: micBtn,
      onPartial: text => {
        if (!current()) return;
        preview.textContent = text;
        if (!text) preview.remove();
        else if (!preview.isConnected) wrap.insertBefore(preview, actions);
      },
      onText: (chunk) => {
        const clean = chunk.trim();
        if (!clean || !current()) return;
        preview.remove();
        ta.value = [ta.value.trim(), clean].filter(Boolean).join(' ');
        iterDraftByKey.set(opts.draftKey, ta.value);
      },
      onStatus: (stMsg) => {
        if (localRec) {
          micBtn.textContent = `⏹ ${t('停止录音', 'Stop')} · ${stMsg}`;
        }
      },
      onError: (errMsg) => {
        recordingError = errMsg || t('无法启动语音录音，请检查麦克风权限或点击右上角测麦克风', 'Unable to start voice recording');
        if (localRec) void stopLocalSpeech();
      },
      onDrainError: message => { recordingError = message; },
    });
  });

  const submitBtn = document.createElement('button');
  submitBtn.type = 'button';
  submitBtn.className = 'primary';
  submitBtn.textContent = opts.buttonLabel;
  submitBtn.disabled = Boolean(opts.disabled);
  for (const trigger of opts.submitTriggers ?? []) trigger?.addEventListener('click', () => submitBtn.click());
  submitBtn.addEventListener('click', async () => {
    if (localRec || draining) {
      submitBtn.disabled = true;
      const complete = await stopLocalSpeech();
      submitBtn.disabled = false;
      if (!complete || !current() || busy) return;
    }
    const feedback = ta.value.trim();
    iterDraftByKey.delete(opts.draftKey);
    void opts.onSubmit(feedback);
  });

  const recordingInput = createRecordingInputs(
    () => !busy && workshop?.id === ownerId && page === step, [submitBtn]
  );
  actions.append(micBtn, recordingInput(ta, opts.title || t('补充意见', 'Feedback'), micBtn), submitBtn);
  if (hasWorkspaceHost()) micBtn.after(microphoneMenu());
  wrap.append(ta, actions);
  return wrap;
}

function renderStepGuideCards(container: HTMLElement, idx: number, st: StepState) {
  if (!workshop) return;

  // Step 01: Candidate propositions OR locked chosen proposition banner
  if (idx === 0 && st.chosen && st.ready) {
    const chosenBox = document.createElement('div');
    chosenBox.className = 'card-box';
    chosenBox.style.cssText = 'border-color:#b5e3d4;background:#ecf8f4';
    chosenBox.innerHTML = `<strong style="color:#0a7a61">${t('✓ 已选定本轮命题', '✓ Chosen Proposition')}</strong><p style="margin:6px 0 0;font-weight:600">${escapeHtml(st.chosen)}</p>`;
    if (!st.confirmed && st.candidates?.length) {
      const reBtn = document.createElement('button');
      reBtn.type = 'button';
      reBtn.style.marginTop = '8px';
      reBtn.textContent = t('🔄 重新选择其他候选命题', '🔄 Pick Another Proposition');
      reBtn.disabled = busy;
      reBtn.onclick = () => runStepAction(0, { action: 'rechoose_topic' }, []);
      chosenBox.append(reBtn);
    }
    container.append(chosenBox);
  }
  if (idx === 0 && st.candidates && !st.ready) {
    st.candidates.forEach((topic, i) => {
      const box = document.createElement('div');
      box.className = 'card-box';
      box.innerHTML = `<p><strong>${t(`候选命题 ${i + 1}：`, `Candidate Proposition ${i + 1}: `)}</strong>${escapeHtml(topic)}</p>`;
      const btn = document.createElement('button');
      btn.className = 'primary';
      btn.dataset.pickCandidate = String(i);
      btn.textContent = t(`选用命题 ${i + 1}`, `Choose Option ${i + 1}`);
      btn.disabled = busy;
      btn.onclick = async () => {
        await runStepAction(0, { action: 'choose_topic', index: i }, [0]);
      };
      box.append(btn);
      container.append(box);
    });
    const tip = document.createElement('div');
    tip.className = 'card-box';
    tip.innerHTML = `<strong>${t('迭代与调整三个候选命题', 'Iterate & Refine 3 Propositions')}</strong><p>${t('输入或语音补充新的想法、限定条件或更多上下文，再点击重新生成三个全新选项；也可在下方发送「自拟命题：……」。', 'Type or speak new ideas/context below, then regenerate 3 refined options — or write your own in chat.')}</p>`;
    tip.append(
      createOptionIterationPanel({
        draftKey: `step0-cand-${workshop?.id || ''}`,
        placeholder: t('输入或语音说出新的想法、侧重点或限制条件（留空则结合上方最近消息重新生成）…', 'Type or speak new ideas, focus, or constraints…'),
        buttonLabel: t('🔄 重新生成三个候选命题', '🔄 Regenerate 3 Options'),
        disabled: busy,
        onSubmit: (feedback) => runStepAction(0, { action: 'regenerate_candidates', feedback }, []),
      })
    );
    container.append(tip);
  }

  // Step 02: Progressive Guided Flow for Beginners
  // Phase 1 (!st.ready): ONLY guide the user to create & confirm Interview Guide (2-1). Hide later stages completely.
  // Phase 2 (st.ready): Multi-Participant Interview Workspace — create multiple interviewees, record/upload audio/text,
  //                     build 1 Discovery Card per interviewee (Quote + 🪄 Magic Wand Hint, Student Observation, Photo),
  //                     display ALL Discovery Cards on the right, and confirm directly into Step 03!
  if (idx === 1) {
    if (!st.ready) {
      if (st.guideDraft) {
        const box = document.createElement('div');
        box.className = 'card-box';
        box.innerHTML = `
          <strong>${t(`第 1 步 · 核对并确认访谈提纲（V${Number(st.guideVersion) || 1}）`, `Step 1 · Review & Confirm Interview Guide (V${Number(st.guideVersion) || 1})`)}</strong>
          <p style="margin:4px 0 8px;font-size:12.5px;color:var(--muted)">${t('看看这些问题是否适合拿去问真实用户；满意后点下方按钮确认，再开始创建访谈对象。', 'Review these questions first. Once confirmed, you can start creating participants and recording interviews.')}</p>
          <p style="white-space:pre-line"><strong>${t('主要问题', 'Core Questions')}</strong>\n${escapeHtml(numberQuestions(st.guideDraft['主要问题']))}</p>
          <p style="white-space:pre-line"><strong>${t('扩展问题', 'Follow-up Questions')}</strong>\n${escapeHtml(numberQuestions(st.guideDraft['扩展问题']))}</p>
        `;
        const btn = document.createElement('button');
        btn.dataset.confirmGuide = '1';
        btn.className = 'primary';
        btn.textContent = t('✓ 确认访谈提纲（2-1），开始采访用户 →', '✓ Confirm Interview Guide (2-1) & Start Interviews →');
        btn.disabled = busy;
        btn.onclick = async () => {
          step2SubStage = 'interview';
          await runStepAction(1, { action: 'confirm_guide' }, [1]);
        };
        box.append(btn);
        box.append(
          createOptionIterationPanel({
            draftKey: `step1-guide-${workshop?.id || ''}`,
            title: t('💡 想调整问题？补充想法重新迭代', '💡 Want to adjust? Add feedback to refine'),
            placeholder: t('输入或语音补充想追问的方向、受访者背景或调整要求…', 'Type or speak adjustments for the interview guide…'),
            buttonLabel: t('🔄 根据新想法迭代访谈提纲', '🔄 Refine Interview Guide'),
            disabled: busy,
            onSubmit: (feedback) => runStepAction(1, { action: 'regenerate_interview_guide', feedback }, [1]),
          })
        );
        container.append(box);
      } else {
        const tip = document.createElement('div');
        tip.className = 'card-box';
        tip.innerHTML = `
          <strong>${t('第 1 步 · 先一起定一份访谈提纲', 'Step 1 · Draft Your Interview Guide First')}</strong>
          <p style="margin:6px 0 0">${t('不用担心没有访谈经验！请在下方输入框告诉我<strong>你们打算采访哪类用户</strong>、<strong>最想了解什么</strong>（或点击顶部「⏱ 5 分钟小组讨论」），我会先帮你们生成一份访谈提纲。', 'Tell me below <strong>who you want to interview</strong> and <strong>what you want to learn</strong> (or start the 5-min team discussion above) to generate your Interview Guide.')}</p>
        `;
        container.append(tip);
      }
    } else {
      // Phase 2: Interview Guide confirmed! Show Multi-Participant Manager + Active Participant Workspace
      const list =
        st.interviews && st.interviews.length > 0
          ? st.interviews
          : [
              {
                id: st.activeInterviewId || 'int-1',
                index: 1,
                interviewee: st.fields['访谈对象'] || t('受访者 1', 'Participant 1'),
                transcript: st.interviewTranscript || '',
                quoteOptions: st.interviewQuotes || [],
                selectedQuote: st.fields['一句原话'] || '',
                context: st.fields['当时情境'] || '',
                behavior: st.fields['观察到的行为'] || '',
                photoDataUrl: st.discoveryPhoto || '',
              },
            ];
      const activeId = st.activeInterviewId || list[0]?.id || 'int-1';
      const activeRec = list.find((r) => r.id === activeId) || list[0];
      const ownerId = workshop.id;
      const tKey = `s2-transcript-${ownerId}-${activeId}`;
      const inCurrentInterview = () => workshop?.id === ownerId &&
        (workshop.steps[1].activeInterviewId || list[0]?.id) === activeId;
      const switchInterview = async (action: 'select_interview' | 'add_interview', interviewId?: string) => {
        if (interviewRecording) stopInterviewRecording(false);
        await step2Stopping;
        if (!inCurrentInterview() || busy) return;
        if (transcriptWrites.has(tKey) && !await persistInterviewDraft(fieldDrafts[tKey] ?? '', true)) return;
        if (inCurrentInterview()) await runStepAction(1, { action, interviewId }, [2]);
      };
      const isRecComplete = (r: typeof activeRec) =>
        Boolean(r.selectedQuote?.trim() && (r.behavior?.trim() || r.context?.trim()));
      const completedCount = list.filter(isRecComplete).length;

      // 1) Prominent Multi-Participant Switcher & Creator Card
      const mgrBox = document.createElement('div');
      mgrBox.className = 'card-box';
      mgrBox.style.cssText = 'border-color:#d6d0c4;background:#faf8f4';

      const mgrHeader = document.createElement('div');
      mgrHeader.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px';
      mgrHeader.innerHTML = `
        <div>
          <strong style="font-size:14px">${t(`👥 访谈对象列表（已建 ${list.length} 位 · 已完成 ${completedCount} 张用户发现卡）`, `👥 Participants (${list.length} created · ${completedCount} Discovery Cards done)`)}</strong>
          <div style="font-size:12px;color:var(--muted);margin-top:2px">${t('每位受访者可独立录音/上传资料，并制作 1 张专属用户发现卡（右侧全部展示）。', 'Each participant gets their own recording/upload & 1 Discovery Card shown on the right.')}</div>
        </div>
      `;
      const addBtn = document.createElement('button');
      addBtn.id = 'btn-add-interviewee';
      addBtn.type = 'button';
      addBtn.className = 'primary';
      addBtn.style.cssText = 'font-size:12.5px;padding:6px 12px;border-radius:999px;flex-shrink:0';
      addBtn.disabled = busy;
      addBtn.textContent = t('+ 新建访谈对象', '+ Add Participant');
      addBtn.onclick = () => switchInterview('add_interview');
      mgrHeader.append(addBtn);
      mgrBox.append(mgrHeader);

      const pillRow = document.createElement('div');
      pillRow.style.cssText = 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:10px';
      list.forEach((rec, i) => {
        const isAct = rec.id === activeId;
        const done = isRecComplete(rec);
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = isAct ? 'accent' : 'ghost';
        pill.style.cssText = `font-size:12.5px;padding:5px 11px;border-radius:999px;${isAct ? 'font-weight:700' : ''}`;
        pill.disabled = busy;
        pill.textContent = `👤 ${rec.interviewee || t(`受访者 ${i + 1}`, `Participant ${i + 1}`)}${done ? ' ✓' : ''}`;
        pill.onclick = () => {
          if (!isAct) void switchInterview('select_interview', rec.id);
        };
        pillRow.append(pill);
      });
      mgrBox.append(pillRow);

      // Active participant name & delete row
      const metaRow = document.createElement('div');
      metaRow.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding-top:8px;border-top:1px dashed var(--border)';
      const nameLbl = document.createElement('span');
      nameLbl.style.cssText = 'font-size:12px;font-weight:600;color:var(--muted)';
      nameLbl.textContent = t('当前受访者称呼：', 'Participant Name:');
      const nameInput = document.createElement('input');
      nameInput.id = 's2-participant-name';
      nameInput.type = 'text';
      nameInput.value = activeRec?.interviewee || '';
      nameInput.placeholder = t('例如：王阿姨 · 68岁独居老人 / 李同学 · 大二学生', 'e.g., Alex · 2nd-year student');
      nameInput.style.cssText = 'flex:1;min-width:180px;padding:6px 10px;border:1px solid var(--border);border-radius:8px;font-size:13px;background:#fff';
      const saveNameBtn = document.createElement('button');
      saveNameBtn.type = 'button';
      saveNameBtn.className = 'ghost';
      saveNameBtn.style.cssText = 'font-size:12px;padding:5px 10px';
      saveNameBtn.textContent = t('保存称呼', 'Save Name');
      const commitParticipantName = () => {
        const v = nameInput.value.trim();
        if (v && v !== (activeRec?.interviewee || '').trim()) {
          void runStepAction(1, { action: 'update_interview_meta', interviewId: activeId, interviewee: v }, [2]);
        }
      };
      nameInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commitParticipantName();
        }
      });
      nameInput.addEventListener('change', commitParticipantName);
      saveNameBtn.onclick = () => {
        const v = nameInput.value.trim();
        if (v) void runStepAction(1, { action: 'update_interview_meta', interviewId: activeId, interviewee: v }, [2]);
      };
      metaRow.append(nameLbl, nameInput, saveNameBtn);
      if (list.length > 1) {
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'ghost';
        delBtn.style.cssText = 'font-size:12px;padding:5px 9px;color:#b91c1c';
        delBtn.textContent = t('删除本受访者', 'Delete');
        delBtn.onclick = () => {
          if (interviewRecording) stopInterviewRecording(false);
          void runStepAction(1, { action: 'delete_interview', interviewId: activeId }, [2]);
        };
        metaRow.append(delBtn);
      }
      mgrBox.append(metaRow);
      container.append(mgrBox);

      // 2) Step A for Active Participant: Record / Upload Audio / Upload Text
      const dataBox = document.createElement('div');
      dataBox.className = 'card-box';
      dataBox.innerHTML = `
        <strong>${t(`① 录入「${escapeHtml(activeRec.interviewee || '当前受访者')}」的访谈内容`, `① Capture Interview Data for "${escapeHtml(activeRec.interviewee || 'Participant')}"`)}</strong>
        <p style="margin:4px 0 10px;font-size:12.5px;color:var(--muted)">${t('支持 3 种方式：直接在系统里实时录音、上传外部录音文件（自动转文字），或上传/粘贴访谈文本。', 'Choose any of 3 ways: record live in-app, upload an audio recording (auto-transcribed), or upload/paste a text transcript.')}</p>
      `;

      const recControls = document.createElement('div');
      recControls.className = 'actions';
      recControls.style.cssText = 'display:flex;align-items:center;gap:8px;margin:0 0 10px;flex-wrap:wrap';

      const recBtn = document.createElement('button');
      recBtn.id = 'btn-interview-rec';
      recBtn.type = 'button';
      recBtn.className = interviewRecording ? 'accent' : 'primary';
      recBtn.textContent = interviewRecording
        ? t('⏹ 停止录音', '⏹ Stop Recording')
        : t('🎙 现场实时录音', '🎙 Record Live');
      recBtn.disabled = busy || step2AudioUploadBusy || step2DocUploadBusy;

      const audioFileInput = document.createElement('input');
      audioFileInput.type = 'file';
      audioFileInput.accept = AUDIO_FILE_ACCEPT;
      audioFileInput.style.display = 'none';
      const uploadAudioBtn = document.createElement('button');
      uploadAudioBtn.type = 'button';
      uploadAudioBtn.className = 'ghost';
      uploadAudioBtn.disabled = busy || step2AudioUploadBusy || step2DocUploadBusy || interviewRecording;
      uploadAudioBtn.textContent = step2AudioUploadBusy
        ? t('⏳ 正在分段转写录音…', '⏳ Transcribing audio…')
        : t('↑ 上传录音文件', '↑ Upload Audio');
      uploadAudioBtn.onclick = () => audioFileInput.click();

      const textFileInput = document.createElement('input');
      textFileInput.type = 'file';
      textFileInput.accept = '.docx,.doc,.rtf,.txt,.md,.markdown,.csv,.pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword,text/plain';
      textFileInput.style.display = 'none';
      const uploadTextBtn = document.createElement('button');
      uploadTextBtn.type = 'button';
      uploadTextBtn.className = 'ghost';
      uploadTextBtn.disabled = busy || step2AudioUploadBusy || step2DocUploadBusy || interviewRecording;
      uploadTextBtn.textContent = step2DocUploadBusy
        ? t('⏳ 正在解析文档…', '⏳ Extracting text…')
        : t('📄 上传文档 (Word/TXT/PDF)', '📄 Upload Doc (Word/TXT/PDF)');
      uploadTextBtn.onclick = () => textFileInput.click();

      const timerSpan = document.createElement('span');
      timerSpan.id = 'interview-rec-timer';
      timerSpan.style.cssText = 'font-variant-numeric:tabular-nums;font-size:12.5px;font-weight:700;color:var(--accent)';
      timerSpan.textContent = interviewRecording ? formatDuration(interviewRecSeconds) : '';

      const saveBadge = document.createElement('span');
      saveBadge.id = 'interview-save-badge';
      saveBadge.style.cssText = 'font-size:12px;color:var(--ok);margin-left:auto';
      saveBadge.textContent = activeRec.transcript ? t('✓ 已有访谈记录', '✓ Transcript ready') : t('等待录入', 'Ready');

      recControls.append(recBtn, uploadAudioBtn, uploadTextBtn, timerSpan, saveBadge, audioFileInput, textFileInput);
      if (hasWorkspaceHost()) recBtn.after(microphoneMenu());
      dataBox.append(recControls);

      const transcriptTa = document.createElement('textarea');
      transcriptTa.id = 'interview-transcript';
      transcriptTa.dataset.owner = activeId;
      transcriptTa.rows = 4;
      transcriptTa.placeholder = t(
        '点击上方「现场实时录音」或「上传录音/文本文件」，也可以直接在此粘贴或补充访谈对话记录…',
        'Click "Record Live", upload an audio/text file, or paste/type your interview notes here…'
      );
      transcriptTa.style.cssText = 'width:100%;min-height:96px;padding:8px 10px;border:1px solid var(--border);border-radius:8px;resize:vertical;background:#fff;font-size:13px;line-height:1.55';
      const currentTranscript =
        fieldDrafts[tKey] ??
        activeRec.transcript ??
        '';
      transcriptTa.value = currentTranscript;
      transcriptTa.disabled = busy;

      const persistInterviewDraft = (text: string, now = false) => {
        const clean = text.trim();
        const state = transcriptWrites.get(tKey) ?? {};
        transcriptWrites.set(tKey, state);
        if (state.timer !== undefined) window.clearTimeout(state.timer);
        const send = async () => {
          try {
            const res = await api<{ workshop: Workshop }>(`/api/workshops/${ownerId}/steps/1/action`, {
              method: 'POST',
              body: JSON.stringify({ action: 'save_interview_transcript', interviewId: activeId, transcript: clean }),
            });
            const stored = res.workshop?.steps[1]?.interviews?.find(rec => rec.id === activeId);
            if (res.workshop?.id !== ownerId || stored?.transcript?.trim() !== clean) throw new Error('interview_save_failed');
            if (workshop?.id !== ownerId) return true;
            const record = workshop.steps[1].interviews?.find(item => item.id === activeId);
            if (record) record.transcript = clean;
            if (!inCurrentInterview() || fieldDrafts[tKey]?.trim() !== clean) return true;
            if (page === 1 && clean && !interviewRecording && document.getElementById('btn-s2-unlock-discovery') &&
              document.activeElement?.id !== 'interview-transcript') render();
            const badge = document.getElementById('interview-save-badge');
            if (badge) badge.textContent = t('✓ 已保存', '✓ Saved');
            return true;
          } catch {
            showToast(t('访谈记录保存失败，请保留原文并重试。', 'Interview save failed. Keep a copy and retry.'), 'error');
            return false;
          }
        };
        const commit = () => {
          state.timer = undefined;
          // Serialize writes so a slow earlier response cannot win over a later edit.
          const writing = (state.writing ?? Promise.resolve(true)).then(send);
          state.writing = writing;
          void writing.then((saved) => {
            if (saved && state.writing === writing && state.timer === undefined) transcriptWrites.delete(tKey);
          });
          return writing;
        };
        if (now) return commit();
        state.timer = window.setTimeout(commit, 1000);
      };

      const appendTranscript = (text: string) => {
        const ta = inCurrentInterview() ? document.querySelector<HTMLTextAreaElement>('#interview-transcript') : null;
        const prev = (fieldDrafts[tKey] ?? ta?.value ?? activeRec.transcript ?? '').trim();
        const merged = prev ? `${prev}\n${text}` : text;
        fieldDrafts[tKey] = merged;
        if (ta?.dataset.owner === activeId) {
          ta.value = merged;
          ta.scrollTop = ta.scrollHeight;
        }
        return merged;
      };

      transcriptTa.addEventListener('input', () => {
        fieldDrafts[tKey] = transcriptTa.value;
        persistInterviewDraft(transcriptTa.value);
      });
      transcriptTa.addEventListener('blur', () => {
        if (transcriptTa.value.trim() && document.getElementById('btn-s2-unlock-discovery')) {
          window.setTimeout(() => {
            if (transcriptTa.isConnected && !busy && !interviewRecording && !step2AudioUploadBusy) render();
          }, 150);
        }
      });
      dataBox.append(transcriptTa);

      // Upload audio file -> /api/voice/stt (supports MP3/M4A/WAV/AAC/OGG/WebM/FLAC/AMR/MP4, auto-chunked for long recordings!)
      audioFileInput.onchange = async () => {
        const file = audioFileInput.files?.[0];
        audioFileInput.value = '';
        if (!file || step2AudioUploadBusy || !inCurrentInterview()) return;
        step2AudioUploadBusy = true;
        render();
        try {
          const text = await transcribeAudioFile(file);
          if (!inCurrentInterview()) return;
          const saved = await persistInterviewDraft(appendTranscript(text), true);
          if (!saved || !inCurrentInterview()) return;
          showToast(t(`✓ 已完成「${file.name}」转写（共 ${text.length} 字）并填入文本框`, `✓ Transcribed "${file.name}" (${text.length} chars)`), 'ok', 4000);
        } catch (err) {
          showToast((err as Error).message || t('录音文件转写失败', 'Failed to transcribe audio file'), 'error', 5000);
        } finally {
          step2AudioUploadBusy = false;
          render();
        }
      };

      // Upload document file (.docx / .doc / .rtf / .pdf / .txt / .md / .csv)
      textFileInput.onchange = async () => {
        const file = textFileInput.files?.[0];
        textFileInput.value = '';
        if (!file) return;
        const lowerName = file.name.toLowerCase();
        const isPlainText = /\.(txt|md|markdown|csv|log|json)$/i.test(lowerName);
        step2DocUploadBusy = true;
        render();
        try {
          let text = '';
          if (isPlainText) {
            text = (await file.text()).trim();
          } else {
            const dataUrl = await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result || ''));
              reader.onerror = () => reject(new Error(t('读取文档文件失败', 'Failed to read document')));
              reader.readAsDataURL(file);
            });
            const res = await fetch(resolveApiUrl('/api/voice/extract-doc'), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ fileBase64: dataUrl, filename: file.name }),
            });
            if (!res.ok) {
              const errJson = await res.json().catch(() => ({} as any));
              throw new Error(errJson?.error || `HTTP ${res.status}`);
            }
            const docData = (await res.json()) as { text?: string };
            text = String(docData?.text || '').trim();
          }
          if (!text) {
            showToast(t('未能从文档中提取到有效文字，请确认文档非纯图片扫描件', 'No readable text found in document'), 'warn', 4000);
            return;
          }
          const saved = await persistInterviewDraft(appendTranscript(text), true);
          if (!saved || !inCurrentInterview()) return;
          showToast(t(`✓ 已导入文档「${file.name}」（共 ${text.length} 字）`, `✓ Imported "${file.name}" (${text.length} chars)`), 'ok', 4000);
        } catch (err) {
          showToast((err as Error).message || t('文档解析失败，请另存为 Word(.docx) 或 TXT 重试', 'Failed to parse document'), 'error', 5000);
        } finally {
          step2DocUploadBusy = false;
          render();
        }
      };

      // Live SenseVoice recording button (non-hanging AudioContext + offline STT!)
      recBtn.onclick = () => {
        if (interviewRecording) {
          stopInterviewRecording(true);
          render();
          return;
        }
        voiceController.stopSpeaking();
        if (voiceController.isActive()) voiceController.stop();

        interviewRecording = true;
        interviewRecSeconds = 0;
        recBtn.textContent = t('⏹ 停止录音', '⏹ Stop Recording');
        recBtn.className = 'accent';
        timerSpan.textContent = '00:00';
        saveBadge.textContent = t('录音中', 'Recording');
        if (interviewRecTimerId !== null) clearInterval(interviewRecTimerId);
        interviewRecTimerId = window.setInterval(() => {
          interviewRecSeconds += 1;
          const el = document.getElementById('interview-rec-timer');
          if (el) el.textContent = formatDuration(interviewRecSeconds);
        }, 1000);

        step2LiveRecorder = startSenseVoiceLiveRecorder({
          owner: recBtn,
          onText: (chunk) => {
            persistInterviewDraft(appendTranscript(chunk));
          },
          onStatus: (msg) => {
            const badge = document.getElementById('interview-save-badge');
            if (badge && interviewRecording) badge.textContent = msg;
          },
          onError: (msg) => {
            stopInterviewRecording(true);
            showToast(msg, 'error');
            render();
          },
        });
      };

      container.append(dataBox);

      // 3) Step B for Active Participant: Progressive disclosure — ONLY show Discovery Card inputs
      // after interview notes have been captured (or user explicitly clicks to fill from offline notes).
      const hasInterviewCapture = Boolean(
        (fieldDrafts[tKey] ?? activeRec.transcript ?? '').trim() ||
          (fieldDrafts[`s2-quote-${activeId}`] ?? activeRec.selectedQuote ?? '').trim() ||
          (fieldDrafts[`s2-obs-${activeId}`] ?? activeRec.behavior ?? activeRec.context ?? '').trim() ||
          activeRec.photoDataUrl ||
          step2DiscoveryUnlockedIds.has(activeId)
      );

      if (!hasInterviewCapture) {
        const nextGateBox = document.createElement('div');
        nextGateBox.className = 'card-box';
        nextGateBox.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;background:#faf8f4;border-style:dashed';
        nextGateBox.innerHTML = `<span style="font-size:12.5px;color:var(--muted)">${t('完成上方录音或访谈记录后，将自动展开「② 制作用户发现卡」。', 'Once you record or paste interview notes above, "② Build Discovery Card" will appear automatically.')}</span>`;
        const unlockBtn = document.createElement('button');
        unlockBtn.id = 'btn-s2-unlock-discovery';
        unlockBtn.type = 'button';
        unlockBtn.className = 'ghost';
        unlockBtn.style.cssText = 'font-size:12px;padding:5px 10px';
        unlockBtn.textContent = t('已有线下笔记，直接制作发现卡 →', 'Have offline notes? Open Discovery Card →');
        unlockBtn.onclick = () => {
          step2DiscoveryUnlockedIds.add(activeId);
          render();
        };
        nextGateBox.append(unlockBtn);
        container.append(nextGateBox);
      } else {
      const cardBox = document.createElement('div');
      cardBox.className = 'card-box';
      cardBox.innerHTML = `
        <strong>${t(`② 制作「${escapeHtml(activeRec.interviewee || '当前受访者')}」的用户发现卡（每场访谈 1 张）`, `② Build Discovery Card for "${escapeHtml(activeRec.interviewee || 'Participant')}" (1 per interview)`)}</strong>
        <p style="margin:4px 0 10px;font-size:12.5px;color:var(--muted)">${t('填完下面 3 项并点击保存，右侧「人物发现卡」会立即展示这张卡片。', 'Fill in the 3 fields below and save — the Discovery Card panel on the right updates immediately.')}</p>
      `;

      // Field 1: User Quote + 🪄 Magic Wand Hint Button
      const quoteSec = document.createElement('div');
      quoteSec.style.cssText = 'margin-bottom:12px';
      const quoteHead = document.createElement('div');
      quoteHead.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:4px';
      quoteHead.innerHTML = `<label for="s2-quote-input" style="font-size:12.5px;font-weight:700;color:var(--ink)">${t('1. 用户引言（最打动你的一句受访者原话）', '1. User Quote (Most revealing quote)')}</label>`;

      const magicBtn = document.createElement('button');
      magicBtn.id = 'btn-s2-magic-quote';
      magicBtn.type = 'button';
      magicBtn.className = 'ghost';
      magicBtn.style.cssText = 'font-size:12px;padding:4px 10px;border-color:#e5b567;background:#fffbeb;color:#92400e;font-weight:600';
      magicBtn.disabled = busy || step2MagicBusy;
      magicBtn.textContent = step2MagicBusy
        ? t('🪄 AI 正在分析访谈…', '🪄 Analyzing interview…')
        : t('🪄 魔法棒 · AI 帮我挑一句并解释', '🪄 Magic Wand · AI Pick & Explain');
      quoteHead.append(magicBtn);
      quoteSec.append(quoteHead);
      if (step2MagicBusy) {
        const notice = document.createElement('small');
        notice.setAttribute('role', 'status');
        notice.textContent = t(
          '正在分析访谈，分析结束后即可上传引言和观察录音。',
          'You can upload quote and observation recordings once the interview analysis finishes.'
        );
        quoteSec.append(notice);
      }

      const quoteKey = `s2-quote-${activeId}`;
      const quoteTa = document.createElement('textarea');
      quoteTa.id = 's2-quote-input';
      quoteTa.rows = 2;
      quoteTa.placeholder = t('由你手工输入受访者说过的最关键的一句话（不知道怎么挑时，点右上角「🪄 魔法棒」获取启发提示）…', 'Type the most revealing quote from your interviewee (or click 🪄 Magic Wand for an AI hint)…');
      quoteTa.style.cssText = 'width:100%;padding:8px 10px;border:1px solid var(--border);border-radius:8px;resize:vertical;background:#fff;font-size:13px';
      quoteTa.value = fieldDrafts[quoteKey] ?? activeRec.selectedQuote ?? '';
      quoteTa.disabled = busy;
      quoteTa.addEventListener('input', () => {
        fieldDrafts[quoteKey] = quoteTa.value;
      });
      quoteSec.append(quoteTa);

      // Render Magic Wand AI Hint Box if available for this participant
      const existingHint = step2QuoteHintById.get(activeId);
      if (existingHint) {
        const hintCard = document.createElement('div');
        hintCard.style.cssText = 'margin-top:8px;padding:10px 12px;background:#fffbeb;border:1px solid #fcd34d;border-radius:8px;font-size:12.5px;line-height:1.55';
        hintCard.innerHTML = `
          <div style="font-weight:700;color:#92400e;margin-bottom:4px">🪄 ${t('原话建议（请核对后再采用）', 'Suggested excerpt')}</div>
          <div style="padding:6px 10px;background:#fff;border-left:3px solid #d97706;border-radius:4px;margin-bottom:6px;color:var(--ink)">「${escapeHtml(existingHint.quote)}」</div>
          <div style="color:#78350f"><strong>${t('为什么是这一句：', 'Why this quote matters: ')}</strong>${escapeHtml(existingHint.reason)}</div>
        `;
        const hintBtns = document.createElement('div');
        hintBtns.style.cssText = 'margin-top:8px;display:flex;gap:8px;align-items:center';
        const adoptBtn = document.createElement('button');
        adoptBtn.type = 'button';
        adoptBtn.className = 'ghost';
        adoptBtn.style.cssText = 'font-size:12px;padding:4px 10px;background:#fff;border-color:#d97706;color:#92400e';
        adoptBtn.textContent = t('填入引言框（可继续修改）', 'Use Quote (Editable)');
        adoptBtn.onclick = () => {
          quoteTa.value = existingHint.quote;
          fieldDrafts[quoteKey] = existingHint.quote;
          quoteTa.focus();
        };
        const dismissBtn = document.createElement('button');
        dismissBtn.type = 'button';
        dismissBtn.className = 'ghost';
        dismissBtn.style.cssText = 'font-size:11.5px;padding:4px 8px;color:var(--muted)';
        dismissBtn.textContent = t('收起提示', 'Dismiss');
        dismissBtn.onclick = () => {
          step2QuoteHintById.delete(activeId);
          render();
        };
        hintBtns.append(adoptBtn, dismissBtn);
        hintCard.append(hintBtns);
        quoteSec.append(hintCard);
      }

      magicBtn.onclick = async () => {
        if (!workshop) return;
        const tr = transcriptTa.value.trim();
        if (!tr) {
          showToast(t('请先在上方录音、上传录音文件或输入访谈内容，再点魔法棒！', 'Please record or enter interview text above before using Magic Wand.'), 'warn');
          transcriptTa.focus();
          return;
        }
        step2MagicBusy = true;
        render();
        try {
          const res = await api<{ ok: boolean; quote: string; reason: string; aiPowered: boolean }>(
            `/api/workshops/${workshop.id}/steps/1/action`,
            {
              method: 'POST',
              body: JSON.stringify({
                action: 'suggest_quote_hint',
                transcript: tr,
                interviewee: nameInput.value.trim() || activeRec.interviewee,
                engine: currentEnginePayload(),
              }),
            }
          );
          if (res?.quote) {
            step2QuoteHintById.set(activeId, {
              quote: res.quote,
              reason: res.reason || '',
              aiPowered: Boolean(res.aiPowered),
            });
          }
        } catch (err) {
          showToast((err as Error).message || t('魔法棒提示获取失败，请重试', 'Failed to get AI hint'), 'error');
        } finally {
          step2MagicBusy = false;
          render();
        }
      };
      cardBox.append(quoteSec);

      // Field 2: Student's Observation behind the quote
      const obsKey = `s2-obs-${activeId}`;
      const obsSec = document.createElement('div');
      obsSec.style.cssText = 'margin-bottom:12px';
      obsSec.innerHTML = `<label for="s2-obs-input" style="display:block;font-size:12.5px;font-weight:700;color:var(--ink);margin-bottom:4px">${t('2. 学生的观察（这句引言背后你观察到了什么？）', '2. Your Observation (What did you notice behind this quote?)')}</label>`;
      const obsTa = document.createElement('textarea');
      obsTa.id = 's2-obs-input';
      obsTa.rows = 3;
      obsTa.placeholder = t(
        '例如：说到这里时他皱起眉头、反复滑动手机屏幕找入口，说明界面层级太深让他产生明显焦虑…',
        'e.g., They frowned and swiped repeatedly looking for the button, showing clear frustration with hidden menus…'
      );
      obsTa.style.cssText = 'width:100%;padding:8px 10px;border:1px solid var(--border);border-radius:8px;resize:vertical;background:#fff;font-size:13px';
      obsTa.value = fieldDrafts[obsKey] ?? activeRec.behavior ?? activeRec.context ?? '';
      obsTa.disabled = busy;
      obsTa.addEventListener('input', () => {
        fieldDrafts[obsKey] = obsTa.value;
      });
      obsSec.append(obsTa);
      cardBox.append(obsSec);

      // Field 3: Upload 1 Field Photo (Click or Drag & Drop)
      const photoSec = document.createElement('div');
      photoSec.style.cssText = 'margin-bottom:12px';
      photoSec.innerHTML = `<div style="font-size:12.5px;font-weight:700;color:var(--ink);margin-bottom:6px">${t('3. 上传现场照片（1 张，可拖拽或点击选择）', '3. Field Photo (1 photo · drag & drop or click)')}</div>`;

      const photoDrop = document.createElement('div');
      photoDrop.style.cssText = 'border:1.5px dashed var(--border);border-radius:10px;padding:12px;background:#faf8f4;display:flex;align-items:center;gap:12px;flex-wrap:wrap;cursor:pointer;transition:border-color .15s,background .15s';
      const photoInput = document.createElement('input');
      photoInput.type = 'file';
      photoInput.accept = 'image/*,.heic,.heif';
      photoInput.style.display = 'none';

      const handlePhotoFile = async (file: File) => {
        try {
          const savedQuote = quoteTa.value;
          const savedObs = obsTa.value;
          fieldDrafts[quoteKey] = savedQuote;
          fieldDrafts[obsKey] = savedObs;
          const dataUrl = await compressImageToDataUrl(file, 1400);
          if (!inCurrentInterview()) return;
          await runStepAction(
            1,
            { action: 'upload_discovery_photo', interviewId: activeId, dataUrl, quote: savedQuote, observation: savedObs },
            [2]
          );
        } catch (err) {
          showToast((err as Error).message || t('图片处理失败，请重试', 'Failed to process image'), 'error');
        }
      };

      photoInput.onchange = () => {
        const f = photoInput.files?.[0];
        photoInput.value = '';
        if (f) void handlePhotoFile(f);
      };
      photoDrop.onclick = () => {
        if (!busy) photoInput.click();
      };
      photoDrop.addEventListener('dragover', (e) => {
        e.preventDefault();
        photoDrop.style.borderColor = 'var(--accent)';
        photoDrop.style.background = '#fff7ed';
      });
      photoDrop.addEventListener('dragleave', () => {
        photoDrop.style.borderColor = 'var(--border)';
        photoDrop.style.background = '#faf8f4';
      });
      photoDrop.addEventListener('drop', (e) => {
        e.preventDefault();
        photoDrop.style.borderColor = 'var(--border)';
        photoDrop.style.background = '#faf8f4';
        const f = e.dataTransfer?.files?.[0];
        if (f && f.type.startsWith('image/')) void handlePhotoFile(f);
      });

      if (activeRec.photoDataUrl) {
        const thumb = document.createElement('img');
        thumb.src = activeRec.photoDataUrl;
        thumb.alt = t('现场照片', 'Field photo');
        thumb.style.cssText = 'height:72px;width:auto;max-width:130px;object-fit:cover;border-radius:6px;border:1px solid var(--border)';
        const tipSpan = document.createElement('span');
        tipSpan.style.cssText = 'font-size:12.5px;color:var(--ok);font-weight:600;flex:1;min-width:140px';
        tipSpan.textContent = t('✓ 已上传照片（点击或拖入新图片可更换）', '✓ Photo uploaded (click or drop to replace)');
        const delPhotoBtn = document.createElement('button');
        delPhotoBtn.id = 'btn-s2-delete-photo';
        delPhotoBtn.type = 'button';
        delPhotoBtn.className = 'ghost';
        delPhotoBtn.style.cssText = 'font-size:12px;padding:4px 10px;color:#b91c1c;border-color:#fca5a5;background:#fff';
        delPhotoBtn.disabled = busy;
        delPhotoBtn.textContent = t('🗑 删除照片', '🗑 Delete Photo');
        delPhotoBtn.onclick = (e) => {
          e.stopPropagation();
          void runStepAction(1, { action: 'delete_discovery_photo', interviewId: activeId }, [2]);
        };
        photoDrop.append(thumb, tipSpan, delPhotoBtn);
      } else {
        const emptySpan = document.createElement('span');
        emptySpan.style.cssText = 'font-size:12.5px;color:var(--muted)';
        emptySpan.textContent = t('📷 点击选择照片，或将现场照片拖拽到此框内（支持 JPG / PNG / WebP）', '📷 Click or drag & drop a field photo here (JPG / PNG / WebP)');
        photoDrop.append(emptySpan);
      }
      photoSec.append(photoDrop, photoInput);
      cardBox.append(photoSec);

      // Save Discovery Card button
      const saveRow = document.createElement('div');
      saveRow.className = 'actions';
      saveRow.style.cssText = 'margin:0;display:flex;align-items:center;gap:10px;flex-wrap:wrap';
      const saveCardBtn = document.createElement('button');
      saveCardBtn.id = 'btn-s2-save-discovery';
      saveCardBtn.type = 'button';
      saveCardBtn.className = 'primary';
      saveCardBtn.disabled = busy || interviewRecording || step2AudioUploadBusy || step2DocUploadBusy;
      // Quote analysis rebuilds this card on completion, invalidating any open file picker.
      const recordingInput = createRecordingInputs(
        () => page === 1 && inCurrentInterview() && !busy && !step2MagicBusy &&
          !interviewRecording && !step2AudioUploadBusy && !step2DocUploadBusy,
        [saveCardBtn, magicBtn]
      );
      quoteHead.append(recordingInput(quoteTa, t('用户引言', 'User Quote')));
      obsSec.insertBefore(recordingInput(obsTa, t('学生的观察', 'Your Observation')), obsTa);
      saveCardBtn.textContent = isRecComplete(activeRec)
        ? t('✓ 更新本受访者发现卡（同步右侧）', '✓ Update Discovery Card')
        : t('✓ 完成并保存本受访者发现卡', '✓ Save This Discovery Card');
      saveCardBtn.onclick = async () => {
        const quote = quoteTa.value.trim();
        const observation = obsTa.value.trim();
        if (!quote) {
          showToast(t('请先填写「用户引言」（不知道怎么选可点右上角 🪄 魔法棒）', 'Please enter a User Quote first (or use 🪄 Magic Wand)'), 'warn');
          quoteTa.focus();
          return;
        }
        if (!observation) {
          showToast(t('请填写「学生的观察」，说明这句引言背后你看到了什么', 'Please enter your Observation behind this quote'), 'warn');
          obsTa.focus();
          return;
        }
        await step2Stopping;
        if (!inCurrentInterview()) return;
        selectedCard = 2; // Automatically show the right-hand Discovery Cards panel!
        const saved = await runStepAction(
          1,
          {
            action: 'save_discovery_card',
            interviewId: activeId,
            interviewee: nameInput.value.trim() || activeRec.interviewee,
            quote,
            observation,
            transcript: (fieldDrafts[tKey] ?? transcriptTa.value).trim(),
          },
          [2]
        );
        if (saved) {
          delete fieldDrafts[quoteKey];
          delete fieldDrafts[obsKey];
        }
      };
      saveRow.append(saveCardBtn);

      if (completedCount > 0) {
        const nextTip = document.createElement('span');
        nextTip.style.cssText = 'font-size:12px;color:var(--ok);font-weight:600';
        nextTip.textContent = t(
          `右侧已展示全部 ${completedCount} 张用户发现卡 · 无需挑选，可直接点下方「确认本步成果」进入第 03 步`,
          `${completedCount} Discovery Card(s) ready on the right · Confirm below to proceed to Step 03`
        );
        saveRow.append(nextTip);
      }
      cardBox.append(saveRow);
      container.append(cardBox);
      }
    }
  }

  // Step 03: Strictly Progressive 2-Stage Flow:
  //   Stage 3A (!isHmwStage): ALL user personas displayed flat with inline portrait (AI generate / upload / delete)
  //                           and a SINGLE "✨ 迭代此画像" button per card — NO premature selection, NO HMW yet!
  //   Stage 3B (isHmwStage):  After user confirms personas, advance to How Might We (HMW) problem definition!
  if (idx === 2) {
    const candidates = st.personaCandidates || [];
    const step2InterviewCount = (workshop?.steps?.[1]?.interviews || []).length;
    const isHmwStage = Boolean(st.personaConfirmed || st.hmwChoice || st.confirmed);

    if (!isHmwStage) {
      const multiBox = document.createElement('div');
      multiBox.className = 'card-box';
      multiBox.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px">
          <strong>${t(`第 1 步 · 综合与完善用户画像（当前 ${candidates.length} 位）`, `Step 1 · Synthesize & Refine User Personas (${candidates.length})`)}</strong>
          <span style="font-size:12px;color:var(--muted)">${step2InterviewCount > 0 ? t(`已关联第 02 步 ${step2InterviewCount} 场访谈`, `Linked to ${step2InterviewCount} interview(s)`) : t('结合前序调研证据自动综合', 'Synthesized from research evidence')}</span>
        </div>
        <p style="margin-bottom:10px;font-size:12.5px;color:var(--muted)">${t('所有用户画像全部平铺展示，每张卡片内可直接生成/上传头像并点击「迭代此画像」打磨细节；确认用户画像后再进入 HMW 问题定义。', 'All personas are displayed side-by-side. Generate/upload portraits or iterate each card directly, then confirm personas to unlock HMW.')}</p>
      `;

      const genRow = document.createElement('div');
      genRow.className = 'actions';
      genRow.style.margin = '0 0 12px';
      if (candidates.length > 0) {
        const missingPhotos = candidates.filter((p) => !(p.photoDataUrl || (p.id === st.activePersonaId ? st.personaPhoto || '' : '')));
        if (missingPhotos.length > 0) {
          const batchPhotoBtn = document.createElement('button');
          batchPhotoBtn.type = 'button';
          batchPhotoBtn.className = 'primary';
          batchPhotoBtn.disabled = busy || step3PortraitBusy;
          batchPhotoBtn.textContent = step3PortraitBusy
            ? t('🎨 正在生成画像肖像…', '🎨 Generating Portraits…')
            : t(`🎨 一键生成全部画像肖像（${missingPhotos.length} 张）`, `🎨 Generate All Portraits (${missingPhotos.length})`);
          batchPhotoBtn.onclick = async () => {
            if (step3PortraitBusy || busy) return;
            step3PortraitBusy = true;
            let okCount = 0;
            try {
              for (const item of missingPhotos) {
                step3PortraitBusyId = item.id;
                render();
                try {
                  const res = await api<{ workshop: Workshop }>(`/api/workshops/${workshop!.id}/steps/2/action`, {
                    method: 'POST',
                    body: JSON.stringify({
                      action: 'generate_persona_photo',
                      personaId: item.id,
                      engine: currentEnginePayload(),
                    }),
                  });
                  workshop = res.workshop;
                  okCount++;
                } catch (err) {
                  showToast((err as Error).message || t(`「${item.name}」肖像生成失败`, `Portrait failed for ${item.name}`), 'warn', 4000);
                }
              }
              await syncMaterializedArtifacts(2, [3]);
              if (okCount > 0) {
                showToast(t(`✓ 已为 ${okCount} 位用户画像生成肖像`, `✓ Generated ${okCount} persona portrait(s)`), 'ok');
              }
            } finally {
              step3PortraitBusy = false;
              step3PortraitBusyId = null;
              render();
            }
          };
          genRow.append(batchPhotoBtn);
        }
      }
      personaGeneration.render(multiBox, genRow);

      if (candidates.length > 0) {
        const grid = document.createElement('div');
        grid.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fill,minmax(275px,1fr));gap:12px;margin-bottom:14px';

        candidates.forEach((p, i) => {
          const cardPhoto = p.photoDataUrl || (p.id === st.activePersonaId ? st.personaPhoto || '' : '');
          const isPhotoBusy = step3PortraitBusy && step3PortraitBusyId === p.id;
          const isIterOpen = step3IteratingPersonaId === p.id;
          const pKey = `${workshop?.id || ''}:${p.id}`;

          const card = document.createElement('div');
          card.style.cssText = 'border:1px solid var(--border);background:#fff;border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:8px;box-shadow:0 1px 3px rgba(0,0,0,0.03)';

          // Top header: Portrait thumbnail + Name/Role
          const headRow = document.createElement('div');
          headRow.style.cssText = 'display:flex;gap:10px;align-items:flex-start';

          const avatarBox = document.createElement('div');
          avatarBox.style.cssText = 'width:72px;height:72px;border-radius:10px;overflow:hidden;border:1px solid var(--border);background:#faf8f4;display:flex;align-items:center;justify-content:center;flex-shrink:0';
          if (cardPhoto) {
            avatarBox.innerHTML = `<img src="${escapeHtml(cardPhoto)}" alt="${escapeHtml(p.name)}" style="width:100%;height:100%;object-fit:cover;object-position:center 20%;display:block" />`;
          } else {
            avatarBox.innerHTML = `<span style="font-size:11px;color:var(--muted);text-align:center;padding:4px">${isPhotoBusy ? t('🎨 生成中…', 'Generating…') : t('👤 待生图', 'No Photo')}</span>`;
          }

          const headMeta = document.createElement('div');
          headMeta.style.cssText = 'flex:1;min-width:0';
          headMeta.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:3px">
              <strong style="font-size:13.5px;color:var(--ink);line-height:1.3">${escapeHtml(p.name || t(`用户画像 ${i + 1}`, `Persona ${i + 1}`))}</strong>
              <span style="font-size:10.5px;padding:1px 7px;border-radius:999px;background:#f3f1ec;color:var(--muted);flex-shrink:0">V${Number(p.version) || 1}</span>
            </div>
            <div style="font-size:11.5px;color:var(--muted);margin-bottom:6px">👤 ${escapeHtml(p.role || '—')}</div>
          `;

          // Inline portrait controls right inside each persona card
          const photoBtns = document.createElement('div');
          photoBtns.style.cssText = 'display:flex;gap:5px;flex-wrap:wrap;align-items:center';

          const aiImgBtn = document.createElement('button');
          aiImgBtn.type = 'button';
          aiImgBtn.className = 'ghost';
          aiImgBtn.style.cssText = 'font-size:11px;padding:3px 7px';
          aiImgBtn.disabled = busy || step3PortraitBusy;
          aiImgBtn.textContent = isPhotoBusy ? t('⏳ 生成中…', '⏳…') : t('🎨 AI生图', '🎨 AI Photo');
          aiImgBtn.onclick = async () => {
            if (!workshop) return;
            step3PortraitBusy = true;
            step3PortraitBusyId = p.id;
            render();
            try {
              const res = await api<{ workshop: Workshop }>(`/api/workshops/${workshop.id}/steps/2/action`, {
                method: 'POST',
                body: JSON.stringify({
                  action: 'generate_persona_photo',
                  personaId: p.id,
                  engine: currentEnginePayload(),
                }),
              });
              workshop = res.workshop;
              await syncMaterializedArtifacts(2, [3]);
              showToast(t(`✓ 已为「${p.name}」生成中国人写实肖像并同步右侧`, `✓ Generated portrait for "${p.name}"`), 'ok');
            } catch (err) {
              showToast((err as Error).message || t('AI 生成肖像失败，可手工上传照片', 'AI portrait failed; try uploading a photo'), 'warn', 4500);
            } finally {
              step3PortraitBusy = false;
              step3PortraitBusyId = null;
              render();
            }
          };

          const upInput = document.createElement('input');
          upInput.type = 'file';
          upInput.accept = 'image/*,.heic,.heif';
          upInput.style.display = 'none';
          const upBtn = document.createElement('button');
          upBtn.type = 'button';
          upBtn.className = 'ghost';
          upBtn.style.cssText = 'font-size:11px;padding:3px 7px';
          upBtn.disabled = busy || step3PortraitBusy;
          upBtn.textContent = t('📷 上传', '📷 Upload');
          upBtn.onclick = () => upInput.click();
          upInput.onchange = async () => {
            const f = upInput.files?.[0];
            upInput.value = '';
            if (!f) return;
            try {
              const dataUrl = await compressImageToDataUrl(f, 1024);
              await runStepAction(2, { action: 'upload_persona_photo', personaId: p.id, dataUrl }, [3]);
              showToast(t(`✓ 已更新「${p.name}」肖像并同步右侧`, `✓ Updated photo for "${p.name}"`), 'ok');
            } catch (err) {
              showToast((err as Error).message || t('上传照片失败', 'Failed to upload photo'), 'error');
            }
          };

          photoBtns.append(aiImgBtn, upBtn, upInput);
          if (cardPhoto) {
            const delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'ghost';
            delBtn.style.cssText = 'font-size:11px;padding:3px 6px;color:#b91c1c;border-color:#fca5a5';
            delBtn.disabled = busy || step3PortraitBusy;
            delBtn.title = t('删除照片', 'Delete photo');
            delBtn.textContent = '🗑';
            delBtn.onclick = async () => {
              autoPersonaPhotoAttempted.add(pKey);
              await runStepAction(2, { action: 'delete_persona_photo', personaId: p.id }, [3]);
              showToast(t('✓ 已清空照片', '✓ Photo cleared'), 'ok');
            };
            photoBtns.append(delBtn);
          }

          headMeta.append(photoBtns);
          headRow.append(avatarBox, headMeta);
          card.append(headRow);

          // Persona summary & key attributes
          const bodyDiv = document.createElement('div');
          bodyDiv.style.cssText = 'font-size:12px;line-height:1.5;color:var(--ink);display:flex;flex-direction:column;gap:4px;flex:1';
          bodyDiv.innerHTML = `
            <p style="margin:0;color:#2c2a27">${escapeHtml(p.summary || '')}</p>
            <div style="font-size:11.5px;color:#3f3c38"><b>${t('核心需求：', 'Need: ')}</b>${escapeHtml(p.coreNeed || '—')}</div>
            <div style="font-size:11.5px;color:#3f3c38"><b>${t('典型场景：', 'Context: ')}</b>${escapeHtml(p.scene || '—')}</div>
            <div style="font-size:11.5px;color:#3f3c38"><b>${t('核心阻碍：', 'Barrier: ')}</b>${escapeHtml(p.barrier || '—')}</div>
          `;
          card.append(bodyDiv);

          // SINGLE action button per persona card: "✨ 迭代此画像"
          const iterToggleBtn = document.createElement('button');
          iterToggleBtn.type = 'button';
          iterToggleBtn.className = isIterOpen ? 'accent' : 'ghost';
          iterToggleBtn.style.cssText = 'width:100%;font-size:12.5px;padding:6px 10px;font-weight:600';
          iterToggleBtn.disabled = busy;
          iterToggleBtn.textContent = isIterOpen ? t('收起迭代面板', 'Close Iteration') : t('✨ 迭代此画像', '✨ Iterate Persona');
          iterToggleBtn.onclick = () => {
            step3IteratingPersonaId = isIterOpen ? null : p.id;
            render();
          };
          card.append(iterToggleBtn);

          if (isIterOpen) {
            const iterWrap = document.createElement('div');
            iterWrap.style.cssText = 'margin-top:2px;padding-top:8px;border-top:1px dashed var(--border)';
            iterWrap.append(
              createOptionIterationPanel({
                draftKey: `step2-persona-${workshop?.id || ''}-${p.id}`,
                title: t(`针对「${p.name}」补充语音或文字修改意见`, `Feedback for "${p.name}"`),
                placeholder: t('语音或输入想修改的年龄、职业、痛点、场景或需求…', 'Speak or type adjustments to this persona…'),
                buttonLabel: t('✓ 确认迭代更新', '✓ Apply Iteration'),
                disabled: busy,
                onSubmit: async (feedback) => {
                  await runStepAction(2, { action: 'iterate_single_persona', personaId: p.id, feedback }, [3]);
                  step3IteratingPersonaId = null;
                  render();
                },
              })
            );
            card.append(iterWrap);
          }

          grid.append(card);
        });
        multiBox.append(grid);

        // Single clear progression CTA at the bottom: Confirm Personas -> Unlock HMW
        const confirmRow = document.createElement('div');
        confirmRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding-top:10px;border-top:1px solid var(--border)';
        const confirmHint = document.createElement('span');
        confirmHint.style.cssText = 'font-size:12px;color:var(--muted)';
        confirmHint.textContent = t('右侧已同步展示全部用户画像卡（3-1）。完善满意后，点击确认进入 HMW 问题定义。', 'All persona cards are synced on the right. Confirm when ready to define HMW.');
        const confirmPersonasBtn = document.createElement('button');
        confirmPersonasBtn.id = 'btn-s3-confirm-personas';
        confirmPersonasBtn.type = 'button';
        confirmPersonasBtn.className = 'primary';
        confirmPersonasBtn.disabled = busy;
        confirmPersonasBtn.textContent = t('✓ 确认用户画像，进入 HMW 问题定义 →', '✓ Confirm Personas & Proceed to HMW →');
        confirmPersonasBtn.onclick = () => void runStepAction(2, { action: 'confirm_personas_stage' }, [3]);
        confirmRow.append(confirmHint, confirmPersonasBtn);
        multiBox.append(confirmRow);
      }
      container.append(multiBox);
    } else {
      // Stage 3B: Personas confirmed! Show compact confirmed summary + HMW Problem Definition UI
      const doneBar = document.createElement('div');
      doneBar.className = 'card-box';
      doneBar.style.cssText = 'background:#f7faf8;border-color:#c6e6d5;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap';
      const namesList = candidates.length > 0 ? candidates.map((c) => c.name).join('、') : (st.personaChosen || t('已确认用户画像', 'Confirmed Personas'));
      doneBar.innerHTML = `
        <div style="font-size:12.5px">
          <strong style="color:var(--ok)">✓ ${t('第 1 步 · 用户画像已确认', 'Step 1 · User Personas Confirmed')}</strong>
          <div style="color:var(--muted);margin-top:2px">${escapeHtml(namesList)}</div>
        </div>
      `;
      if (!st.confirmed) {
        const backBtn = document.createElement('button');
        backBtn.type = 'button';
        backBtn.className = 'ghost';
        backBtn.style.cssText = 'font-size:12px;padding:4px 10px';
        backBtn.disabled = busy;
        backBtn.textContent = t('← 返回修改用户画像', '← Edit Personas');
        backBtn.onclick = () => void runStepAction(2, { action: 'reopen_personas_stage' }, []);
        doneBar.append(backBtn);
      }
      container.append(doneBar);
    }
  }

  // Step 03 Stage 3B ONLY: HMW Problem Definition (never shown before user confirms personas!)
  if (idx === 2 && !st.confirmed && (st.personaConfirmed || st.hmwChoice)) {
    if (st.personaChosen || st.personaConfirmed) {
      const box = document.createElement('div');
      box.className = 'card-box';
      const hmwPreview = isEn()
        ? `How might we help [${escapeHtml(st.fields['目标用户'] || '…')}] in [${escapeHtml(st.fields['具体场景'] || '…')}] overcome [${escapeHtml(st.fields['核心阻碍'] || '…')}] to achieve [${escapeHtml(st.fields['期望结果'] || '…')}]?`
        : `我们如何帮助【${escapeHtml(st.fields['目标用户'] || '…')}】在【${escapeHtml(st.fields['具体场景'] || '…')}】克服【${escapeHtml(st.fields['核心阻碍'] || '…')}】，从而【${escapeHtml(st.fields['期望结果'] || '…')}】？`;
      box.innerHTML = `<strong>${t('第 2 步 · 定义 HMW（我们如何能够……）问题', 'Step 2 · Define HMW Statement')}</strong><p>${t('请围绕已确认的用户画像，在下方输入框发送一条「我们如何能够……」原稿，可从 3 个改写版本中选择，也可保留原稿。', 'Share your "How might we..." draft below. Choose one of three open-ended rewrites or keep your draft.')}</p><div style="margin:8px 0 10px;padding:9px 12px;background:var(--surface);border:1px solid var(--border);border-left:3px solid var(--accent);border-radius:8px;font-size:13.5px;line-height:1.6"><small style="display:block;color:var(--muted);margin-bottom:2px">${t('HMW 实时公式参考', 'HMW Formula Reference')}</small>${hmwPreview}</div>`;
      if (st.hmwOriginal) {
        const list = [st.hmwOriginal, ...(st.hmwRewrites || [])];
        list.forEach((text, i) => {
          const row = document.createElement('div');
          row.style.cssText = 'margin:8px 0;padding:8px 10px;background:var(--surface);border-radius:8px';
          row.innerHTML = `<p style="margin:0 0 6px">${escapeHtml(text)}</p>`;
          const b = document.createElement('button');
          b.dataset.pickHmw = String(i);
          b.className = st.hmwChoice === text ? 'primary' : '';
          b.textContent = i === 0 ? t('保留学生原稿', 'Keep Original Draft') : t(`选用改写 ${i}`, `Use Rewrite ${i}`);
          b.onclick = () => runStepAction(2, { action: 'choose_hmw', text }, [4]);
          row.append(b);
          box.append(row);
        });
        box.append(
          createOptionIterationPanel({
            draftKey: `step2-hmw-${workshop?.id || ''}`,
            title: t('💡 补充新想法并迭代三个 HMW 选项', '💡 Add New Ideas & Iterate 3 HMW Options'),
            placeholder: t('输入或语音补充希望强化的切入角度、约束或更具体的用户诉求…', 'Type or speak new angles, constraints, or user goals…'),
            buttonLabel: t('🔄 重新生成三个 HMW 改写选项', '🔄 Regenerate 3 HMW Options'),
            disabled: busy,
            onSubmit: (feedback) => runStepAction(2, { action: 'regenerate_hmw', feedback }, []),
          })
        );
      }
      if (st.hmwChoice) {
        const chosenP = document.createElement('p');
        chosenP.style.cssText = 'color:var(--ok);font-weight:600';
        chosenP.textContent = t('✓ 已选 HMW：', '✓ Selected HMW: ') + st.hmwChoice;
        box.append(chosenP);
      }
      container.append(box);
    }
  }

  // Step 04: Focused 3-Round Ideation (① Crazy 8s -> ② 30-Min Brainstorm -> ③ Optional SCAMPER -> ④ Top-3 Convergence)
  if (idx === 3) {
    const flow = st.ideas;
    const sheets = st.crazy8Sheets || [];
    const boardPhotosCount = (st.boardPhotos || []).length;
    const top3 =
      st.top3Cards && st.top3Cards.length >= 3
        ? st.top3Cards.slice(0, 3)
        : [1, 2, 3].map((rank) => ({
            id: `top-${rank}`,
            rank,
            photoDataUrl: '',
            photoName: '',
            rawInput: '',
            title: '',
            source: '',
            description: '',
            usageScenario: '',
            hmwFit: '',
            validationGoal: '',
          }));

    const actLogs = st.activityLogs || [];
    const r1Done = actLogs.some((l) => /第\s*1\s*轮|Crazy\s*8/i.test(l.title || '')) || sheets.length > 0;
    const r2Done = actLogs.some((l) => /第\s*2\s*轮|30\s*分钟|便利贴|IDEO/i.test(l.title || ''));
    const r3Done = actLogs.some((l) => /第\s*3\s*轮|SCAMPER/i.test(l.title || ''));
    const convDone = Boolean(st.selectedTop3Id);

    const stepper = document.createElement('div');
    stepper.className = 'step4-stepper';
    const stages: Array<{ id: typeof step4Stage; label: string; done: boolean }> = [
      { id: 'crazy8', label: t('① Crazy 8s 八宫格', '① Crazy 8s'), done: r1Done },
      { id: 'brainstorm', label: t('② 30分钟集体风暴', '② 30-Min Brainstorm'), done: r2Done },
      { id: 'scamper', label: t('③ SCAMPER（可选）', '③ SCAMPER (Optional)'), done: r3Done },
      { id: 'converge', label: t('④ 投票 Top 3 → 选 1 进原型', '④ Top 3 → Pick 1'), done: convDone },
    ];
    stages.forEach((s) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `step4-stage-pill ${step4Stage === s.id ? 'is-active' : ''}`;
      b.textContent = s.done ? `${s.label} ✓` : s.label;
      b.onclick = () => {
        const enteringConverge = s.id === 'converge' && step4Stage !== 'converge';
        step4Stage = s.id;
        if (enteringConverge && autoSpeakReplies) {
          speakVotingGuide();
        }
        render();
      };
      stepper.append(b);
    });
    container.append(stepper);

    const box = document.createElement('div');
    box.className = 'card-box';

    if (step4Stage === 'crazy8') {
      box.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px">
          <strong>${t('第 1 轮 · Crazy 8s 八宫格速写与分享（共 18 分钟）', 'Round 1 · Crazy 8s Sketching & Sharing (18 Min)')}</strong>
          <button id="btn-print-crazy8" type="button" class="ghost" style="font-size:12px;padding:4px 10px">${t('🖨 打印标准 A4 八宫格纸', '🖨 Print A4 Crazy 8s Sheet')}</button>
        </div>
        <p style="margin-bottom:12px">${t('每人拿一张 A4 纸对折 3 次得到 8 个格子，前 8 分钟静默速写（约 1 分钟 1 格），后 10 分钟轮流分享并贴上白板（自动开启录音），结束后在弹窗内拍照上传并生成本轮核心点子总结。', 'Fold an A4 sheet 3 times into 8 panels. Sketch silently for 8 min (~1 min/panel), then share for 10 min (auto-recording) and post on the whiteboard.')}</p>
        ${
          r1Done
            ? `<div style="padding:10px 12px;background:#ecfdf5;border:1px solid #a7f3d0;border-radius:10px;margin:0 0 12px;font-size:12.5px;color:#065f46;line-height:1.55">
                <strong>✓ ${t('第 1 轮 Crazy 8s 已完成并汇总核心点子（已存档于右侧）！', 'Round 1 Crazy 8s Summarized!')}</strong><br/>
                ${t('请点击下方按钮进入第 2 轮：30 分钟团队白板便利贴头脑风暴。', 'Click below to proceed to Round 2: 30-Min Whiteboard Brainstorming.')}
              </div>`
            : ''
        }
      `;

      const nextRow = document.createElement('div');
      nextRow.className = 'actions';
      if (!r1Done) {
        const recRound1 = document.createElement('button');
        recRound1.type = 'button';
        recRound1.className = 'accent';
        recRound1.style.cssText = 'width:100%;padding:12px 16px;font-size:14px';
        recRound1.textContent = t('🎙 开始第 1 轮 Crazy 8s（8 分钟静默速写 + 10 分钟分享录音）', '🎙 Start Round 1 Crazy 8s (8m Sketch + 10m Share)');
        recRound1.onclick = () => {
          const cfg = getStep4RoundConfig('crazy8');
          launchStepActivityTimer(3, cfg.seconds, false, cfg);
        };
        nextRow.append(recRound1);
      } else {
        const toRound2 = document.createElement('button');
        toRound2.type = 'button';
        toRound2.className = 'primary';
        toRound2.style.cssText = 'flex:1;padding:11px 16px;font-size:14px';
        toRound2.textContent = t('进入第 2 轮：30 分钟白板便利贴风暴 →', 'Next: Round 2 · 30-Min Whiteboard Brainstorm →');
        toRound2.onclick = () => { step4Stage = 'brainstorm'; render(); };
        const recAgain = document.createElement('button');
        recAgain.type = 'button';
        recAgain.className = 'ghost';
        recAgain.textContent = t('补充录音 / 拍照', 'Add Recording / Photo');
        recAgain.onclick = () => {
          const cfg = getStep4RoundConfig('crazy8');
          launchStepActivityTimer(3, cfg.seconds, false, cfg);
        };
        nextRow.append(toRound2, recAgain);
      }
      box.append(nextRow);

      box.querySelector('#btn-print-crazy8')?.addEventListener('click', () => {
        if (!workshop) return;
        void downloadPdfFromHtml(buildCrazy8sPrintableHtml(workshop), t('Crazy-8s-八宫格速写纸.pdf', 'Crazy-8s-Worksheet.pdf'), 'a4-landscape')
          .catch((err: Error) => showToast(err.message, 'error'));
      });
    } else if (step4Stage === 'brainstorm') {
      box.innerHTML = `
        <strong>${t('第 2 轮 · 30 分钟集体头脑风暴（白板便利贴 + IDEO 原则）', 'Round 2 · 30-Min Team Brainstorming (Sticky Notes + IDEO Rules)')}</strong>
        <p>${t('基于第 1 轮 Crazy 8s 创意，在白板上用便利贴自由组合与延伸（第 1 轮报告已保留在右侧）。', 'Build on Round 1 ideas on the whiteboard with sticky notes (Round 1 report is preserved on the right).')}</p>
        <div style="padding:10px 12px;background:#fffbeb;border:1px solid #fde68a;border-radius:10px;margin:8px 0 12px;font-size:12px;line-height:1.6;color:#78350f">
          <strong style="display:block;margin-bottom:4px;color:#92400e">💡 ${t('IDEO 头脑风暴 6 大核心原则', '6 Core IDEO Brainstorming Rules')}</strong>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:4px 12px">
            <span>① <strong>${t('延迟评判', 'Defer judgment')}</strong>：${t('绝不批评或否定', 'Never critique early')}</span>
            <span>② <strong>${t('鼓励狂野点子', 'Wild ideas')}</strong>：${t('越跳脱越有启发', 'Embrace bold ideas')}</span>
            <span>③ <strong>${t('延伸他人点子', 'Build on others')}</strong>：${t('多说“是的，而且…”', 'Say "Yes, and..."')}</span>
            <span>④ <strong>${t('紧扣 HMW', 'Stay focused')}</strong>：${t('始终围绕核心挑战', 'Keep HMW in sight')}</span>
            <span>⑤ <strong>${t('一次只说一个', 'One at a time')}</strong>：${t('倾听每位同伴', 'Listen to everyone')}</span>
            <span>⑥ <strong>${t('追求数量与视觉化', 'Go for quantity')}</strong>：${t('一贴一图贴满白板', '1 idea per sticky')}</span>
          </div>
        </div>
        ${
          r2Done
            ? `<div style="padding:10px 12px;background:#ecfdf5;border:1px solid #a7f3d0;border-radius:10px;margin:0 0 12px;font-size:12.5px;color:#065f46;line-height:1.55">
                <strong>✓ ${t('第 2 轮白板头脑风暴已完成并生成核心点子总结！', 'Round 2 Whiteboard Brainstorm Summarized!')}</strong><br/>
                ${t('请问小组是否需要进入第 3 轮 SCAMPER 深化发散，还是创意已经充足、直接进入线下投票 Top 3？', 'Choose next: expand with Round 3 SCAMPER, or jump directly to Offline Voting Top 3!')}
              </div>`
            : ''
        }
      `;
      const actRow = document.createElement('div');
      actRow.className = 'actions';
      if (!r2Done) {
        const start30Btn = document.createElement('button');
        start30Btn.type = 'button';
        start30Btn.className = 'accent';
        start30Btn.style.cssText = 'width:100%;padding:12px 16px;font-size:14px';
        start30Btn.textContent = t('🎙 开始第 2 轮（30 分钟白板便利贴风暴）', '🎙 Start Round 2 Whiteboard Brainstorm (30 min)');
        start30Btn.onclick = () => {
          const cfg = getStep4RoundConfig('brainstorm');
          launchStepActivityTimer(3, cfg.seconds, false, cfg);
        };
        actRow.append(start30Btn);
      } else {
        const toTop3Btn = document.createElement('button');
        toTop3Btn.type = 'button';
        toTop3Btn.className = 'primary';
        toTop3Btn.style.cssText = 'flex:1;padding:11px 14px;font-size:13.5px';
        toTop3Btn.textContent = t('创意已充足 → 进入线下投票 Top 3 →', 'Ready → Go to Offline Voting Top 3 →');
        toTop3Btn.onclick = () => {
          step4Stage = 'converge';
          if (autoSpeakReplies) {
            speakVotingGuide();
          }
          render();
        };
        const toScamperBtn = document.createElement('button');
        toScamperBtn.type = 'button';
        toScamperBtn.textContent = t('进入第 3 轮 SCAMPER 深化 →', 'Expand with Round 3 SCAMPER →');
        toScamperBtn.onclick = () => { step4Stage = 'scamper'; render(); };
        actRow.append(toTop3Btn, toScamperBtn);
      }
      box.append(actRow);
    } else if (step4Stage === 'scamper') {
      box.innerHTML = `
        <strong>${t('第 3 轮 · SCAMPER 深化发散（10 分钟 · 可选）', 'Round 3 · SCAMPER Idea Expansion (10 Min · Optional)')}</strong>
        <p style="margin-bottom:12px">${t('围绕 SCAMPER 七大维度（替代 / 合并 / 改造 / 修改 / 他用 / 消除 / 重排）升级前两轮高潜力点子。', 'Push your best ideas further across 7 SCAMPER lenses.')}</p>
        ${
          r3Done
            ? `<div style="padding:10px 12px;background:#ecfdf5;border:1px solid #a7f3d0;border-radius:10px;margin:0 0 12px;font-size:12.5px;color:#065f46;line-height:1.55">
                <strong>✓ ${t('第 3 轮 SCAMPER 拓展已完成并汇总核心点子！', 'Round 3 SCAMPER Summarized!')}</strong><br/>
                ${t('请点击下方按钮，投票选出前三名并记录点子。', 'Click below to proceed to Offline Voting Top 3!')}
              </div>`
            : ''
        }
      `;
      const skipRow = document.createElement('div');
      skipRow.className = 'actions';
      if (!r3Done) {
        const recRound3 = document.createElement('button');
        recRound3.type = 'button';
        recRound3.className = 'accent';
        recRound3.style.cssText = 'flex:1;padding:12px 16px;font-size:14px';
        recRound3.textContent = t('🎙 开始第 3 轮 SCAMPER 拓展（10 分钟）', '🎙 Start Round 3 SCAMPER (10 min)');
        recRound3.onclick = () => {
          const cfg = getStep4RoundConfig('scamper');
          launchStepActivityTimer(3, cfg.seconds, false, cfg);
        };
        const goConv = document.createElement('button');
        goConv.type = 'button';
        goConv.className = 'ghost';
        goConv.textContent = t('跳过本轮 → 投票 Top 3', 'Skip → Vote Top 3');
        goConv.onclick = () => {
          step4Stage = 'converge';
          if (autoSpeakReplies) {
            speakVotingGuide();
          }
          render();
        };
        skipRow.append(recRound3, goConv);
      } else {
        const goConv = document.createElement('button');
        goConv.type = 'button';
        goConv.className = 'primary';
        goConv.style.cssText = 'width:100%;padding:12px 16px;font-size:14px';
        goConv.textContent = t('进入第 4 环：线下投票 Top 3 →', 'Next: Stage 4 · Offline Voting Top 3 →');
        goConv.onclick = () => {
          step4Stage = 'converge';
          if (autoSpeakReplies) {
            speakVotingGuide();
          }
          render();
        };
        skipRow.append(goConv);
      }
      box.append(skipRow);

      const scamperHelper = document.createElement('details');
      scamperHelper.style.marginTop = '10px';
      scamperHelper.innerHTML = `<summary style="cursor:pointer;font-size:12px;color:var(--muted)">✨ ${t('可选：让 AI 生成 SCAMPER 启发点子', 'Optional: Ask AI for SCAMPER Inspiration')}</summary>`;
      if (st.ideaProposals && st.ideaProposals.length > 0) {
        const propWrap = document.createElement('div');
        propWrap.style.cssText = 'margin:8px 0;padding:8px 10px;background:var(--surface);border-radius:8px';
        propWrap.innerHTML = st.ideaProposals.map((txt, i) => `<div style="margin:5px 0;font-size:13px"><strong>${i + 1}. </strong>${escapeHtml(txt)}</div>`).join('');
        scamperHelper.append(propWrap);
      }
      scamperHelper.append(
        createOptionIterationPanel({
          draftKey: `step3-ideas-${workshop?.id || ''}`,
          title: t('💡 输入或语音说出想用 SCAMPER 改造的方向', '💡 Type or Speak a SCAMPER Direction'),
          placeholder: t('例如：把现有方案结合邻里互助、或者把实体设备做轻量化改造…', 'e.g., Combine with neighbor volunteers or simplify the hardware…'),
          buttonLabel: t('🔄 生成 3 个 SCAMPER 拓展创意', '🔄 Generate 3 SCAMPER Ideas'),
          disabled: busy,
          onSubmit: (feedback) => runStepAction(3, { action: 'regenerate_idea_suggestions', feedback }, []),
        })
      );
      box.append(scamperHelper);
    } else {
      const combinedPhoto = (st as any).top3CombinedPhoto as { dataUrl?: string; name?: string } | undefined;
      const hasGeneratedTop3 = top3.some((c) => Boolean(c.title || c.description));
      const textVote = st.ideas.requiresVoteNotes;
      const locked = Boolean(textVote && st.confirmed);
      box.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px">
          <strong>${t('第 4 环 · 线下投票选出 Top 3 → 生成 3 张点子卡片 → 挑 1 个进原型', 'Stage 4 · Vote Top 3 → 3 Idea Cards → Pick 1')}</strong>
          <button type="button" class="ghost" id="btn-replay-vote-voice" style="font-size:11.5px;padding:3px 8px">🔊 ${t('语音提醒小组投票', 'Speak Voting Guide')}</button>
        </div>
        <p>${textVote ? t('按投票排名填写 3 条不同的点子，再选择 1 个进行原型制作。照片可选，仅作记录。', 'Enter three different ideas in vote order and pick one to prototype. Photos are saved for reference only.') : t('请小组在线下投票选出票数最多的 3 个最佳点子，把这 3 个点子放在一起拍一张照片上传，AI 将自动识别并生成 3 张独立点子卡片呈现在下方与右侧，挑选 1 个即可进入第 05 步原型制作！', 'Vote offline for your top 3 ideas, place all 3 together and upload 1 photo. AI will generate 3 Idea Cards for you to pick 1 and advance to Step 05.')}</p>
      `;
      box.querySelector('#btn-replay-vote-voice')?.addEventListener('click', () => {
        speakVotingGuide();
      });

      const combinedDrop = document.createElement('div');
      combinedDrop.className = 'activity-upload-dropzone';
      combinedDrop.style.cssText = 'margin:8px 0 12px;padding:14px;border-color:#b91c1c;background:#fff8f8';
      combinedDrop.innerHTML = `
        <input type="file" id="top3-combined-input" accept="image/*,.heic,.heif" class="sr-file-input" />
        ${
          combinedPhoto?.dataUrl
            ? `<div style="display:flex;align-items:center;gap:12px;justify-content:center;flex-wrap:wrap">
                 <img src="${escapeHtml(combinedPhoto.dataUrl)}" alt="Top 3" style="max-height:92px;max-width:180px;object-fit:contain;border-radius:8px;border:1px solid var(--border);background:#fff" />
                 <div style="text-align:left">
                   <strong style="color:#0a7a61;font-size:13px">✓ ${t('已上传 Top 3 最佳点子合照', 'Uploaded Top 3 Combined Photo')}</strong>
                   <div style="font-size:11.5px;color:var(--muted);margin-top:2px">${escapeHtml(combinedPhoto.name || 'Top3合照.jpg')} · ${t('点击或拖拽可替换照片', 'Click or drop to replace')}</div>
                 </div>
               </div>`
            : `<div class="activity-upload-title" style="color:#991b1b">📷 ${t('点击或拖拽上传「Top 3 最佳点子合照」（1 张照片拍下 3 个最佳点子）', 'Click or Drop 1 Combined Photo of Your Top 3 Voted Ideas')}</div>
               <div class="activity-upload-sub">${textVote ? t('可选，照片仅作记录', 'Optional, for reference only') : t('把票数最多的 3 个便利贴/草图摆在一起拍一张即可 · AI 自动拆解为 3 张点子卡片', 'Place your top 3 stickies together in 1 photo · AI automatically extracts 3 Idea Cards')}</div>`
        }
      `;
      const combInput = combinedDrop.querySelector('#top3-combined-input') as HTMLInputElement;
      const handleCombinedFile = async (f: File) => {
        if (!workshop || busy || locked) return;
        const id = workshop.id;
        try {
          const dataUrl = await compressImageFileToDataUrl(f, 1600);
          const res = await api<{ workshop: Workshop }>(`/api/workshops/${id}/steps/3/action`, {
            method: 'POST',
            body: JSON.stringify({ action: 'upload_top3_combined_photo', dataUrl, name: f.name || 'Top3合照.jpg' }),
          });
          if (workshop?.id !== id) return;
          workshop = res.workshop;
          showToast(textVote ? t('✓ 合照已保存。请填写 3 条点子。', '✓ Photo saved. Enter your three ideas.') : t('✓ 已上传 Top 3 合照，点击下方按钮立即生成 3 张点子卡片！', '✓ Uploaded Top 3 photo — click below to generate 3 Idea Cards!'), 'ok');
          render();
        } catch (err) {
          showToast((err as Error).message || t('上传照片失败', 'Photo upload failed'), 'error');
        }
      };
      combinedDrop.addEventListener('click', (ev) => { if (ev.target !== combInput) combInput.click(); });
      combInput.addEventListener('change', () => { const f = combInput.files?.[0]; if (f) void handleCombinedFile(f); combInput.value = ''; });
      combinedDrop.addEventListener('dragover', (ev) => { ev.preventDefault(); combinedDrop.classList.add('is-dragover'); });
      combinedDrop.addEventListener('dragleave', () => combinedDrop.classList.remove('is-dragover'));
      combinedDrop.addEventListener('drop', (ev) => {
        ev.preventDefault();
        combinedDrop.classList.remove('is-dragover');
        const f = ev.dataTransfer?.files?.[0];
        if (f) void handleCombinedFile(f);
      });
      if (locked && combinedPhoto?.dataUrl) {
        const photo = combinedDrop.querySelector('img');
        if (photo) box.append(photo);
      } else if (!locked) box.append(combinedDrop);

      if (!textVote && combinedPhoto?.dataUrl && !hasGeneratedTop3) {
        const quickGenBtn = document.createElement('button');
        quickGenBtn.type = 'button';
        quickGenBtn.className = 'primary';
        quickGenBtn.style.cssText = 'width:100%;margin:0 0 12px;padding:10px 14px;font-size:13.5px';
        quickGenBtn.disabled = busy;
        quickGenBtn.textContent = t('✨ 立即基于这张 Top 3 合照生成 3 张独立点子卡片', '✨ Generate 3 Idea Cards from This Top-3 Photo Now');
        quickGenBtn.onclick = () => {
          const btn = box.querySelector('#btn-gen-top3-cards') as HTMLButtonElement | null;
          btn?.click();
        };
        box.append(quickGenBtn);
      }

      const uploadGrid = document.createElement('div');
      uploadGrid.className = 'top3-grid';
      const rawNoteInputs: HTMLInputElement[] = [];

      top3.forEach((card, i) => {
        const rank = i + 1;
        const slotEl = document.createElement('div');
        slotEl.className = `top3-card ${st.selectedTop3Id === card.id ? 'is-selected' : ''}`;
        slotEl.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
            <strong style="color:var(--accent)">${t(`🏆 线下投票第 ${rank} 名`, `🏆 Offline Top #${rank}`)}</strong>
            ${st.selectedTop3Id === card.id ? `<span style="font-size:11px;font-weight:700;color:#0a7a61;background:#e8f7f1;padding:2px 7px;border-radius:999px">${t('✓ 已选进原型', '✓ Selected')}</span>` : ''}
          </div>
          <div class="top3-photo-zone" data-top3-drop="${rank}">
            <input type="file" class="sr-file-input top3-file-input" accept="image/*,.heic,.heif" />
            ${
              card.photoDataUrl
                ? `<img src="${escapeHtml(card.photoDataUrl)}" alt="Top ${rank}" style="width:100%;height:110px;object-fit:contain;background:#f5f3ee;border-radius:6px;display:block" />`
                : `<div style="font-size:12px;color:var(--muted);padding:16px 8px;text-align:center">${t(`📷 点击或拖入第 ${rank} 名创意照片`, `📷 Click or drop Top #${rank} photo`)}</div>`
            }
          </div>
          <input type="text" class="top3-raw-input" value="${escapeHtml(card.rawInput || card.title || '')}" placeholder="${t(`可选：一句话补充第 ${rank} 名创意要点…`, `Optional: one-line note for Top #${rank}…`)}" style="width:100%;margin-top:6px;padding:6px 8px;border:1px solid var(--border);border-radius:7px;font-size:12.5px" />
        `;

        const zone = slotEl.querySelector('.top3-photo-zone') as HTMLElement;
        const fInput = slotEl.querySelector('.top3-file-input') as HTMLInputElement;
        const rInput = slotEl.querySelector('.top3-raw-input') as HTMLInputElement;
        const draftKey = `s4-idea-${workshop?.id}-${rank}`;
        if (textVote) rInput.placeholder = t(`填写第 ${rank} 名创意要点`, `Enter idea #${rank}`);
        rInput.value = fieldDrafts[draftKey] ?? rInput.value;
        rInput.addEventListener('input', () => { fieldDrafts[draftKey] = rInput.value; });
        rInput.disabled = busy || locked;
        fInput.disabled = busy || locked;
        if (locked && !card.photoDataUrl) zone.hidden = true;
        rawNoteInputs.push(rInput);

        const uploadSlotPhoto = async (file: File) => {
          if (!workshop || busy || locked) return;
          try {
            const dataUrl = await compressImageFileToDataUrl(file, 1400);
            await runStepAction(3, { action: 'upload_top3_photo', rank, dataUrl, name: file.name, rawInput: rInput.value.trim() }, []);
          } catch (err) {
            showToast((err as Error).message || t('上传照片失败', 'Photo upload failed'), 'error');
          }
        };
        zone.addEventListener('click', (ev) => { if (ev.target !== fInput) fInput.click(); });
        fInput.addEventListener('change', () => { if (fInput.files?.[0]) void uploadSlotPhoto(fInput.files[0]); });
        zone.addEventListener('dragover', (ev) => { ev.preventDefault(); zone.classList.add('is-dragover'); });
        zone.addEventListener('dragleave', () => zone.classList.remove('is-dragover'));
        zone.addEventListener('drop', (ev) => {
          ev.preventDefault();
          zone.classList.remove('is-dragover');
          if (ev.dataTransfer?.files?.[0]) void uploadSlotPhoto(ev.dataTransfer.files[0]);
        });

        if (card.title || card.description) {
          const detailsDiv = document.createElement('div');
          detailsDiv.style.cssText = 'margin-top:8px;padding-top:8px;border-top:1px dashed var(--border);font-size:12px;line-height:1.5;display:flex;flex-direction:column;gap:4px';
          detailsDiv.innerHTML = `
            <div><strong style="color:var(--ink)">${escapeHtml(card.title)}</strong></div>
            <div style="color:var(--muted)"><b>${t('来源：', 'Source: ')}</b>${escapeHtml(card.source || '—')}</div>
            <div><b>${t('描述：', 'Idea: ')}</b>${escapeHtml(card.description || '—')}</div>
            <div><b>${t('使用场景：', 'Scenario: ')}</b>${escapeHtml(card.usageScenario || '—')}</div>
            <div style="color:#0a7a61"><b>${t('验证目标：', 'Goal: ')}</b>${escapeHtml(card.validationGoal || '—')}</div>
          `;
          const pickBtn = document.createElement('button');
          pickBtn.type = 'button';
          pickBtn.className = st.selectedTop3Id === card.id ? 'primary' : 'accent';
          pickBtn.style.cssText = 'width:100%;margin-top:8px;font-size:12.5px;padding:7px 10px';
          pickBtn.disabled = busy || (locked && st.selectedTop3Id !== card.id);
          pickBtn.textContent =
            st.selectedTop3Id === card.id
              ? t('✓ 已选定 · 手动进入第 05 步原型制作 →', '✓ Selected · Go to Step 05 Prototyping →')
              : t(`✓ 选定第 ${rank} 名作为最终创意`, `✓ Select #${rank} as Final Idea`);
          pickBtn.onclick = () => selectStep4Idea(card.id);
          detailsDiv.append(pickBtn);
          slotEl.append(detailsDiv);
        }

        uploadGrid.append(slotEl);
      });
      if (hasGeneratedTop3 || textVote) {
        box.append(uploadGrid);
      } else {
        const optSlots = document.createElement('details');
        optSlots.style.marginTop = '10px';
        optSlots.innerHTML = `<summary style="cursor:pointer;font-size:12px;color:var(--muted)">${t('可选：分别上传 3 张单图或补充文字说明', 'Optional: Upload 3 separate photos or notes')}</summary>`;
        optSlots.append(uploadGrid);
        box.append(optSlots);
      }

      const genTop3Row = document.createElement('div');
      genTop3Row.className = 'actions';
      genTop3Row.style.marginTop = '12px';
      if (!textVote && combinedPhoto?.dataUrl && !hasGeneratedTop3) {
        genTop3Row.style.display = 'none';
      }
      const genTop3Btn = document.createElement('button');
      genTop3Btn.type = 'button';
      genTop3Btn.id = 'btn-gen-top3-cards';
      genTop3Btn.className = hasGeneratedTop3 ? 'ghost' : 'primary';
      genTop3Btn.disabled = busy || locked;
      genTop3Btn.hidden = locked;
      genTop3Btn.textContent = hasGeneratedTop3
        ? t('🔄 重新生成 3 张独立创意描述卡', '🔄 Regenerate 3 Idea Concept Cards')
        : textVote ? t('生成 3 张点子卡片', 'Create 3 Idea Cards') : t('✨ AI 优化生成 3 张独立创意描述卡', '✨ AI Polish & Generate 3 Idea Concept Cards');
      genTop3Btn.onclick = async () => {
        if (!workshop || busy) return;
        busy = true;
        renderTopbar();
        render();
        if (!textVote) showToast(t('⏳ 正在根据投票资料和讨论记录生成 3 张创意描述卡…', '⏳ Generating 3 structured Idea Concept Cards…'), 'ok');
        try {
          const done = await apiWithJobPoll<{ workshop: Workshop }>(`/api/workshops/${workshop.id}/steps/3/action`, {
            action: 'generate_top3_idea_cards',
            rawInputs: rawNoteInputs.map((el) => el.value.trim()),
            engine: currentEnginePayload(),
          });
          if (!done.workshop?.steps[3]?.top3Cards?.every(card => card.title) || done.workshop.steps[3].top3Cards.length !== 3) {
            throw new Error(t('未生成 3 张点子卡片，请检查文字说明。', 'Three cards were not generated. Check your notes.'));
          }
          workshop = done.workshop;
          for (const rank of [1, 2, 3]) delete fieldDrafts[`s4-idea-${workshop.id}-${rank}`];
          showToast(t('✓ 已生成 3 张独立创意描述卡，请自主选择 1 个进入第 05 步原型制作！', '✓ Generated 3 Idea Concept Cards! Pick 1 to enter Step 05.'), 'ok');
        } catch (err) {
          showToast((err as Error).message || t('生成创意描述卡失败，请重试', 'Failed to generate Top 3 cards'), 'error');
        } finally {
          busy = false;
          renderTopbar();
          render();
        }
      };
      genTop3Row.append(genTop3Btn);
      box.append(genTop3Row);
    }

    if (step4Stage !== 'converge') {
      const round = step4Stage;
      const upload = document.createElement('button');
      upload.type = 'button';
      upload.className = 'ghost';
      upload.disabled = busy;
      upload.textContent = t('↑ 上传本轮录音', '↑ Upload Round Audio');
      upload.onclick = () => {
        const cfg = getStep4RoundConfig(round);
        launchStepActivityTimer(3, cfg.seconds, false, { ...cfg, startPaused: true });
      };
      box.querySelector(':scope > .actions')?.append(upload);
    }
    container.append(box);
  }

  // Step 05: Guided 4-Step SD Prototype Studio (Scenario -> Style -> SD Generate -> Chat Iterate & Gallery Pick)
  if (idx === 4) {
    const uploadOnly = prototypeRequiresUpload();
    // 4 Prototype Modes (Storyboard / PPT Pitch Deck / 3D Product / UI Interface) — all can be generated multiple times and co-exist on Card 5-1
    const SCENARIOS = [
      { id: 'storyboard', label: t('🎬 Storyboard 故事板', '🎬 Storyboard') },
      { id: '3d-forma', label: t('🧊 3D 实体产品原型', '🧊 3D Product Prototype') },
      { id: 'app', label: t('📱 UI 界面原型', '📱 UI Interface Prototype') },
    ];
    const rawScenario = st.prototypeScenario === 'ppt' || (uploadOnly && st.prototypeScenario === '3d-forma')
      ? 'storyboard' : (st.prototypeScenario || 'storyboard');
    const curScenario =
      rawScenario === '3d-forma'
        ? '3d-forma'
        : rawScenario === 'storyboard'
          ? 'storyboard'
          : rawScenario === 'ppt'
            ? 'ppt'
            : 'app';
    const STYLES =
      curScenario === 'storyboard'
        ? [
            { id: 'illustration', label: t('🖋️ 简化钢笔画（工作坊分镜）', '🖋️ Simplified Pen Ink Drawing') },
            { id: 'photorealistic', label: t('🎬 电影感真实场景', '🎬 Cinematic Real Scene') },
          ]
        : curScenario === 'ppt'
          ? [
              { id: 'modern-deck', label: t('🎯 现代商务科技风（16:9 配图）', '🎯 Modern Keynote Visual') },
              { id: 'editorial-warm', label: t('🎨 温暖人文插画风（16:9 配图）', '🎨 Warm Editorial Illustration') },
            ]
          : [
              { id: 'modern-ui', label: t('✏️ 手绘铅笔概念草图（UI 交互手稿）', '✏️ Graphite Pencil UI Concept Sketch') },
              { id: 'wireframe', label: t('📐 低保真线框流程手稿', '📐 Low-Fi Pencil Wireframe Sketch') },
            ];
    const curStyle =
      curScenario === 'storyboard'
        ? st.prototypeStyle === 'photorealistic'
          ? 'photorealistic'
          : 'illustration'
        : curScenario === 'ppt'
          ? st.pptStyle === 'editorial-warm'
            ? 'editorial-warm'
            : 'modern-deck'
          : st.prototypeStyle === 'wireframe'
            ? 'wireframe'
            : 'modern-ui';
    const gallery = st.prototypeGallery || [];

    // Auto-imported chosen idea banner from Step 04 (or direct-entry hint if started directly at Step 05)
    const s4 = workshop.steps[3];
    const importedIdea = s4?.fields?.['一句话点子'] || (s4?.ideas as any)?.selected || s4?.ideas?.seed || '';
    const importedUsage = s4?.fields?.['使用过程'] || '';
    const importedBanner = document.createElement('div');
    importedBanner.className = 'card-box';
    importedBanner.style.cssText = importedIdea
      ? 'border-color:#b5e3d4;background:#ecf8f4;margin-bottom:10px'
      : 'border-color:#e6dcc3;background:#fffaf0;margin-bottom:10px';
    importedBanner.innerHTML = importedIdea
      ? `<strong style="color:#0a7a61">✨ ${t('已自动导入第 04 步选定创意', 'Auto-Imported Chosen Idea from Step 04')}</strong><p style="margin:5px 0 0;font-weight:600;font-size:13.5px">${escapeHtml(importedIdea)}</p>${importedUsage ? `<small style="display:block;margin-top:4px;color:#4a5a54;line-height:1.45">${escapeHtml(importedUsage.slice(0, 140))}${importedUsage.length > 140 ? '…' : ''}</small>` : ''}`
      : `<strong style="color:#9a6700">💡 ${t('已支持从第 05 步直接开始原型制作', 'Direct Entry to Step 05 Prototyping')}</strong><p style="margin:4px 0 0;font-size:12.5px;color:#665522">${t('你可以直接在此上传手绘草图、录音口述想法或输入原型用途，无需先走完前四步。', 'You can start prototyping right here by uploading sketches, recording voice ideas, or typing your prototype goal.')}</p>`;
    container.append(importedBanner);

    const box = document.createElement('div');
    box.className = 'card-box proto-studio-box';
    const sizeSummary = sdParams.sizePreset === 'auto' ? t('自动尺寸', 'Auto Size') : sdParams.sizePreset;
    const formaVerLabel = (formaStatus.version || '0.4.4').replace(/^forma\s+/i, '');
    const flux2Ready = Boolean(imageStatus.flux2Ready);
    const blocked = drawingBlocked();
    box.innerHTML = uploadOnly
      ? `<strong>${t('原型工作台', 'Prototype Studio')}</strong>
         <p>${t('可在下方输入原型说明，上传界面截图或草图。每次上传 UI 原型都会创建新版本。', 'Upload sketches or UI screenshots. Add notes in the chat below. Uploads to the UI gallery retain earlier versions.')}</p>`
      : `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
        <strong>${curScenario === '3d-forma' ? t('🧊 3D 实体原型共创工作台（AI + Forma + Sand3D）', '🧊 3D Prototype Studio (AI + Forma + Sand3D)') : t('🎨 原型工作台', '🎨 Prototype Studio')}</strong>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          ${
            curScenario === '3d-forma'
              ? `<span class="sd-param-pill tabular-nums">Forma ${escapeHtml(formaVerLabel)} · ${t('Sand3D 11万+ 模型', 'Sand3D 113k+ Models')}</span>`
              : `<span class="sd-param-pill">⚡ FLUX.2 Klein 4B Q4</span>
          <button type="button" class="ghost" id="btn-step5-tune-sd" style="font-size:12px;padding:3px 8px">${t('⚙️ 调参', '⚙️ Tune')}</button>
          <span style="font-size:12px;font-weight:600;color:${flux2Ready ? 'var(--ok)' : 'var(--warn)'}">${drawingStatusLabel()}</span>
          ${drawingSetupActions()}`
          }
        </div>
      </div>
      <p style="margin:6px 0 10px;font-size:13px;color:var(--muted)">
        ${
          curScenario === '3d-forma'
            ? t('支持通过提示词实时检索 HuggingFace Sand3D 11 万+ 参数化模型库并 3D 预览，选中任意模型后 AI 读取其源码推理改造成符合你设计场景的 3D 实体原型，导出 .GLB / 3D 打印 .STL 与四视图蓝图。', 'Search 113k+ live Sand3D models on HuggingFace, preview in 3D, and let AI adapt the real parametric model into your custom GLB / 3D-printable STL prototype.')
            : t('由 FLUX.2 Klein 4B Q4 (stable-diffusion.cpp) 4 步极速生成极简线条故事板与界面原型，支持多轮语音/文字迭代，挑选最满意版本输出至右侧原型卡（5-1）。', 'Powered by FLUX.2 Klein 4B Q4 (stable-diffusion.cpp) for fast 4-step minimalist outline storyboards and UI prototypes. Iterate via voice or text and publish to Card 5-1.')
        }
      </p>
    `;
    if (curScenario === 'storyboard') box.querySelector(':scope > p')?.remove();
    box.querySelector('#btn-step5-tune-sd')?.addEventListener('click', () => {
      drawerOpen = true;
      renderDrawer();
    });
    bindDrawingSetup(box);

    // 0. Stanford d.school Prototype Hypothesis Banner ("Build to Think & Test a Specific Assumption")
    const valGoal =
      st.fields['原型用途']?.trim() ||
      workshop.steps[3]?.fields?.['最想验证什么']?.trim() ||
      workshop.steps[3]?.fields?.['怎么测试']?.trim() ||
      workshop.steps[2]?.hmwChoice?.trim() ||
      '';
    const hypoBar = document.createElement('div');
    hypoBar.className = 'dschool-hypo-bar';
    hypoBar.innerHTML = `
      <div class="dschool-hypo-left">
        <span class="dschool-hypo-pill">🎯 ${t('d.school 原型验证假设', 'd.school Prototype Hypothesis')}</span>
        <span class="dschool-hypo-text">${escapeHtml(valGoal || t('明确本次低保真原型最想让真实用户验证的 1 个核心问题（以做促思，无需追求完美细节）', 'State the 1 core assumption this low-fidelity prototype will test with real users.'))}</span>
      </div>
      <button type="button" class="ghost dschool-hypo-edit" style="font-size:11.5px;padding:3px 9px;white-space:nowrap">${t('✏️ 微调假设', '✏️ Edit')}</button>
    `;
    hypoBar.querySelector('.dschool-hypo-edit')?.addEventListener('click', async () => {
      const nextVal = await showPromptDialog(
        t('设定本轮原型验证假设（原型用途）', 'Edit Prototype Validation Hypothesis'),
        t('斯坦福 d.school 原则：每个原型只聚焦验证 1 个最关键的用户假设。', 'Stanford d.school rule: focus each prototype on testing 1 high-risk user assumption.'),
        valGoal
      );
      if (nextVal !== null) {
        await runStepAction(4, { action: 'update_field', key: '原型用途', value: nextVal.trim() }, [6]);
      }
    });
    box.append(hypoBar);

    // ① Scenario picker
    const secSc = document.createElement('div');
    secSc.style.marginBottom = '10px';
    secSc.innerHTML = `<div class="proto-step-label">${t('① 选择原型场景', '① Prototype Scenario')}</div>`;
    const scChips = document.createElement('div');
    scChips.className = 'proto-studio-chips';
    SCENARIOS.forEach((sc) => {
      if (uploadOnly && sc.id === '3d-forma') return;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = curScenario === sc.id ? 'primary' : '';
      b.textContent = sc.label;
      b.disabled = busy;
      b.onclick = () => {
        const nextStyle =
          sc.id === 'storyboard'
            ? 'illustration'
            : sc.id === 'ppt'
              ? 'modern-deck'
              : sc.id === 'app'
                ? 'modern-ui'
                : curStyle;
        const hasProto = Boolean(
          (st.storyboardFrames && st.storyboardFrames.length > 0) ||
            (st.storyboardGallery && st.storyboardGallery.length > 0) ||
            (st.pptSlides && st.pptSlides.length > 0) ||
            (st.pptGallery && st.pptGallery.length > 0) ||
            (st.forma3dGallery && st.forma3dGallery.length > 0) ||
            (st.prototypeGallery && st.prototypeGallery.length > 0) ||
            st.customPrototypeImage
        );
        void runStepAction(4, { action: 'set_prototype_config', scenario: sc.id, style: nextStyle }, hasProto ? [6] : []);
      };
      scChips.append(b);
    });
    secSc.append(scChips);
    box.append(secSc);

    // ② Mode-specific Studio: Forma 3D vs Per-Step Storyboard vs Standard SD Prototype
    if (curScenario === '3d-forma') {
      if (!formaStatus.ok && !formaStatus.templates.length) {
        void refreshFormaStatus();
      }
      const dynOptions = st.forma3dOptions || [];
      if (workshop && dynOptions.length === 0 && loadingFormaOptionsForWs !== workshop.id) {
        void fetchStep5FormaOptions(false);
      }
      if (dynOptions.length > 0 && !dynOptions.some((o) => o.id === selectedFormaOptionId)) {
        selectedFormaOptionId = dynOptions[0].id;
      }
      const activeOpt = dynOptions.find((o) => o.id === selectedFormaOptionId) || dynOptions[0] || null;
      const isLoadingOpts = Boolean(workshop && loadingFormaOptionsForWs === workshop.id);
      const formaGallery = st.forma3dGallery || [];
      const activeVer =
        formaGallery.find((v) => v.id === st.selectedForma3dId) ||
        formaGallery[formaGallery.length - 1] ||
        null;

      const sec3d = document.createElement('div');
      sec3d.className = 'studio3d-wrap';

      if (activeVer) {
        const glbUrl = activeVer.glbFile ? resolveApiUrl(`/api/workshops/${workshop!.id}/steps/4/3d/${encodeURIComponent(activeVer.glbFile)}`) : '';
        const stlUrl = activeVer.stlFile ? resolveApiUrl(`/api/workshops/${workshop!.id}/steps/4/3d/${encodeURIComponent(activeVer.stlFile)}`) : '';
        const hero = document.createElement('div');
        hero.className = 'studio3d-hero';
        hero.innerHTML = `
          <div class="studio3d-hero-top">
            <div class="studio3d-ver-pills">
              ${formaGallery
                .map(
                  (v) =>
                    `<button type="button" class="studio3d-ver-pill ${v.id === activeVer.id ? 'is-active' : ''}" data-pick-3d-ver="${escapeHtml(v.id)}">V${Number(v.version) || 1}</button>`
                )
                .join('')}
            </div>
            <span class="studio3d-hero-meta">3D V${Number(activeVer.version) || 1} · ${escapeHtml(activeVer.note || activeVer.templateId || 'Forma')} · ${Number(activeVer.elapsedMs) || 20}ms</span>
          </div>
          <div class="studio3d-hero-body">
            <div class="studio3d-hero-img-wrap" id="btn-hero-3d-img" title="${t('点击打开 360° 交互式 3D 查看器', 'Click to open 360° interactive 3D viewer')}">
              <img src="${escapeHtml(activeVer.previewDataUrl)}" alt="3D V${Number(activeVer.version) || 1}" />
              <span class="studio3d-hero-3d-badge">🧊 360°</span>
            </div>
            <div class="studio3d-hero-actions">
              ${(glbUrl || stlUrl) ? `<button type="button" class="primary studio3d-btn-viewer" id="btn-hero-3d-open">🧊 ${t('360° 交互式 3D 查看', '360° Interactive 3D View')}</button>` : ''}
              <div class="studio3d-dl-row">
                ${glbUrl ? `<a class="ghost studio3d-dl-link" href="${glbUrl}" download="${escapeHtml(activeVer.glbFile || 'model.glb')}">📦 .GLB</a>` : ''}
                ${stlUrl ? `<a class="ghost studio3d-dl-link" href="${stlUrl}" download="${escapeHtml(activeVer.stlFile || 'model.stl')}">🖨️ .STL (${t('3D打印', '3D Print')})</a>` : ''}
              </div>
              <div id="studio3d-hero-voice-slot"></div>
              <button type="button" class="ghost" id="btn-hero-3d-lock" style="font-size:12px;width:100%" ${busy ? 'disabled' : ''}>
                ✓ ${t(`已同步至右侧 5-1 原型展示板 (V${Number(activeVer.version) || 1})`, `Synced to Prototype Board 5-1 (V${Number(activeVer.version) || 1})`)}
              </button>
            </div>
          </div>
        `;
        const openHeroViewer = () => {
          if (glbUrl || stlUrl) {
            open3DViewerModal({
              glbUrl,
              stlUrl,
              glbFilename: activeVer.glbFile || `prototype-v${activeVer.version}.glb`,
              stlFilename: activeVer.stlFile || `prototype-v${activeVer.version}.stl`,
              title: `3D V${activeVer.version} · ${activeVer.note || activeVer.templateId || 'Forma + Sand3D'}`,
              isEn: getLang() === 'en',
            });
          } else {
            openImageLightbox(activeVer.previewDataUrl, `3D V${activeVer.version}`);
          }
        };
        hero.querySelector('#btn-hero-3d-img')?.addEventListener('click', openHeroViewer);
        hero.querySelector('#btn-hero-3d-open')?.addEventListener('click', openHeroViewer);
        hero.querySelector('#btn-hero-3d-lock')?.addEventListener('click', () => {
          void runStepAction(4, { action: 'select_forma_version', versionId: activeVer.id }, [6]);
        });
        hero.querySelectorAll<HTMLButtonElement>('[data-pick-3d-ver]').forEach((b) => {
          b.addEventListener('click', () => {
            const vid = b.dataset.pick3dVer;
            if (vid) void runStepAction(4, { action: 'select_forma_version', versionId: vid }, [6]);
          });
        });
        const voiceSlot = hero.querySelector('#studio3d-hero-voice-slot') as HTMLElement | null;
        if (voiceSlot) {
          const vBtn = createPerImageVoiceOptimizeButton({
            label: t('🎤 语音说出修改意见', '🎤 Voice Tweak 3D'),
            disabled: busy,
            onSpoken: (spoken) => {
              void triggerStep5FormaGenerate(spoken, activeVer.templateId || '', '');
            },
          });
          vBtn.style.cssText = 'width:100%;font-size:12px;padding:6px 10px';
          voiceSlot.append(vBtn);
        }
        sec3d.append(hero);
      }

      const step1Card = document.createElement('div');
      step1Card.className = 'studio3d-card';
      step1Card.innerHTML = `
        <div class="studio3d-card-head">
          <span class="studio3d-step-title">${t('① 选择 3D 基底', '① Choose 3D Base')}</span>
          <div class="studio3d-seg">
            <button type="button" class="studio3d-seg-btn ${formaBaseTab === 'ai' ? 'is-active' : ''}" data-3d-tab="ai">✨ ${t('AI 项目推荐', 'AI Project Ideas')}</button>
            <button type="button" class="studio3d-seg-btn ${formaBaseTab === 'sand3d' ? 'is-active' : ''}" data-3d-tab="sand3d">🌐 ${t('Sand3D 模型库', 'Sand3D Library')}</button>
          </div>
          <span class="studio3d-engine-tag" style="color:${formaStatus.ok ? 'var(--ok)' : 'var(--warn)'}">
            ${formaStatus.ok ? `● Forma ${escapeHtml(formaVerLabel)}` : `○ ${escapeHtml(formaStatus.message)}`}
          </span>
        </div>
      `;
      step1Card.querySelectorAll<HTMLButtonElement>('[data-3d-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          formaBaseTab = btn.dataset['3dTab'] === 'sand3d' ? 'sand3d' : 'ai';
          render();
        });
      });

      const autoSand3dContext = `${workshop?.title || ''} ${workshop?.steps?.[3]?.fields?.['一句话点子'] || ''} ${activeOpt?.name || ''} ${workshop?.steps?.[4]?.fields?.['原型用途'] || ''}`.trim();
      const runSand3dLiveSearch = async (queryText: string) => {
        if (!workshop || sand3dSearchLoading) return;
        sand3dSearchLoading = true;
        sand3dSearchError = '';
        sand3dSearchForWs = workshop.id;
        render();
        try {
          const res = await api<{ ok?: boolean; resolvedQuery?: string; total?: number; items?: Sand3dSearchItem[] }>('/api/forma/sand3d/search', {
            method: 'POST',
            body: JSON.stringify({ query: queryText.trim(), context: autoSand3dContext, limit: 8, engine: currentEnginePayload() }),
          });
          sand3dSearchItems = res.items || [];
          sand3dResolvedQuery = res.resolvedQuery || queryText.trim();
          sand3dSearchTotal = res.total || 0;
        } catch (err) {
          sand3dSearchError = (err as Error).message || t('检索 HuggingFace Sand3D 失败', 'Failed to search Sand3D');
        } finally {
          sand3dSearchLoading = false;
          render();
        }
      };

      if (formaBaseTab === 'ai') {
        const aiBody = document.createElement('div');
        aiBody.className = 'studio3d-ai-body';
        if (isLoadingOpts) {
          aiBody.innerHTML = `<div class="studio3d-loading-note">✨ ${t('正在按本项目方案生成 3D 构想…', 'Generating 3D concepts for your project…')}</div>`;
        } else if (dynOptions.length > 0) {
          const chipRow = document.createElement('div');
          chipRow.className = 'studio3d-ai-chips';
          dynOptions.forEach((opt) => {
            const b = document.createElement('button');
            b.type = 'button';
            const isActive = !selectedSand3dRef && selectedFormaOptionId === opt.id;
            b.className = `studio3d-opt-chip ${isActive ? 'is-active' : ''}`;
            b.textContent = opt.name;
            b.disabled = busy;
            b.onclick = () => {
              selectedSand3dRef = null;
              selectedFormaOptionId = opt.id;
              render();
            };
            chipRow.append(b);
          });
          const refreshBtn = document.createElement('button');
          refreshBtn.type = 'button';
          refreshBtn.className = 'ghost studio3d-refresh-btn';
          refreshBtn.textContent = t('🔄 换一批', '🔄 Refresh');
          refreshBtn.disabled = busy || isLoadingOpts;
          refreshBtn.onclick = () => void fetchStep5FormaOptions(true, '');
          chipRow.append(refreshBtn);
          aiBody.append(chipRow);

          if (activeOpt && !selectedSand3dRef) {
            const descEl = document.createElement('div');
            descEl.className = 'studio3d-opt-desc';
            descEl.innerHTML = `<strong>${escapeHtml(activeOpt.name)}</strong>${activeOpt.dimensions ? ` <span class="tabular-nums" style="opacity:.7">(${escapeHtml(activeOpt.dimensions)})</span>` : ''} — ${escapeHtml(activeOpt.description)}`;
            aiBody.append(descEl);
          }
        }
        step1Card.append(aiBody);
      } else {
        if (workshop && sand3dSearchForWs !== workshop.id && !sand3dSearchLoading) {
          void runSand3dLiveSearch(sand3dSearchQuery || '');
        }
        const s3dBody = document.createElement('div');
        s3dBody.className = 'studio3d-s3d-body';
        s3dBody.innerHTML = `
          <div class="studio3d-search-row">
            <input type="search" id="sand3d-hf-query" value="${escapeHtml(sand3dSearchQuery)}" placeholder="${t('输入物体关键词搜索 11 万+ 3D 模型（如：台灯、音箱、扶手、座椅）…', 'Search 113k+ 3D models (e.g. lamp, speaker, handle, chair)…')}" />
            <button type="button" class="primary" id="btn-sand3d-hf-search" ${sand3dSearchLoading || busy ? 'disabled' : ''}>${sand3dSearchLoading ? t('⏳ 检索中…', '⏳ Searching…') : t('🔍 搜索', '🔍 Search')}</button>
          </div>
          <div id="sand3d-hf-grid" class="studio3d-s3d-grid"></div>
        `;
        const hfInput = s3dBody.querySelector('#sand3d-hf-query') as HTMLInputElement;
        const hfBtn = s3dBody.querySelector('#btn-sand3d-hf-search') as HTMLButtonElement;
        const hfGrid = s3dBody.querySelector('#sand3d-hf-grid') as HTMLElement;
        hfInput.addEventListener('input', () => { sand3dSearchQuery = hfInput.value; });
        hfInput.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter') { ev.preventDefault(); void runSand3dLiveSearch(hfInput.value); }
        });
        hfBtn.addEventListener('click', () => void runSand3dLiveSearch(hfInput.value));

        if (sand3dSearchLoading) {
          hfGrid.innerHTML = `<div class="studio3d-loading-note" style="grid-column:1/-1">⏳ ${t('正在检索 Sand3D 3D 模型库…', 'Searching Sand3D library…')}</div>`;
        } else if (sand3dSearchError) {
          hfGrid.innerHTML = `<div class="studio3d-loading-note" style="grid-column:1/-1;color:#9a3412">⚠ ${escapeHtml(sand3dSearchError)}</div>`;
        } else if (!sand3dSearchItems.length) {
          hfGrid.innerHTML = `<div class="studio3d-loading-note" style="grid-column:1/-1">${t('输入物体名称搜索可改造的 3D 基础模型', 'Search a product name to browse adaptable 3D models')}</div>`;
        } else {
          hfGrid.innerHTML = sand3dSearchItems
            .map((item) => {
              const isPicked = selectedSand3dRef?.id === item.id;
              return `
                <div class="studio3d-s3d-card ${isPicked ? 'is-picked' : ''}" data-sand3d-pick="${escapeHtml(item.id)}">
                  <div class="studio3d-s3d-thumb">
                    ${item.imageUrl ? `<img src="${escapeHtml(resolveApiUrl(item.imageUrl))}" alt="${escapeHtml(item.name)}" loading="lazy" />` : '<span>🧊</span>'}
                    ${item.glbUrl ? `<button type="button" class="studio3d-s3d-eye" data-sand3d-eye="${escapeHtml(item.id)}" title="${t('360° 预览', '360° Preview')}">👁</button>` : ''}
                  </div>
                  <div class="studio3d-s3d-name" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</div>
                  <div class="studio3d-s3d-pick-tag">${isPicked ? t('✓ 已选为基底', '✓ Selected') : t('点击选为基底', 'Select Base')}</div>
                </div>`;
            })
            .join('');
          hfGrid.querySelectorAll<HTMLButtonElement>('[data-sand3d-eye]').forEach((btn) => {
            btn.addEventListener('click', (e) => {
              e.stopPropagation();
              const item = sand3dSearchItems.find((x) => x.id === btn.dataset.sand3dEye);
              if (item?.glbUrl) {
                open3DViewerModal({ glbUrl: resolveApiUrl(item.glbUrl), glbFilename: `${item.id}.glb`, title: `Sand3D · ${item.name}`, isEn: getLang() === 'en' });
              }
            });
          });
          hfGrid.querySelectorAll<HTMLElement>('[data-sand3d-pick]').forEach((card) => {
            card.addEventListener('click', () => {
              const item = sand3dSearchItems.find((x) => x.id === card.dataset.sand3dPick);
              if (!item) return;
              selectedSand3dRef = item;
              showToast(t(`已选定「${item.name}」，在下方输入改造要求并点击生成即可`, `Selected "${item.name}" — describe tweaks below and generate`), 'ok');
              render();
            });
          });
        }
        step1Card.append(s3dBody);
      }
      sec3d.append(step1Card);

      const step2Card = document.createElement('div');
      step2Card.className = 'studio3d-card';
      const activeBaseLabel = selectedSand3dRef
        ? `Sand3D · ${selectedSand3dRef.name}`
        : activeOpt
          ? activeOpt.name
          : t('当前项目 3D 原型', 'Project 3D Prototype');
      step2Card.innerHTML = `
        <div class="studio3d-card-head">
          <span class="studio3d-step-title">${t('② 输入改造要求并生成 3D 原型', '② Describe Modifications & Generate 3D')}</span>
          <span class="studio3d-base-badge">
            ${t('当前基底：', 'Base: ')}<strong>${escapeHtml(activeBaseLabel)}</strong>
            ${selectedSand3dRef ? `<button type="button" class="studio3d-base-clear" id="btn-clear-sand3d-ref" title="${t('取消 Sand3D 基底', 'Clear base')}">×</button>` : ''}
          </span>
        </div>
      `;
      step2Card.querySelector('#btn-clear-sand3d-ref')?.addEventListener('click', () => {
        selectedSand3dRef = null;
        render();
      });

      const genRow = document.createElement('div');
      genRow.className = 'studio3d-gen-row';
      const tweakInput = document.createElement('input');
      tweakInput.type = 'text';
      tweakInput.className = 'studio3d-input';
      tweakInput.value = formaTweakDraft;
      tweakInput.placeholder = selectedSand3dRef
        ? t(`描述如何改造「${selectedSand3dRef.name}」（如：生成高一倍的模型、底座加宽、加红色SOS大按钮）…`, `Describe how to adapt "${selectedSand3dRef.name}" (e.g. 2x taller, wider base, add big red SOS button)…`)
        : t('可选：输入尺寸/造型/按键要求，直接回车生成 3D 模型…', 'Optional: describe size, form, or button tweaks, press Enter to generate…');
      tweakInput.addEventListener('input', () => { formaTweakDraft = tweakInput.value; });
      tweakInput.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' && !busy) {
          ev.preventDefault();
          void triggerStep5FormaGenerate(tweakInput.value.trim(), '', '', activeOpt, selectedSand3dRef?.id || '');
        }
      });

      const gen3dBtn = document.createElement('button');
      gen3dBtn.type = 'button';
      gen3dBtn.dataset.formaGenerate = '1';
      gen3dBtn.className = 'studio3d-gen-btn';
      gen3dBtn.disabled = busy;
      gen3dBtn.textContent = busy
        ? t('⏳ 正在生成 3D…', '⏳ Generating 3D…')
        : selectedSand3dRef
          ? t(`🧊 基于「${selectedSand3dRef.name}」生成 3D`, `🧊 Adapt "${selectedSand3dRef.name}"`)
          : t('🧊 生成 3D 原型', '🧊 Generate 3D Model');
      gen3dBtn.onclick = () => void triggerStep5FormaGenerate(tweakInput.value.trim(), '', '', activeOpt, selectedSand3dRef?.id || '');
      genRow.append(tweakInput, gen3dBtn);
      step2Card.append(genRow);

      const quickTweaks = [
        { zh: '高一倍', en: '2x taller' },
        { zh: '底座加宽更稳', en: 'Wider stable base' },
        { zh: '圆润适老外观', en: 'Rounded ergonomic body' },
        { zh: '加醒目红色物理按键', en: 'Add bold red physical button' },
      ];
      const quickRow = document.createElement('div');
      quickRow.className = 'studio3d-quick-row';
      quickTweaks.forEach((qt) => {
        const qb = document.createElement('button');
        qb.type = 'button';
        qb.className = 'studio3d-quick-chip';
        qb.disabled = busy;
        qb.textContent = `+ ${t(qt.zh, qt.en)}`;
        qb.onclick = () => {
          const val = t(qt.zh, qt.en);
          formaTweakDraft = formaTweakDraft.trim() ? `${formaTweakDraft.trim()}，${val}` : val;
          tweakInput.value = formaTweakDraft;
          tweakInput.focus();
        };
        quickRow.append(qb);
      });
      step2Card.append(quickRow);
      sec3d.append(step2Card);

      box.append(sec3d);
    } else if (curScenario === 'storyboard') {
      // ===== Apple-style 2-layer Storyboard Studio: filmstrip (browse / drag-reorder) + single-frame focus editor =====
      const frames = Array.isArray(st.storyboardFrames) ? st.storyboardFrames : [];
      const sbGallery = Array.isArray(st.storyboardGallery) ? st.storyboardGallery : [];
      const hasFrames = frames.length > 0;
      const wsKey = workshop.id;
      if (sbFocusIdx >= frames.length) sbFocusIdx = Math.max(0, frames.length - 1);
      const isGenerating = storyboardGenProgress.total > 0 || storyboardGeneratingIdx !== null;

      const editPrefix = `${wsKey}:${st.activeStoryboardId || 'draft'}:`;
      const editKey = (i: number) => `${editPrefix}${i}`;
      const collectLiveFrames = () =>
        frames.map((f, i) => {
          const e = sbEdits.get(editKey(i));
          return {
            ...f,
            index: i,
            title: (e?.title ?? f.title) || `${String(i + 1).padStart(2, '0')}`,
            desc: e?.desc ?? f.desc ?? '',
            imagePrompt: e?.prompt ?? f.imagePrompt ?? f.englishPrompt ?? '',
          };
        });
      const reindex = (list: ReturnType<typeof collectLiveFrames>) =>
        list.map((item, idx2) => {
          const nn = String(idx2 + 1).padStart(2, '0');
          const cleanedTitle = item.title.replace(/^\d{1,2}\s*[·.\-、]\s*/, '');
          return { ...item, index: idx2, title: `${nn} · ${cleanedTitle || item.title}` };
        });
      const commitFrames = (list: ReturnType<typeof collectLiveFrames>) => {
        for (const k of [...sbEdits.keys()]) if (k.startsWith(editPrefix)) sbEdits.delete(k);
        return runStepAction(4, { action: 'update_storyboard_frames', versionId: st.activeStoryboardId, frames: list }, [6]);
      };

      const triggerRegenStoryboardAsync = async (feedback: string) => {
        if (!workshop || busy) return;
        const count = Math.max(3, Math.min(12, storyboardCountDraft || (hasFrames ? frames.length : 6)));
        storyboardCountDraft = count;
        busy = true;
        renderTopbar();
        render();
        try {
          const done = await apiWithJobPoll<{ workshop: Workshop }>(`/api/workshops/${workshop.id}/steps/4/action`, {
            action: 'regenerate_storyboard_frames',
            count,
            lang: isEn() ? 'en' : 'zh',
            feedback,
            engine: currentEnginePayload(),
          });
          if (done.workshop) workshop = done.workshop;
          storyboardCountDraft = workshop.steps[4]?.storyboardFrames?.length || count;
          sbFocusIdx = 0;
          await syncMaterializedArtifacts(4, [6]);
          showToast(uploadOnly ? t('已生成文字故事线，请逐格上传草图。', 'Storyline ready. Upload sketches for each frame.') : t(`✓ 已生成 ${storyboardCountDraft} 格故事线，接下来生成画面`, `✓ ${storyboardCountDraft}-frame storyline ready`), 'ok');
        } catch (err) {
          showToast((err as Error).message || t('生成故事线失败，请重试', 'Failed to generate storyline'), 'error');
        } finally {
          busy = false;
          renderTopbar();
          render();
        }
      };

      const studio = document.createElement('div');
      studio.className = 'sb2';

      // --- Layer 0 · compact toolbar (style · frame count · version) ---
      const curCount = storyboardCountDraft ?? (hasFrames ? frames.length : 6);
      const toolbar = document.createElement('div');
      toolbar.className = 'sb2-toolbar';
      toolbar.innerHTML = `
        <div class="sb2-seg" role="group" aria-label="${t('画面风格', 'Style')}">
          ${STYLES.map((s) => `<button type="button" class="${curStyle === s.id ? 'is-on' : ''}" data-sb-style="${s.id}" ${busy ? 'disabled' : ''}>${s.id === 'illustration' ? t('🖋️ 简化钢笔画', '🖋️ Pen Ink') : t('🎬 电影感', '🎬 Cinematic')}</button>`).join('')}
        </div>
        <div class="sb2-seg" role="group" aria-label="${t('格数', 'Frames')}">
          ${[6, 9].map((n) => `<button type="button" class="${curCount === n ? 'is-on' : ''}" data-sb-count="${n}" ${busy ? 'disabled' : ''}>${n} ${t('格', 'frames')}</button>`).join('')}
        </div>
        ${
          sbGallery.length > 1
            ? `<select class="sb2-version" id="sb2-version" ${busy ? 'disabled' : ''} title="${t('切换故事板版本', 'Switch version')}">${sbGallery
                .map((deck) => {
                  const isAct = st.activeStoryboardId === deck.id || (!st.activeStoryboardId && deck.id === sbGallery[sbGallery.length - 1]?.id);
                  return `<option value="${escapeHtml(deck.id)}" ${isAct ? 'selected' : ''}>V${Number(deck.version) || 1} · ${deck.frames.length}${t('格', 'f')}</option>`;
                })
                .join('')}</select>`
            : ''
        }
        <span class="sb2-spacer"></span>
        ${hasFrames ? `<button type="button" class="ghost sb2-newver" id="sb2-newver" ${busy ? 'disabled' : ''}>${t('＋ 新版本', '＋ New version')}</button>` : ''}
      `;
      if (uploadOnly) toolbar.querySelector('[data-sb-style]')?.parentElement?.remove();
      toolbar.querySelectorAll<HTMLButtonElement>('[data-sb-style]').forEach((b) =>
        b.addEventListener('click', () => void runStepAction(4, { action: 'set_prototype_config', scenario: curScenario, style: b.dataset.sbStyle }, []))
      );
      toolbar.querySelectorAll<HTMLButtonElement>('[data-sb-count]').forEach((b) =>
        b.addEventListener('click', () => {
          storyboardCountDraft = Number(b.dataset.sbCount) || 6;
          render();
        })
      );
      toolbar.querySelector<HTMLSelectElement>('#sb2-version')?.addEventListener('change', (e) =>
        void runStepAction(4, { action: 'select_storyboard_version', versionId: (e.target as HTMLSelectElement).value }, [6])
      );
      studio.append(toolbar);

      // --- Primary action / live progress bar ---
      const doneImgCount = frames.filter((f) => Boolean(f.dataUrl)).length;
      const missingImgCount = frames.length - doneImgCount;
      const actionBar = document.createElement('div');
      actionBar.className = 'sb2-actionbar';
      if (isGenerating) {
        const curIdx = storyboardGeneratingIdx ?? 0;
        const pct = storyboardGenProgress.total > 0 ? Math.round(((storyboardGenProgress.current - 1) / storyboardGenProgress.total) * 100) : 0;
        actionBar.innerHTML = `
          <div class="sb2-progress">
            <span class="sb-spinner sb2-spin-sm"></span>
            <div class="sb2-progress-text">
              <strong>${storyboardGenProgress.total > 0 ? t(`正在绘制第 ${curIdx + 1} 格`, `Drawing frame ${curIdx + 1}`) : t(`正在绘制第 ${curIdx + 1} 格`, `Drawing frame ${curIdx + 1}`)}</strong>
              <small>${storyboardGenProgress.total > 0 ? t(`${storyboardGenProgress.current} / ${storyboardGenProgress.total} · ${activeImageEngineMeta().shortName}`, `${storyboardGenProgress.current} / ${storyboardGenProgress.total} · ${activeImageEngineMeta().shortName}`) : activeImageEngineMeta().shortName}</small>
            </div>
            <div class="sb2-progress-track"><i style="width:${Math.max(4, pct)}%"></i></div>
          </div>
          <button type="button" class="sb2-stop" id="sb2-stop" ${storyboardCancelRequested ? 'disabled' : ''}>${storyboardCancelRequested ? t('正在停止…', 'Stopping…') : t('⏹ 停止', '⏹ Stop')}</button>`;
        actionBar.querySelector('#sb2-stop')?.addEventListener('click', () => {
          storyboardCancelRequested = true;
          void api('/api/image/cancel', { method: 'POST', body: '{}' }).catch(() => {});
          render();
        });
      } else if (!hasFrames) {
        actionBar.innerHTML = `<button type="button" class="accent sb2-primary" id="sb2-gen-story" ${busy ? 'disabled' : ''}>${busy ? t('⏳ 正在编写故事线…', '⏳ Writing storyline…') : t(`✨ 生成 ${curCount} 格故事线`, `✨ Generate ${curCount}-frame storyline`)}</button>`;
      } else if (uploadOnly) {
        actionBar.textContent = t(`已上传 ${doneImgCount}/${frames.length} 格。选中分镜，再点「上传草图」。`, `${doneImgCount}/${frames.length} uploaded. Select a frame and click Upload sketch.`);
      } else {
        actionBar.innerHTML = `
          ${missingImgCount > 0 ? `<button type="button" class="accent sb2-primary" id="sb2-gen-missing" ${busy || blocked ? 'disabled' : ''}>${t(`🎨 绘制 ${missingImgCount} 格画面`, `🎨 Draw ${missingImgCount} frames`)}</button>` : ''}
          <button type="button" class="${missingImgCount > 0 ? 'ghost' : 'primary'} sb2-secondary" id="sb2-gen-all" ${busy || blocked ? 'disabled' : ''}>${missingImgCount > 0 ? t('全部重绘', 'Redraw all') : t(`🔄 重绘全部 ${frames.length} 格`, `🔄 Redraw all ${frames.length}`)}</button>
          <span class="sb2-count tabular-nums">${t(`当前故事板已出图 ${doneImgCount}/${frames.length}`, `Current storyboard · ${doneImgCount}/${frames.length} drawn`)}</span>`;
        actionBar.querySelector('#sb2-gen-missing')?.addEventListener('click', () => void triggerStep5StoryboardGenerateAll(collectLiveFrames(), true));
        actionBar.querySelector('#sb2-gen-all')?.addEventListener('click', () => void triggerStep5StoryboardGenerateAll(collectLiveFrames(), false));
      }
      studio.append(actionBar);
      if (!uploadOnly && hasFrames && doneImgCount === 0 && !isGenerating) {
        const hintBar = document.createElement('div');
        hintBar.style.cssText = 'margin:4px 0 8px;padding:8px 12px;border-radius:10px;background:#fef3c7;border:1px solid #fcd34d;color:#92400e;font-size:12.5px;line-height:1.5';
        hintBar.textContent = blocked ? t(
          `当前故事板只有 ${frames.length} 格文字，尚未出图。请先${imageStatus.flux2WeightsReady ? '安装绘图运行时' : '下载 FLUX.2 权重'}，或逐格上传草图。`,
          `This storyboard has ${frames.length} text frames and no images. ${imageStatus.flux2WeightsReady ? 'Install the drawing runtime' : 'Download FLUX.2 weights'} or upload sketches.`
        ) : t(
          `💡 已生成 ${frames.length} 格文字故事线，尚未出图：请点击上方「🎨 绘制 ${frames.length} 格画面」批量出图，或在下方选中任意一格点击「🎨 绘制本格」。`,
          `💡 ${frames.length}-frame storyline ready (no images yet): click "🎨 Draw ${frames.length} frames" above to render all, or draw any single frame below.`
        );
        studio.append(hintBar);
      }

      if (!hasFrames) {
        const empty = document.createElement('div');
        empty.className = 'sb2-empty';
        empty.innerHTML = `
          <div class="sb2-empty-strip">${Array.from({ length: curCount }, (_, i) => `<span>${String(i + 1).padStart(2, '0')}</span>`).join('')}</div>
          <strong>${t('先写故事，再画画面', 'Story first, then pictures')}</strong>
          <p>${uploadOnly ? t('先生成文字提纲，再逐格编辑并上传手绘草图。', 'Create an outline, then edit each frame and upload sketches.') : t('AI 会以主人公视角写出起承转合的分镜故事；生成后你可以逐格修改、重绘或上传手绘草图。', 'AI writes a protagonist-driven storyline; then edit, redraw or upload sketches frame by frame.')}</p>`;
        studio.append(empty);
      } else {
        // --- Layer 1 · Filmstrip (browse · switch · drag to reorder) ---
        const strip = document.createElement('div');
        strip.className = 'sb2-strip';
        let dragSrc: number | null = null;
        frames.forEach((f, i) => {
          const th = document.createElement('button');
          th.type = 'button';
          const genHere = storyboardGeneratingIdx === i;
          th.className = `sb2-thumb ${i === sbFocusIdx ? 'is-focus' : ''} ${f.dataUrl ? 'has-img' : ''} ${genHere ? 'is-gen' : ''}`;
          th.draggable = !busy;
          th.title = f.title;
          th.innerHTML = `
            ${f.dataUrl ? `<img src="${escapeHtml(f.dataUrl)}" alt="" />` : `<span class="sb2-thumb-empty"></span>`}
            ${genHere ? '<span class="sb2-thumb-gen"><span class="sb-spinner"></span></span>' : ''}
            <em class="sb2-thumb-no">${String(i + 1).padStart(2, '0')}</em>`;
          th.addEventListener('click', () => {
            sbFocusIdx = i;
            render();
          });
          th.addEventListener('dragstart', (e) => {
            dragSrc = i;
            th.classList.add('is-drag');
            e.dataTransfer?.setData('text/plain', String(i));
            if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
          });
          th.addEventListener('dragend', () => {
            dragSrc = null;
            strip.querySelectorAll('.sb2-thumb').forEach((x) => x.classList.remove('is-drag', 'is-over'));
          });
          th.addEventListener('dragover', (e) => {
            if (dragSrc === null || dragSrc === i) return;
            e.preventDefault();
            th.classList.add('is-over');
          });
          th.addEventListener('dragleave', () => th.classList.remove('is-over'));
          th.addEventListener('drop', (e) => {
            e.preventDefault();
            if (dragSrc === null || dragSrc === i) return;
            const live = collectLiveFrames();
            const [moved] = live.splice(dragSrc, 1);
            live.splice(i, 0, moved);
            sbFocusIdx = i;
            void commitFrames(reindex(live));
          });
          strip.append(th);
        });
        if (frames.length < 12) {
          const add = document.createElement('button');
          add.type = 'button';
          add.className = 'sb2-thumb sb2-thumb-add';
          add.disabled = busy;
          add.title = t('在末尾添加一格', 'Add a frame at the end');
          add.innerHTML = '<span>＋</span>';
          add.addEventListener('click', () => {
            const live = collectLiveFrames();
            live.push({ index: live.length, title: `${String(live.length + 1).padStart(2, '0')} · ${t('新场景', 'New scene')}`, desc: '', imagePrompt: '' } as any);
            sbFocusIdx = live.length - 1;
            void commitFrames(live);
          });
          strip.append(add);
        }
        studio.append(strip);

        // --- Layer 2 · Focus editor (one frame at a time, ← → to move) ---
        const fIdx = sbFocusIdx;
        const frame = frames[fIdx];
        const live = collectLiveFrames()[fIdx];
        const numLabel = String(fIdx + 1).padStart(2, '0');
        const genHere = storyboardGeneratingIdx === fIdx;
        const editor = document.createElement('div');
        editor.className = 'sb2-editor';
        editor.innerHTML = `
          <div class="sb2-stage ${genHere ? 'is-gen' : ''}">
            <button type="button" class="sb2-nav sb2-prev" ${fIdx === 0 ? 'disabled' : ''} aria-label="${t('上一格', 'Previous')}">‹</button>
            <div class="sb2-canvas">
              ${
                genHere
                  ? `<div class="sb2-loading"><div class="sb2-shimmer"></div><span class="sb-spinner"></span><strong>${t(`正在绘制第 ${numLabel} 格…`, `Drawing frame ${numLabel}…`)}</strong><small>${escapeHtml(activeImageEngineMeta().shortName)}</small></div>`
                  : frame.dataUrl
                    ? `<img src="${escapeHtml(frame.dataUrl)}" alt="${escapeHtml(frame.title)}" class="sb2-img" />`
                    : `<div class="sb2-placeholder"><span>🎨</span><strong>${t('这一格还没有画面', 'No picture yet')}</strong><small>${uploadOnly || blocked ? t('点击下方「上传草图」', 'Click Upload sketch below') : t('点下方「绘制本格」，或上传你的手绘草图', 'Draw this frame or upload a sketch')}</small></div>`
              }
              <span class="sb2-badge">${numLabel} / ${String(frames.length).padStart(2, '0')}</span>
            </div>
            <button type="button" class="sb2-nav sb2-next" ${fIdx >= frames.length - 1 ? 'disabled' : ''} aria-label="${t('下一格', 'Next')}">›</button>
          </div>
          <div class="sb2-fields">
            <input id="sb-ed-title" class="sb2-title" type="text" value="${escapeHtml(live.title)}" placeholder="${t('这一格的标题', 'Frame title')}" />
            <textarea id="sb-ed-desc" class="sb2-desc" rows="3" placeholder="${t('以主人公视角描述这一格发生了什么…', 'What happens in this frame, from the protagonist’s view…')}">${escapeHtml(live.desc)}</textarea>
            <details class="sb2-more" ${uploadOnly ? 'hidden' : ''}>
              <summary>${t('画面提示词', 'Image prompt')}</summary>
              <textarea id="sb-ed-prompt" rows="3" placeholder="${t('留空则由 AI 根据描述自动生成', 'Leave blank to auto-generate from the description')}">${escapeHtml(live.imagePrompt || '')}</textarea>
            </details>
            <div class="sb2-ed-actions"></div>
            <div class="sb2-ed-foot">
              <button type="button" class="ghost sb2-move" data-move="-1" ${fIdx === 0 || busy ? 'disabled' : ''} title="${t('把这一格往前移', 'Move earlier')}">${t('← 前移', '← Earlier')}</button>
              <button type="button" class="ghost sb2-move" data-move="1" ${fIdx >= frames.length - 1 || busy ? 'disabled' : ''} title="${t('把这一格往后移', 'Move later')}">${t('后移 →', 'Later →')}</button>
              <span class="sb2-spacer"></span>
              ${frame.elapsedMs ? `<small class="sb2-meta">${escapeHtml(frame.model || activeImageEngineMeta().shortName)} · ${(frame.elapsedMs / 1000).toFixed(1)}s</small>` : ''}
              ${frames.length > 1 ? `<button type="button" class="ghost sb2-del" ${busy ? 'disabled' : ''}>${t('删除本格', 'Delete')}</button>` : ''}
            </div>
          </div>`;

        const goFocus = (d: number) => {
          const n = Math.max(0, Math.min(frames.length - 1, sbFocusIdx + d));
          if (n !== sbFocusIdx) {
            sbFocusIdx = n;
            render();
          }
        };
        editor.querySelector('.sb2-prev')?.addEventListener('click', () => goFocus(-1));
        editor.querySelector('.sb2-next')?.addEventListener('click', () => goFocus(1));
        editor.querySelector<HTMLImageElement>('.sb2-img')?.addEventListener('click', () => openImageLightbox(frame.dataUrl!, `${frame.title} · ${frame.desc}`));

        const titleEl = editor.querySelector('#sb-ed-title') as HTMLInputElement;
        const descEl = editor.querySelector('#sb-ed-desc') as HTMLTextAreaElement;
        const promptEl = editor.querySelector('#sb-ed-prompt') as HTMLTextAreaElement;
        const stash = () => sbEdits.set(editKey(fIdx), { title: titleEl.value, desc: descEl.value, prompt: promptEl.value });
        [titleEl, descEl, promptEl].forEach((el) => {
          el.addEventListener('input', stash);
          el.addEventListener('change', () => {
            if (!workshop || busy) return;
            stash();
            const list = collectLiveFrames();
            void api<{ workshop: Workshop }>(`/api/workshops/${workshop.id}/steps/4/action`, {
              method: 'POST',
              body: JSON.stringify({ action: 'update_storyboard_frames', versionId: st.activeStoryboardId, frames: list, engine: currentEnginePayload() }),
            })
              .then((res) => {
                if (res?.workshop && workshop?.id === wsKey && workshop.steps[4]?.activeStoryboardId === st.activeStoryboardId && !busy && storyboardGeneratingIdx === null) {
                  workshop = res.workshop;
                }
              })
              .catch((err: Error) => showToast(err.message, 'error'));
          });
          el.addEventListener('keydown', (e) => e.stopPropagation());
        });

        const actions = editor.querySelector('.sb2-ed-actions') as HTMLElement;
        const drawBtn = document.createElement('button');
        drawBtn.type = 'button';
        drawBtn.className = frame.dataUrl ? 'primary' : 'accent';
        drawBtn.disabled = busy || blocked;
        drawBtn.textContent = frame.dataUrl ? t('🔄 重绘本格', '🔄 Redraw') : t('🎨 绘制本格', '🎨 Draw frame');
        drawBtn.onclick = () => {
          stash();
          const lf = collectLiveFrames()[fIdx];
          void triggerStep5StoryboardFrame(fIdx, frames.length, lf.title, lf.desc, '', lf.imagePrompt || '');
        };
        const voiceBtn = createPerImageVoiceOptimizeButton({
          label: t('🎤 说出修改', '🎤 Speak a tweak'),
          disabled: busy || blocked,
          onSpoken: (spoken) => {
            stash();
            const lf = collectLiveFrames()[fIdx];
            const merged = lf.imagePrompt ? `${lf.imagePrompt}；${spoken}` : spoken;
            sbEdits.set(editKey(fIdx), { title: lf.title, desc: lf.desc, prompt: merged });
            void triggerStep5StoryboardFrame(fIdx, frames.length, lf.title, lf.desc, spoken, merged);
          },
        });
        const inferBtn = document.createElement('button');
        inferBtn.type = 'button';
        inferBtn.className = 'ghost';
        inferBtn.disabled = busy;
        inferBtn.textContent = t('✨ AI 续写本格', '✨ AI rewrite');
        inferBtn.title = t('结合前后格与项目上下文，推演这一格的剧情与画面', 'Infer this frame from neighbouring frames & project context');
        inferBtn.onclick = async () => {
          if (!workshop || busy) return;
          stash();
          const list = collectLiveFrames();
          busy = true;
          inferBtn.textContent = t('⏳ 推演中…', '⏳ Thinking…');
          renderTopbar();
          try {
            const done = await apiWithJobPoll<{ workshop: Workshop }>(`/api/workshops/${workshop.id}/steps/4/action`, {
              action: 'infer_storyboard_frame',
              frameIndex: fIdx,
              frames: list,
              engine: currentEnginePayload(),
            });
            if (done.workshop) workshop = done.workshop;
            sbEdits.delete(editKey(fIdx));
            await syncMaterializedArtifacts(4, [6]);
          } catch (err) {
            showToast((err as Error).message || t('AI 推演失败，请重试', 'AI inference failed'), 'error');
          } finally {
            busy = false;
            renderTopbar();
            render();
          }
        };
        const uploadInput = document.createElement('input');
        uploadInput.type = 'file';
        uploadInput.accept = 'image/*';
        uploadInput.hidden = true;
        uploadInput.onchange = async () => {
          const file = uploadInput.files?.[0];
          uploadInput.value = '';
          if (!file) return;
          try {
            const dataUrl = await fileToResizedDataUrl(file, 1024);
            const list = collectLiveFrames();
            list[fIdx] = { ...list[fIdx], dataUrl };
            await commitFrames(list);
          } catch (err) {
            showToast((err as Error).message, 'error');
          }
        };
        const uploadBtn = document.createElement('button');
        uploadBtn.type = 'button';
        uploadBtn.className = 'ghost';
        uploadBtn.disabled = busy;
        uploadBtn.textContent = t('📷 上传草图', '📷 Upload sketch');
        uploadBtn.onclick = () => uploadInput.click();
        if (!uploadOnly) actions.append(drawBtn, voiceBtn, inferBtn);
        actions.append(uploadBtn, uploadInput);

        editor.querySelectorAll<HTMLButtonElement>('.sb2-move').forEach((b) =>
          b.addEventListener('click', () => {
            const d = Number(b.dataset.move);
            const list = collectLiveFrames();
            const j = fIdx + d;
            if (j < 0 || j >= list.length) return;
            [list[fIdx], list[j]] = [list[j], list[fIdx]];
            sbFocusIdx = j;
            void commitFrames(reindex(list));
          })
        );
        editor.querySelector('.sb2-del')?.addEventListener('click', async () => {
          if (!(await showConfirmDialog(t('删除这一格？', 'Delete this frame?'), t(`第 ${numLabel} 格的文字和画面将被删除。`, `Frame ${numLabel} will be removed.`), t('删除', 'Delete')))) return;
          const list = collectLiveFrames();
          list.splice(fIdx, 1);
          sbFocusIdx = Math.max(0, fIdx - 1);
          void commitFrames(reindex(list));
        });
        studio.append(editor);

        // keyboard ← → to move between frames (when not typing)
        studio.tabIndex = -1;
        studio.addEventListener('keydown', (e) => {
          const tag = (e.target as HTMLElement)?.tagName;
          if (tag === 'INPUT' || tag === 'TEXTAREA') return;
          if (e.key === 'ArrowLeft') goFocus(-1);
          if (e.key === 'ArrowRight') goFocus(1);
        });
      }

      // --- Advanced (progressive disclosure) ---
      const adv = document.createElement('details');
      adv.className = 'sb2-adv';
      adv.innerHTML = `<summary>${t('更多选项', 'More options')}</summary>`;
      const advBody = document.createElement('div');
      advBody.className = 'sb2-adv-body';
      if (st.storyboardAnchor) {
        const anchor = document.createElement('p');
        anchor.className = 'sb2-anchor';
        anchor.innerHTML = `<strong>${t('角色与场景设定：', 'Character & setting: ')}</strong>${escapeHtml(st.storyboardAnchor)}`;
        advBody.append(anchor);
      }
      const advRow = document.createElement('div');
      advRow.className = 'sb2-adv-row';
      if (!uploadOnly && hasFrames) {
        const optBtn = document.createElement('button');
        optBtn.type = 'button';
        optBtn.className = 'ghost';
        optBtn.disabled = busy;
        optBtn.textContent = t('✨ 统一优化全部画面提示词', '✨ Optimize all prompts');
        optBtn.onclick = () => void runStepAction(4, { action: 'translate_storyboard_prompts', frames: collectLiveFrames(), style: curStyle, lang: isEn() ? 'en' : 'zh' }, []);
        const chain = document.createElement('label');
        chain.className = 'sb2-check';
        chain.innerHTML = `<input type="checkbox" ${storyboardUsePrevRef ? 'checked' : ''} /> ${t('延续上一格画面', 'Chain previous frame')}`;
        chain.querySelector('input')?.addEventListener('change', (e) => {
          storyboardUsePrevRef = (e.target as HTMLInputElement).checked;
        });
        advRow.append(optBtn, chain);
      }
      if (sbGallery.length > 1) {
        const delVer = document.createElement('button');
        delVer.type = 'button';
        delVer.className = 'ghost';
        delVer.disabled = busy;
        delVer.textContent = t('删除当前版本', 'Delete this version');
        delVer.onclick = () => {
          const activeId = st.activeStoryboardId || sbGallery[sbGallery.length - 1]?.id;
          if (activeId) void runStepAction(4, { action: 'delete_storyboard_version', versionId: activeId }, [6]);
        };
        advRow.append(delVer);
      }
      advBody.append(advRow);
      advBody.append(
        createOptionIterationPanel({
          draftKey: `step4-sb-${wsKey}`,
          submitTriggers: [toolbar.querySelector('#sb2-newver'), actionBar.querySelector('#sb2-gen-story')],
          title: t('补充剧情想法（可语音）', 'Add story ideas (voice OK)'),
          placeholder: t('例如：主人公在雨夜的公交站第一次发现这个装置…', 'e.g., the protagonist first finds it at a rainy bus stop…'),
          buttonLabel: hasFrames ? t('🔄 按新想法重写故事线', '🔄 Rewrite storyline') : t('✨ 按想法生成故事线', '✨ Generate storyline'),
          disabled: busy,
          onSubmit: (feedback) => triggerRegenStoryboardAsync(feedback),
        })
      );
      adv.append(advBody);
      studio.append(adv);

      box.append(studio);
    } else if (curScenario === 'ppt') {
      // ② PPT Style Picker
      const secPptSt = document.createElement('div');
      secPptSt.style.marginBottom = '10px';
      secPptSt.innerHTML = `<div class="proto-step-label">${t('② 选择 PPT 幻灯片配图视觉风格（模型先推理大纲与每页要点，再用本地图片模型生成 16:9 配图）', '② PPT Slide Visual Style (AI reasons outline & bullets, then generates 16:9 visuals)')}</div>`;
      const pptStChips = document.createElement('div');
      pptStChips.className = 'proto-studio-chips';
      STYLES.forEach((item) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = curStyle === item.id ? 'primary' : '';
        b.textContent = item.label;
        b.disabled = busy;
        b.onclick = () => void runStepAction(4, { action: 'update_ppt_slides', pptStyle: item.id }, []);
        pptStChips.append(b);
      });
      secPptSt.append(pptStChips);
      box.append(secPptSt);

      const slides = Array.isArray(st.pptSlides) ? st.pptSlides : [];
      const pptGallery = Array.isArray(st.pptGallery) ? st.pptGallery : [];
      const hasSlides = slides.length > 0;

      if (pptGallery.length > 0) {
        const verBar = document.createElement('div');
        verBar.style.cssText = 'margin:0 0 10px;padding:8px 10px;border-radius:9px;background:#faf8f3;border:1px solid var(--border);display:flex;align-items:center;gap:6px;flex-wrap:wrap';
        verBar.innerHTML = `<span style="font-size:12px;font-weight:600;color:var(--ink)">📚 ${t(`已保存的 PPT 版本（共 ${pptGallery.length} 套 · 全部同步在右侧展示板）`, `Saved PPT Decks (${pptGallery.length} · all shown on right board)`)}</span>`;
        pptGallery.forEach((deck) => {
          const isAct = st.activePptId === deck.id || (!st.activePptId && deck.id === pptGallery[pptGallery.length - 1]?.id);
          const wrap = document.createElement('span');
          wrap.style.cssText = 'display:inline-flex;align-items:center;gap:2px';
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = isAct ? 'primary' : 'ghost';
          btn.style.cssText = 'font-size:11.5px;padding:3px 9px';
          btn.disabled = busy;
          btn.textContent = `PPT V${deck.version} (${deck.slides.length}${t('页', 'p')})`;
          btn.onclick = () => void runStepAction(4, { action: 'select_ppt_version', versionId: deck.id }, [6]);
          wrap.append(btn);
          if (pptGallery.length > 1) {
            const del = document.createElement('button');
            del.type = 'button';
            del.className = 'ghost';
            del.style.cssText = 'font-size:10px;padding:2px 5px;color:var(--muted)';
            del.title = t('删除此套 PPT', 'Delete PPT version');
            del.textContent = '✕';
            del.disabled = busy;
            del.onclick = () => void runStepAction(4, { action: 'delete_ppt_version', versionId: deck.id }, [6]);
            wrap.append(del);
          }
          verBar.append(wrap);
        });
        box.append(verBar);
      }

      const secPptGen = document.createElement('div');
      secPptGen.style.cssText = 'padding-top:10px;border-top:1px solid var(--border);display:flex;flex-wrap:wrap;gap:8px;align-items:center';
      const collectLiveSlides = () => {
        const cards = Array.from(box.querySelectorAll('.ppt-slide-editor-card'));
        if (!cards.length) return slides.map((s, i) => ({ ...s, index: i }));
        return cards.map((c, i) => {
          const rawBullets = (c.querySelector('.ppt-slide-bullets-input') as HTMLTextAreaElement)?.value || '';
          const bullets = rawBullets
            .split('\n')
            .map((line) => line.replace(/^[-•·*\s]+/, '').trim())
            .filter(Boolean);
          return {
            ...slides[i],
            index: i,
            title: (c.querySelector('.ppt-slide-title-input') as HTMLInputElement)?.value.trim() || slides[i]?.title || `${String(i + 1).padStart(2, '0')} · ${t('幻灯片', 'Slide')}`,
            bullets: bullets.length ? bullets : slides[i]?.bullets || [],
            speakerNotes: (c.querySelector('.ppt-slide-notes-input') as HTMLTextAreaElement)?.value.trim() ?? slides[i]?.speakerNotes ?? '',
            imagePrompt: (c.querySelector('.ppt-slide-prompt-input') as HTMLTextAreaElement)?.value.trim() || slides[i]?.imagePrompt || '',
          };
        });
      };

      const curPptCount = pptCountDraft ?? (hasSlides ? slides.length : 6);
      const pptCountWrap = document.createElement('div');
      pptCountWrap.style.cssText = 'display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--ink);background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:4px 8px';
      pptCountWrap.innerHTML = `
        <span>${t('PPT 页数', 'Slides')}</span>
        <button type="button" class="ppt-preset-btn ${curPptCount === 6 ? 'primary' : ''}" data-ppt-preset="6" style="font-size:11.5px;padding:2px 8px">${t('6 页（标准提案）', '6 Slides')}</button>
        <button type="button" class="ppt-preset-btn ${curPptCount === 8 ? 'primary' : ''}" data-ppt-preset="8" style="font-size:11.5px;padding:2px 8px">${t('8 页（完整汇报）', '8 Slides')}</button>
        <input id="ppt-slide-count" type="number" min="4" max="12" value="${curPptCount}" style="width:48px;padding:2px 6px;border:1px solid var(--border);border-radius:6px;font-size:12px;text-align:center" />
      `;
      const pptCountInputEl = pptCountWrap.querySelector('#ppt-slide-count') as HTMLInputElement;
      pptCountInputEl.addEventListener('input', () => {
        const v = Number(pptCountInputEl.value);
        if (Number.isFinite(v) && v >= 4 && v <= 12) pptCountDraft = v;
      });
      pptCountWrap.querySelectorAll<HTMLButtonElement>('.ppt-preset-btn').forEach((pb) => {
        pb.addEventListener('click', () => {
          const v = Number(pb.dataset.pptPreset || 6);
          pptCountDraft = v;
          pptCountInputEl.value = String(v);
          pptCountWrap.querySelectorAll<HTMLButtonElement>('.ppt-preset-btn').forEach((x) => {
            x.classList.toggle('primary', Number(x.dataset.pptPreset) === v);
          });
        });
      });
      secPptGen.append(pptCountWrap);

      const triggerRegenPptAsync = async (feedback: string) => {
        if (!workshop || busy) return;
        const count = Math.max(4, Math.min(12, Number(pptCountInputEl.value) || pptCountDraft || 6));
        pptCountDraft = count;
        busy = true;
        renderTopbar();
        render();
        showToast(t(`⏳ 正在推理生成 ${count} 页项目提案 PPT 大纲、核心要点与 16:9 配图提示词…`, `⏳ Reasoning ${count}-slide PPT outline & visual prompts…`), 'ok');
        try {
          const done = await apiWithJobPoll<{ workshop: Workshop }>(
            `/api/workshops/${workshop.id}/steps/4/action`,
            {
              action: 'regenerate_ppt_slides',
              count,
              style: curStyle,
              feedback,
              engine: currentEnginePayload(),
            }
          );
          if (done.workshop) workshop = done.workshop;
          pptCountDraft = workshop.steps[4]?.pptSlides?.length || count;
          await syncMaterializedArtifacts(4, [6]);
          showToast(t(`✓ 已推理生成 ${pptCountDraft} 页 PPT 大纲并同步至右侧原型展示板`, `✓ Generated ${pptCountDraft}-slide PPT deck & synced to Prototype Board`), 'ok');
        } catch (err) {
          showToast((err as Error).message || t('生成 PPT 大纲失败，请重试', 'Failed to generate PPT outline'), 'error');
        } finally {
          busy = false;
          renderTopbar();
          render();
        }
      };

      const genPptOutlineBtn = document.createElement('button');
      genPptOutlineBtn.type = 'button';
      genPptOutlineBtn.className = hasSlides ? 'primary' : 'accent';
      genPptOutlineBtn.style.fontSize = hasSlides ? '12px' : '13px';
      genPptOutlineBtn.disabled = busy;
      genPptOutlineBtn.textContent = hasSlides
        ? t(`➕ 新建一套 PPT（V${pptGallery.length + 1} · 保留旧版）`, `➕ New PPT Deck (V${pptGallery.length + 1})`)
        : t('✨ AI 推理生成 PPT 大纲与内容', '✨ Generate PPT Outline & Content');
      secPptGen.append(genPptOutlineBtn);

      const pptIterDetails = document.createElement('details');
      pptIterDetails.style.cssText = 'width:100%;margin-top:4px';
      pptIterDetails.innerHTML = `<summary style="cursor:pointer;font-size:12px;color:var(--muted)">💡 ${t('可选：补充汇报受众、重点章节或商业/技术要求后再生成 PPT', 'Optional: Add audience, focus sections, or pitch requirements')}</summary>`;
      const pptIterWrap = createOptionIterationPanel({
        draftKey: `step4-ppt-${workshop?.id || ''}`,
        submitTriggers: [genPptOutlineBtn],
        title: t('💡 补充 PPT 提案方向与受众要求', '💡 Add PPT Pitch Focus & Audience'),
        placeholder: t('例如：面向投资人/评审老师，重点突出适老化硬件成本、社区试点路径与商业模式…', 'e.g., Pitch to judges/investors, highlight user journey, cost, and pilot plan…'),
        buttonLabel: hasSlides ? t('➕ 按新要求生成新版 PPT', '➕ Generate New PPT Version') : t('✨ 按要求生成 PPT 大纲', '✨ Generate PPT Outline'),
        disabled: busy,
        onSubmit: (feedback) => triggerRegenPptAsync(feedback),
      });
      pptIterWrap.style.width = '100%';
      pptIterDetails.append(pptIterWrap);
      secPptGen.append(pptIterDetails);

      if (hasSlides) {
        const genAllSlidesBtn = document.createElement('button');
        genAllSlidesBtn.type = 'button';
        genAllSlidesBtn.className = 'accent';
        genAllSlidesBtn.disabled = busy;
        genAllSlidesBtn.textContent = pptGenStatus
          ? pptGenStatus
          : t(`🖼️ 一键逐页生成全部 ${slides.length} 页 PPT 配图（16:9）`, `🖼️ Generate All ${slides.length} Slide Visuals (16:9)`);
        genAllSlidesBtn.onclick = () => void triggerStep5PptGenerateAll(collectLiveSlides());
        secPptGen.append(genAllSlidesBtn);

        if (pptGenProgress.total > 0) {
          const stopPptBtn = document.createElement('button');
          stopPptBtn.type = 'button';
          stopPptBtn.className = 'ghost';
          stopPptBtn.style.fontSize = '12px';
          stopPptBtn.textContent = t('⏹ 停止批量生成', '⏹ Stop');
          stopPptBtn.onclick = () => {
            pptCancelRequested = true;
          };
          secPptGen.append(stopPptBtn);
        }

        if (slides.length < 12) {
          const addSlideBtn = document.createElement('button');
          addSlideBtn.type = 'button';
          addSlideBtn.className = 'ghost';
          addSlideBtn.style.fontSize = '12px';
          addSlideBtn.disabled = busy;
          addSlideBtn.textContent = t('+ 添加一页', '+ Add Slide');
          addSlideBtn.onclick = () => {
            const live = collectLiveSlides();
            const n = live.length + 1;
            live.push({
              index: n - 1,
              title: `${String(n).padStart(2, '0')} · ${t('补充章节', 'Additional Slide')}`,
              bullets: [t('补充核心观点与方案细节', 'Add key takeaway')],
              speakerNotes: '',
              layout: 'solution',
              imagePrompt: t('现代极简产品展示场景，16:9 宽景构图，自然光影，无文字', 'Modern minimalist presentation visual, 16:9 wide shot, no text'),
            });
            void runStepAction(4, { action: 'update_ppt_slides', slides: live }, [6]);
          };
          secPptGen.append(addSlideBtn);
        }

        const savePptBtn = document.createElement('button');
        savePptBtn.type = 'button';
        savePptBtn.className = 'ghost';
        savePptBtn.style.fontSize = '12px';
        savePptBtn.disabled = busy;
        savePptBtn.textContent = t('💾 保存 PPT 文案并同步右侧', '💾 Save & Sync PPT');
        savePptBtn.onclick = () => {
          const deckTitleVal = (box.querySelector('#ppt-deck-title-input') as HTMLInputElement)?.value.trim() || st.pptTitle || '';
          const deckSubVal = (box.querySelector('#ppt-deck-sub-input') as HTMLInputElement)?.value.trim() || st.pptSubtitle || '';
          void runStepAction(4, { action: 'update_ppt_slides', slides: collectLiveSlides(), pptTitle: deckTitleVal, pptSubtitle: deckSubVal }, [6]);
        };
        secPptGen.append(savePptBtn);
      }
      box.append(secPptGen);

      if (!hasSlides) {
        const emptyHint = document.createElement('div');
        emptyHint.style.cssText = 'margin-top:12px;padding:18px 16px;border-radius:10px;border:1.5px dashed var(--border);background:#faf8f3;text-align:center;color:var(--muted);font-size:13px;line-height:1.65';
        emptyHint.innerHTML = `<div style="font-size:22px;margin-bottom:4px">📊</div><strong style="color:var(--ink);display:block;margin-bottom:4px">${t('尚未生成 PPT 演示文稿原型', 'No PPT Pitch Deck Yet')}</strong>${t('点击上方「✨ AI 推理生成 PPT 大纲与内容」，模型将结合前序洞察推理每页标题、要点、演讲备注与画面提示词，再由本地图片模型逐页生成 16:9 幻灯片配图。', 'Click "✨ Generate PPT Outline & Content" above to reason slide outlines, bullets, speaker notes, and 16:9 visuals.')}`;
        box.append(emptyHint);
      } else {
        const deckHeader = document.createElement('div');
        deckHeader.style.cssText = 'margin-top:10px;padding:10px 12px;border-radius:9px;background:#f5f3ff;border:1px solid #ddd6fe;display:grid;grid-template-columns:1fr 1fr;gap:8px';
        deckHeader.innerHTML = `
          <div>
            <label style="display:block;font-size:11px;color:#5b21b6;font-weight:600;margin-bottom:3px">${t('PPT 主标题', 'Deck Title')}</label>
            <input id="ppt-deck-title-input" type="text" value="${escapeHtml(st.pptTitle || '')}" style="width:100%;font-size:13px;font-weight:700;padding:6px 8px;border:1px solid #c4b5fd;border-radius:7px;background:#fff;box-sizing:border-box" />
          </div>
          <div>
            <label style="display:block;font-size:11px;color:#5b21b6;font-weight:600;margin-bottom:3px">${t('副标题 / 汇报主题', 'Subtitle')}</label>
            <input id="ppt-deck-sub-input" type="text" value="${escapeHtml(st.pptSubtitle || '')}" style="width:100%;font-size:12.5px;padding:6px 8px;border:1px solid #c4b5fd;border-radius:7px;background:#fff;box-sizing:border-box" />
          </div>
        `;
        box.append(deckHeader);

        if (pptGenProgress.total > 0) {
          const pct = Math.round((pptGenProgress.current / pptGenProgress.total) * 100);
          const progWrap = document.createElement('div');
          progWrap.style.cssText = 'margin-top:8px;background:#ece8df;height:6px;border-radius:999px;overflow:hidden';
          progWrap.innerHTML = `<div style="width:${pct}%;height:100%;background:#6d28d9;transition:width .25s ease"></div>`;
          box.append(progWrap);
        }

        const slidesGrid = document.createElement('div');
        slidesGrid.className = 'proto-gallery-grid';
        slidesGrid.style.cssText = 'margin-top:12px;grid-template-columns:repeat(auto-fill,minmax(285px,1fr));gap:14px';
        slides.forEach((slide, sIdx) => {
          const card = document.createElement('article');
          card.className = `proto-ver-card ppt-slide-editor-card ${slide.dataUrl ? 'is-selected' : ''}`;
          const numLabel = String(sIdx + 1).padStart(2, '0');
          const bulletsText = Array.isArray(slide.bullets) ? slide.bullets.join('\n') : '';
          card.innerHTML = `
            <div class="proto-ver-img-wrap" style="aspect-ratio:16/9;min-height:135px;background:#f5f2eb;display:flex;align-items:center;justify-content:center">
              ${
                slide.dataUrl
                  ? `<img src="${escapeHtml(slide.dataUrl)}" alt="${escapeHtml(slide.title)}" style="width:100%;height:100%;object-fit:cover" /><span class="proto-ver-zoom" aria-hidden="true">🔍</span>`
                  : `<div style="font-size:12.5px;color:var(--muted);padding:16px;text-align:center">${t(`第 ${numLabel} 页 16:9 配图待生成`, `Slide ${numLabel} visual pending`)}</div>`
              }
              <span class="proto-ver-badge">P${numLabel}</span>
              ${slides.length > 1 ? `<button type="button" class="ppt-del-btn" title="${t('删除此页', 'Delete slide')}" style="position:absolute;top:6px;right:6px;background:rgba(24,24,27,0.72);color:#fff;border:0;border-radius:999px;width:22px;height:22px;font-size:11px;cursor:pointer;display:flex;align-items:center;justify-content:center">✕</button>` : ''}
            </div>
            <div class="proto-ver-meta" style="padding:10px 12px">
              <input type="text" class="ppt-slide-title-input" value="${escapeHtml(slide.title || '')}" style="width:100%;font-weight:700;font-size:13.5px;border:1px solid var(--border);border-radius:7px;padding:7px 9px;margin-bottom:6px;box-sizing:border-box" />
              <textarea class="ppt-slide-bullets-input" rows="4" placeholder="${t('每行一条核心要点…', 'One bullet per line…')}" style="width:100%;font-size:12.5px;line-height:1.5;border:1px solid var(--border);border-radius:7px;padding:7px 9px;resize:vertical;box-sizing:border-box">${escapeHtml(bulletsText)}</textarea>
              <details style="margin-top:6px">
                <summary style="cursor:pointer;font-size:11.5px;color:var(--muted)">🎙️ ${t('演讲者备注（可编辑）', 'Speaker Notes')}</summary>
                <textarea class="ppt-slide-notes-input" rows="2" style="width:100%;margin-top:4px;font-size:12px;line-height:1.45;border:1px solid var(--border);border-radius:7px;padding:6px 8px;resize:vertical;box-sizing:border-box">${escapeHtml(slide.speakerNotes || '')}</textarea>
              </details>
              <details style="margin-top:6px" ${slide.imagePrompt ? 'open' : ''}>
                <summary style="cursor:pointer;font-size:11.5px;color:var(--muted)">🎯 ${t('16:9 配图提示词（可微调）', '16:9 Visual Prompt')}</summary>
                <textarea class="ppt-slide-prompt-input" rows="2" style="width:100%;margin-top:4px;font-size:12px;line-height:1.45;border:1px solid var(--border);border-radius:7px;padding:6px 8px;resize:vertical;box-sizing:border-box">${escapeHtml(slide.imagePrompt || '')}</textarea>
              </details>
              ${slide.elapsedMs ? `<small style="display:block;margin-top:4px;color:var(--muted)">${(slide.elapsedMs / 1000).toFixed(1)}s</small>` : ''}
            </div>
          `;
          card.querySelector('.ppt-del-btn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            const live = collectLiveSlides();
            if (live.length <= 1) return;
            live.splice(sIdx, 1);
            void runStepAction(4, { action: 'update_ppt_slides', slides: live.map((x, idx2) => ({ ...x, index: idx2 })) }, [6]);
          });
          if (slide.dataUrl) {
            card.querySelector('img')?.addEventListener('click', () => {
              openImageLightbox(slide.dataUrl!, `${slide.title}`);
            });
          }

          const btnRow = document.createElement('div');
          btnRow.style.cssText = 'display:flex;gap:6px;margin-top:6px';
          const genOneBtn = document.createElement('button');
          genOneBtn.type = 'button';
          genOneBtn.className = slide.dataUrl ? '' : 'primary';
          genOneBtn.style.cssText = 'flex:1;font-size:12px;padding:6px 8px';
          genOneBtn.disabled = busy;
          genOneBtn.textContent = slide.dataUrl
            ? t(`🔄 重绘第 ${numLabel} 页配图`, `🔄 Regen P${numLabel}`)
            : t(`🎨 生成第 ${numLabel} 页配图`, `🎨 Gen P${numLabel}`);
          genOneBtn.onclick = () => {
            const live = collectLiveSlides();
            const cur = live[sIdx] || slide;
            void triggerStep5PptSlide(sIdx, live.length, cur);
          };

          const upInput = document.createElement('input');
          upInput.type = 'file';
          upInput.accept = 'image/*';
          upInput.style.display = 'none';
          upInput.onchange = async () => {
            const file = upInput.files?.[0];
            upInput.value = '';
            if (!file) return;
            const rawUrl = await new Promise<string>((resolve, reject) => {
              const r = new FileReader();
              r.onload = () => resolve(String(r.result || ''));
              r.onerror = () => reject(new Error(t('读取图片失败', 'Failed to read image')));
              r.readAsDataURL(file);
            });
            const live = collectLiveSlides();
            if (live[sIdx]) live[sIdx] = { ...live[sIdx], dataUrl: rawUrl };
            await runStepAction(4, { action: 'update_ppt_slides', slides: live }, [6]);
            showToast(t(`已上传第 ${numLabel} 页 PPT 配图`, `Uploaded visual for slide ${numLabel}`), 'ok');
          };
          const upBtn = document.createElement('button');
          upBtn.type = 'button';
          upBtn.className = 'ghost';
          upBtn.style.cssText = 'font-size:12px;padding:6px 8px;white-space:nowrap';
          upBtn.disabled = busy;
          upBtn.textContent = t('📷 上传配图', '📷 Upload');
          upBtn.onclick = () => upInput.click();

          const voicePptBtn = createPerImageVoiceOptimizeButton({
            label: t('🎤 语音优化', '🎤 Voice'),
            disabled: busy,
            onSpoken: (spoken) => {
              const live = collectLiveSlides();
              const cur = live[sIdx] || slide;
              const promptEl = card.querySelector('.ppt-slide-prompt-input') as HTMLTextAreaElement | null;
              const curPrompt = promptEl?.value.trim() || cur.imagePrompt || '';
              const mergedPrompt = curPrompt ? `${curPrompt}；${spoken}` : spoken;
              if (promptEl) promptEl.value = mergedPrompt;
              void triggerStep5PptSlide(sIdx, live.length, { ...cur, imagePrompt: mergedPrompt });
            },
          });
          voicePptBtn.style.cssText = 'font-size:12px;padding:6px 8px;white-space:nowrap';

          btnRow.append(genOneBtn, voicePptBtn, upBtn, upInput);
          card.append(btnRow);
          slidesGrid.append(card);
        });
        box.append(slidesGrid);
      }
    } else {
      // ② Style picker
      const secSt = document.createElement('div');
      secSt.style.marginBottom = '12px';
      secSt.innerHTML = `<div class="proto-step-label">${t('② 选择视觉风格', '② Visual Style')}</div>`;
      const stChips = document.createElement('div');
      stChips.className = 'proto-studio-chips';
      STYLES.forEach((item) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = curStyle === item.id ? 'primary' : '';
        b.textContent = item.label;
        b.disabled = busy;
        b.onclick = () => runStepAction(4, { action: 'set_prototype_config', scenario: curScenario, style: item.id }, []);
        stChips.append(b);
      });
      secSt.append(stChips);
      if (!uploadOnly) box.append(secSt);

      // ③ Generate button + upload fallback
      const secGen = document.createElement('div');
      secGen.style.cssText = 'padding-top:10px;border-top:1px solid var(--border);display:flex;flex-wrap:wrap;gap:8px;align-items:center';
      const genBtn = document.createElement('button');
      genBtn.type = 'button';
      genBtn.className = 'accent';
      genBtn.textContent = gallery.length
        ? t(`🎨 再生成一版原型图（V${gallery.length + 1}）`, `🎨 Generate Next Version (V${gallery.length + 1})`)
        : t('🎨 立即用本地模型生成原型图（V1）', '🎨 Generate Prototype with Local Model (V1)');
      genBtn.disabled = busy || blocked;
      genBtn.onclick = () => void triggerStep5SdGenerate('');
      if (!uploadOnly) secGen.append(genBtn);

      if (!uploadOnly && curScenario === 'app') {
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
            await triggerStep5SdGenerate(note);
          }
        };
        secGen.append(batchUiBtn);
      }

      const uploadLabel = document.createElement('label');
      uploadLabel.className = 'table-act-btn';
      uploadLabel.style.cursor = 'pointer';
      uploadLabel.textContent = uploadOnly ? t('📷 上传界面截图或草图', '📷 Upload UI image or sketch') : t('📷 上传手绘草图', '📷 Upload Sketch');
      const fileInput = document.createElement('input');
      fileInput.type = 'file';
      fileInput.accept = 'image/*,.heic,.heif';
      fileInput.hidden = true;
      fileInput.onchange = async () => {
        const file = fileInput.files?.[0];
        fileInput.value = '';
        if (!file) return;
        if (file.size > 20 * 1024 * 1024) {
          showToast(t('图片体积超过 20 MB，请压缩后重试', 'Image exceeds 20 MB; please compress and retry'), 'warn');
          return;
        }
        try {
          const dataUrl = await compressImageToDataUrl(file, 1600);
          await runStepAction(4, { action: 'upload_prototype_image', dataUrl }, [6]);
          if (workshop?.steps[4]?.customPrototypeImage === dataUrl && workshop.artifacts.saved[6]?.includes(dataUrl)) {
            showToast(t('✓ 已上传原型草图并同步右侧展板', '✓ Sketch uploaded and synced'), 'ok');
          }
        } catch (err) {
          showToast((err as Error).message || t('上传原型图片失败', 'Failed to upload prototype image'), 'error');
        }
      };
      uploadLabel.append(fileInput);
      secGen.append(uploadLabel);
      box.append(secGen);

      // ④ Prototype Version Gallery
      if (gallery.length > 0) {
        const secGal = document.createElement('div');
        secGal.style.cssText = 'margin-top:12px;padding-top:10px;border-top:1px solid var(--border)';
        secGal.innerHTML = `<div class="proto-step-label">${uploadOnly ? t(`原型版本（共 ${gallery.length} 版）`, `Prototype versions (${gallery.length})`) : t(`④ 原型迭代版本画廊（共 ${gallery.length} 版 · 可继续在下方聊天框输入修改意见迭代）`, `④ Prototype Versions (${gallery.length} · iterate further in chat below)`)}</div>`;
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
            openImageLightbox(ver.dataUrl, `${t(`原型版本 V${ver.version}`, `Prototype V${ver.version}`)}${ver.note ? ` · ${ver.note}` : ''}`);
          });
          const pickBtn = document.createElement('button');
          pickBtn.type = 'button';
          pickBtn.className = isSelected ? 'primary' : '';
          pickBtn.style.cssText = 'width:100%;margin-top:6px;font-size:12px;padding:6px 8px';
          pickBtn.textContent = isSelected
            ? t('✓ 已选为最终输出产物（5-1）', '✓ Selected for Card 5-1')
            : t(`选用 V${ver.version} 到产物卡片`, `Use V${ver.version} for Card 5-1`);
          pickBtn.disabled = busy || isSelected;
          pickBtn.onclick = () => runStepAction(4, { action: 'select_prototype_version', versionId: ver.id }, [6]);
          const voiceUiBtn = createPerImageVoiceOptimizeButton({
            label: t('🎤 语音优化此图（生成新版）', '🎤 Voice Optimize UI'),
            disabled: busy || blocked,
            onSpoken: (spoken) => {
              void triggerStep5SdGenerate(spoken);
            },
          });
          voiceUiBtn.style.cssText = 'width:100%;margin-top:6px;font-size:12px;padding:6px 8px';
          if (!uploadOnly) card.append(voiceUiBtn);
          card.append(pickBtn);
          grid.append(card);
        });
        secGal.append(grid);
        box.append(secGal);
      }
    }

    container.append(box);
  }

  // Legacy storyboard panel editor if storyboard mode is active
  if (idx === 4 && !st.confirmed && st.prototypeImage === 2 && st.storyboardPanels?.length === 9) {
    const box = document.createElement('div');
    box.className = 'card-box';
    {
      const sb = document.createElement('div');
      sb.style.cssText = 'margin-top:12px;padding-top:10px;border-top:1px solid var(--border)';
      if (!st.storyApproved) {
        sb.innerHTML =
          `<strong>${t('九格分镜核对（可直接编辑每格标题与描述）', '9-Panel Storyboard Review (Edit Titles & Descriptions)')}</strong>` +
          `<div style="display:flex;flex-direction:column;gap:6px;margin:8px 0 10px">` +
          st.storyboardPanels
            .map(
              (p, i) => `
                <div style="display:grid;grid-template-columns:24px minmax(96px,0.38fr) 1fr;gap:6px;align-items:center">
                  <span style="font-size:12px;color:var(--muted);text-align:center;font-weight:600">${i + 1}</span>
                  <input type="text" data-sb-title="${i}" value="${escapeHtml(p.title)}" placeholder="${t('分镜标题', 'Panel title')}" ${busy ? 'disabled' : ''} style="padding:5px 8px;border:1px solid var(--border);border-radius:6px;font-size:12.5px;background:#fff;min-width:0" />
                  <input type="text" data-sb-desc="${i}" value="${escapeHtml(p.desc)}" placeholder="${t('分镜画面与动作描述', 'Scene & action description')}" ${busy ? 'disabled' : ''} style="padding:5px 8px;border:1px solid var(--border);border-radius:6px;font-size:12.5px;background:#fff;min-width:0" />
                </div>`
            )
            .join('') +
          `</div>`;
        const okBtn = document.createElement('button');
        okBtn.className = 'primary';
        okBtn.textContent = t('确认九格分镜并生成故事板', 'Confirm 9-Panel Storyboard');
        okBtn.disabled = busy;
        okBtn.onclick = async () => {
          if (!workshop || busy) return;
          const editedPanels = st.storyboardPanels!.map((orig, i) => {
            const titleEl = sb.querySelector<HTMLInputElement>(`[data-sb-title="${i}"]`);
            const descEl = sb.querySelector<HTMLInputElement>(`[data-sb-desc="${i}"]`);
            return {
              title: (titleEl?.value ?? orig.title).trim() || orig.title,
              desc: (descEl?.value ?? orig.desc).trim() || orig.desc,
            };
          });
          const isModified = editedPanels.some(
            (p, i) => p.title !== st.storyboardPanels![i].title || p.desc !== st.storyboardPanels![i].desc
          );
          busy = true;
          renderTopbar();
          render();
          try {
            if (isModified) {
              const updRes = await api<{ workshop: Workshop }>(`/api/workshops/${workshop.id}/steps/4/action`, {
                method: 'POST',
                body: JSON.stringify({
                  action: 'update_storyboard_panels',
                  panels: editedPanels,
                  engine: currentEnginePayload(),
                }),
              });
              workshop = updRes.workshop;
            }
            const appRes = await api<{ workshop: Workshop }>(`/api/workshops/${workshop.id}/steps/4/action`, {
              method: 'POST',
              body: JSON.stringify({
                action: 'approve_storyboard',
                engine: currentEnginePayload(),
              }),
            });
            workshop = appRes.workshop;
            await syncMaterializedArtifacts(4, [6]);
          } catch (err) {
            showToast((err as Error).message, 'error');
          } finally {
            busy = false;
            renderTopbar();
            render();
          }
        };
        sb.append(okBtn);
      } else {
        sb.innerHTML =
          `<strong>${t('九格分镜核对（每格最多两行）', '9-Panel Storyboard (Confirmed)')}</strong>` +
          st.storyboardPanels
            .map((p) => `<p style="margin:4px 0;font-size:13px"><strong>${escapeHtml(p.title)}</strong> — ${escapeHtml(p.desc)}</p>`)
            .join('');
        const done = document.createElement('p');
        done.style.color = 'var(--ok)';
        done.textContent = t('✓ 九格分镜已确认', '✓ 9-Panel Storyboard Confirmed');
        sb.append(done);
      }
      box.append(sb);
    }
    container.append(box);
  }

  // Step 06: Stanford d.school Test & Feedback Capture Studio + Prototype Loop-Back
  if (idx === 5) {
    const studio = document.createElement('div');
    studio.className = 'card-box dschool-test-studio';

    // 1. d.school Field Testing Rules Strip
    const rules = document.createElement('div');
    rules.className = 'dschool-rules-strip';
    rules.innerHTML = `<strong>🎓 ${t('斯坦福 d.school 现场测试守则：', 'Stanford d.school Test Rules:')}</strong>
      <span>① ${t('展示而非推销', 'Show, don’t tell')}</span>
      <span>② ${t('让用户亲手操作原型', 'Let them experience it')}</span>
      <span>③ ${t('多问「你此刻在想什么？」', 'Ask "What are you thinking?"')}</span>
      <span>④ ${t('如实记录犹豫与原话', 'Capture hesitation & exact quotes')}</span>`;
    studio.append(rules);

    // 2. Clickable Step 05 Prototype Showcase Strip (for live user presentation)
    const protoSt = workshop.steps[4];
    const protoThumbs: Array<{ src: string; label: string }> = [];
    (protoSt?.storyboardFrames || []).forEach((f) => {
      if (f.dataUrl) protoThumbs.push({ src: f.dataUrl, label: f.title || t(`分镜 ${f.index + 1}`, `Frame ${f.index + 1}`) });
    });
    (protoSt?.prototypeGallery || []).forEach((p) => {
      if (!p.dataUrl) return;
      const thumb = { src: p.dataUrl, label: `UI V${p.version}` };
      if (p.id === protoSt.selectedPrototypeId) protoThumbs.unshift(thumb);
      else protoThumbs.push(thumb);
    });
    (protoSt?.forma3dGallery || []).forEach((m) => {
      if (m.previewDataUrl) protoThumbs.push({ src: m.previewDataUrl, label: `3D V${m.version}` });
    });
    if (protoThumbs.length > 0) {
      const stripWrap = document.createElement('div');
      stripWrap.innerHTML = `<div style="font-size:12px;font-weight:700;color:var(--ink);margin-bottom:4px">🖼️ ${t(`第 05 步待测原型（共 ${protoThumbs.length} 张 · 点击全屏展示给测试用户）`, `Step 05 Prototypes (${protoThumbs.length} · Click to present full-screen)`)}</div>`;
      const strip = document.createElement('div');
      strip.className = 'dschool-proto-strip';
      protoThumbs.slice(0, 12).forEach((item) => {
        const tb = document.createElement('button');
        tb.type = 'button';
        tb.className = 'dschool-proto-thumb';
        tb.innerHTML = `<img src="${escapeHtml(item.src)}" alt="${escapeHtml(item.label)}" /><span>${escapeHtml(item.label)}</span>`;
        tb.onclick = () => openImageLightbox(item.src, item.label);
        strip.append(tb);
      });
      stripWrap.append(strip);
      studio.append(stripWrap);
    }

    // 3. Test Goal & Pre-Test Checklist Generation
    if (!st.ready && st.fields['测试目标']) {
      const prepRow = document.createElement('div');
      prepRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:10px 12px;border-radius:10px;background:#f8fafc;border:1px solid #cbd5e1';
      prepRow.innerHTML = `<div style="font-size:12.5px;color:#334155"><strong>${t('测试前准备', 'Pre-Test Checklist')}</strong> · ${t('可先生成「测试问题清单（6-1）」与空白「四格反馈表（6-2）」', 'Generate Test Checklist (6-1) & blank Feedback Grid (6-2)')}</div>`;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'primary';
      b.style.fontSize = '12px';
      b.textContent = t('确认并生成测试材料（6-1 / 6-2）', 'Generate Test Materials (6-1 / 6-2)');
      b.disabled = busy;
      b.onclick = () => runStepAction(5, { action: 'confirm_test_materials' }, [7, 8]);
      prepRow.append(b);
      studio.append(prepRow);
    }

    // 4. Interactive 4-Quadrant Feedback Capture Grid Studio (+ / △ / ? / 💡) with per-quadrant SenseVoice!
    const fg = st.feedbackGrid || { positive: '', negative: '', question: '', newIdea: '' };
    const quadTitle = document.createElement('div');
    quadTitle.innerHTML = `<strong style="font-size:13px">📋 ${t('d.school 四象限测试反馈捕获表（边测边记 / 支持逐格语音转录）', 'd.school 4-Quadrant Feedback Capture Grid (Live Typing or Voice)')}</strong>`;
    studio.append(quadTitle);

    const quadGrid = document.createElement('div');
    quadGrid.className = 'dschool-quad-grid';
    const quadDefs: Array<{ key: 'positive' | 'negative' | 'question' | 'newIdea'; cls: string; title: string; ph: string; val: string }> = [
      { key: 'positive', cls: 'q-pos', title: t('+ 有效亮点（喜欢 / 顺手）', '+ Worked Well'), ph: t('记录用户眼前一亮或操作最顺畅的地方…', 'What delighted or worked smoothly…'), val: fg.positive || '' },
      { key: 'negative', cls: 'q-neg', title: t('△ 痛点卡点（困惑 / 需要改）', '△ Needs Change / Friction'), ph: t('记录用户犹豫、报错、找不到按钮或吐槽的原话…', 'Where users hesitated, struggled, or pushed back…'), val: fg.negative || '' },
      { key: 'question', cls: 'q-ask', title: t('? 用户疑问（没看懂 / 追问）', '? Questions Raised'), ph: t('记录用户主动提出的问题或未理解的概念…', 'Questions users asked during the test…'), val: fg.question || '' },
      { key: 'newIdea', cls: 'q-new', title: t('💡 突发新点子（延伸灵感）', '💡 New Ideas'), ph: t('记录测试现场碰撞出的新功能或场景灵感…', 'Fresh ideas sparked during testing…'), val: fg.newIdea || '' },
    ];
    const quadInputs: Record<string, HTMLTextAreaElement> = {};
    const saveGridBtn = document.createElement('button');
    const loopBackBtn = document.createElement('button');
    const feedbackOwner = workshop.id;
    const recordingInput = createRecordingInputs(
      () => !busy && page === 5 && workshop?.id === feedbackOwner, [saveGridBtn, loopBackBtn]
    );
    quadDefs.forEach((qd) => {
      const qBox = document.createElement('div');
      qBox.className = `dschool-quad-box ${qd.cls}`;
      const qHead = document.createElement('div');
      qHead.className = 'dschool-quad-head';
      qHead.style.flexWrap = 'wrap';
      qHead.innerHTML = `<strong>${escapeHtml(qd.title)}</strong>`;
      const ta = document.createElement('textarea');
      ta.placeholder = qd.ph;
      ta.value = qd.val;
      quadInputs[qd.key] = ta;
      const vBtn = createPerImageVoiceOptimizeButton({
        label: t('🎙 语音记', '🎙 Voice'),
        purpose: 'feedback',
        disabled: busy,
        onSpoken: (spoken) => {
          ta.value = ta.value.trim() ? `${ta.value.trim()}\n${spoken}` : spoken;
          showToast(t(`已转录至「${qd.title}」`, `Added voice note to "${qd.title}"`), 'ok');
        },
      });
      vBtn.style.cssText = 'font-size:11.5px;padding:5px 9px;min-height:26px;white-space:nowrap';
      qHead.append(vBtn, recordingInput(ta, qd.title, vBtn));
      qBox.append(qHead, ta);
      quadGrid.append(qBox);
    });
    studio.append(quadGrid);

    // 5. Priority Improvements + Save & Sync + d.school Loop-Back to Step 05 Prototype!
    const impWrap = document.createElement('div');
    impWrap.innerHTML = `<label style="display:block;font-size:12.5px;font-weight:700;color:var(--ink);margin-bottom:4px">🛠️ ${t('本轮优先改进项（Top 1–3 具体改动动作）', 'Priority Improvements (Top 1–3 Concrete Changes)')}</label>`;
    const impTa = document.createElement('textarea');
    impTa.style.cssText = 'width:100%;min-height:58px;font-size:12.5px;line-height:1.5;padding:7px 9px;border:1px solid var(--border);border-radius:8px;box-sizing:border-box';
    impTa.placeholder = t('例如：1. 增大扶手紧急按钮护圈防误触；2. 增加 5 秒语音取消倒计时…', 'e.g., 1. Add tactile guard around SOS button; 2. Add 5s voice cancel window…');
    impTa.value = st.fields['优先改进项'] || st.fields['本轮改进'] || '';
    impWrap.append(recordingInput(impTa, t('本轮优先改进项', 'Priority Improvements')), impTa);
    studio.append(impWrap);

    const loopBar = document.createElement('div');
    loopBar.className = 'dschool-loop-bar';

    saveGridBtn.type = 'button';
    saveGridBtn.className = 'primary';
    saveGridBtn.disabled = busy;
    saveGridBtn.textContent = t('💾 保存四象限与改进项（同步右侧 6-2 / 6-3）', '💾 Save Grid & Improvements (Sync Cards 6-2 / 6-3)');
    saveGridBtn.onclick = async () => {
      if (!Object.values(quadInputs).some(input => input.value.trim())) {
        showToast(t('请至少填写一项测试反馈。', 'Enter at least one observation.'), 'warn');
        return;
      }
      const saved = await runStepAction(
        5,
        {
          action: 'save_feedback_grid',
          positive: quadInputs.positive.value.trim(),
          negative: quadInputs.negative.value.trim(),
          question: quadInputs.question.value.trim(),
          newIdea: quadInputs.newIdea.value.trim(),
          improvements: impTa.value.trim(),
        },
        [7, 8, 9]
      );
      if (saved) showToast(t('✓ 四象限测试反馈与改进项已同步至右侧卡片！', '✓ Feedback Grid & improvements synced to cards!'), 'ok');
    };

    loopBackBtn.type = 'button';
    loopBackBtn.className = 'ghost';
    loopBackBtn.disabled = busy;
    loopBackBtn.style.cssText = 'border-color:#f97316;color:#c2410c;font-weight:600';
    loopBackBtn.textContent = t('🔄 带着改进项回到第 05 步迭代 V2 原型', '🔄 Loop Back to Step 05 (Iterate V2 Prototype)');
    loopBackBtn.onclick = () => {
      const carry = impTa.value.trim() || quadInputs.negative.value.trim();
      if (carry && workshop) {
        iterDraftByKey.set(`step4-sb-${workshop.id}`, t(`基于第 06 步用户测试反馈迭代：${carry}`, `Iterate from Step 06 test feedback: ${carry}`));
      }
      showToast(t('已将本轮测试改进意见带入第 05 步原型迭代区！', 'Carried test improvements into Step 05 Prototype Studio!'), 'ok');
      void go(4);
    };

    loopBar.append(saveGridBtn, loopBackBtn);
    studio.append(loopBar);

    if (st.ready && st.fields['现场反馈']) {
      studio.append(
        createOptionIterationPanel({
          draftKey: `step5-fb-${workshop?.id || ''}`,
          title: t('✨ AI 辅助归纳补充反馈（自动更新四象限）', '✨ AI Re-Cluster Additional Feedback'),
          placeholder: t('输入或语音补充新的测试观察、用户原话或改进方向…', 'Type or speak new test observations or improvement ideas…'),
          buttonLabel: t('🔄 用 AI 重新归纳四象限', '🔄 Re-Synthesize Grid with AI'),
          disabled: busy,
          onSubmit: (feedback) => runStepAction(5, { action: 'resynthesize_feedback', feedback }, [8, 9]),
        })
      );
    }
    container.append(studio);
  }
}

async function runStepAction(stepIndex: number, body: Record<string, unknown>, materializeIndexes: number[]) {
  if (!workshop || busy) return;
  busy = true;
  renderTopbar();
  render();
  try {
    const res = await api<{ workshop: Workshop }>(`/api/workshops/${workshop.id}/steps/${stepIndex}/action`, {
      method: 'POST',
      body: JSON.stringify({ ...body, engine: currentEnginePayload() }),
    });
    workshop = res.workshop;
    if (materializeIndexes.length) {
      await syncMaterializedArtifacts(stepIndex, materializeIndexes);
    }
    return true;
  } catch (err) {
    showToast((err as Error).message, 'error');
  } finally {
    busy = false;
    renderTopbar();
    render();
  }
}

class GenerationCancelled extends Error {}

async function pollAsyncJobWithProgress<T>(
  jobId: string,
  onProgress?: (msg: string, pct: number) => void,
  timeoutMs = 1_800_000,
  shouldAbort?: () => boolean
): Promise<T> {
  return withManagedJobWatch(jobId, async () => {
    const deadline = Date.now() + timeoutMs;
    const checkCancelled = () => {
      if (shouldAbort?.()) throw new GenerationCancelled(t('已停止生成', 'Generation stopped'));
    };
    while (Date.now() < deadline) {
      const interval = shouldAbort ? 200 : 1200;
      for (let elapsed = 0; elapsed < 1200; elapsed += interval) {
        checkCancelled();
        await new Promise((r) => window.setTimeout(r, interval));
      }
      checkCancelled();
      const poll = await api<{ status: string; progress?: number; message?: string; result?: T; error?: string }>(
        `/api/jobs/${encodeURIComponent(jobId)}`
      );
      if (poll.status === 'running') {
        onProgress?.(poll.message || '', typeof poll.progress === 'number' ? poll.progress : 15);
      }
      if (poll.status === 'done' && poll.result !== undefined) {
        onProgress?.('', 100);
        return poll.result;
      }
      if (poll.status === 'error') {
        checkCancelled();
        const blocked = resolveCloudBlockedToastMessage(403, poll);
        throw new Error(blocked || poll.error || t('后台任务执行失败', 'Background job failed'));
      }
    }
    throw new Error(t('处理耗时过长，请稍后重试。', 'Processing timed out.'));
  });
}

async function apiWithJobPoll<T>(url: string, payload: Record<string, unknown>, shouldAbort?: () => boolean): Promise<T> {
  const startRes = await api<{ jobId?: string; status?: string } & T>(url, {
    method: 'POST',
    body: JSON.stringify({ ...payload, asyncJob: true }),
  });
  if (!startRes.jobId) return startRes;
  return pollAsyncJobWithProgress<T>(startRes.jobId, undefined, 480_000, shouldAbort);
}

async function triggerStep5SdGenerate(iterationNote = '') {
  if (!workshop || busy || drawingBlocked() || prototypeRequiresUpload()) return;
  const st = workshop.steps[4];
  const scenario = st.prototypeScenario || 'app';
  const style = st.prototypeStyle || 'modern-ui';
  const pType =
    scenario === 'storyboard' || style === 'storyboard'
      ? 2
      : scenario === 'product' || scenario === 'service'
        ? 1
        : 0;

  busy = true;
  if (iterationNote) {
    pendingUserMessage = { stepIndex: 4, text: iterationNote };
  }
  renderTopbar();
  render();
  try {
    const res = await apiWithJobPoll<{ workshop: Workshop; version?: number }>(
      `/api/workshops/${workshop.id}/steps/4/generate-image`,
      {
        prototypeType: pType,
        scenario,
        style,
        iterationNote,
        imagePort,
        steps: sdParams.steps,
        sdParams: buildSdParamsPayload(),
        engine: currentEnginePayload(),
      }
    );
    workshop = res.workshop;
    await refreshImageEngine();
    await syncMaterializedArtifacts(4, [6]);
    showToast(t(`已由本地 FLUX.2 Klein 4B 生成原型 V${res.version || 1}！`, `Generated Prototype V${res.version || 1} with local FLUX.2 Klein 4B!`), 'ok');
  } catch (err) {
    showToast((err as Error).message, 'error', 5000);
  } finally {
    pendingUserMessage = null;
    busy = false;
    renderTopbar();
    render();
  }
}

async function refreshFormaStatus() {
  try {
    const res = await api<{ ok: boolean; version?: string; message: string; templates?: FormaTemplate[] }>('/api/forma/status');
    formaStatus = {
      ok: Boolean(res.ok),
      version: res.version,
      message: res.message || '',
      templates: res.templates || [],
    };
    render();
  } catch {
    // ignore transient startup errors
  }
}

async function triggerStep5StoryboardFrame(
  frameIndex: number,
  totalFrames: number,
  frameTitle: string,
  frameDesc: string,
  iterationNote = '',
  imagePrompt = ''
) {
  if (!workshop || busy || drawingBlocked() || prototypeRequiresUpload()) return;
  const st = workshop.steps[4];
  const style = st.prototypeStyle || 'storyboard';
  busy = true;
  storyboardCancelRequested = false;
  storyboardGeneratingIdx = frameIndex;
  sbFocusIdx = frameIndex;
  storyboardGenStatus = t(`🎨 正在生成第 ${frameIndex + 1}/${totalFrames} 格…`, `🎨 Generating frame ${frameIndex + 1}/${totalFrames}…`);
  renderTopbar();
  render();
  try {
    const res = await apiWithJobPoll<{ workshop: Workshop }>(
      `/api/workshops/${workshop.id}/steps/4/generate-storyboard-frame`,
      {
        frameIndex,
        totalFrames,
        frameTitle,
        frameDesc,
        imagePrompt,
        storyAnchor: st.storyboardAnchor || '',
        usePrevRef: storyboardUsePrevRef,
        style,
        iterationNote,
        imagePort,
        steps: sdParams.steps,
        sdParams: buildSdParamsPayload(),
        engine: currentEnginePayload(),
      },
      () => storyboardCancelRequested
    );
    workshop = res.workshop;
    await refreshImageEngine();
    await syncMaterializedArtifacts(4, [6]);
    showToast(t(`已生成第 ${frameIndex + 1} 格画面`, `Frame ${frameIndex + 1} drawn`), 'ok');
  } catch (err) {
    if (err instanceof GenerationCancelled) showToast(t('已停止生成', 'Generation stopped'), 'warn');
    else showToast((err as Error).message, 'error', 5000);
  } finally {
    storyboardGenStatus = '';
    storyboardGeneratingIdx = null;
    storyboardCancelRequested = false;
    busy = false;
    renderTopbar();
    render();
  }
}

async function triggerStep5StoryboardGenerateAll(
  frames: Array<{ index: number; title: string; desc: string; imagePrompt?: string; dataUrl?: string }>,
  onlyMissing = false
) {
  if (!workshop || busy || drawingBlocked() || prototypeRequiresUpload()) return;
  const wsId = workshop.id;
  const st = workshop.steps[4];
  const style = st.prototypeStyle || 'storyboard';
  const targetIndices = frames
    .map((f, idx) => ({ f, idx }))
    .filter(({ f }) => !onlyMissing || !f.dataUrl)
    .map(({ idx }) => idx);
  if (!targetIndices.length) {
    showToast(t('全部格都已出图，无需补齐！', 'All frames already have images!'), 'ok');
    return;
  }
  busy = true;
  storyboardCancelRequested = false;
  storyboardGenProgress = { current: 0, total: targetIndices.length };
  renderTopbar();
  render();
  let successCount = 0;
  try {
    // If prompts haven't been translated yet, auto-translate them first for coherent protagonist/setting
    let liveFrames = frames;
    if (!frames.some((f) => f.imagePrompt && f.imagePrompt.trim().length > 10)) {
      storyboardGenStatus = t('✨ 正在先将故事步骤转化为统一连贯的生图提示词…', '✨ Translating story steps into coherent image prompts…');
      render();
      try {
        const trRes = await api<{ workshop: Workshop }>(`/api/workshops/${wsId}/steps/4/action`, {
          method: 'POST',
          body: JSON.stringify({ action: 'translate_storyboard_prompts', frames, style, lang: isEn() ? 'en' : 'zh', engine: currentEnginePayload() }),
        });
        workshop = trRes.workshop;
        if (workshop.steps[4]?.storyboardFrames?.length) {
          liveFrames = workshop.steps[4].storyboardFrames;
        }
      } catch {}
    }
    const anchor = workshop.steps[4]?.storyboardAnchor || '';
    for (let step = 0; step < targetIndices.length; step++) {
      const i = targetIndices[step];
      if (storyboardCancelRequested) {
        showToast(t(`已停止生成（已完成 ${successCount}/${targetIndices.length} 格）`, `Stopped (${successCount}/${targetIndices.length} done)`), 'warn');
        break;
      }
      const f = liveFrames[i];
      if (!f) continue;
      storyboardGenProgress = { current: step + 1, total: targetIndices.length };
      storyboardGeneratingIdx = i;
      sbFocusIdx = i;
      storyboardGenStatus = t(
        `🎞️ 正在生成第 ${i + 1} 格（${step + 1} / ${targetIndices.length}）…`,
        `🎞️ Generating frame ${i + 1} (${step + 1} / ${targetIndices.length})…`
      );
      render();
      const res: { workshop: Workshop } = await apiWithJobPoll<{ workshop: Workshop }>(
        `/api/workshops/${wsId}/steps/4/generate-storyboard-frame`,
        {
          frameIndex: i,
          totalFrames: liveFrames.length,
          frameTitle: f.title,
          frameDesc: f.desc,
          imagePrompt: f.imagePrompt || '',
          storyAnchor: anchor,
          usePrevRef: storyboardUsePrevRef,
          style,
          iterationNote: '',
          imagePort,
          steps: sdParams.steps,
          sdParams: buildSdParamsPayload(),
          engine: currentEnginePayload(),
        },
        () => storyboardCancelRequested
      );
      workshop = res.workshop;
      successCount++;
      render();
    }
    await refreshImageEngine();
    await syncMaterializedArtifacts(4, [6]);
    if (!storyboardCancelRequested) {
      showToast(
        t(`已逐格生成全部 ${successCount} 张高清分镜图并同步至产物卡（5-1）！`, `Generated all ${successCount} storyboard frames for Card 5-1!`),
        'ok'
      );
    }
  } catch (err) {
    if (err instanceof GenerationCancelled) {
      showToast(t(`已停止（完成 ${successCount}/${targetIndices.length} 格）`, `Stopped (${successCount}/${targetIndices.length} done)`), 'warn');
      try { await syncMaterializedArtifacts(4, [6]); } catch {}
    } else showToast(
      t(
        `本次绘制失败（${successCount}/${targetIndices.length} 格已出图）。${(err as Error).message}`,
        `Drawing failed (${successCount}/${targetIndices.length} frames drawn this run). ${(err as Error).message}`
      ),
      'error',
      5000
    );
  } finally {
    pptGenStatus = '';
    pptGenProgress = { current: 0, total: 0 };
    pptCancelRequested = false;
    storyboardGenStatus = '';
    storyboardGenProgress = { current: 0, total: 0 };
    storyboardGeneratingIdx = null;
    storyboardCancelRequested = false;
    busy = false;
    renderTopbar();
    render();
  }
}

async function triggerStep5PptSlide(
  slideIndex: number,
  totalSlides: number,
  slide: { title: string; bullets?: string[]; speakerNotes?: string; layout?: string; imagePrompt?: string }
) {
  if (!workshop || busy) return;
  const st = workshop.steps[4];
  const style = st.pptStyle || 'modern-deck';
  busy = true;
  pptGenStatus = t(`🎨 正在生成第 ${slideIndex + 1}/${totalSlides} 页 PPT 配图…`, `🎨 Generating slide ${slideIndex + 1}/${totalSlides} visual…`);
  renderTopbar();
  render();
  try {
    const res = await apiWithJobPoll<{ workshop: Workshop }>(
      `/api/workshops/${workshop.id}/steps/4/generate-ppt-slide`,
      {
        slideIndex,
        totalSlides,
        slideTitle: slide.title,
        bullets: slide.bullets || [],
        speakerNotes: slide.speakerNotes || '',
        layout: slide.layout || 'solution',
        imagePrompt: slide.imagePrompt || '',
        style,
        imagePort,
        sdParams: buildSdParamsPayload(),
        engine: currentEnginePayload(),
      }
    );
    workshop = res.workshop;
    await refreshImageEngine();
    await syncMaterializedArtifacts(4, [6]);
    showToast(t(`已生成第 ${slideIndex + 1} 页 PPT 配图并同步右侧展示板！`, `Generated slide ${slideIndex + 1} visual!`), 'ok');
  } catch (err) {
    showToast((err as Error).message, 'error', 5000);
  } finally {
    pptGenStatus = '';
    busy = false;
    renderTopbar();
    render();
  }
}

async function triggerStep5PptGenerateAll(
  slides: Array<{ index: number; title: string; bullets?: string[]; speakerNotes?: string; layout?: string; imagePrompt?: string }>
) {
  if (!workshop || busy) return;
  const wsId = workshop.id;
  const style = workshop.steps[4]?.pptStyle || 'modern-deck';
  busy = true;
  pptCancelRequested = false;
  pptGenProgress = { current: 0, total: slides.length };
  renderTopbar();
  render();
  let successCount = 0;
  try {
    for (let i = 0; i < slides.length; i++) {
      if (pptCancelRequested) {
        showToast(t(`已停止生成（已完成 ${successCount}/${slides.length} 页）`, `Stopped (${successCount}/${slides.length} done)`), 'warn');
        break;
      }
      const s = slides[i];
      pptGenProgress = { current: i + 1, total: slides.length };
      pptGenStatus = t(`🖼️ 正在生成第 ${i + 1} / ${slides.length} 页 PPT 配图…`, `🖼️ Generating slide ${i + 1} / ${slides.length}…`);
      render();
      const res = await apiWithJobPoll<{ workshop: Workshop }>(
        `/api/workshops/${wsId}/steps/4/generate-ppt-slide`,
        {
          slideIndex: i,
          totalSlides: slides.length,
          slideTitle: s.title,
          bullets: s.bullets || [],
          speakerNotes: s.speakerNotes || '',
          layout: s.layout || 'solution',
          imagePrompt: s.imagePrompt || '',
          style,
          imagePort,
          sdParams: buildSdParamsPayload(),
          engine: currentEnginePayload(),
        }
      );
      workshop = res.workshop;
      successCount++;
      await syncMaterializedArtifacts(4, [6]);
      render();
    }
    await refreshImageEngine();
    if (!pptCancelRequested) {
      showToast(t(`已逐页生成全部 ${successCount} 页 PPT 配图并同步至右侧展示板！`, `Generated all ${successCount} PPT slide visuals!`), 'ok');
    }
  } catch (err) {
    showToast(t(`已完成 ${successCount}/${slides.length} 页，后续出错：${(err as Error).message}`, `Completed ${successCount}/${slides.length}; error: ${(err as Error).message}`), 'error', 5000);
  } finally {
    pptGenStatus = '';
    pptGenProgress = { current: 0, total: 0 };
    pptCancelRequested = false;
    busy = false;
    renderTopbar();
    render();
  }
}

async function fetchStep5FormaOptions(force = false, feedback = '') {
  if (!workshop) return;
  const wsId = workshop.id;
  if (loadingFormaOptionsForWs === wsId) return;
  loadingFormaOptionsForWs = wsId;
  render();
  try {
    const res = await api<{ workshop: Workshop; options?: Array<{ id: string; name: string; category: string; description: string; dimensions?: string }> }>(
      `/api/workshops/${wsId}/steps/4/forma-options`,
      {
        method: 'POST',
        body: JSON.stringify({ force, feedback, engine: currentEnginePayload() }),
      }
    );
    if (workshop?.id === wsId) {
      workshop = res.workshop;
      const opts = res.options || workshop.steps[4]?.forma3dOptions || [];
      if (opts.length > 0) {
        selectedFormaOptionId = opts[0].id;
      }
    }
  } catch (err) {
    showToast((err as Error).message, 'error');
  } finally {
    if (loadingFormaOptionsForWs === wsId) {
      loadingFormaOptionsForWs = '';
    }
    render();
  }
}

async function triggerStep5FormaGenerate(
  iterationNote = '',
  templateId = '',
  customScript = '',
  selectedOption: { id: string; name: string; category: string; description: string; dimensions?: string } | null = null,
  sand3dRefId = ''
) {
  if (!workshop || busy) return;
  busy = true;
  if (iterationNote) {
    pendingUserMessage = { stepIndex: 4, text: iterationNote };
  }
  renderTopbar();
  render();
  try {
    const res = await api<{ workshop: Workshop; model?: { version?: number; elapsedMs?: number } }>(
      `/api/workshops/${workshop.id}/steps/4/generate-3d`,
      {
        method: 'POST',
        body: JSON.stringify({
          templateId: templateId || '',
          sand3dRefId: sand3dRefId || '',
          customScript,
          iterationNote,
          selectedOption,
          engine: currentEnginePayload(),
        }),
      }
    );
    workshop = res.workshop;
    formaTweakDraft = '';
    await syncMaterializedArtifacts(4, [6]);
    const ver = res.model?.version || 1;
    const ms = res.model?.elapsedMs || 20;
    showToast(
      t(`已生成 3D 实体原型 V${ver}（耗时 ${ms} ms · 支持 GLB / 3D 打印 STL 下载）！`, `Generated 3D Prototype V${ver} in ${ms} ms (GLB & STL ready)!`),
      'ok'
    );
  } catch (err) {
    showToast((err as Error).message, 'error', 5000);
  } finally {
    pendingUserMessage = null;
    busy = false;
    renderTopbar();
    render();
  }
}

async function submitStepMessage(stepIndex: number, input: HTMLTextAreaElement, opts?: { fromVoice?: boolean }) {
  if (!workshop || busy || composerAudioBusy) return;
  if (dirtyCard) {
    showToast(t('请先保存右侧模板修改', 'Please save edits on the artifact card first'), 'warn');
    return;
  }
  const msg = input.value.trim();
  const stagedImgs = getComposerImages(stepIndex);
  if (!msg && stagedImgs.length === 0) {
    input.focus();
    return;
  }
  // A mention of a UI or frame in a transcript must not dispatch an unsupported image job.
  const localPrototype = stepIndex === 4 && !prototypeRequiresUpload();
  // In Step 05, if Storyboard mode is active and user asks to tweak a specific frame (e.g. "第2格改成暖光"), regenerate that frame!
  if (
    localPrototype &&
    workshop.steps[4]?.prototypeScenario === 'storyboard' &&
    !/^(原型用途|展示图说明)[:：]/.test(msg)
  ) {
    const match = msg.match(/(?:第|frame\s*)([1-6])/i);
    if (match) {
      const fIdx = Math.max(0, Number(match[1]) - 1);
      const frames = workshop.steps[4].storyboardFrames || [];
      const target = frames[fIdx] || { index: fIdx, title: `0${fIdx + 1}`, desc: msg };
      if (drawingBlocked()) return showToast(drawingStatusLabel(), 'warn');
      input.value = '';
      await triggerStep5StoryboardFrame(fIdx, Math.max(4, frames.length), target.title, target.desc, msg);
      return;
    }
  }
  // In Step 05, if 3D Forma mode is active and user asks to iterate 3D visuals via chat, directly invoke Forma 3D!
  if (
    localPrototype &&
    workshop.steps[4]?.prototypeScenario === '3d-forma' &&
    !/^(原型用途|展示图说明)[:：]/.test(msg)
  ) {
    input.value = '';
    await triggerStep5FormaGenerate(msg, selectedSand3dTemplateId, '');
    return;
  }
  // In Step 05, if user asks to generate or iterate prototype visuals via chat, directly invoke local SD 1.5 + LCM!
  if (
    localPrototype &&
    /(sd|生成|画|原型图|界面|风格|配色|再来一版|重新|改成|换成|加上|修改|优化|分镜|故事板|generate|redraw|style|sketch|mockup)/i.test(msg)
  ) {
    if (drawingBlocked()) return showToast(drawingStatusLabel(), 'warn');
    input.value = '';
    composerDrafts[stepIndex] = '';
    await triggerStep5SdGenerate(msg);
    const nextInput = document.getElementById('chat-input') as HTMLTextAreaElement | null;
    nextInput?.focus();
    return;
  }
  // Optimistic UI: clear composer immediately and render the sent user bubble + AI loading indicator
  const ownerId = workshop.id;
  const sentDraft = input.value;
  input.value = '';
  composerDrafts[stepIndex] = '';
  pendingComposerImages.delete(stepIndex);
  const optimisticLabel =
    stagedImgs.length > 0
      ? msg
        ? `${msg}\n📷 ${t(`附带 ${stagedImgs.length} 张图片，正在识别…`, `${stagedImgs.length} attached image(s), analyzing…`)}`
        : `📷 ${t(`已发送 ${stagedImgs.length} 张图片，正在识别便利贴内容…`, `Sent ${stagedImgs.length} image(s), analyzing…`)}`
      : msg;
  const batchCap = Math.max(1, getMaxComposerImages());
  const estBatches = stagedImgs.length > 0 ? Math.ceil(stagedImgs.length / batchCap) : 0;
  const initProgressMsg =
    stagedImgs.length > 0
      ? estBatches > 1
        ? t(
            `已发送 ${stagedImgs.length} 张图片，将自动分 ${estBatches} 批识别（每批最多 ${batchCap} 张）…`,
            `Sent ${stagedImgs.length} images — processing in ${estBatches} batches (${batchCap}/batch)…`
          )
        : t(`正在识别 ${stagedImgs.length} 张附件图片…`, `Analyzing ${stagedImgs.length} attached image(s)…`)
      : undefined;
  pendingUserMessage = {
    stepIndex,
    text: optimisticLabel,
    progressMsg: initProgressMsg,
    progressPct: stagedImgs.length > 0 ? 5 : undefined,
  };
  shouldScrollConvToBottom = true;
  busy = true;
  renderTopbar();
  render();
  let succeeded = false;
  try {
    const startRes = await api<{
      workshop?: Workshop;
      reply?: string;
      generateDiscoveryCard?: boolean;
      jobId?: string;
      async?: boolean;
    }>(`/api/workshops/${workshop.id}/steps/${stepIndex}/message`, {
      method: 'POST',
      body: JSON.stringify({
        message: msg,
        images: stagedImgs.map((x) => ({ name: x.name, dataUrl: x.dataUrl })),
        engine: currentEnginePayload(),
        asyncJob: stagedImgs.length > 0,
      }),
    });
    let res: { workshop: Workshop; reply?: string; generateDiscoveryCard?: boolean };
    if (startRes.jobId) {
      res = await pollAsyncJobWithProgress<{ workshop: Workshop; reply?: string; generateDiscoveryCard?: boolean }>(
        startRes.jobId,
        (progMsg, progPct) => {
          if (pendingUserMessage) {
            if (progMsg) pendingUserMessage.progressMsg = progMsg;
            pendingUserMessage.progressPct = progPct;
          }
          const msgEl = document.getElementById('ai-typing-progress-msg');
          const fillEl = document.getElementById('ai-typing-progress-fill');
          const trackEl = document.getElementById('ai-typing-progress-track');
          const badgeEl = document.getElementById('ai-typing-badge');
          if (msgEl && progMsg) msgEl.textContent = progMsg;
          if (trackEl) trackEl.hidden = false;
          if (fillEl) fillEl.style.width = `${Math.max(4, Math.min(100, Math.round(progPct)))}%`;
          if (badgeEl) badgeEl.textContent = `${Math.round(progPct)}%`;
        },
        1_800_000
      );
    } else {
      res = startRes as { workshop: Workshop; reply?: string; generateDiscoveryCard?: boolean };
    }
    if (workshop?.id !== ownerId) return;
    workshop = res.workshop;
    succeeded = true;
    if (res.generateDiscoveryCard) {
      await syncMaterializedArtifacts(1, [2]);
    }
    if (res.reply && (opts?.fromVoice || autoSpeakReplies) && !document.getElementById('activity-timer-overlay')) {
      void voiceController.speakText(res.reply, facilitatorSpeechSpeed);
    }
    if (res.reply) {
      maybeAutoTriggerTimerFromReply(stepIndex, res.reply);
    }
  } catch (err) {
    if (workshop?.id !== ownerId) return;
    // Optimistic rendering detached the original textarea. The next render snapshots
    // the live one, so restore both without replacing a draft entered meanwhile.
    const live = appEl.querySelector<HTMLTextAreaElement>(`#chat-input[data-step="${stepIndex}"]`);
    if (!succeeded && !composerDrafts[stepIndex] && !live?.value) {
      composerDrafts[stepIndex] = sentDraft;
      if (live) live.value = sentDraft;
    }
    showToast((err as Error).message, 'error');
  } finally {
    pendingUserMessage = null;
    busy = false;
    renderTopbar();
    render();
    if (succeeded && page === stepIndex) {
      const nextInput = document.getElementById('chat-input') as HTMLTextAreaElement | null;
      nextInput?.focus();
    }
  }
}

function fillDemoInput(stepIndex: number, input: HTMLTextAreaElement) {
  if (!workshop) return;
  const st = workshop.steps[stepIndex];
  if (stepIndex === 3) {
    const flow = st.ideas;
    const samples: Record<string, string> = {
      sketch: [
        t('共享供电窗口时间轴', 'Shared power-window timeline'),
        t('按紧急程度给算力任务分级', 'Tier compute jobs by urgency'),
        t('双岗交接核对新排期', 'Dual-role handoff confirmation for rescheduled runs'),
      ][flow.sketches.length % 3],
      scamper: t(
        '把供电窗口时间轴与双岗改期确认回执合在一起',
        'Combine the power-window timeline with a dual-role rescheduling confirmation receipt'
      ),
      usage: t(
        '查看可用容量窗口 → 区分实时推理与可延迟训练 → 双岗确认改期并留痕',
        'Check available capacity window → separate live inference from deferrable training → dual-role confirm & log'
      ),
      test: t(
        '值班人员能否在 2 分钟内独立找出并确认同一个可用窗口',
        'Whether on-duty operators can independently spot and confirm the same available window within 2 minutes'
      ),
    };
    const fieldName: Record<string, string> = {
      sketch: t('速写点子', 'Sketch Idea'),
      scamper: t('改造点子', 'SCAMPER Variant'),
      usage: t('使用过程', 'User Flow'),
      test: t('最想验证什么', 'Key Hypothesis to Test'),
    };
    if (samples[flow.phase] && !input.value.trim()) {
      input.value = `${fieldName[flow.phase]}${t('：', ': ')}${samples[flow.phase]}`;
      composerDrafts[stepIndex] = input.value;
    }
    input.focus();
    return;
  }

  if (
    stepIndex === 2 &&
    st.personaChosen &&
    !st.hmwOriginal &&
    STEP_META[2].required.every((k) => st.fields[k])
  ) {
    if (!input.value.trim()) {
      input.value = t(
        'HMW 原稿：我们如何帮助两类值班人员在晚高峰快速确认同一个可用改期窗口？',
        'HMW Draft: How might we help both on-duty teams quickly confirm the same rescheduling window during evening peak hours?'
      );
      composerDrafts[stepIndex] = input.value;
    }
    input.focus();
    return;
  }

  const examples: Array<Array<[string, string]>> = [
    [
      ['目标用户', t('园区电网调度员与算力值班员', 'Campus grid dispatchers and compute cluster operators')],
      ['具体场景', t('晚高峰训练任务集中启动、供电余量收紧', 'Evening peak when batch training jobs launch and power headroom tightens')],
      ['遇到的问题', t('双方信息口径不同，难以共同确认改期窗口', 'Mismatched metrics across teams make it hard to agree on a rescheduling window')],
    ],
    [
      ['访谈对象', t('算力园区值班主管', 'Compute campus shift supervisor')],
      ['想了解什么', t('如何判断哪些训练任务可以延后改排', 'How they decide which training runs can safely be deferred')],
    ],
    [
      ['画像名称', t('周宁（算力值班主管）', 'Alex Zhou (Compute Shift Lead)')],
      ['核心需求', t('及时确认可用供电窗口并保住关键推理', 'Quickly confirm available power windows while protecting live inference')],
      ['目标用户', t('电网调度员与算力值班员', 'Grid dispatchers and compute operators')],
      ['具体场景', t('园区晚高峰训练集中启动', 'Campus evening peak training surge')],
      ['核心阻碍', t('容量余量与任务截止时间分散在不同系统', 'Power headroom and job deadlines live in separate systems')],
      ['期望结果', t('优先保障实时推理并清晰协调可延迟训练', 'Protect real-time inference first and coordinate deferrable training clearly')],
    ],
    [],
    [
      ['原型用途', t('演示值班员如何在同一时间轴确认 AI 任务排期', 'Demonstrate how operators confirm AI job schedules on one shared timeline')],
      ['展示图说明', t('同屏呈现供电可用余量、任务优先级与双岗确认状态', 'Single screen showing available power headroom, job priority, and dual-role sign-off')],
    ],
    [
      ['测试目标', t('验证值班员能否区分预测余量与已确认容量', 'Verify whether operators can distinguish forecast headroom from committed capacity')],
      ['现场反馈', t('受测者认可同屏时间轴，但容易把预测曲线误看成已承诺容量', 'Testers liked the shared timeline, but mistook the forecast curve for committed capacity')],
      ['本轮改进', t('用视觉颜色明确区分预测与已确认容量，提交前列出受影响任务清单', 'Color-code forecast vs. committed capacity and preview affected jobs before confirming')],
    ],
  ];

  const discovery: Array<[string, string]> = [
    ['一句原话', t('我敢挪训练任务，但得先知道能挪多久、谁来确认。', 'I am willing to defer a training run, as long as I know for how long and who signs off.')],
    ['当时情境', t('傍晚 18:00 园区晚高峰与一批模型训练排期重叠。', '6:00 PM campus power peak overlapping with a scheduled batch of model training runs.')],
  ];

  const options = stepIndex === 1 && st.ready ? discovery : examples[stepIndex];
  const next = options.find(([zhKey]) => !st.fields[zhKey]);
  if (!next && !(stepIndex === 1 && st.guideDraft && !st.ready)) return;
  if (!input.value.trim()) {
    input.value = next
      ? `${tField(next[0])}${t('：', ': ')}${next[1]}`
      : t(
          '修改扩展问题：如果低峰窗口也不足，谁来最终确认新的排期？',
          'Modify Follow-up Questions: If off-peak capacity is also tight, who makes the final call on the new schedule?'
        );
    composerDrafts[stepIndex] = input.value;
  }
  input.focus();
}

// --- Step 07: Project Report ---
const REPORT_SUPPLEMENTS: Array<[string, string, string]> = [
  ['2.1', '团队成员与分工', 'Team Members & Roles'],
  ['4.6', '实施或试点进展', 'Implementation / Pilot Progress'],
  ['5.2', '成效与证据', 'Outcomes & Evidence'],
];

function renderReportPage() {
  if (!workshop) return;
  const reportProgress = reportGeneration === 'template'
    ? t('正在整合各步骤成果并生成报告…', 'Assembling the report from the completed steps…')
    : getAidtGenerationStatus(engineStatus.ok && engineStatus.mode !== 'cloud-web').report;
  const count = workshop.steps.filter((s) => s.confirmed).length;
  const rep = workshop.report;
  const nextFact = REPORT_SUPPLEMENTS.find(([id]) => !(id in (rep.facts || {})));
  const nextFactLabel = nextFact ? t(nextFact[1], nextFact[2]) : '';

  const activeMd = reportEditing && reportDraftMarkdown !== null ? reportDraftMarkdown : rep.markdown;
  const reportWordCount = activeMd ? activeMd.replace(/\s+/g, '').length : 0;
  const repNotice = rep?.markdown
    ? formatReportSourceNotice(
        {
          ...rep,
          model: rep.model ?? (rep.source === 'local-llm' && workshop.engine?.model ? workshop.engine.model : null),
          userEdited: Boolean(rep.userEdited || reportDirty),
        },
        getLang()
      )
    : null;
  const repSubtasks = [
    {
      id: 's7-facts',
      label: t('补充报告资料', 'Add Details'),
      done: Boolean(!nextFact || rep.markdown),
      action: t(
        '回顾前 6 步成果，补充团队分工、实施进展或成效证据（暂无可点「标为待补」）。',
        'Review Steps 01–06 and add team roles, pilot progress, or evidence (or mark TBD).'
      ),
    },
    {
      id: 's7-gen',
      label: t('生成六章图文报告', 'Generate Report'),
      done: Boolean(rep.markdown),
      action: t(
        '点击下方「快速整合全部产物」，汇总全流程成果。',
        'Click Generate AI Illustrated Report or Fast Assemble below to synthesize all 6 chapters.'
      ),
    },
    {
      id: 's7-export',
      label: t('审阅并导出 PDF', 'Export PDF'),
      done: Boolean(rep.confirmed),
      action: t(
        '核对右侧六章图文报告（支持在线编辑微调），点击右上角「导出 PDF」保存或打印。',
        'Review the 6-chapter report on the right and click Download PDF to save or print.'
      ),
    },
  ];
  const repDoneCount = repSubtasks.filter((s) => s.done).length;
  const repActiveTask = repSubtasks.find((s) => !s.done) || null;
  const repShowPin = Boolean(repActiveTask);
  const repInitTask = repActiveTask || repSubtasks[repSubtasks.length - 1];

  appEl.className = 'stage';
  appEl.innerHTML = `
    <div class="stage-work">
      <section class="panel chat-panel">
        <div class="facilitator-bar is-apple">
          <div class="facilitator-apple-left">
            <div class="voice-meter" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span></div>
            <div class="facilitator-apple-title">
              <strong>${t('现场引导师', 'Facilitator')}</strong>
              <span id="voice-state-text" class="facilitator-apple-sub">${escapeHtml(formatVoiceState())}</span>
            </div>
          </div>
          <div class="facilitator-apple-actions">
            <button id="btn-report-intro" type="button" class="fac-primary-btn">🔊 ${t('重播本步引导', 'Replay Intro')}</button>
            <button id="btn-report-mute" type="button" class="fac-icon-btn" title="${t('立即静音/停止当前语音播报', 'Mute / stop current speech')}">🔇</button>
            <div class="fac-settings-wrap">
              <button id="btn-fac-settings" type="button" class="fac-icon-btn" title="${t('语音与麦克风设置', 'Voice & Mic Settings')}">⚙</button>
              <div class="fac-settings-menu" id="fac-settings-menu" hidden>
                <div class="fac-menu-label">${t('播报音色', 'Narrator Voice')}</div>
                <div class="fac-menu-select-wrap">${narratorSelectHtml()}</div>
                <div class="fac-menu-sep"></div>
                <button id="btn-report-auto-intro" type="button" class="fac-menu-item">✨ ${t('开场语音：', 'Auto Intro: ')}${autoIntroVoice ? t('开', 'ON') : t('关', 'OFF')}</button>
                <div class="fac-menu-sep"></div>
                <button id="btn-mic-diagnostics" type="button" class="fac-menu-item">🩺 ${t('麦克风与录音测试', 'Mic & STT Diagnostics')}</button>
              </div>
            </div>
          </div>
        </div>
        <div class="task-strip-wrap task-flow-dock" id="report-task-dock">
          <div class="field-pills" role="group" aria-label="${t('本步子任务进度', 'Report subtasks')}">
            <span class="task-strip-badge ${repDoneCount === repSubtasks.length ? 'is-all-done' : ''}">${t('本步任务', 'Tasks')} ${repDoneCount}/${repSubtasks.length}</span>
            ${repSubtasks
              .map((item, sIdx) => {
                const isCur = repActiveTask?.id === item.id;
                const cls = item.done ? 'done' : isCur ? 'current' : 'todo';
                const chevron = sIdx < repSubtasks.length - 1 ? '<span class="fp-flow-sep" aria-hidden="true">›</span>' : '';
                return `<button type="button" class="field-pill ${cls} ${repShowPin && isCur ? 'is-pin-target' : ''}" data-rep-subtask-id="${escapeHtml(item.id)}" title="${escapeHtml(item.action)}">
                  <span class="fp-dot">${item.done ? '✓' : isCur ? '●' : '○'}</span>
                  <span>${escapeHtml(item.label)}</span>
                </button>${chevron}`;
              })
              .join('')}
          </div>
          <div class="linked-pin-card" id="report-linked-pin" ${repShowPin ? '' : 'hidden'}>
            <span class="linked-pin-arrow" aria-hidden="true"></span>
            <div class="linked-pin-head">
              <div class="linked-pin-text" id="report-pin-text">
                <span class="linked-pin-tag">${repInitTask.done ? t('✓ 已完成', '✓ Done') : t('📌 下一步', '📌 Next')} · ${escapeHtml(repInitTask.label)}</span>
                <span class="linked-pin-desc">${escapeHtml(repInitTask.action)}</span>
              </div>
              <button type="button" class="linked-pin-close" id="btn-close-report-pin" title="${t('收起提示', 'Hide tip')}" aria-label="${t('收起提示', 'Hide tip')}">✕</button>
            </div>
          </div>
        </div>
        <div class="conversation" id="conversation">
          <div class="turn">
            <div class="turn-head">
              <span class="avatar">AI</span>
              <strong>${t('AIDT · 生成项目报告', 'AIDT · Project Report')}</strong>
              <span class="ai-badge">${getActiveAidtCloudPayload() ? t('已选择云模型', 'Cloud selected') : engineStatus.mode === 'cloud-web' ? t('工作坊模板引导', 'Guided templates') : engineStatus.ok ? t('本地模型在线', 'Local AI Online') : t('离线模式', 'Offline Mode')}</span>
            </div>
            <p>${t(`已核验第 01–06 步成果（前 6 步已确认 ${count} / 6），当前为第 07 步。系统会将各步已确认卡片映射到项目报告大纲，并引导补充缺失事实。`, `Verified outputs from Steps 01–06 (${count} / 6 prerequisites confirmed) for Step 07. Confirmed cards will be mapped to the project report outline, with prompts for any missing facts.`)}</p>
          </div>
          ${
            nextFact && !rep.markdown
              ? `
            <div class="card-box" id="fact-card">
              <strong>${t('补充报告资料 · ', 'Add Report Details · ')}${escapeHtml(nextFactLabel)}</strong>
              <p>${t('每次补充一项。暂时没有真实材料时，可点击「标为待补」，报告将如实标注，绝不编造。', 'Add one item at a time. If you do not have real data yet, click "Mark TBD" — the report will never fabricate facts.')}</p>
              <textarea id="fact-input" style="width:100%;min-height:80px;padding:8px;border:1px solid var(--border);border-radius:8px" placeholder="${escapeHtml(nextFact[0] === 'team_roles' && workshop.members ? t(`已同步小组成员：${workshop.members}，可补充各自分工…`, `Synced members: ${workshop.members}. Add each member's role…`) : t(`请输入${nextFact[1]}…`, `Enter ${nextFact[2]}…`))}"></textarea>
              <div class="actions">
                <button class="primary" id="btn-save-fact">${t('保存这项', 'Save Item')}</button>
                <button id="btn-skip-fact">${t('标为待补', 'Mark TBD')}</button>
              </div>
            </div>
          `
              : ''
          }
          <div class="card-box">
            <strong>${t('生成完整图文项目总结报告（默认导出 PDF）', 'Generate Illustrated Project Report (PDF Default)')}</strong>
            <p>${t('自动整合第 01–06 步全部产物卡片、用户原话、投票结果、SD 原型与 Storyboard 迭代图、四象限反馈网格、白板照片及六章正文，生成可打印或另存为 PDF 的 A4 图文报告。', 'Automatically integrates all Step 01–06 artifacts, user quotes, dot-voting results, SD prototypes & storyboards, 4-quadrant feedback grid, whiteboard photos, and 6-chapter synthesis into a print-ready A4 PDF.')}</p>
            <div class="actions">
              <button class="accent" id="btn-gen-ai" ${engineStatus.mode === 'cloud-web' && !(projectGroup && getActiveAidtCloudPayload()) ? 'hidden' : ''} ${busy || (!engineStatus.ok && !getActiveAidtCloudPayload()) ? 'disabled' : ''}>
                ${reportGeneration === 'model' ? reportProgress : getActiveAidtCloudPayload() ? t('✨ 云端模型生成图文报告 + 下载 PDF', '✨ Cloud Report + PDF') : t('✨ 本地模型生成图文报告 + 下载 PDF', '✨ Generate AI Illustrated Report + PDF')}
              </button>
              <button id="btn-gen-fast" ${busy ? 'disabled' : ''}>${reportGeneration === 'template' ? reportProgress : engineStatus.mode === 'cloud-web' ? t('快速整合全部产物并打印 / 另存为 PDF', 'Assemble and print / save as PDF') : t('⚡ 快速整合全部产物 + 下载 PDF', '⚡ Fast Assemble All Artifacts + PDF')}</button>
            </div>
          </div>
          ${reportGeneration ? `<div class="ai-thinking-bar">✦ ${reportProgress}</div>` : ''}
        </div>
      </section>
      <div class="stage-resizer" id="stage-resizer" role="separator" aria-orientation="vertical" title="${t('拖动调整左右面板宽度（双击恢复默认）', 'Drag to resize panels (double-click to reset)')}"></div>
      <section class="panel artifact-panel">
        <div class="artifactbar">
          <span>${t('◇ 项目图文总结报告（默认 PDF 格式）', '◇ Illustrated Project Report (PDF Default)')}</span>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            ${repNotice ? `<span id="report-source-badge" class="report-source-badge" data-report-source="${escapeHtml(repNotice.source)}" data-tone="${escapeHtml(repNotice.tone)}" title="${escapeHtml(repNotice.detailText)}">${escapeHtml(repNotice.badgeText)}</span>` : ''}
            ${(() => {
              const st = computeReportStats(workshop!);
              const completedTotal = st.confirmedSteps + (rep.confirmed || rep.markdown ? 1 : 0);
              return `<span id="report-word-count" class="badge-muted">${t(
                `已完成 ${completedTotal}/7 步 · ${st.imageCount} 张图${rep.markdown ? ` · ${reportWordCount} 字` : ''}`,
                `${completedTotal}/7 steps · ${st.imageCount} visuals${rep.markdown ? ` · ${reportWordCount} chars` : ''}`
              )}</span>`;
            })()}
          </div>
        </div>
        <div id="report-body"></div>
      </section>
    </div>
  `;

  bindStageResizer();
  const repSettingsBtn = appEl.querySelector('#btn-fac-settings') as HTMLButtonElement | null;
  const repSettingsMenu = appEl.querySelector('#fac-settings-menu') as HTMLElement | null;
  repSettingsBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (repSettingsMenu) repSettingsMenu.hidden = !repSettingsMenu.hidden;
  });
  if (repSettingsMenu) {
    repSettingsMenu.addEventListener('click', (e) => e.stopPropagation());
    document.addEventListener(
      'click',
      () => {
        if (repSettingsMenu && !repSettingsMenu.hidden) repSettingsMenu.hidden = true;
      },
      { once: true }
    );
  }
  appEl.querySelector('#btn-report-intro')?.addEventListener('click', () => playStepOpeningVoice(7));
  appEl.querySelector('#btn-report-auto-intro')?.addEventListener('click', () => {
    autoIntroVoice = !autoIntroVoice;
    render();
  });
  appEl.querySelector('#btn-report-mute')?.addEventListener('click', () => voiceController.stopSpeaking());

  const syncLiveReportEditor = () => {
    const liveTa = appEl.querySelector('.report-editor') as HTMLTextAreaElement | null;
    if (reportEditing && liveTa) {
      reportDraftMarkdown = liveTa.value;
      reportDirty = liveTa.value !== (workshop?.report.markdown ?? '');
    }
  };

  const callReportMutation = async (
    url: string,
    method: 'POST' | 'PUT',
    payload: Record<string, unknown>
  ): Promise<Workshop> => {
    const res = await api<{ ok?: boolean; error?: string; message?: string; workshop?: Workshop }>(url, {
      method,
      body: JSON.stringify(payload),
    });
    if (res?.ok === false || !res?.workshop) {
      throw new Error(res?.error || res?.message || 'workshop_save_failed');
    }
    return res.workshop;
  };

  const persistEditorDraft = async (confirmed: boolean): Promise<boolean> => {
    if (!workshop) return false;
    syncLiveReportEditor();
    const md = (reportEditing && reportDraftMarkdown !== null ? reportDraftMarkdown : workshop.report.markdown) ?? '';
    if (!md.trim()) return false;
    try {
      const updated = await callReportMutation(`/api/workshops/${workshop.id}/report`, 'PUT', {
        markdown: md,
        confirmed,
        userEdited: reportDirty || Boolean(workshop.report.userEdited),
      });
      workshop = updated;
      reportDraftMarkdown = reportEditing ? md : null;
      reportDirty = false;
      return true;
    } catch (err) {
      showToast(formatReportApiError(err, getLang()), 'error', 4800);
      return false;
    }
  };

  if (nextFact && !rep.markdown) {
    const saveFact = async (val: string) => {
      try {
        syncLiveReportEditor();
        const updated = await callReportMutation(`/api/workshops/${workshop!.id}/report/fact`, 'POST', {
          id: nextFact[0],
          value: val,
        });
        workshop = updated;
        delete fieldDrafts['fact-input'];
        const factEl = document.getElementById('fact-input') as HTMLTextAreaElement | null;
        if (factEl) factEl.value = '';
        render();
      } catch (err) {
        showToast(formatReportApiError(err, getLang()), 'error', 4800);
      }
    };
    appEl.querySelector('#btn-save-fact')?.addEventListener('click', () => {
      const val = (appEl.querySelector('#fact-input') as HTMLTextAreaElement).value.trim();
      if (val) saveFact(val);
    });
    appEl.querySelector('#btn-skip-fact')?.addEventListener('click', () => saveFact(t('待补', 'TBD')));
  }

  const triggerDownloadIllustratedPdf = async (statusEl?: HTMLElement | null) => {
    if (!workshop) return;
    const fullHtml = buildIllustratedReportPdfHtml(workshop);
    const filename = `${workshop.title || 'AIDT'}-${t('图文项目总结报告', 'Illustrated-Project-Report')}.pdf`;
    await downloadPdfFromHtml(fullHtml, filename, 'a4-portrait', statusEl ?? null);
  };

  const triggerGen = async (useLocalModel: boolean) => {
    if (!workshop || busy) return;
    syncLiveReportEditor();
    if ((reportDirty || workshop.report.userEdited || workshop.report.confirmed) &&
      !(await showConfirmDialog(
        t('重新生成报告？', 'Regenerate report?'),
        t('重新生成将覆盖现有报告正文并取消归档。建议先导出当前版本。', 'Generating a new report replaces this version and clears its confirmation. Export a copy first.'),
        t('重新生成', 'Regenerate'), true
      ))) return;
    reportGeneration = useLocalModel ? 'model' : 'template';
    busy = true;
    renderTopbar();
    render();
    let generatedOk = false;
    try {
      const updated = await callReportMutation(`/api/workshops/${workshop.id}/report/generate`, 'POST', {
        useLocalModel,
        engine: currentEnginePayload(),
      });
      workshop = updated;
      reportDraftMarkdown = null;
      reportDirty = false;
      reportEditing = false;
      generatedOk = true;
      const genNotice = formatReportSourceNotice(workshop.report, getLang());
      if (genNotice.isFallback) {
        showToast(genNotice.detailText, 'warn', 5600);
      } else {
        showToast(genNotice.badgeText, 'ok');
      }
    } catch (err) {
      showToast(formatReportApiError(err, getLang()), 'error', 4800);
    } finally {
      reportGeneration = null;
      busy = false;
      renderTopbar();
      render();
    }
    if (generatedOk && workshop) {
      try {
        const statusEl = appEl.querySelector<HTMLElement>('#rep-pdf-status');
        await triggerDownloadIllustratedPdf(statusEl);
      } catch (err) {
        showToast((err as Error).message || t('PDF 自动下载失败，请点击右上角按钮重试', 'Auto PDF download failed — click Download PDF to retry'), 'error');
      }
    }
  };

  appEl.querySelector('#btn-gen-ai')?.addEventListener('click', () => triggerGen(true));
  appEl.querySelector('#btn-gen-fast')?.addEventListener('click', () => triggerGen(false));

  // Step 07 linked pin arrow & pill interaction
  const repDock = appEl.querySelector('#report-task-dock') as HTMLElement | null;
  const repPinCard = appEl.querySelector('#report-linked-pin') as HTMLElement | null;
  const repPinText = appEl.querySelector('#report-pin-text') as HTMLElement | null;
  const repPills = Array.from(appEl.querySelectorAll<HTMLButtonElement>('.field-pill[data-rep-subtask-id]'));
  const posRepArrow = (pill: HTMLElement | null) => {
    if (!repPinCard || !pill || repPinCard.hidden) return;
    const cRect = repPinCard.getBoundingClientRect();
    const pRect = pill.getBoundingClientRect();
    if (cRect.width <= 0 || pRect.width <= 0) return;
    const x = Math.max(18, Math.min(cRect.width - 18, pRect.left + pRect.width / 2 - cRect.left));
    repPinCard.style.setProperty('--pin-arrow-x', `${Math.round(x)}px`);
  };
  let repFocusedId = repShowPin ? repInitTask.id : '';
  repPills.forEach((pill) => {
    pill.addEventListener('click', () => {
      const id = pill.dataset.repSubtaskId || '';
      const task = repSubtasks.find((s) => s.id === id);
      if (!task || !repPinCard || !repPinText) return;
      if (!repPinCard.hidden && repFocusedId === id) {
        repPinCard.hidden = true;
        repFocusedId = '';
        repPills.forEach((p) => p.classList.remove('is-pin-target'));
        return;
      }
      repFocusedId = id;
      repPinCard.hidden = false;
      repPills.forEach((p) => p.classList.toggle('is-pin-target', p === pill));
      repPinText.innerHTML = `
        <span class="linked-pin-tag">${task.done ? t('✓ 已完成', '✓ Done') : t('📌 下一步', '📌 Next')} · ${escapeHtml(task.label)}</span>
        <span class="linked-pin-desc">${escapeHtml(task.action)}</span>
      `;
      requestAnimationFrame(() => posRepArrow(pill));
    });
  });
  appEl.querySelector('#btn-close-report-pin')?.addEventListener('click', () => {
    if (!repPinCard) return;
    repPinCard.hidden = true;
    repFocusedId = '';
    repPills.forEach((p) => p.classList.remove('is-pin-target'));
  });
  if (repShowPin) {
    const p = repPills.find((el) => el.dataset.repSubtaskId === repInitTask.id) || repPills[0] || null;
    requestAnimationFrame(() => posRepArrow(p));
  }
  if (repDock && typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => {
      if (!repFocusedId || !repPinCard || repPinCard.hidden) return;
      posRepArrow(repPills.find((el) => el.dataset.repSubtaskId === repFocusedId) || null);
    });
    ro.observe(repDock);
  }

  const body = appEl.querySelector('#report-body') as HTMLElement;
  const actions = document.createElement('div');
  actions.className = 'actions';
  actions.style.cssText = 'margin-bottom:10px;gap:6px;flex-wrap:wrap';
  actions.innerHTML = `
    <button id="rep-pdf" class="accent" type="button" style="padding:6px 11px;font-size:12.5px">${engineStatus.mode === 'cloud-web' ? t('打印 / 另存为 PDF', 'Print / Save as PDF') : t('⬇ 下载图文 PDF', '⬇ Download PDF')}</button>
    ${rep.markdown ? `<button id="rep-confirm" class="primary" style="padding:6px 11px;font-size:12.5px" ${rep.confirmed && !reportDirty ? 'disabled' : ''}>${rep.confirmed && !reportDirty ? t('✓ 已归档', '✓ Archived') : t('确认并归档', 'Confirm')}</button>` : ''}
    ${rep.markdown ? `<button id="rep-toggle" style="padding:6px 11px;font-size:12.5px">${reportEditing ? t('切换 PDF 预览', 'PDF Preview') : t('编辑 Markdown', 'Edit MD')}</button>` : ''}
    ${rep.markdown ? `<button id="rep-md" type="button" style="padding:6px 11px;font-size:12.5px">${t('导出 .md', 'Export .md')}</button>` : ''}
    ${rep.confirmed ? `<button id="rep-home" style="padding:6px 11px;font-size:12.5px">${t('返回总览', 'Overview')}</button>` : ''}
  `;
  body.append(actions);

  if (repNotice?.isFallback) {
    const alertStrip = document.createElement('div');
    alertStrip.id = 'report-fallback-alert';
    alertStrip.className = 'report-fallback-alert';
    alertStrip.setAttribute('role', 'status');
    alertStrip.dataset.reportSource = repNotice.source;
    alertStrip.textContent = `⚠️ ${repNotice.detailText}`;
    body.append(alertStrip);
  }

  const statusLine = document.createElement('p');
  statusLine.id = 'rep-pdf-status';
  statusLine.className = 'status-line';
  statusLine.textContent = rep.confirmed
    ? t(
        '✓ 图文项目总结报告已整合全部产物并归档，随时可点击上方按钮下载 A4 印刷级 PDF。',
        '✓ Illustrated report archived with all project artifacts — click above anytime to download print-ready A4 PDF.'
      )
    : rep.markdown
      ? t(
          '✨ 已整合第 01–06 步产物、原型图、白板照片与完整项目正文，下方为 PDF 实时排版预览。',
          '✨ Integrated Steps 01–06 artifacts, prototypes, whiteboard photos & narrative. Live WYSIWYG PDF preview below.'
        )
      : t(
          '下方已汇总第 01–06 步图文产物。请核对并补充资料，再选择左侧「快速整合全部产物」。',
          '💡 All Step 01–06 visual artifacts are pre-assembled below. Download PDF directly or generate the AI 6-chapter synthesis on the left.'
        );
  body.append(statusLine);

  if (reportEditing && (reportDraftMarkdown !== null || rep.markdown)) {
    const ta = document.createElement('textarea');
    ta.className = 'report-editor';
    ta.value = reportDraftMarkdown ?? rep.markdown ?? '';
    ta.oninput = () => {
      reportDraftMarkdown = ta.value;
      reportDirty = ta.value !== (rep.markdown ?? '');
      const confirmBtn = body.querySelector('#rep-confirm') as HTMLButtonElement | null;
      if (confirmBtn && reportDirty) {
        confirmBtn.disabled = false;
        confirmBtn.textContent = t('确认并归档', 'Confirm');
      }
      const wcEl = appEl.querySelector('#report-word-count');
      if (wcEl && workshop) {
        const len = ta.value.replace(/\s+/g, '').length;
        const st = computeReportStats(workshop);
        const completedTotal = st.confirmedSteps + (rep.markdown ? 1 : 0);
        wcEl.textContent = t(
          `已完成 ${completedTotal}/7 步 · ${st.imageCount} 张图 · ${len} 字`,
          `${completedTotal}/7 steps · ${st.imageCount} visuals · ${len} chars`
        );
      }
    };
    body.append(ta);
  } else {
    const iframe = document.createElement('iframe');
    iframe.className = 'report-pdf-preview-frame';
    iframe.title = t('图文项目总结报告 PDF 预览', 'Illustrated Project Report PDF Preview');
    iframe.setAttribute('sandbox', 'allow-same-origin');
    if (projectGroup) iframe.sandbox.add('allow-same-origin', 'allow-modals');
    iframe.srcdoc = buildIllustratedReportPdfHtml(workshop);
    // Fit the A4 report to the (1/3-width) output panel by zooming its document
    const fitReport = () => {
      const doc = iframe.contentDocument;
      if (!doc?.documentElement) return;
      const z = Math.min(1, Math.max(0.35, (iframe.clientWidth - 18) / 820));
      (doc.documentElement.style as CSSStyleDeclaration & { zoom: string }).zoom = String(z);
    };
    iframe.addEventListener('load', fitReport);
    if ('ResizeObserver' in window) {
      const ro = new ResizeObserver(() => {
        if (!iframe.isConnected) { ro.disconnect(); return; }
        fitReport();
      });
      ro.observe(iframe);
    }
    body.append(iframe);
  }

  body.querySelector('#rep-md')?.addEventListener('click', async (e) => {
    syncLiveReportEditor();
    const currentMd = reportEditing && reportDraftMarkdown !== null ? reportDraftMarkdown : workshop?.report.markdown;
    if (!workshop || !currentMd) return;
    const btn = e.currentTarget as HTMLButtonElement | null;
    if (btn) btn.disabled = true;
    try {
      if (reportEditing && (reportDirty || (reportDraftMarkdown !== null && reportDraftMarkdown !== workshop.report.markdown))) {
        const saved = await persistEditorDraft(false);
        if (!saved) return;
      }
      const path = `/api/workshops/${workshop.id}/report/markdown`;
      const res = await (groupRequest(path) ?? fetch(resolveApiUrl(path)));
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.error || t(`导出 Markdown 失败 (${res.status})`, `Markdown export failed (${res.status})`));
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${workshop.title || 'AIDT'}-${t('项目报告', 'Project-Report')}.md`;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      showToast(t('已导出 Markdown 项目报告 (.md)', 'Exported Markdown project report (.md)'));
    } catch (err) {
      showToast(formatReportApiError(err, getLang()), 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  body.querySelector('#rep-toggle')?.addEventListener('click', async () => {
    if (reportEditing) {
      const ok = await persistEditorDraft(false);
      if (!ok) return;
      reportEditing = false;
      reportDraftMarkdown = null;
    } else {
      reportEditing = true;
      reportDraftMarkdown = workshop?.report.markdown ?? '';
      reportDirty = false;
    }
    render();
  });

  body.querySelector('#rep-confirm')?.addEventListener('click', async () => {
    const ok = await persistEditorDraft(true);
    if (!ok) return;
    reportEditing = false;
    reportDraftMarkdown = null;
    render();
  });

  body.querySelector('#rep-pdf')?.addEventListener('click', async (e) => {
    if (!workshop) return;
    syncLiveReportEditor();
    const btn = e.currentTarget as HTMLButtonElement | null;
    const statusEl = body.querySelector<HTMLElement>('#rep-pdf-status');
    if (btn) btn.disabled = true;
    try {
      if (reportEditing && (reportDirty || (reportDraftMarkdown !== null && reportDraftMarkdown !== workshop.report.markdown))) {
        const saved = await persistEditorDraft(false);
        if (!saved) return;
      }
      await triggerDownloadIllustratedPdf(statusEl);
    } catch (err) {
      if (!statusEl) showToast(formatReportApiError(err, getLang()), 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  body.querySelector('#rep-home')?.addEventListener('click', () => go(-1));
}

// --- Local Model Manager (Page 8) ---
function currentOllamaPort(): number {
  return workshop?.engine.port || engineStatus.port || 11434;
}

function stopModelsPolling() {
  if (modelsPollTimerId !== null) {
    clearTimeout(modelsPollTimerId);
    modelsPollTimerId = null;
  }
}

function scheduleModelsPolling() {
  stopModelsPolling();
  if (page !== 8) return;
  const hasDownloading = modelCatalog.some((m) => m.status === 'downloading');
  if (!hasDownloading) return;
  modelsPollTimerId = window.setTimeout(() => {
    modelsPollTimerId = null;
    if (page !== 8) return;
    void refreshModelsCatalog(false);
  }, 1200);
}

async function refreshModelsCatalog(showSpinner = false) {
  const prevDownloadingIds = new Set(
    modelCatalog.filter((m) => m.status === 'downloading').map((m) => m.id)
  );
  if (showSpinner) {
    modelsLoading = true;
    modelsError = '';
    if (page === 8) updateModelsBodyOrRender();
  }
  try {
    const data = await api<
      | ModelCatalogItem[]
      | { models?: ModelCatalogItem[]; items?: ModelCatalogItem[]; mirror?: string; hardware?: HardwareRecommendation }
    >(`/api/models/catalog?port=${encodeURIComponent(currentOllamaPort())}`);
    const list = Array.isArray(data) ? data : data.models || data.items || [];
    modelCatalog = list;
    if (!Array.isArray(data) && data.hardware) {
      hardwareInfo = data.hardware;
    }
    modelsError = '';

    // If any previously downloading model just finished installing, refresh engine statuses
    const newlyInstalled = list.some(
      (m) => prevDownloadingIds.has(m.id) && (m.installed || m.status === 'completed' || m.status === 'installed')
    );
    if (newlyInstalled) {
      void Promise.all([refreshEngine(), refreshVoiceEngine(), refreshImageEngine()]);
    }
  } catch (err) {
    modelsError = (err as Error).message || t('无法获取本地模型目录', 'Unable to load local model catalog');
  } finally {
    modelsLoading = false;
    if (isPointerPressed) {
      deferredTopbarRender = true;
      if (page === 8) deferredModelsRender = true;
    } else {
      renderTopbar();
      if (page === 8) updateModelsBodyOrRender();
    }
    if (page === 8) {
      scheduleModelsPolling();
    } else {
      stopModelsPolling();
    }
  }
}

async function runModelAction(
  endpoint: '/api/models/download' | '/api/models/pause' | '/api/models/delete',
  model: ModelCatalogItem
) {
  if (modelActionBusy[model.id]) return;
  if (endpoint === '/api/models/delete') {
    const isPartial = !model.installed && (model.status === 'paused' || model.resumable);
    const msg = isPartial
      ? t(
          `确定删除「${model.name}」的断点续传缓存文件吗？`,
          `Delete resumable download cache for "${model.name}"?`
        )
      : t(
          `确定删除本地模型「${model.name}」吗？删除后需要重新下载。`,
          `Delete local model "${model.name}"? You will need to re-download it to use it again.`
        );
    if (!(await showConfirmDialog(t('删除本地模型', 'Delete Local Model'), msg, t('确认删除', 'Delete'), true))) {
      return;
    }
  }
  modelActionBusy[model.id] = true;
  if (page === 8) updateModelsBodyOrRender();
  try {
    const payload: Record<string, unknown> = {
      id: model.id,
      port: currentOllamaPort(),
    };
    if (endpoint === '/api/models/download') {
      payload.mirror = selectedMirror;
    }
    await api(endpoint, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    await refreshModelsCatalog(false);
    if (endpoint === '/api/models/delete') {
      void Promise.all([refreshEngine(), refreshVoiceEngine(), refreshImageEngine()]);
    }
  } catch (err) {
    showToast((err as Error).message || t('模型操作失败', 'Model action failed'), 'error');
  } finally {
    delete modelActionBusy[model.id];
    if (page === 8) {
      updateModelsBodyOrRender();
      scheduleModelsPolling();
    }
  }
}

function classifyModelGroup(m: ModelCatalogItem): 'llm' | 'voice' | 'image' {
  const cat = (m.category || '').toLowerCase();
  const idName = `${m.id} ${m.name}`.toLowerCase();
  if (cat === 'llm' || cat === 'ollama' || cat === 'text' || cat === 'chat') return 'llm';
  if (cat === 'voice' || cat === 'audio' || cat === 'speech' || cat === 'tts') return 'voice';
  if (cat === 'image' || cat === 'vision' || cat === 'diffusion' || cat === 'sd') return 'image';
  if (/(minicpm|qwen|voice|speech|tts)/.test(idName)) return 'voice';
  if (/(sd|lcm|stable|diffusion|image)/.test(idName)) return 'image';
  return 'llm';
}

function formatSizeBadge(m: ModelCatalogItem): string {
  if (m.sizeLabel) return m.sizeLabel;
  if (typeof m.size === 'string' && m.size.trim()) return m.size.trim();
  const bytes =
    typeof m.sizeBytes === 'number' && m.sizeBytes > 0
      ? m.sizeBytes
      : typeof m.size === 'number' && m.size > 0
        ? m.size
        : 0;
  if (!bytes) return '';
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

function computeModelMetrics(m: ModelCatalogItem) {
  const downloadedMB =
    typeof m.downloadedMB === 'number'
      ? m.downloadedMB
      : typeof m.downloadedBytes === 'number'
        ? m.downloadedBytes / (1024 * 1024)
        : 0;
  const totalMB =
    typeof m.totalMB === 'number'
      ? m.totalMB
      : typeof m.totalBytes === 'number' && m.totalBytes > 0
        ? m.totalBytes / (1024 * 1024)
        : typeof m.sizeBytes === 'number' && m.sizeBytes > 0
          ? m.sizeBytes / (1024 * 1024)
          : typeof m.estimatedBytes === 'number' && m.estimatedBytes > 0
            ? m.estimatedBytes / (1024 * 1024)
            : 0;

  let pct = 0;
  if (typeof m.percent === 'number' && Number.isFinite(m.percent)) {
    pct = Math.max(0, Math.min(100, Math.round(m.percent)));
  } else if (totalMB > 0 && downloadedMB > 0) {
    pct = Math.max(0, Math.min(100, Math.round((downloadedMB / totalMB) * 100)));
  } else if (typeof m.progress === 'number' && Number.isFinite(m.progress)) {
    const raw = m.progress > 0 && m.progress <= 1 ? m.progress * 100 : m.progress;
    pct = Math.max(0, Math.min(100, Math.round(raw)));
  }

  const speedMBps =
    typeof m.speedMBps === 'number'
      ? m.speedMBps
      : typeof m.speedBps === 'number'
        ? m.speedBps / (1024 * 1024)
        : typeof m.speed === 'number'
          ? m.speed > 10000
            ? m.speed / (1024 * 1024)
            : m.speed
          : 0;

  const currentFile = m.currentFile || m.filename || '';
  return { downloadedMB, totalMB, pct, speedMBps, currentFile };
}

function isBuiltinModel(m: ModelCatalogItem): boolean {
  return Boolean(m.provider === 'bundled' || m.builtin || m.builtIn || m.id.toLowerCase().includes('qwen'));
}

function renderModelCardHtml(m: ModelCatalogItem): string {
  const builtin = isBuiltinModel(m);
  const installed = Boolean(m.installed || m.status === 'completed' || m.status === 'installed');
  const downloading = m.status === 'downloading';
  const pausedOrResumable = !installed && !downloading && Boolean(m.status === 'paused' || m.resumable);
  const isBusy = Boolean(modelActionBusy[m.id]);
  const sizeBadge = formatSizeBadge(m);
  const { downloadedMB, totalMB, pct, speedMBps, currentFile } = computeModelMetrics(m);

  let statusClass = 'model-status-idle';
  let statusText = t('未安装', 'Not Installed');
  if (downloading) {
    statusClass = 'model-status-downloading';
    statusText = t(`下载中 ${pct}%`, `Downloading ${pct}%`);
  } else if (pausedOrResumable) {
    statusClass = 'model-status-paused';
    statusText = t('已暂停 · 支持断点续传', 'Paused · Resumable');
  } else if (installed) {
    statusClass = 'model-status-ok';
    statusText = t('✓ 已安装', '✓ Installed');
  }

  const showProgress = downloading || pausedOrResumable || (!installed && downloadedMB > 0);
  const progressMetaParts: string[] = [];
  if (totalMB > 0) {
    progressMetaParts.push(`${downloadedMB.toFixed(1)} MB / ${totalMB.toFixed(1)} MB`);
  } else if (downloadedMB > 0) {
    progressMetaParts.push(t(`已下载 ${downloadedMB.toFixed(1)} MB`, `Downloaded ${downloadedMB.toFixed(1)} MB`));
  }
  if (downloading && speedMBps > 0) {
    progressMetaParts.push(`${speedMBps.toFixed(2)} MB/s`);
  }

  let actionsHtml = '';
  if (downloading) {
    actionsHtml = `
      <button type="button" class="accent" data-model-action="pause" data-model-id="${escapeHtml(m.id)}" ${isBusy ? 'disabled' : ''}>
        ${t('⏸ 暂停（保留进度）', '⏸ Pause (Keep Progress)')}
      </button>
    `;
  } else if (pausedOrResumable) {
    actionsHtml = `
      <button type="button" class="primary" data-model-action="download" data-model-id="${escapeHtml(m.id)}" ${isBusy ? 'disabled' : ''}>
        ${t('▶ 断点续传', '▶ Resume Download')}
      </button>
      <button type="button" data-model-action="delete" data-model-id="${escapeHtml(m.id)}" ${isBusy ? 'disabled' : ''}>
        ${t('删除缓存', 'Delete Cache')}
      </button>
    `;
  } else if (installed) {
    if (builtin) {
      actionsHtml = `<button type="button" disabled>${t('已内置', 'Built-in')}</button>`;
    } else if (m.provider === 'ollama') {
      const ollamaName = m.id.replace(/^ollama:/, '');
      const isCurrent = currentEnginePayload().model === ollamaName;
      actionsHtml = `
        <button type="button" class="${isCurrent ? '' : 'primary'}" data-model-use="${escapeHtml(ollamaName)}" ${isCurrent || isBusy ? 'disabled' : ''}>
          ${isCurrent ? t('✓ 当前使用中', '✓ Active Model') : t('设为当前模型', 'Use This Model')}
        </button>
        <button type="button" data-model-action="delete" data-model-id="${escapeHtml(m.id)}" ${isBusy ? 'disabled' : ''}>
          ${t('删除模型', 'Delete')}
        </button>
      `;
    } else if (classifyModelGroup(m) === 'image') {
      const idLow = m.id.toLowerCase();
      const targetBackend: 'z-image-turbo' | 'flux2-klein-4b' | 'sd15-lcm' | null =
        idLow.includes('z-image') || idLow.includes('z_image')
          ? 'z-image-turbo'
          : idLow.includes('flux') || idLow.includes('klein')
            ? 'flux2-klein-4b'
            : idLow.includes('sd15') || idLow.includes('lcm') || idLow.includes('stable-diffusion')
              ? 'sd15-lcm'
              : null;
      const effKind = activeImageEngineMeta().kind;
      const isCurrentImg =
        (targetBackend === 'z-image-turbo' && effKind === 'zimage') ||
        (targetBackend === 'flux2-klein-4b' && effKind === 'flux2') ||
        (targetBackend === 'sd15-lcm' && effKind === 'sd15');
      actionsHtml = `
        ${
          targetBackend
            ? `<button type="button" class="${isCurrentImg ? '' : 'primary'}" data-image-backend-use="${targetBackend}" ${isCurrentImg || isBusy ? 'disabled' : ''}>
                ${isCurrentImg ? t('✓ 当前使用中', '✓ Active Engine') : t('设为当前生图引擎', 'Use This Engine')}
              </button>`
            : `<button type="button" disabled>${t('已就绪', 'Ready')}</button>`
        }
        <button type="button" data-model-action="delete" data-model-id="${escapeHtml(m.id)}" ${isBusy ? 'disabled' : ''}>
          ${t('删除模型', 'Delete')}
        </button>
      `;
    } else {
      actionsHtml = `
        <button type="button" disabled>${t('已就绪', 'Ready')}</button>
        <button type="button" data-model-action="delete" data-model-id="${escapeHtml(m.id)}" ${isBusy ? 'disabled' : ''}>
          ${t('删除模型', 'Delete')}
        </button>
      `;
    }
  } else {
    actionsHtml = `
      <button type="button" class="primary" data-model-action="download" data-model-id="${escapeHtml(m.id)}" ${isBusy ? 'disabled' : ''}>
        ${t('⬇ 下载模型', '⬇ Download')}
      </button>
    `;
  }

  const isHwRec = Boolean(m.hardwareRecommended || (hardwareInfo && hardwareInfo.recommendedModelId === m.id));

  return `
    <article class="model-card ${isHwRec ? 'is-recommended' : ''}">
      <div class="model-card-head">
        <div class="model-card-title">
          <strong>${escapeHtml(tModelName(m.id, m.name))}</strong>
          ${isHwRec ? `<span class="model-rec-badge">${t('✨ 本机配置推荐', '✨ Recommended for Your Hardware')}</span>` : ''}
          ${sizeBadge ? `<span class="model-size-badge">${escapeHtml(tSizeLabel(sizeBadge))}</span>` : ''}
        </div>
        <span class="model-status-badge ${statusClass}">${escapeHtml(statusText)}</span>
      </div>
      ${m.description ? `<p class="model-desc">${escapeHtml(tModelDesc(m.id, m.description))}</p>` : ''}
      ${
        showProgress
          ? `
        <div class="model-progress">
          <div class="progress-track" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100">
            <div class="progress-fill ${pausedOrResumable ? 'is-paused' : ''}" style="width:${pct}%"></div>
          </div>
          <div class="model-progress-meta">
            <span>${escapeHtml(progressMetaParts.join(' · ') || `${pct}%`)}</span>
            ${currentFile ? `<span class="model-progress-file" title="${escapeHtml(currentFile)}">${escapeHtml(currentFile)}</span>` : ''}
          </div>
        </div>
      `
          : ''
      }
      ${m.error ? `<p class="model-error">⚠ ${escapeHtml(m.error)}</p>` : ''}
      <div class="actions model-card-actions">${actionsHtml}</div>
    </article>
  `;
}

function renderModelsCatalogBody(container: HTMLElement) {
  if (modelsLoading && !modelCatalog.length) {
    container.innerHTML = `<div class="card-box"><p style="margin:0;color:var(--muted)">${t('正在扫描本地模型状态…', 'Scanning local models…')}</p></div>`;
    return;
  }
  if (modelsError && !modelCatalog.length) {
    container.innerHTML = `
      <div class="card-box warn-box">
        <strong>${t('无法获取本地模型目录', 'Unable to Load Local Model Catalog')}</strong>
        <p>${escapeHtml(modelsError)}</p>
        <div class="actions">
          <button type="button" class="primary" id="btn-models-retry">${t('重试加载', 'Retry')}</button>
        </div>
      </div>
    `;
    container.querySelector('#btn-models-retry')?.addEventListener('click', () => {
      void refreshModelsCatalog(true);
    });
    return;
  }

  const groups: Array<{ key: 'llm' | 'voice' | 'image'; title: string; items: ModelCatalogItem[] }> = [
    { key: 'llm', title: t('文本大模型（Ollama）', 'Local LLMs (Ollama)'), items: [] },
    {
      key: 'voice',
      title: t('实时全双工语音 & 开源神经播报（MiniCPM-o 4.5 / Qwen3-TTS Q5_K）', 'Duplex Voice & Neural TTS (MiniCPM-o 4.5 / Qwen3-TTS Q5_K)'),
      items: [],
    },
    { key: 'image', title: t('本地原型图片引擎（Z-Image-Turbo / FLUX.2 Klein / SD 1.5）', 'Local Prototype Image Engines (Z-Image-Turbo / FLUX.2 Klein / SD 1.5)'), items: [] },
  ];

  for (const m of modelCatalog) {
    const gKey = classifyModelGroup(m);
    const target = groups.find((g) => g.key === gKey);
    if (target) target.items.push(m);
  }

  const isCatalogModelInstalled = (m?: ModelCatalogItem | null) =>
    Boolean(m && (m.installed || m.status === 'completed' || m.status === 'installed'));

  const hasCategoryInstalled = (role: 'llm' | 'voice' | 'image'): boolean => {
    if (role === 'llm') {
      return (
        engineStatus.models.length > 0 ||
        modelCatalog.some((m) => classifyModelGroup(m) === 'llm' && isCatalogModelInstalled(m))
      );
    }
    if (role === 'voice') {
      return modelCatalog.some((m) => m.id === 'qwen3-tts-q5-k' && isCatalogModelInstalled(m));
    }
    return modelCatalog.some(
      (m) => classifyModelGroup(m) === 'image' && m.id !== 'forma-3d-engine' && isCatalogModelInstalled(m)
    );
  };

  const hwRecEntries: HardwareRecommendedEntry[] = (() => {
    if (!hardwareInfo) return [];
    if (hardwareInfo.recommendedModels && hardwareInfo.recommendedModels.length > 0) {
      return hardwareInfo.recommendedModels;
    }
    return [
      {
        role: 'llm',
        roleLabel: t('文本大模型', 'Text LLM'),
        id: hardwareInfo.recommendedModelId,
        name: hardwareInfo.recommendedModelName,
        sizeLabel: hardwareInfo.recommendedModelSize,
        reason: hardwareInfo.reason,
      },
      {
        role: 'voice',
        roleLabel: t('语音模型', 'Voice Engine'),
        id: hardwareInfo.recommendedVoiceModelId || 'qwen3-tts-q5-k',
        name: 'Qwen3-TTS Q5_K',
        sizeLabel: t('约 840 MB', '~840 MB'),
        reason: t('开源离线中英双语神经语音播报（默认 TTS 引擎）', 'Open-source offline bilingual neural TTS (default TTS engine)'),
      },
      {
        role: 'image',
        roleLabel: t('图片模型', 'Image Engine'),
        id: hardwareInfo.recommendedImageModelId || 'flux2-klein-4b',
        name: 'FLUX.2 Klein 4B Q4',
        sizeLabel: t('约 5.06 GB', '~5.06 GB'),
        reason: t('本地极速生成手绘铅笔原型与故事板', 'Fast local pencil sketch & storyboard generation'),
      },
    ];
  })();

  const pendingInstallIds: string[] = [];
  let readyRoleCount = 0;
  const missingRoleLabels: string[] = [];

  const hwCardHtml = (() => {
    if (!hardwareInfo) return '';

    const roleIcons: Record<'llm' | 'voice' | 'image', string> = {
      llm: '💬',
      voice: '🎙',
      image: '🎨',
    };

    const itemsHtml = hwRecEntries
      .map((entry) => {
        const catalogItem = modelCatalog.find((m) => m.id === entry.id);
        const exactInstalled = isCatalogModelInstalled(catalogItem);
        const categoryReady = exactInstalled || hasCategoryInstalled(entry.role);
        const isDownloading = Boolean(catalogItem && catalogItem.status === 'downloading');
        const isPaused = Boolean(
          catalogItem && !exactInstalled && !isDownloading && (catalogItem.status === 'paused' || catalogItem.resumable)
        );
        const isBusy = Boolean(catalogItem && modelActionBusy[catalogItem.id]);
        const metrics = catalogItem ? computeModelMetrics(catalogItem) : null;

        if (categoryReady) {
          readyRoleCount += 1;
        } else {
          missingRoleLabels.push(tHwRole(entry.role, entry.roleLabel));
          if (catalogItem && !isDownloading) {
            pendingInstallIds.push(catalogItem.id);
          }
        }

        const stateClass = categoryReady ? 'is-ready' : isDownloading ? 'is-downloading' : 'is-pending';
        const statusBadge = categoryReady
          ? `<span class="hw-rec-status is-ready">${exactInstalled ? t('✓ 已安装就绪', '✓ Ready') : t('✓ 同类已就绪', '✓ Category Ready')}</span>`
          : isDownloading
            ? `<span class="hw-rec-status is-downloading">⏳ ${metrics?.pct ?? 0}%${metrics && metrics.speedMBps > 0 ? ` · ${metrics.speedMBps.toFixed(1)} MB/s` : ''}</span>`
            : isPaused
              ? `<span class="hw-rec-status is-pending">${t(`⏸ 已暂停 (${metrics?.pct ?? 0}%)`, `⏸ Paused (${metrics?.pct ?? 0}%)`)}</span>`
              : `<span class="hw-rec-status is-pending">${t('○ 待安装', '○ Required')}</span>`;

        const progressBar =
          !categoryReady && (isDownloading || isPaused)
            ? `<div class="hw-rec-progress"><span style="width:${Math.max(4, Math.min(100, metrics?.pct ?? 0))}%"></span></div>`
            : '';

        let itemBtn = '';
        if (catalogItem) {
          if (isDownloading) {
            itemBtn = `<button type="button" class="accent" data-model-action="pause" data-model-id="${escapeHtml(catalogItem.id)}" ${isBusy ? 'disabled' : ''}>${t('⏸ 暂停下载', '⏸ Pause')}</button>`;
          } else if (isPaused) {
            itemBtn = `<button type="button" class="primary" data-model-action="download" data-model-id="${escapeHtml(catalogItem.id)}" ${isBusy ? 'disabled' : ''}>${t('▶ 继续安装', '▶ Resume')}</button>`;
          } else if (categoryReady) {
            itemBtn = `<span class="hw-rec-done-text">${t('✓ 已满足本类要求', '✓ Satisfied')}</span>`;
          } else {
            itemBtn = `<button type="button" class="primary" data-model-action="download" data-model-id="${escapeHtml(catalogItem.id)}" ${isBusy ? 'disabled' : ''}>${t('⬇ 立即安装', '⬇ Install')}</button>`;
          }
        }

        return `
          <div class="hw-rec-item ${stateClass}" data-hw-role="${entry.role}">
            <div class="hw-rec-item-head">
              <span class="hw-rec-role">${roleIcons[entry.role]} ${escapeHtml(tHwRole(entry.role, entry.roleLabel))} <em class="hw-rec-req-tag">${t('必装', 'Required')}</em></span>
              ${statusBadge}
            </div>
            <div class="hw-rec-model-name">${escapeHtml(tModelName(entry.id, entry.name))}</div>
            <div class="hw-rec-model-size">${escapeHtml(tSizeLabel(entry.sizeLabel))}</div>
            <p class="hw-rec-item-reason">${escapeHtml(tHwReason(entry.role, entry.id, entry.reason))}</p>
            ${progressBar}
            <div class="hw-rec-item-foot">${itemBtn}</div>
          </div>
        `;
      })
      .join('');

    const allThreeReady = readyRoleCount >= 3;
    const anyDownloading = hwRecEntries.some((e) => {
      const m = modelCatalog.find((x) => x.id === e.id);
      return m?.status === 'downloading';
    });

    let primaryCtaHtml = '';
    if (allThreeReady) {
      primaryCtaHtml = `<button type="button" class="primary" id="btn-hw-enter-workshop">${t('✓ 文本 · 语音 · 图片模型已全部就绪 · 进入工作坊 →', '✓ Text, Voice & Image Models Ready · Enter Workshop →')}</button>`;
    } else {
      const installAllBtn =
        pendingInstallIds.length > 0
          ? `<button type="button" class="primary" id="btn-hw-install-all">${t(`⬇ 一键安装全部待装推荐模型（共 ${pendingInstallIds.length} 项）`, `⬇ Install All Recommended (${pendingInstallIds.length})`)}</button>`
          : `<button type="button" class="accent" disabled>${t('⏳ 正在后台下载必装模型，请稍候…', '⏳ Downloading required models…')}</button>`;
      const gateBtn = onboardingFirstLaunch
        ? `<button type="button" class="ghost hw-gate-btn" disabled title="${t('首次使用请先安装文本、语音与图片三类模型', 'Install Text, Voice & Image models first')}">${t(`请先完成 3 类模型安装后进入工作坊（${readyRoleCount}/3）`, `Install all 3 model types to continue (${readyRoleCount}/3)`)}</button>`
        : '';
      primaryCtaHtml = `${installAllBtn}${gateBtn}`;
    }

    const summaryNote = allThreeReady
      ? t('🎉 文本、语音、图片三类核心本地模型已全部就绪，可随时离线开启完整设计思维工作坊！', '🎉 All 3 core local model categories (Text, Voice, Image) are ready!')
      : anyDownloading
        ? t(`正在下载必装模型（已完成 ${readyRoleCount}/3，待完成：${missingRoleLabels.join('、')}）…`, `Downloading required models (${readyRoleCount}/3 ready, remaining: ${missingRoleLabels.join(', ')})…`)
        : t(`首次使用需安装文本、语音、图片三类本地模型（当前 ${readyRoleCount}/3 已就绪，还需安装：${missingRoleLabels.join('、')}）。也可在下方列表中替换为同类别其他模型。`, `First-time setup requires Text, Voice & Image models (${readyRoleCount}/3 ready; missing: ${missingRoleLabels.join(', ')}).`);

    return `
      <section class="hw-recommend-card">
        <div class="hw-recommend-top">
          <div class="hw-recommend-title">
            <h2>${onboardingFirstLaunch ? t('欢迎使用 AIDT · 首次启动硬件检测与三类必装模型推荐', 'Welcome to AIDT · Hardware Check & Required Models') : t('本机硬件配置检测与三类模型推荐', 'Local Hardware Detection & Model Recommendations')}</h2>
            <span class="hw-tier-badge">${escapeHtml(tHwTier(hardwareInfo.tier, hardwareInfo.tierLabel))}</span>
            <span class="hw-progress-pill ${allThreeReady ? 'is-ready' : ''}">${t(`必装进度 ${readyRoleCount} / 3`, `${readyRoleCount} / 3 Ready`)}</span>
          </div>
        </div>
        <div class="hw-spec-pills">
          <span class="hw-spec-pill">💻 ${escapeHtml(hardwareInfo.os)} · ${escapeHtml(hardwareInfo.cpuBrand)}</span>
          <span class="hw-spec-pill">🧠 ${hardwareInfo.memoryGb} GB ${t('内存', 'RAM')} · ${hardwareInfo.cpuCores} ${t('核', 'Cores')}</span>
          <span class="hw-spec-pill">⚡ ${escapeHtml(tHwGpu(hardwareInfo.gpuSummary))}</span>
        </div>
        <p class="hw-recommend-reason">${escapeHtml(summaryNote)}</p>
        <div class="hw-rec-grid">${itemsHtml}</div>
        <div class="actions hw-rec-actions">
          ${primaryCtaHtml}
        </div>
      </section>
    `;
  })();

  const ollamaBannerHtml = (() => {
    if (engineStatus.ok) return '';
    const isWin = /win/i.test(navigator.platform || navigator.userAgent);
    const dlUrl = isWin ? 'https://ollama.com/download/windows' : 'https://ollama.com/download/mac';
    if (engineStatus.installed) {
      return `
        <section class="card-box warn-box" style="margin-bottom:16px">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
            <div>
              <strong>${t('⚡ 本机已安装 Ollama，但引擎尚未启动', '⚡ Ollama is installed but not running yet')}</strong>
              <p style="margin:4px 0 0;font-size:13px;color:var(--muted)">${t('下载和运行下方文本大模型需要先启动本机 Ollama 服务（端口 11434）。你也可以直接点击下方「下载模型」，系统将尝试自动启动。', 'Starting local Ollama (port 11434) is required to download and run local LLMs. Clicking any Download button will also auto-start it.')}</p>
            </div>
            <button type="button" class="accent" id="btn-models-start-ollama" ${busy ? 'disabled' : ''}>${t('▶ 一键启动本地 Ollama', '▶ Start Local Ollama')}</button>
          </div>
        </section>
      `;
    }
    return `
      <section class="card-box warn-box" style="margin-bottom:16px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap">
          <div style="flex:1;min-width:260px">
            <strong>${t('📥 需先安装本机 Ollama 引擎，才能下载下方文本大模型（免费开源 · 约 1 分钟）', '📥 Install Local Ollama First to Download LLMs (Free & Open Source · ~1 min)')}</strong>
            <p style="margin:4px 0 0;font-size:13px;color:var(--muted)">${t('检测到当前电脑尚未安装 Ollama。请先点击右侧按钮前往官网下载并安装 Ollama，安装完成后点击「重新检测并启动」即可一键下载模型。', 'Ollama was not detected on this machine. Download and install Ollama first, then click "Re-check & Start" to pull models.')}</p>
          </div>
          <div class="actions" style="margin:0">
            <a href="${dlUrl}" target="_blank" rel="noopener noreferrer" style="text-decoration:none">
              <button type="button" class="accent">${t('⬇ 下载并安装 Ollama', '⬇ Download Ollama')}</button>
            </a>
            <button type="button" class="primary" id="btn-models-start-ollama" ${busy ? 'disabled' : ''}>${t('✓ 已安装 · 重新检测并启动', '✓ Installed · Re-check & Start')}</button>
          </div>
        </div>
      </section>
    `;
  })();

  container.innerHTML =
    hwCardHtml +
    ollamaBannerHtml +
    groups
      .map(
        (g) => `
      <section class="models-section">
        <h2 class="models-section-title">${escapeHtml(g.title)}</h2>
        ${
          g.items.length
            ? `<div class="model-grid">${g.items.map(renderModelCardHtml).join('')}</div>`
            : `<p class="models-empty">${t('暂无该分类的模型条目', 'No models in this category')}</p>`
        }
        ${g.key === 'image' ? renderSdParamsCardHtml('models-sd') : ''}
      </section>
    `
      )
      .join('');

  container.querySelector('#btn-models-start-ollama')?.addEventListener('click', async () => {
    await startLocalOllama();
    await refreshModelsCatalog(true);
  });

  bindSdParamsControls(container, 'models-sd', () => renderModelsCatalogBody(container));

  container.querySelectorAll<HTMLButtonElement>('[data-image-backend-use]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.imageBackendUse as 'z-image-turbo' | 'flux2-klein-4b' | 'sd15-lcm' | undefined;
      if (!target) return;
      saveImageBackend(target);
      const meta = activeImageEngineMeta();
      showToast(t(`✓ 已将默认图片引擎切换为：${meta.shortName}`, `✓ Default image engine switched to: ${meta.shortName}`), 'ok');
      renderModelsCatalogBody(container);
      renderDrawer();
    });
  });

  container.querySelector('#btn-hw-install-all')?.addEventListener('click', async () => {
    const ids = [...pendingInstallIds];
    if (!ids.length) return;
    const btn = container.querySelector('#btn-hw-install-all') as HTMLButtonElement | null;
    if (btn) btn.disabled = true;
    // If an LLM is in the batch and Ollama isn't running yet, auto-start Ollama first
    const needsOllama = ids.some((id) => id.startsWith('ollama:'));
    if (needsOllama && !engineStatus.ok) {
      await startLocalOllama();
    }
    for (const id of ids) {
      const m = modelCatalog.find((item) => item.id === id);
      if (m && !isCatalogModelInstalled(m) && m.status !== 'downloading') {
        void runModelAction('/api/models/download', m);
      }
    }
    // Pre-select the hardware-recommended image backend as default
    const recImg = hardwareInfo?.recommendedImageModelId;
    if (recImg === 'z-image-turbo' || recImg === 'flux2-klein-4b' || recImg === 'sd15-lcm') {
      saveImageBackend(recImg);
    }
    showToast(t(`已开始一键安装 ${ids.length} 项推荐模型，可实时查看各模型进度`, `Started installing ${ids.length} recommended models`), 'ok');
  });

  container.querySelector('#btn-hw-enter-workshop')?.addEventListener('click', () => {
    onboardingFirstLaunch = false;
    try {
      localStorage.setItem('aidt_onboarding_dismissed_v1', '1');
      localStorage.setItem('aidt_onboarding_completed_v2', '1');
    } catch {}
    void go(-2);
  });

  container.querySelectorAll<HTMLButtonElement>('[data-model-use]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const modelName = btn.dataset.modelUse || '';
      if (!modelName || !workshop) return;
      workshop.engine.model = modelName;
      try {
        await api(`/api/workshops/${workshop.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ engine: workshop.engine }),
        });
        showToast(t(`已切换当前工作坊模型为：${modelName}`, `Switched active workshop model to: ${modelName}`), 'ok');
        renderTopbar();
        updateModelsBodyOrRender();
      } catch (err) {
        showToast((err as Error).message || t('切换模型失败', 'Failed to switch model'), 'error');
      }
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-model-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = btn.dataset.modelAction;
      const id = btn.dataset.modelId;
      const model = modelCatalog.find((item) => item.id === id);
      if (!model) return;
      if (action === 'download') void runModelAction('/api/models/download', model);
      else if (action === 'pause') void runModelAction('/api/models/pause', model);
      else if (action === 'delete') void runModelAction('/api/models/delete', model);
    });
  });
}

function updateModelsBodyOrRender() {
  const body = document.getElementById('models-catalog-body');
  if (body && page === 8) {
    renderModelsCatalogBody(body);
  } else if (page === 8) {
    renderModelsPage();
  }
}

function renderModelsPage() {
  if (isEmbeddedInWorkspaceX) {
    stopModelsPolling();
    appEl.className = 'models-wrap';
    appEl.innerHTML = `
      <div data-testid="aidt-embedded-model-redirect" style="max-width:560px;margin:48px auto;padding:28px;border:1px solid var(--border,#e5e7eb);border-radius:16px;background:var(--surface,#fff);box-shadow:0 4px 20px rgba(0,0,0,0.05);text-align:center;">
        <h1 style="margin:0 0 12px;font-size:20px;font-weight:600;color:var(--ink,#111827);">${t('模型与套餐已统一由 WorkspaceX 模型管理控制', 'Models & Plans Managed by WorkspaceX')}</h1>
        <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:var(--muted,#6b7280);">${t('当前处于 WorkspaceX 集成工作台模式，本地与云端模型路由、下载及套餐配置均由 WorkspaceX 统一管理，无需在 AIDT Studio 内重复设置。', 'AIDT Studio is running inside WorkspaceX. Local and cloud model routing, downloads, and plan settings are managed centrally by WorkspaceX.')}</p>
        <button type="button" id="btn-open-wsx-model-manager" class="primary" style="padding:10px 20px;font-size:14px;font-weight:600;border-radius:10px;cursor:pointer;">${t('打开 WorkspaceX 模型管理', 'Open WorkspaceX Model Manager')}</button>
      </div>
    `;
    appEl.querySelector('#btn-open-wsx-model-manager')?.addEventListener('click', () => {
      requestWorkspaceXModelManager();
    });
    return;
  }
  appEl.className = 'models-wrap';
  appEl.innerHTML = `
    <div class="models-head">
      <div>
        <h1>${t('本地模型管理', 'Local Model Manager')}</h1>
        <p>${t('一站式管理工作坊所需的本地大模型、全双工语音与原型图片引擎，支持暂停保留进度与断点续传。', 'Manage local LLMs, voice engines, and prototype image models in one place with resumable downloads.')}</p>
      </div>
      <div class="models-toolbar">
        <label class="models-mirror-label">
          <span>${t('下载源', 'Download Mirror')}</span>
          <select id="models-mirror-select">
            <option value="https://hf-mirror.com" ${selectedMirror === 'https://hf-mirror.com' ? 'selected' : ''}>${t('国内加速镜像 (hf-mirror.com)', 'China Mirror (hf-mirror.com)')}</option>
            <option value="https://huggingface.co" ${selectedMirror === 'https://huggingface.co' ? 'selected' : ''}>${t('HuggingFace 官方 (huggingface.co)', 'HuggingFace Official (huggingface.co)')}</option>
          </select>
        </label>
        <button type="button" id="btn-models-refresh">${t('刷新状态', 'Refresh')}</button>
      </div>
    </div>
    <div id="models-catalog-body"></div>
  `;

  appEl.querySelector('#models-mirror-select')?.addEventListener('change', (e) => {
    selectedMirror = (e.target as HTMLSelectElement).value;
  });
  appEl.querySelector('#btn-models-refresh')?.addEventListener('click', () => {
    void refreshModelsCatalog(true);
  });

  const body = appEl.querySelector('#models-catalog-body') as HTMLElement;
  renderModelsCatalogBody(body);
}

// --- Root Render ---
function render() {
  const prevRenderedPage = renderedPage;
  document.body.dataset.dtStep = page >= 0 && page <= 5 ? String(page) : page === 7 ? 'report' : 'global';

  // Capture focus & unsent input drafts BEFORE replacing appEl DOM
  const activeEl = document.activeElement as (HTMLTextAreaElement | HTMLInputElement | null);
  const activeId = activeEl?.id || '';
  const activeSelStart =
    activeEl && typeof activeEl.selectionStart === 'number' ? activeEl.selectionStart : null;
  const activeSelEnd =
    activeEl && typeof activeEl.selectionEnd === 'number' ? activeEl.selectionEnd : null;

  const existingChat = document.getElementById('chat-input') as HTMLTextAreaElement | null;
  if (existingChat) {
    const ownerStep =
      existingChat.dataset.step !== undefined ? Number(existingChat.dataset.step) : prevRenderedPage;
    if (ownerStep !== null && !Number.isNaN(ownerStep)) {
      composerDrafts[ownerStep] = existingChat.value;
    }
  }
  for (const fid of TRACKED_FIELD_IDS) {
    const el = document.getElementById(fid) as (HTMLTextAreaElement | HTMLInputElement | null);
    if (el && (el.value.length > 0 || fid in fieldDrafts)) {
      fieldDrafts[fid] = el.value;
    }
  }

  renderTopbar();
  if (!workshop && page !== 8 && page !== -2) return;
  if (page === -2) renderLobby();
  else if (page === 8) renderModelsPage();
  else if (page === 9) {
    renderAcademyPage(appEl, {
      onPracticeStep: (stepIdx) => {
        if (workshop && isUnlocked(stepIdx)) void go(stepIdx);
        else if (workshop) void go(-1);
        else void go(-2);
      },
      onBackToLobby: () => void go(-2),
    });
  }
  else if (page === -1) renderOverview();
  else if (page === 6) renderReview();
  else if (page === 7) renderReportPage();
  else renderStage();

  renderedPage = page;

  // Restore unsent input drafts AFTER re-rendering appEl
  const newChat = document.getElementById('chat-input') as HTMLTextAreaElement | null;
  if (newChat) {
    const savedDraft = composerDrafts[page];
    if (savedDraft) {
      newChat.value = savedDraft;
    }
    newChat.addEventListener('input', () => {
      composerDrafts[page] = newChat.value;
    });
  }

  for (const fid of TRACKED_FIELD_IDS) {
    const el = document.getElementById(fid) as (HTMLTextAreaElement | HTMLInputElement | null);
    if (!el) continue;
    if (fid in fieldDrafts && fieldDrafts[fid] !== undefined && (fieldDrafts[fid].length > 0 || !el.value)) {
      el.value = fieldDrafts[fid];
    }
    el.addEventListener('input', () => {
      fieldDrafts[fid] = el.value;
    });
  }

  // Restore focus & selection range if the same element is still present and enabled
  if (activeId && prevRenderedPage === page) {
    const restored = document.getElementById(activeId) as (HTMLTextAreaElement | HTMLInputElement | null);
    if (
      restored &&
      !restored.disabled &&
      (restored instanceof HTMLTextAreaElement || restored instanceof HTMLInputElement)
    ) {
      restored.focus({ preventScroll: true });
      if (activeSelStart !== null && activeSelEnd !== null && typeof restored.setSelectionRange === 'function') {
        try {
          restored.setSelectionRange(activeSelStart, activeSelEnd);
        } catch {
          // ignore input types that do not support selection ranges
        }
      }
    }
  }
}

function escapeHtml(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// --- Bootstrap ---
let globalShortcutsRegistered = false;

function showQwenTtsStartupPrompt() {
  if (document.getElementById('aidt-qwen-tts-prompt-overlay')) return;
  const qwenModel = modelCatalog.find((m) => m.id === 'qwen3-tts-q5-k');
  const overlay = document.createElement('div');
  overlay.id = 'aidt-qwen-tts-prompt-overlay';
  overlay.className = 'update-modal-overlay';
  overlay.innerHTML = `
    <div class="update-modal" role="dialog" aria-modal="true" style="max-width:480px">
      <div class="update-modal-head">
        <div>
          <strong style="font-size:17px;color:var(--ink)">${t('🎙 下载默认语音播报引擎 Qwen3-TTS Q5_K', '🎙 Download Default TTS Engine: Qwen3-TTS Q5_K')}</strong>
          <div style="font-size:12.5px;color:var(--muted);margin-top:3px">${t('约 840 MB · 100% 离线开源神经语音 · 9 款中英双语音色', '~840 MB · 100% Offline Open-Source Neural TTS · 9 Bilingual Voices')}</div>
        </div>
        <button type="button" class="ghost" id="qwen-tts-prompt-close" style="font-size:16px;padding:2px 8px">×</button>
      </div>
      <div class="update-modal-body">
        <p style="margin:0;font-size:13.5px;line-height:1.65;color:var(--ink)">
          ${t(
            'AIDT 默认使用开源离线神经语音引擎 <strong>Qwen3-TTS Q5_K</strong> 进行工作坊引导师播报（不使用系统默认语音）。检测到本机尚未下载该语音模型，建议立即下载以开启完整语音播报体验。',
            'AIDT uses the open-source offline neural engine <strong>Qwen3-TTS Q5_K</strong> as its default voice narrator (instead of system default TTS). Download it now to enable full voice narration.'
          )}
        </p>
      </div>
      <div class="update-modal-foot">
        <button type="button" class="ghost" id="qwen-tts-prompt-later">${t('稍后再说', 'Later')}</button>
        <div style="display:flex;gap:8px;align-items:center">
          <button type="button" id="qwen-tts-prompt-manage">${t('前往模型管理', 'Open Model Manager')}</button>
          <button type="button" class="primary" id="qwen-tts-prompt-download">${t('⬇ 立即下载 Qwen3-TTS Q5_K', '⬇ Download Qwen3-TTS Q5_K')}</button>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
  const close = () => overlay.remove();
  overlay.querySelector('#qwen-tts-prompt-close')?.addEventListener('click', close);
  overlay.querySelector('#qwen-tts-prompt-later')?.addEventListener('click', close);
  overlay.addEventListener('click', (ev) => {
    if (ev.target === overlay) close();
  });
  overlay.querySelector('#qwen-tts-prompt-manage')?.addEventListener('click', () => {
    close();
    void go(8);
  });
  overlay.querySelector('#qwen-tts-prompt-download')?.addEventListener('click', () => {
    close();
    void go(8);
    if (qwenModel) {
      void runModelAction('/api/models/download', qwenModel);
    }
  });
}

function syncWorkshopLangToBackend(lang: Lang) {
  if (!workshop) return;
  if (!workshop.engine) {
    workshop.engine = { port: 11434, model: '', lang };
  } else {
    workshop.engine.lang = lang;
  }
  void api(`/api/workshops/${workshop.id}`, {
    method: 'PATCH',
    body: JSON.stringify({ engine: { ...workshop.engine, lang } }),
  }).catch(() => {});
}

function applyStudioLanguage(next: Lang, opts?: { notifyParent?: boolean }) {
  const changed = next !== getLang();
  setLang(next, { notifyParent: opts?.notifyParent });
  syncWorkshopLangToBackend(next);
  if (changed) {
    voiceController.stopSpeaking();
  }
  renderTopbar();
  if (drawerOpen) renderDrawer();
  render();
}

async function init() {
  installAidtCloudPolicyBridge();
  subscribeAidtCloudPayload(() => {
    // The active page can change its available actions without navigation.
    if (drawerOpen) renderDrawer();
    if (workshop && (page === 4 || page === 7)) render();
    else renderTopbar();
  });
  if (typeof window !== 'undefined' && window.parent && window.parent !== window) {
    try {
      window.parent.postMessage({ type: AIDT_LOCALE_READY_MESSAGE_TYPE }, '*');
    } catch {}
  }
  if (!globalShortcutsRegistered) {
    globalShortcutsRegistered = true;
    document.addEventListener('keydown', (e) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      if (document.querySelector('.modal-backdrop')) return;
      if (e.key === '0') {
        e.preventDefault();
        if (!workshop) {
          showToast(t('请先在小组大厅选择或创建一个工作坊', 'Please select or create a team workshop first'), 'warn');
          return;
        }
        void go(-1);
        return;
      }
      if (/^[1-7]$/.test(e.key)) {
        e.preventDefault();
        if (!workshop) {
          showToast(t('请先在小组大厅选择或创建一个工作坊', 'Please select or create a team workshop first'), 'warn');
          return;
        }
        const stepNum = Number(e.key);
        const target = stepNum === 7 ? 7 : stepNum - 1;
        if (!isUnlocked(target)) {
          const msg =
            stepNum === 7
              ? t('第 07 步需先完成前六步确认后解锁', 'Step 07 unlocks after Steps 01–06 are confirmed')
              : t(
                  `第 0${stepNum} 步需先确认第 0${stepNum - 1} 步后解锁`,
                  `Step 0${stepNum} unlocks after Step 0${stepNum - 1} is confirmed`
                );
          showToast(msg, 'warn');
          return;
        }
        void go(target);
      }
    });
  }

  void api<{ version?: string }>('/api/health')
    .then((h) => {
      if (h?.version) {
        appVersion = h.version;
        renderTopbar();
      }
    })
    .catch(() => {});

  const data = await api<{ workshops: WorkshopSummary[]; active: Workshop }>('/api/workshops');
  workshops = data.workshops;
  workshop = data.active;
  if (workshop && workshop.engine?.lang !== getLang()) {
    syncWorkshopLangToBackend(getLang());
  }

  await Promise.all([refreshEngine(), refreshVoiceEngine(), refreshImageEngine(), refreshModelsCatalog(false)]);

  // Auto-start local Ollama in background if not yet running (no manual start needed)
  if (!engineStatus.ok) {
    try {
      const st = await api<EngineStatus>('/api/engine/start', {
        method: 'POST',
        body: JSON.stringify({ port: workshop?.engine.port || 11434 }),
      });
      engineStatus = st;
      voiceController.useDeviceSpeech = engineStatus.mode === 'cloud-web';
      if (workshop && engineStatus.activeModel && !engineStatus.models.some((m) => m.name === workshop!.engine.model)) {
        workshop.engine.model = engineStatus.activeModel;
      }
      await refreshModelsCatalog(false);
    } catch {}
  }

  // FLUX.2 Klein 4B Q4 runs on-demand via stable-diffusion.cpp (no background Python server needed)

  // Check for newer AIDT release only in standalone mode; embedded mode is managed by WorkspaceX
  if (!isEmbeddedRuntime()) {
    void checkForAppUpdate(false);
  }
  void refreshCloudVoiceStatus();

  const hasLocalLlm =
    engineStatus.models.length > 0 ||
    modelCatalog.some((m) => classifyModelGroup(m) === 'llm' && (m.installed || m.status === 'completed'));
  const hasLocalVoice = modelCatalog.some(
    (m) => m.id === 'qwen3-tts-q5-k' && (m.installed || m.status === 'completed')
  );
  const hasLocalImage = modelCatalog.some(
    (m) => classifyModelGroup(m) === 'image' && m.id !== 'forma-3d-engine' && (m.installed || m.status === 'completed')
  );
  const allCoreModelsReady = hasLocalLlm && hasLocalVoice && hasLocalImage;
  let onboardingCompleted = false;
  try {
    onboardingCompleted = localStorage.getItem('aidt_onboarding_completed_v2') === '1';
  } catch {}
  if (allCoreModelsReady && !onboardingCompleted) {
    try {
      localStorage.setItem('aidt_onboarding_completed_v2', '1');
      onboardingCompleted = true;
    } catch {}
  }

  const hash = location.hash;
  const viewParam = new URLSearchParams(location.search).get('view')?.trim().toLowerCase() || '';
  const stepMatch = hash.match(/^#step-([1-7])$/);
  if (stepMatch) {
    const n = Number(stepMatch[1]);
    await go(n === 7 ? 7 : n - 1);
  } else if (hash === '#academy' || viewParam === 'academy') {
    await go(9);
  } else if (hash === '#review') {
    await go(6);
  } else if (hash === '#models' || viewParam === 'models') {
    await go(8);
  } else if (projectGroup || hash === '#overview') {
    await go(-1);
  } else if (hash === '#lobby' || viewParam === 'workshop') {
    await go(-2);
  } else if (!isEmbeddedInWorkspaceX && !allCoreModelsReady && !onboardingCompleted) {
    onboardingFirstLaunch = true;
    await go(8);
  } else {
    page = -2;
    render();
  }

  // Always prompt to download default TTS engine (Qwen3-TTS Q5_K) on startup when not installed
  if (!isEmbeddedInWorkspaceX && !hasLocalVoice && page !== 8 && viewParam !== 'academy') {
    showQwenTtsStartupPrompt();
  }
}

init();

document.addEventListener('change', event => {
  const sel = event.target instanceof HTMLSelectElement ? event.target.closest('select[data-narrator]') as HTMLSelectElement | null : null;
  if (!sel) return;
  localStorage.setItem('aidt_narrator_v2', sel.value);
  voiceController.stopSpeaking();
  render();
});

// Same-origin host navigation & real-time locale bridge for WorkspaceX embedded mode
window.addEventListener('message', (event: MessageEvent) => {
  const payload = event.data as {
    type?: string;
    view?: string;
    lang?: string;
    locale?: string;
    preset?: string;
    label?: string;
    model?: string;
  } | null;
  if (!payload || typeof payload !== 'object') return;

  if (payload.type === 'wsx:model-policy-sync') {
    if (event.source && window.parent && event.source !== window.parent && event.source !== window) {
      return;
    }
    const preset = typeof payload.preset === 'string' ? payload.preset.trim() : '';
    const label = typeof payload.label === 'string' ? payload.label.trim() : '';
    const model = typeof payload.model === 'string' ? payload.model.trim() : '';
    if (preset || label || model) {
      const changedPreset = wsxModelPolicy?.preset !== preset;
      wsxModelPolicy = { preset, label, model };
      renderTopbar();
      if (changedPreset) renderDrawingStatus();
    }
    return;
  }

  if (payload.type === AIDT_LOCALE_MESSAGE_TYPE || payload.type === 'wsx:locale-change') {
    if (event.source && window.parent && event.source !== window.parent && event.source !== window) {
      return;
    }
    const nextLang = normalizeLangInput(payload.lang ?? payload.locale);
    if (nextLang && nextLang !== getLang()) {
      applyStudioLanguage(nextLang, { notifyParent: false });
    }
    return;
  }

  if (event.origin !== window.location.origin) return;
  if (payload.type !== 'workspacex:aidt:navigate') return;
  const v = String(payload.view || '').trim().toLowerCase();
  if (v === 'academy') void go(9);
  else if (v === 'models') void go(8);
  else if (v === 'workshop') void go(projectGroup ? -1 : -2);
  else if (v === 'overview') void go(-1);
  else if (v === 'review') void go(6);
});
