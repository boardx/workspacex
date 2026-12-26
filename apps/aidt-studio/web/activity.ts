import { hasWorkspaceHost, microphoneMenu, startWorkspaceDictation } from './workspaceDictation';
import type { ActivityLog, BoardPhoto, StepState } from './types';
import { ACTIVITY_SPEC_EN, getSpeechLocale, isEn, t } from './i18n';
import { showConfirmDialog, showToast } from './ui';
import { resolveApiUrl } from './runtimeConfig';

export function escHtml(s: unknown): string {
  return String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function safeActImgSrc(url: unknown): string {
  const s = String(url ?? '').trim();
  if (s.startsWith('data:image/') || s.startsWith('/assets/')) return escHtml(s);
  return '';
}

export interface StepActivitySpec {
  stepIndex: number;
  title: string;
  defaultSeconds: number;
  guideTip: string;
  photoPrompt: string;
  startVoicePrompt: string;
  endVoicePrompt: string;
}

export const STEP_ACTIVITIES: StepActivitySpec[] = [
  {
    stepIndex: 0,
    title: '5 分钟问题聚焦与便利贴归类',
    defaultSeconds: 300,
    guideTip: '目标：锁定核心问题。每人写 3 张便利贴（目标用户 / 具体场景 / 遇到的问题），贴到白板左侧归类讨论并拍照上传。',
    photoPrompt: '请拍下小组归类后的「问题便利贴白板」上传，沉淀本步线下共创证据。',
    startVoicePrompt: '欢迎进入第 1 步，理解与提出问题！本轮目标是明确我们要解决的核心问题。请大家每人拿 3 张便利贴，分别写下目标用户、具体使用场景和遇到的问题，然后贴到白板左侧归类并一起讨论。5 分钟倒计时和录音已自动开启，结束后记得拍下白板照片上传！',
    endVoicePrompt: '第 1 步讨论时间到！请拍下白板上的问题便利贴照片上传，我将马上为你们总结本步的核心问题。',
  },
  {
    stepIndex: 1,
    title: '8 分钟实地访谈录音与原话梳理',
    defaultSeconds: 480,
    guideTip: '目标：挖出真实痛点。围绕访谈提纲倾听受访者故事，圈出最打动人的原话与现场行为，结束后拍照上传笔记。',
    photoPrompt: '请拍下「访谈现场照片」或「手写访谈便利贴墙」上传。',
    startVoicePrompt: '欢迎进入第 2 步，共情与调研！本轮目标是捕捉受访者最真实的原话与情绪痛点。请围绕访谈提纲直接交流或复盘笔记，多问为什么和最近一次真实经历。8 分钟倒计时和录音已自动开启，结束后记得拍下访谈笔记上传！',
    endVoicePrompt: '第 2 步访谈录音时间到！请上传访谈笔记或白板照片，我将帮你们提炼受访者核心原话与洞察。',
  },
  {
    stepIndex: 2,
    title: '6 分钟人物画像与 HMW 提炼',
    defaultSeconds: 360,
    guideTip: '目标：定型典型用户并写出 HMW。把访谈便利贴归类，写下典型用户姓名、核心痛点与期望，拟定「我们如何能够……」挑战句。',
    photoPrompt: '请拍下小组共创的「人物画像与 HMW 白板」上传。',
    startVoicePrompt: '欢迎进入第 3 步，综合与定义！本轮目标是提炼出典型用户画像和核心 HMW 挑战句。请把访谈便利贴在白板上归类，给典型用户起个名字，写出他的痛点与期望，再一起拟定我们如何能够开头的挑战句。6 分钟倒计时和录音已自动开启，完成后拍下白板上传！',
    endVoicePrompt: '第 3 步讨论时间到！请拍下人物画像与 HMW 白板上传，我将帮你们整理标准画像和挑战句。',
  },
  {
    stepIndex: 3,
    title: '第 1 轮 · 18 分钟 Crazy 8s（前 8 分钟静默速写 + 后 10 分钟轮流分享）',
    defaultSeconds: 1080,
    guideTip: '目标：快速发散 8 个点子。A4 纸对折 3 次成 8 格，前 8 分钟静默画满 8 格（1 分钟 1 格），后 10 分钟自动录音轮流分享贴白板。',
    photoPrompt: '请拍下「A4 Crazy 8s 八宫格草图纸」上传，AI 将识别全部创意并汇总第 1 轮核心点子。',
    startVoicePrompt: '欢迎进入第 4 步第 1 轮，Crazy 8s 疯狂八分钟！本轮目标是围绕 HMW 快速画出 8 个创意。请每人拿一张 A4 纸对折三次成八格，前八分钟安静独立速写，一分钟画一格；八分钟到后系统会自动开启十分钟录音，大家轮流分享并贴到白板上。现在开始！',
    endVoicePrompt: '第 1 轮 Crazy 8s 分享结束！请拍下八宫格草图纸上传，我马上汇总本轮核心点子。',
  },
  {
    stepIndex: 4,
    title: '10 分钟低保真原型共创',
    defaultSeconds: 600,
    guideTip: '目标：把选定创意做成可测试原型。讨论核心使用流程、关键分镜或 3D 产品结构，在纸上画出草图并拍照上传。',
    photoPrompt: '请拍下小组手绘的「原型草图 / 分镜故事板」上传。',
    startVoicePrompt: '欢迎进入第 5 步，原型制作！本轮目标是把选定的点子做成别人一眼能看懂、能体验的可测试原型。请小组讨论核心使用流程、关键画面或 3D 实体结构，并在纸上画出草图。10 分钟倒计时和录音已自动开启，画完后拍照上传！',
    endVoicePrompt: '第 5 步原型共创时间到！请上传手绘原型草图，接下来可以在工作坊直接生成高清故事板、3D 模型或界面原型。',
  },
  {
    stepIndex: 5,
    title: '6 分钟用户测试与四格反馈整理',
    defaultSeconds: 360,
    guideTip: '目标：用真实反馈指导改进。在白板画「田」字四格表（＋有效 / −不顺 / ？疑问 / ✦新点子），边测试边贴便利贴并拍照上传。',
    photoPrompt: '请拍下「四格反馈白板 / 便利贴墙」上传，沉淀本轮迭代证据。',
    startVoicePrompt: '欢迎进入第 6 步，用户测试与迭代！本轮目标是通过真实用户反馈找出原型最值得改进的地方。请在白板上画一个田字四格表，分别记录有效之处、不顺之处、疑问和新点子，边测试边记录。6 分钟倒计时和录音已自动开启，测完后拍下四格白板上传！',
    endVoicePrompt: '第 6 步用户测试时间到！请拍下四格反馈白板上传，我马上帮你们提炼下轮优先改进项。',
  },
  {
    stepIndex: 6,
    title: '5 分钟成果复盘与项目报告梳理',
    defaultSeconds: 300,
    guideTip: '目标：完成项目复盘并定稿报告。小组一起回顾白板上的全部成果，口述团队分工、测试成效与后续落地计划。',
    photoPrompt: '请拍下小组「最终成果全景白板 / 合影」上传，作为项目报告证据。',
    startVoicePrompt: '欢迎来到第 7 步，成果复盘与项目报告！本轮目标是总结整个设计思维工作坊的核心收获与后续落地计划。请小组回顾白板上的全部成果，口述团队分工、测试成效和下一步计划。5 分钟倒计时和录音已自动开启！',
    endVoicePrompt: '第 7 步复盘时间到！请上传最终成果全景照片，接下来一键生成完整的六章项目报告吧。',
  },
];

function parseChineseOrArabicMinutes(raw: string): number {
  const trimmed = raw.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  const map: Record<string, number> = {
    一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10,
    十一: 11, 十二: 12, 十五: 15, 二十: 20, 三十: 30,
  };
  return map[trimmed] || 0;
}

export function detectTimerRequestFromText(text: string): { minutes: number; durationSeconds: number } | null {
  const clean = text.trim();
  if (!clean) return null;
  const numPat = '(\\d{1,2}|三十|二十|十五|十二|十一|[一二两三四五六七八九十])';
  const m =
    clean.match(new RegExp(`(?:计时|限时|进行|做|开展|给你们|用|花)\\s*${numPat}\\s*分钟`)) ||
    clean.match(new RegExp(`${numPat}\\s*分钟(?:的)?(?:快速)?(?:头脑风暴|小组讨论|讨论|便利贴|白板|共创|速写|绘制|复盘|测试|梳理)`)) ||
    clean.match(/(\d{1,2})\s*(?:-|\s)?(?:min|mins|minute|minutes)\b/i);
  if (!m) return null;
  const mins = parseChineseOrArabicMinutes(m[1]);
  if (!Number.isFinite(mins) || mins < 1 || mins > 30) return null;
  return { minutes: mins, durationSeconds: mins * 60 };
}

export async function compressImageFileToDataUrl(file: File, maxDim = 1600): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(t('无法读取所选图片文件', 'Unable to read the selected image file')));
    reader.onload = () => {
      const src = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(src);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.84));
      };
      img.onerror = () => resolve(src);
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}

function playGentleChime() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = ctx.currentTime + idx * 0.16;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.14, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.48);
    });
    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 1200);
  } catch {}
}

function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

// A long pause can flush a third phrase before either of the first two requests
// completes. Chain the work onto two slots so stop() also waits for queued audio.
function createTranscriptionQueue() {
  const slots = [Promise.resolve(), Promise.resolve()];
  return {
    enqueue(task: () => Promise<void>) {
      const ready = slots.shift()!;
      slots.push(ready.then(task, task));
    },
    drain: () => Promise.allSettled(slots),
  };
}

/** The engine also mirrors finished activities and individual interviews into liveTranscript. */
export function recoverActivityTranscript(
  step: Pick<StepState, 'liveTranscript' | 'activityLogs' | 'interviewTranscript' | 'interviews'>
): string {
  const normalize = (value?: string) => value?.trim().replace(/\r\n?/g, '\n') || '';
  const draft = normalize(step.liveTranscript);
  if (!draft || draft === normalize(step.interviewTranscript)) return '';
  if (step.activityLogs?.some(log => normalize(log.transcript) === draft)) return '';
  if (step.interviews?.some(person => normalize(person.transcript) === draft)) return '';
  return draft;
}

export interface ActivityModalOptions {
  stepIndex: number;
  startPaused?: boolean;
  isCurrent?: () => boolean;
  title?: string;
  guideTip?: string;
  photoPrompt?: string;
  startVoicePrompt?: string;
  endVoicePrompt?: string;
  silentPrefixSeconds?: number;
  phaseSwitchVoicePrompt?: string;
  durationSeconds?: number;
  autoTriggeredByAI?: boolean;
  initialTranscript?: string;
  serverTranscription?: boolean;
  existingPhotos: BoardPhoto[];
  onBeforeStartRecording?: () => void;
  onSaveTranscript?: (transcript: string) => Promise<void>;
  onUploadPhoto: (file: File) => Promise<BoardPhoto[]>;
  onDeletePhoto?: (photoId: string) => Promise<BoardPhoto[]>;
  onSummarize: (
    transcript: string,
    elapsedSeconds: number,
    title: string,
    onProgress?: (msg: string, pct: number) => void,
    roundPhotoIds?: string[]
  ) => Promise<string | Pick<ActivityLog, 'summary' | 'aiPowered'>>;
  onSpeakReminder?: (text: string) => void;
  onStopVoice?: () => void;
  isVoiceSpeaking?: () => boolean;
  onClose?: () => void;
}

export function getStepActivitySpec(stepIndex: number): StepActivitySpec {
  const specZh = STEP_ACTIVITIES[stepIndex] || STEP_ACTIVITIES[0];
  const specEn = ACTIVITY_SPEC_EN[stepIndex] || ACTIVITY_SPEC_EN[0];
  if (!isEn()) return specZh;
  return {
    ...specZh,
    title: specEn.title,
    guideTip: specEn.guideTip,
    photoPrompt: specEn.photoPrompt,
    startVoicePrompt: specEn.startVoicePrompt,
    endVoicePrompt: specEn.endVoicePrompt,
  };
}

export function openActivityTimerModal(opts: ActivityModalOptions) {
  document.getElementById('activity-timer-overlay')?.remove();

  const spec = getStepActivitySpec(opts.stepIndex);
  const title = opts.title || spec.title;
  const guideTip = opts.guideTip || spec.guideTip;
  const photoPrompt = opts.photoPrompt || spec.photoPrompt;
  let totalSeconds = Math.max(30, opts.durationSeconds || spec.defaultSeconds);
  let remainingSeconds = totalSeconds;
  let elapsedSeconds = 0;
  let silentPrefixRemaining = Math.max(0, Math.min(totalSeconds - 10, opts.silentPrefixSeconds || 0));
  let inSilentPhase = silentPrefixRemaining > 0;
  let paused = false;
  let finished = false;
  let summarizing = false;
  let recording = false;
  let photos: BoardPhoto[] = [...opts.existingPhotos];

  let timerId: number | null = null;
  let saveTimerId: number | null = null;
  let recognition: any = null;
  let usingNativeSpeech = false;
  let prevNativeHandler: any = null;
  let micRequest = 0;
  let dictation: ReturnType<typeof startWorkspaceDictation> | null = null;
  let draining: Promise<void> = Promise.resolve();
  const preview = document.createElement('div');
  preview.setAttribute('role', 'status');
  let svStream: MediaStream | null = null;
  let svCtx: AudioContext | null = null;
  let svProcessor: ScriptProcessorNode | null = null;
  let svFlushNow: (() => Promise<void>) | null = null;
  let committedBase = (opts.initialTranscript || '').trim();
  let interimLine = '';
  let lastSavedText = committedBase;
  let saveQueue = Promise.resolve();
  let importingAudio = false;

  const overlay = document.createElement('div');
  overlay.id = 'activity-timer-overlay';
  overlay.className = 'activity-overlay';
  overlay.innerHTML = `
    <div class="activity-modal" role="dialog" aria-modal="true" aria-label="${title}">
      <div class="activity-modal-head">
        <div>
          <span class="activity-step-badge">${t(`第 0${opts.stepIndex + 1} 步`, `Step 0${opts.stepIndex + 1}`)} · ${opts.autoTriggeredByAI ? t('AI 引导师自动启动计时', 'Auto-Started by AI Facilitator') : t('小组限时共创活动', 'Timed Team Activity')}</span>
          <h2>${title}</h2>
          <p class="activity-guide-tip">📌 ${guideTip}</p>
        </div>
        <div class="activity-head-actions">
          <button type="button" class="ghost" id="act-btn-mic-diag" style="font-size:12px;padding:4px 9px" title="${t('测试麦克风与语音识别引擎', 'Test Microphone & STT')}">🩺 ${t('测麦克风', 'Mic Test')}</button>
          <button type="button" class="ghost" id="act-btn-stop-voice" style="font-size:12px;padding:4px 9px" title="${t('立即取消当前引导语音播报', 'Cancel current voice guidance')}">🔇 ${t('停止语音', 'Stop Voice')}</button>
          ${opts.startVoicePrompt ? `<button type="button" class="ghost" id="act-btn-replay-guide" style="font-size:12px;padding:4px 9px" title="${t('重播本轮语音指导', 'Replay Voice Guide')}">🔊 ${t('重播指引', 'Replay')}</button>` : ''}
          <button type="button" class="ghost activity-fs-btn" id="act-btn-fullscreen" aria-pressed="false" title="${t('放大为全屏计时视图（按 Esc 缩回）', 'Expand to Fullscreen Timer (Esc to restore)')}"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4"/></svg><span>${t('全屏', 'Fullscreen')}</span></button>
          <button type="button" class="ghost" id="act-btn-close" title="${t('关闭窗口', 'Close')}">✕</button>
        </div>
      </div>

      <div class="activity-timer-banner" id="act-timer-banner">
        <div class="activity-timer-top-row">
          <div class="activity-sector-dial" id="act-sector-dial" title="${t('剩余时间扇形可视化', 'Remaining time radial sector')}">
            <svg class="activity-sector-svg" viewBox="0 0 120 120" aria-hidden="true">
              <defs>
                <radialGradient id="act-sector-grad-red-main" cx="50%" cy="50%" r="58%">
                  <stop offset="0%" stop-color="#991b1b" stop-opacity="0.88" />
                  <stop offset="55%" stop-color="#dc2626" stop-opacity="0.96" />
                  <stop offset="100%" stop-color="#ff2e4c" stop-opacity="1" />
                </radialGradient>
                <radialGradient id="act-sector-grad-red-warn" cx="50%" cy="50%" r="58%">
                  <stop offset="0%" stop-color="#b91c1c" stop-opacity="0.92" />
                  <stop offset="55%" stop-color="#ef4444" stop-opacity="0.98" />
                  <stop offset="100%" stop-color="#ff4d6d" stop-opacity="1" />
                </radialGradient>
                <radialGradient id="act-sector-grad-red-urgent" cx="50%" cy="50%" r="58%">
                  <stop offset="0%" stop-color="#dc2626" stop-opacity="0.96" />
                  <stop offset="55%" stop-color="#ff1e42" stop-opacity="1" />
                  <stop offset="100%" stop-color="#ff6b81" stop-opacity="1" />
                </radialGradient>
                <filter id="act-sector-glow" x="-20%" y="-20%" width="140%" height="140%">
                  <feGaussianBlur stdDeviation="1.8" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>
              <circle cx="60" cy="60" r="56" fill="#090a0d" stroke="#ef4444" stroke-width="2" stroke-opacity="0.72" />
              <circle cx="60" cy="60" r="48" fill="#14151a" stroke="rgba(255,255,255,0.18)" stroke-width="1" />
              <circle cx="60" cy="60" r="32" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="1" stroke-dasharray="2 3" />
              <g class="activity-sector-ticks" stroke="rgba(255,255,255,0.45)" stroke-width="1.3">
                ${Array.from({ length: 24 }, (_, k) => {
                  const ang = (k * 15 - 90) * (Math.PI / 180);
                  const r1 = k % 6 === 0 ? 48 : 51;
                  const r2 = 55;
                  const x1 = (60 + r1 * Math.cos(ang)).toFixed(1);
                  const y1 = (60 + r1 * Math.sin(ang)).toFixed(1);
                  const x2 = (60 + r2 * Math.cos(ang)).toFixed(1);
                  const y2 = (60 + r2 * Math.sin(ang)).toFixed(1);
                  return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" ${k % 6 === 0 ? 'stroke="#ffffff" stroke-width="2.2"' : ''} />`;
                }).join('')}
              </g>
              <path id="act-pie-sector" d="" fill="url(#act-sector-grad-red-main)" />
              <path id="act-pie-arc" d="" fill="none" stroke="#ff3b5c" stroke-width="3.6" stroke-linecap="round" filter="url(#act-sector-glow)" />
              <line id="act-pie-hand" x1="60" y1="60" x2="60" y2="12" stroke="#ffffff" stroke-width="2.6" stroke-linecap="round" />
              <circle cx="60" cy="60" r="18" fill="#090a0d" stroke="#ffffff" stroke-width="2" />
              <text id="act-pie-pct" x="60" y="64.5" text-anchor="middle" fill="#ffffff" font-size="11.5" font-weight="800" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">0%</text>
            </svg>
          </div>
          <div class="activity-clock-meta">
            <div class="activity-clock-row">
              <div class="activity-clock tabular-nums" id="act-clock">${formatClock(remainingSeconds)}</div>
              <span class="activity-hud-badge" id="act-hud-badge">${t('剩余倒计时', 'REMAINING')}</span>
            </div>
            <div class="activity-rec-status" id="act-rec-status">
              <span class="rec-dot"></span>
              <span id="act-rec-label">${t('启动语音中…', 'Starting ASR…')}</span>
            </div>
            <div class="activity-vu-row" title="${t('实时麦克风拾音强度', 'Live microphone input level')}">
              <span class="activity-vu-wrap"><span class="activity-vu-fill" id="act-vu-fill"></span></span>
            </div>
            <div class="activity-timer-actions">
              ${inSilentPhase ? `<button type="button" id="act-btn-start-share-now">${t('🎙 提前分享', '🎙 Share Now')}</button>` : ''}
              <button type="button" id="act-btn-pause">${t('⏸ 暂停', '⏸ Pause')}</button>
              <button type="button" id="act-btn-add-min">${t('+1 分钟', '+1m')}</button>
              <button type="button" class="accent" id="act-btn-finish">${t('✨ 结束并总结', '✨ Finish')}</button>
            </div>
          </div>
        </div>
        <div class="activity-progress-track">
          <div class="activity-progress-fill" id="act-progress-fill" style="width:100%"></div>
        </div>
      </div>

      <div class="activity-body-grid">
        <section class="activity-card">
          <div class="activity-card-head" style="flex-wrap:wrap">
            <strong>${t('🎙 小组讨论实时录音转录', '🎙 Live Discussion Transcript')}</strong>
            <button type="button" class="ghost" id="act-btn-audio" style="font-size:12px;padding:4px 9px">${t('↑ 上传录音', '↑ Upload Audio')}</button>
            <input type="file" id="act-audio-input" accept="${AUDIO_FILE_ACCEPT}" hidden />
            <span id="act-save-status" class="activity-save-status">${committedBase ? t('✓ 已载入上次实时存档', '✓ Restored saved transcript') : t('实时保存就绪', 'Auto-save ready')}</span>
          </div>
          <div id="act-stt-warning" class="activity-interim-live" role="alert" hidden></div>
          <textarea id="act-transcript" class="activity-transcript" aria-describedby="act-stt-warning" placeholder="${t('小组讨论时，语音会在这里转写并保存到工作坊。你可以补充或修正要点…', 'Speech will transcribe live right here and auto-save to the workshop; you can also type or edit notes…')}"></textarea>
          <div id="act-summary-box" class="activity-summary-box" hidden></div>
        </section>

        <section class="activity-card activity-photo-card" id="act-photo-card">
          <div class="activity-card-head">
            <strong>${t('📷 线下白板 / 便利贴拍照上传', '📷 Whiteboard / Sticky-Note Photos')}</strong>
            <span id="act-photo-count" class="activity-photo-count">${t(`已上传 ${photos.length} 张`, `${photos.length} uploaded`)}</span>
          </div>
          <p class="activity-photo-prompt">${photoPrompt}</p>
          <div class="activity-upload-dropzone" id="act-photo-dropzone" role="button" tabindex="0">
            <input type="file" id="act-photo-input" accept="image/*,.heic,.heif" multiple class="sr-file-input" />
            <div class="activity-upload-title">${t('📷 点击选择照片，或直接拖拽图片到此处', '📷 Click to select photos, or drag & drop here')}</div>
            <div class="activity-upload-sub">${t('支持 JPG / PNG / WebP / HEIC · 可一次拖入多张', 'Supports JPG / PNG / WebP / HEIC · Multiple files allowed')}</div>
          </div>
          <div id="act-photo-status" class="activity-photo-status" hidden></div>
          <div class="activity-photo-grid" id="act-photo-grid"></div>
        </section>
      </div>

      <div class="activity-modal-foot">
        <span class="activity-foot-hint" id="act-foot-hint">${t('计时结束后将自动停止录音并整理讨论记录。请在结束前上传需要保留的白板照片。', 'Recording stops automatically when time runs out. Upload whiteboard photos before finishing to include them in this round.')}</span>
        <button type="button" class="primary" id="act-btn-done" hidden>${t('完成并返回工作坊', 'Done & Return')}</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  const clockEl = overlay.querySelector('#act-clock') as HTMLElement;
  const progressFillEl = overlay.querySelector('#act-progress-fill') as HTMLElement;
  const pieSectorEl = overlay.querySelector('#act-pie-sector') as SVGPathElement | null;
  const pieArcEl = overlay.querySelector('#act-pie-arc') as SVGPathElement | null;
  const pieHandEl = overlay.querySelector('#act-pie-hand') as SVGLineElement | null;
  const piePctEl = overlay.querySelector('#act-pie-pct') as SVGTextElement | null;
  const hudBadgeEl = overlay.querySelector('#act-hud-badge') as HTMLElement | null;
  const timerBannerEl = overlay.querySelector('#act-timer-banner') as HTMLElement | null;
  const recStatusEl = overlay.querySelector('#act-rec-status') as HTMLElement;
  const recLabelEl = overlay.querySelector('#act-rec-label') as HTMLElement;
  const vuFillEl = overlay.querySelector('#act-vu-fill') as HTMLElement | null;
  const saveStatusEl = overlay.querySelector('#act-save-status') as HTMLElement;
  const transcriptEl = overlay.querySelector('#act-transcript') as HTMLTextAreaElement;
  if (hasWorkspaceHost()) {
    transcriptEl.before(preview);
    overlay.querySelector('#act-btn-audio')?.before(microphoneMenu());
  }
  const sttWarning = overlay.querySelector('#act-stt-warning') as HTMLElement;
  let missingSegments = 0;
  let missingSummary = '';
  let reviewRequested = false;
  const warnMissingSegment = (at: string, reason: string) => {
    missingSegments++;
    // Use a separate live region so a later successful chunk, pause or auto-save cannot clear the warning.
    sttWarning.hidden = false;
    missingSummary = t(
      `⚠ 有 ${missingSegments} 段录音未能转写（最近报错在 ${at} 附近，${reason}）。`,
      `⚠ ${missingSegments} segment(s) not transcribed (last error around ${at}, ${reason}).`
    );
    sttWarning.textContent = missingSummary + t('请在结束前补录或手动补充要点。', ' Repeat the missing points or type them before finishing.');
  };
  let lastManualEditAt = 0;
  if (committedBase) {
    transcriptEl.value = committedBase;
  }
  const summaryBoxEl = overlay.querySelector('#act-summary-box') as HTMLElement;
  const photoCardEl = overlay.querySelector('#act-photo-card') as HTMLElement;
  const photoDropzoneEl = overlay.querySelector('#act-photo-dropzone') as HTMLElement;
  const photoStatusEl = overlay.querySelector('#act-photo-status') as HTMLElement;
  const photoCountEl = overlay.querySelector('#act-photo-count') as HTMLElement;
  const photoGridEl = overlay.querySelector('#act-photo-grid') as HTMLElement;
  const photoInputEl = overlay.querySelector('#act-photo-input') as HTMLInputElement;
  const pauseBtn = overlay.querySelector('#act-btn-pause') as HTMLButtonElement;
  const testMicBtn = overlay.querySelector<HTMLButtonElement>('#act-btn-mic-diag')!;
  const startShareNowBtn = overlay.querySelector('#act-btn-start-share-now') as HTMLButtonElement | null;
  const addMinBtn = overlay.querySelector('#act-btn-add-min') as HTMLButtonElement;
  const finishBtn = overlay.querySelector('#act-btn-finish') as HTMLButtonElement;
  const doneBtn = overlay.querySelector('#act-btn-done') as HTMLButtonElement;
  const closeBtn = overlay.querySelector('#act-btn-close') as HTMLButtonElement;
  const fullscreenBtn = overlay.querySelector('#act-btn-fullscreen') as HTMLButtonElement | null;
  const footHintEl = overlay.querySelector('#act-foot-hint') as HTMLElement;

  let isFullscreen = false;
  const setFullscreen = (next: boolean) => {
    isFullscreen = next;
    overlay.classList.toggle('is-fullscreen', isFullscreen);
    if (fullscreenBtn) {
      fullscreenBtn.setAttribute('aria-pressed', isFullscreen ? 'true' : 'false');
      fullscreenBtn.title = isFullscreen
        ? t('缩回默认窗口尺寸（Esc）', 'Restore normal size (Esc)')
        : t('放大为全屏计时视图（按 Esc 缩回）', 'Expand to Fullscreen Timer (Esc to restore)');
      fullscreenBtn.innerHTML = isFullscreen
        ? `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2v4H2M10 2v4h4M6 14v-4H2M10 14v-4h4"/></svg><span>${t('缩回', 'Restore')}</span>`
        : `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4"/></svg><span>${t('全屏', 'Fullscreen')}</span>`;
    }
  };
  fullscreenBtn?.addEventListener('click', () => setFullscreen(!isFullscreen));
  const onOverlayKeydown = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape' && isFullscreen) {
      ev.preventDefault();
      ev.stopPropagation();
      setFullscreen(false);
    }
  };
  window.addEventListener('keydown', onOverlayKeydown, true);

  const setPhotoStatus = (msg: string, kind: 'info' | 'ok' | 'error' = 'info') => {
    if (!msg) {
      photoStatusEl.hidden = true;
      photoStatusEl.textContent = '';
      photoStatusEl.className = 'activity-photo-status';
      return;
    }
    photoStatusEl.hidden = false;
    photoStatusEl.textContent = msg;
    photoStatusEl.className = `activity-photo-status is-${kind}`;
  };

  const renderPhotos = () => {
    photoCountEl.textContent = t(`已上传 ${photos.length} 张`, `${photos.length} uploaded`);
    if (!photos.length) {
      photoGridEl.innerHTML = `<div class="activity-photo-empty">${t('暂未上传照片 · 可直接把照片拖拽到此卡片内，或点击上方按钮选择上传', 'No photos yet · Drag & drop photos onto this card or click above to select')}</div>`;
      return;
    }
    photoGridEl.innerHTML = photos
      .map(
        (p) => `
      <figure class="activity-photo-thumb">
        ${opts.onDeletePhoto ? `<button type="button" class="activity-photo-del" data-act-del-photo="${escHtml(p.id)}" title="${t('移除照片', 'Remove photo')}">×</button>` : ''}
        <img src="${safeActImgSrc(p.dataUrl)}" alt="${escHtml(p.name)}" />
        <figcaption title="${escHtml(p.name)}">${escHtml(p.name)}</figcaption>
      </figure>
    `
      )
      .join('');
    if (opts.onDeletePhoto) {
      photoGridEl.querySelectorAll<HTMLButtonElement>('[data-act-del-photo]').forEach((btn) => {
        btn.addEventListener('click', async (ev) => {
          ev.stopPropagation();
          const pid = btn.dataset.actDelPhoto || '';
          if (!pid || !opts.onDeletePhoto) return;
          try {
            photos = await opts.onDeletePhoto(pid);
            renderPhotos();
          } catch (err) {
            setPhotoStatus((err as Error).message || t('移除照片失败', 'Failed to remove photo'), 'error');
          }
        });
      });
    }
  };
  renderPhotos();

  const formatNowTime = () => {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
  };

  const getFullTranscript = () => {
    const live = interimLine.trim();
    if (!live) return committedBase.trim();
    return committedBase.trim() ? `${committedBase.trim()}\n${live}` : live;
  };

  const renderTranscriptBox = () => {
    const full = getFullTranscript();
    // Always stream live text directly inside the textarea (unless user typed manually within last 1.5s)
    if (Date.now() - lastManualEditAt > 1500) {
      transcriptEl.value = full;
      transcriptEl.scrollTop = transcriptEl.scrollHeight;
    }
  };

  const persistTranscriptNow = () => {
    // An upload can complete while the last microphone segment is being saved.
    // Serialize writes and coalesce pending edits instead of losing the newer text.
    saveQueue = saveQueue.then(async () => {
      if (!opts.onSaveTranscript || opts.isCurrent?.() === false) return;
      const text = (document.activeElement === transcriptEl ? transcriptEl.value : getFullTranscript()).trim();
      if (text === lastSavedText) return;
      saveStatusEl.textContent = t('正在实时保存…', 'Saving…');
      try {
        await opts.onSaveTranscript(text);
        lastSavedText = text;
        saveStatusEl.textContent = t(`✓ 已实时保存 ${formatNowTime()}`, `✓ Saved ${formatNowTime()}`);
      } catch {
        saveStatusEl.textContent = t('⚠ 实时保存暂缓', '⚠ Auto-save paused');
      }
    });
    return saveQueue;
  };

  const schedulePersistTranscript = (delayMs = 1200) => {
    if (saveTimerId !== null) window.clearTimeout(saveTimerId);
    saveTimerId = window.setTimeout(() => {
      saveTimerId = null;
      void persistTranscriptNow();
    }, delayMs);
  };

  transcriptEl.addEventListener('input', () => {
    lastManualEditAt = Date.now();
    committedBase = transcriptEl.value;
    interimLine = '';
    schedulePersistTranscript(1000);
  });

  const appendCommittedText = (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    committedBase = committedBase ? `${committedBase}\n${clean}` : clean;
    interimLine = '';
    transcriptEl.value = committedBase;
    transcriptEl.scrollTop = transcriptEl.scrollHeight;
    void persistTranscriptNow();
  };

  const encodeAgcWav16k = (samples: Float32Array, srcRate: number): string => {
    // 1. Box-averaging anti-aliased downsample to 16 kHz mono (prevents 48k->16k consonant aliasing!)
    const targetRate = 16000;
    const ratio = srcRate / targetRate;
    const outLen = Math.max(1, Math.floor(samples.length / ratio));
    const down = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const start = Math.floor(i * ratio);
      const end = Math.min(samples.length, Math.max(start + 1, Math.floor((i + 1) * ratio)));
      let acc = 0;
      for (let j = start; j < end; j++) acc += samples[j];
      down[i] = acc / (end - start);
    }

    // 2. Gentle Software AGC with peak-aware limiter (boosts quiet room speech without amplifying hiss into hallucinations)
    let sumSq = 0;
    let peak = 0;
    for (let i = 0; i < outLen; i++) {
      const a = Math.abs(down[i]);
      if (a > peak) peak = a;
      sumSq += down[i] * down[i];
    }
    const rms = Math.sqrt(sumSq / outLen);
    const maxSafeGain = peak > 0.001 ? Math.min(5.0, 0.88 / peak) : 1.0;
    const targetGain = rms > 0.004 ? Math.min(5.0, Math.max(1.0, 0.13 / rms)) : 1.0;
    const gain = Math.min(targetGain, maxSafeGain * 1.15);

    // 3. Encode 16 kHz 16-bit PCM WAV
    const buf = new ArrayBuffer(44 + outLen * 2);
    const view = new DataView(buf);
    const writeStr = (off: number, s: string) => {
      for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
    };
    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + outLen * 2, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, targetRate, true);
    view.setUint32(28, targetRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, outLen * 2, true);
    let offset = 44;
    for (let i = 0; i < outLen; i++) {
      const v = Math.tanh(down[i] * gain);
      view.setInt16(offset, Math.max(-1, Math.min(1, v)) * 0x7fff, true);
      offset += 2;
    }
    const bytes = new Uint8Array(buf);
    let bin = '';
    const step = 0x8000;
    for (let i = 0; i < bytes.length; i += step) {
      bin += String.fromCharCode(...bytes.subarray(i, i + step));
    }
    return btoa(bin);
  };

  const stopRecording = () => {
    // getUserMedia can settle after pause, close, or even a subsequent resume.
    micRequest++;
    if (dictation) {
      draining = dictation.stop();
      dictation = null;
    }
    recording = false;
    interimLine = '';
    recStatusEl.classList.remove('is-recording');
    if (vuFillEl) vuFillEl.style.width = '0%';
    svFlushNow = null;
    svProcessor?.disconnect();
    svProcessor = null;
    svStream?.getTracks().forEach(track => track.stop());
    svStream = null;
    void svCtx?.close().catch(() => {});
    svCtx = null;
    if (usingNativeSpeech) {
      usingNativeSpeech = false;
      try {
        (window as any).webkit?.messageHandlers?.aidtSpeech?.postMessage({ action: 'stop' });
      } catch {}
      if (prevNativeHandler) {
        (window as any).__aidtNativeSpeechEvent = prevNativeHandler;
      } else {
        try {
          delete (window as any).__aidtNativeSpeechEvent;
        } catch {}
      }
      prevNativeHandler = null;
    }
    if (recognition) {
      try {
        recognition.onend = null;
        recognition.onerror = null;
        recognition.onresult = null;
        recognition.stop();
      } catch {}
      recognition = null;
    }
  };

  const startFallbackSpeech = () => {
    const hasNative = Boolean((window as any).webkit?.messageHandlers?.aidtSpeech);
    if (hasNative) {
      recording = true;
      usingNativeSpeech = true;
      recStatusEl.classList.add('is-recording');
      recLabelEl.textContent = t('原生中文语音识别已开启 · 自动记录小组讨论', 'Native speech recognition active · Recording team discussion');
      prevNativeHandler = (window as any).__aidtNativeSpeechEvent || null;
      (window as any).__aidtNativeSpeechEvent = (ev: { type: string; text?: string; message?: string; level?: number }) => {
        if (!recording || paused) return;
        if (ev.type === 'level' && typeof ev.level === 'number' && vuFillEl) {
          vuFillEl.style.width = `${Math.min(100, Math.round(ev.level * 100))}%`;
        } else if (ev.type === 'interim' && typeof ev.text === 'string') {
          interimLine = ev.text.trim();
          renderTranscriptBox();
          schedulePersistTranscript(1500);
        } else if (ev.type === 'final' && typeof ev.text === 'string') {
          appendCommittedText(ev.text);
        } else if (ev.type === 'error') {
          recLabelEl.textContent = ev.message || t('语音权限未授予，可手动输入讨论记录', 'Speech permission not granted · You can type notes manually');
          recStatusEl.classList.remove('is-recording');
        }
      };
      try {
        (window as any).webkit.messageHandlers.aidtSpeech.postMessage({ action: 'start', locale: getSpeechLocale() });
        (window as any).webkit.messageHandlers.aidtSpeech.postMessage({ action: 'setMuted', muted: false });
      } catch {}
      return;
    }

    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      recLabelEl.textContent = t('当前环境不支持自动语音转录，可直接打字补充讨论要点', 'Live transcription not supported · Type discussion notes directly');
      return;
    }
    try {
      const rec = new SR();
      rec.lang = getSpeechLocale();
      rec.continuous = true;
      rec.interimResults = true;
      rec.onresult = (event: any) => {
        if (!recording || paused) return;
        let interim = '';
        let finalStr = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const r = event.results[i];
          const txt = String(r?.[0]?.transcript || '');
          if (r.isFinal) finalStr += txt;
          else interim += txt;
        }
        interimLine = interim.trim();
        if (interimLine) {
          renderTranscriptBox();
          schedulePersistTranscript(1500);
        }
        if (finalStr.trim()) {
          appendCommittedText(finalStr);
        }
      };
      rec.onerror = () => {
        recLabelEl.textContent = t('麦克风语音识别已暂停，可手动补充记录', 'Speech recognition paused · You can type notes manually');
      };
      rec.onend = () => {
        if (recording && !finished && !paused) {
          try {
            rec.start();
          } catch {}
        }
      };
      rec.start();
      recognition = rec;
      recording = true;
      recStatusEl.classList.add('is-recording');
      recLabelEl.textContent = t('自动录音转录中 · 小组直接口头讨论即可', 'Live recording & transcription active · Speak freely');
    } catch {
      recLabelEl.textContent = t('无法开启自动录音，请检查麦克风权限', 'Unable to start recording · Please check microphone permissions');
    }
  };

  const startRecording = () => {
    if (recording || paused || finished || inSilentPhase) return;
    opts.onBeforeStartRecording?.();

    if (hasWorkspaceHost()) {
      const request = ++micRequest;
      recording = true;
      recLabelEl.textContent = t('正在连接语音识别…', 'Connecting…');
      void draining.then(() => {
        if (request !== micRequest || !overlay.isConnected || opts.isCurrent?.() === false) return;
        dictation = startWorkspaceDictation({
          owner: overlay,
          muted: opts.isVoiceSpeaking,
          onStatus: status => {
            if (request !== micRequest) return;
            recStatusEl.classList.toggle('is-recording', status === t('录音中', 'Recording'));
            recLabelEl.textContent = status;
          },
          onLevel: level => {
            if (request === micRequest && vuFillEl) vuFillEl.style.width = Math.min(100, level * 100) + '%';
          },
          onPartial: text => { preview.textContent = text; },
          onText: text => {
            if (opts.isCurrent?.() !== false) appendCommittedText(text);
          },
          onError: message => {
            if (!overlay.isConnected) return;
            preview.textContent = '';
            warnMissingSegment(formatClock(elapsedSeconds), message);
            if (request === micRequest) {
              stopRecording();
              recLabelEl.textContent = message;
            }
          },
        });
      });
      return;
    }

    // Primary engine: Built-in SenseVoice-Small INT8 + Software AGC + Continuous Zero-Drop VAD (macOS & Windows!)
    if (navigator.mediaDevices?.getUserMedia) {
      // Create & resume AudioContext synchronously inside user-gesture stack so Safari/WKWebView never hangs!
      const AudioCtxCtor = window.AudioContext || (window as any).webkitAudioContext;
      const request = ++micRequest;
      recLabelEl.textContent = t('正在开启麦克风…', 'Starting microphone…');
      void (async () => {
        try {
          const ctx: AudioContext = new AudioCtxCtor();
          svCtx = ctx;
          if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
          const preferredMic = localStorage.getItem('aidt_preferred_mic_id') || '';
          const audioConstraints: MediaTrackConstraints = {
            channelCount: 1,
            // Disable hardware AEC so macOS CoreAudio VoiceProcessingIO never ducks/pumps
            // facilitator playback volume while the timer mic is open (mic capture is already
            // gated during TTS playback via isFacilitatorSpeaking()).
            echoCancellation: false,
            noiseSuppression: true,
            autoGainControl: false,
          };
          if (preferredMic) audioConstraints.deviceId = { ideal: preferredMic };
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: audioConstraints,
            video: false,
          });
          if (request !== micRequest) {
            stream.getTracks().forEach((tr) => tr.stop());
            return;
          }
          svStream = stream;
          if (ctx.state === 'suspended') {
            await Promise.race([
              ctx.resume().catch(() => {}),
              new Promise<void>((resolve) => setTimeout(resolve, 250)),
            ]);
            if (request !== micRequest) return;
          }
          const source = ctx.createMediaStreamSource(stream);
          const processor = ctx.createScriptProcessor(4096, 1, 1);
          const mute = ctx.createGain();
          mute.gain.value = 0;

          const sampleRate = ctx.sampleRate;
          const preRollMax = Math.max(2, Math.ceil((0.3 * sampleRate) / 4096));
          const silenceLimit = Math.max(2, Math.ceil((0.55 * sampleRate) / 4096));
          // Give cloud recognition complete phrases. Natural pauses still flush immediately.
          const maxSpeechSeconds = opts.serverTranscription ? 12 : 3.2;
          const maxSpeechFrames = Math.max(8, Math.ceil((maxSpeechSeconds * sampleRate) / 4096));
          const overlapFrames = Math.max(1, Math.ceil((0.25 * sampleRate) / 4096));

          let preRoll: Float32Array[] = [];
          let chunks: Float32Array[] = [];
          let heardSpeech = false;
          let silenceFrames = 0;
          let speechFrames = 0;
          let noiseFloor = 0.004;

          // Parallel-fetch, ordered-commit STT pipeline (up to 2 concurrent SenseVoice calls, strict chronological output!)
          let nextSeq = 0;
          let commitSeq = 0;
          const pendingResults = new Map<number, string>();
          let inFlightCount = 0;
          const transcription = createTranscriptionQueue();

          const flushOrderedCommits = () => {
            while (pendingResults.has(commitSeq)) {
              const txt = pendingResults.get(commitSeq) || '';
              pendingResults.delete(commitSeq);
              commitSeq += 1;
              if (txt) appendCommittedText(txt);
            }
          };

          const enqueueStt = (merged: Float32Array) => {
            if (merged.length < sampleRate * 0.45) return;
            // Energy gate: skip pure room-hiss chunks that cause short hallucinations ("I.", "Hello,.")
            let sumSq = 0;
            for (let i = 0; i < merged.length; i++) sumSq += merged[i] * merged[i];
            const chunkRms = Math.sqrt(sumSq / merged.length);
            if (chunkRms < Math.max(0.008, noiseFloor * 1.9)) return;

            const seq = nextSeq++;
            const at = formatClock(elapsedSeconds);
            const audioBase64 = encodeAgcWav16k(merged, sampleRate);
            const lang = isEn() ? 'en' : 'zh';
            inFlightCount += 1;
            if (!paused && !finished) {
              recLabelEl.textContent = t(
                `SenseVoice 实时转写中（已收音 · 队列 ${inFlightCount}）…`,
                `SenseVoice transcribing live (${inFlightCount} in flight)…`
              );
            }
            transcription.enqueue(async () => {
              try {
                const res = await fetch(resolveApiUrl('/api/voice/stt'), {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ audioBase64, lang }),
                });
                const data = await res.json().catch(() => null);
                if (!res.ok || data?.ok === false || typeof data?.text !== 'string') {
                  pendingResults.set(seq, '');
                  if (res.status === 422 && data?.code === 'STT_NO_SPEECH') return;
                  const reason = typeof data?.error === 'string' && data.error
                    ? data.error.slice(0, 60) : res.ok ? t('转写结果异常', 'Invalid transcript') : `HTTP ${res.status}`;
                  warnMissingSegment(at, reason);
                  return;
                }
                const txt = data.text.trim();
                // Filter out 1-char stray English punctuation noise
                const cleaned = /^[a-zA-Z]?[.,!?。，！？\s]*$/.test(txt) ? '' : txt;
                pendingResults.set(seq, cleaned);
              } catch {
                pendingResults.set(seq, '');
                warnMissingSegment(at, t('网络中断', 'Network error'));
              } finally {
                inFlightCount = Math.max(0, inFlightCount - 1);
                flushOrderedCommits();
                if (inFlightCount === 0 && recording && !paused && !finished) {
                  recLabelEl.textContent = t('录音中', 'Recording');
                }
              }
            });
          };

          const flushChunks = (keepOverlap: boolean) => {
            if (!chunks.length) return;
            const totalLen = chunks.reduce((a, b) => a + b.length, 0);
            const merged = new Float32Array(totalLen);
            let off = 0;
            for (const c of chunks) {
              merged.set(c, off);
              off += c.length;
            }
            const tailOverlap = keepOverlap ? chunks.slice(-overlapFrames) : [];
            chunks = keepOverlap ? [...tailOverlap] : [];
            preRoll = [];
            heardSpeech = keepOverlap && tailOverlap.length > 0;
            silenceFrames = 0;
            speechFrames = keepOverlap ? tailOverlap.length : 0;
            enqueueStt(merged);
          };

          svFlushNow = async () => {
            if (chunks.length && heardSpeech) {
              flushChunks(false);
            }
            await transcription.drain();
            flushOrderedCommits();
          };

          processor.onaudioprocess = (ev) => {
            if (!recording || paused || finished) return;
            // Pause microphone capture while facilitator TTS is playing so speaker output never pollutes transcript!
            if (opts.isVoiceSpeaking?.()) {
              if (vuFillEl) vuFillEl.style.width = '0%';
              return;
            }
            const block = ev.inputBuffer.getChannelData(0);
            let sum = 0;
            for (let i = 0; i < block.length; i++) sum += block[i] * block[i];
            const rms = Math.sqrt(sum / block.length);
            if (vuFillEl) {
              const pct = Math.min(100, Math.round(Math.pow(Math.min(1, rms * 14), 0.7) * 100));
              vuFillEl.style.width = `${pct}%`;
            }

            // Adaptive noise floor tracking when idle so room hiss doesn't falsely trigger VAD
            const vadThreshold = Math.max(0.0065, noiseFloor * 2.1);
            if (rms > vadThreshold) {
              if (!heardSpeech && preRoll.length) {
                chunks.push(...preRoll);
                preRoll = [];
              }
              heardSpeech = true;
              silenceFrames = 0;
              speechFrames += 1;
              chunks.push(new Float32Array(block));
              if (speechFrames >= maxSpeechFrames) {
                flushChunks(true);
              }
            } else if (heardSpeech) {
              chunks.push(new Float32Array(block));
              silenceFrames += 1;
              if (silenceFrames >= silenceLimit) {
                flushChunks(false);
              }
            } else {
              noiseFloor = noiseFloor * 0.96 + Math.min(rms, 0.02) * 0.04;
              preRoll.push(new Float32Array(block));
              if (preRoll.length > preRollMax) preRoll.shift();
            }
          };

          source.connect(processor);
          processor.connect(mute);
          mute.connect(ctx.destination);

          svProcessor = processor;
          recording = true;
          recStatusEl.classList.add('is-recording');
          recLabelEl.textContent = t('录音中', 'Recording');
        } catch (error) {
          if (request !== micRequest) return;
          stopRecording();
          if ((error as Error)?.name === 'NotAllowedError') {
            recLabelEl.textContent = t('未获麦克风权限，可上传录音或手动输入讨论记录', 'Microphone access denied · Upload audio or type notes');
            return;
          }
          startFallbackSpeech();
        }
      })();
      return;
    }

    startFallbackSpeech();
  };

  const updateClockUI = () => {
    clockEl.textContent = formatClock(remainingSeconds);
    const ratio = totalSeconds > 0 ? Math.max(0, Math.min(1, remainingSeconds / totalSeconds)) : 0;
    const elapsedRatio = 1 - ratio;
    const elapsedPct = elapsedRatio * 100;
    const elapsedPctInt = Math.round(elapsedPct);
    progressFillEl.style.width = `${elapsedPct}%`;

    // Update high-tech radial pie / sector visualization:
    // Starts 100% black (0° red); as time elapses, red fills clockwise; 360° red = TIME OUT!
    const cx = 60;
    const cy = 60;
    const r = 48;
    const isTimedOut = remainingSeconds <= 0;
    const isUrgent = remainingSeconds <= 60;
    const isWarn = !isUrgent && ratio <= 0.3 && remainingSeconds > 0;
    const gradId = isUrgent ? 'url(#act-sector-grad-red-urgent)' : isWarn ? 'url(#act-sector-grad-red-warn)' : 'url(#act-sector-grad-red-main)';
    const strokeCol = isUrgent ? '#ff1e42' : isWarn ? '#ff4d6d' : '#ef4444';

    if (timerBannerEl) {
      timerBannerEl.classList.toggle('is-warn', isWarn);
      timerBannerEl.classList.toggle('is-urgent', isUrgent);
    }
    if (piePctEl) {
      piePctEl.textContent = isTimedOut ? 'OUT' : `${elapsedPctInt}%`;
      piePctEl.setAttribute('fill', '#ffffff');
    }
    if (hudBadgeEl) {
      hudBadgeEl.textContent = finished
        ? t('已完成', 'DONE')
        : isTimedOut
          ? t('时间到', 'TIME OUT')
          : isUrgent
            ? t('最后冲刺', 'FINAL')
            : inSilentPhase
              ? t('静默速写', 'SKETCH')
              : t('已用进度', 'ELAPSED');
    }
    if (pieSectorEl && pieArcEl && pieHandEl) {
      pieSectorEl.setAttribute('fill', gradId);
      pieArcEl.setAttribute('stroke', strokeCol);
      pieHandEl.setAttribute('stroke', '#ffffff');
      if (elapsedRatio <= 0.001) {
        pieSectorEl.setAttribute('d', '');
        pieArcEl.setAttribute('d', '');
        pieHandEl.setAttribute('x2', String(cx));
        pieHandEl.setAttribute('y2', String(cy - r));
      } else if (elapsedRatio >= 0.999) {
        const fullSector = `M ${cx} ${cy} L ${cx} ${cy - r} A ${r} ${r} 0 1 1 ${(cx - 0.01).toFixed(2)} ${cy - r} Z`;
        const fullArc = `M ${cx} ${cy - r} A ${r} ${r} 0 1 1 ${(cx - 0.01).toFixed(2)} ${cy - r}`;
        pieSectorEl.setAttribute('d', fullSector);
        pieArcEl.setAttribute('d', fullArc);
        pieHandEl.setAttribute('x2', String(cx));
        pieHandEl.setAttribute('y2', String(cy - r));
      } else {
        const angleRad = (elapsedRatio * 360 - 90) * (Math.PI / 180);
        const endX = (cx + r * Math.cos(angleRad)).toFixed(2);
        const endY = (cy + r * Math.sin(angleRad)).toFixed(2);
        const largeArc = elapsedRatio > 0.5 ? 1 : 0;
        pieSectorEl.setAttribute(
          'd',
          `M ${cx} ${cy} L ${cx} ${cy - r} A ${r} ${r} 0 ${largeArc} 1 ${endX} ${endY} Z`
        );
        pieArcEl.setAttribute(
          'd',
          `M ${cx} ${cy - r} A ${r} ${r} 0 ${largeArc} 1 ${endX} ${endY}`
        );
        pieHandEl.setAttribute('x2', endX);
        pieHandEl.setAttribute('y2', endY);
      }
    }
    progressFillEl.style.background = strokeCol;

    if (remainingSeconds <= 30 && remainingSeconds > 0) {
      photoCardEl.classList.add('is-highlighted');
      footHintEl.textContent = t(
        '⏰ 仅剩不到 30 秒！请准备收尾，并拍下白板与便利贴成果上传。',
        '⏰ Less than 30 seconds left! Wrap up and snap a photo of your whiteboard & sticky notes.'
      );
    }
  };

  const finishAndSummarize = async (autoEnded: boolean) => {
    if (summarizing || importingAudio || opts.isCurrent?.() === false) return;
    finished = true;
    testMicBtn.disabled = true;
    audioBtn.disabled = true;
    summarizing = true;
    if (timerId !== null) {
      window.clearInterval(timerId);
      timerId = null;
    }
    if (interimLine) {
      appendCommittedText(interimLine);
    }
    // Release the microphone immediately. The queue owns the buffered audio.
    const flush = svFlushNow;
    stopRecording();
    if (hasWorkspaceHost()) {
      recLabelEl.textContent = t('正在完成最后一段语音转写…', 'Finishing final speech segment…');
      await draining;
      preview.textContent = '';
      if (!overlay.isConnected || opts.isCurrent?.() === false) return;
    }
    if (flush) {
      recLabelEl.textContent = t('正在完成最后一段语音转写…', 'Finishing final speech segment…');
      try {
        await flush();
      } catch {}
    }
    if (autoEnded) {
      playGentleChime();
    }
    pauseBtn.disabled = true;
    addMinBtn.disabled = true;
    // A failure may arrive during the last flush, even after the countdown reaches zero.
    if (missingSegments && !reviewRequested) {
      reviewRequested = true;
      summarizing = false;
      recLabelEl.textContent = t('已停止录音，转写不完整', 'Recording stopped. Transcript incomplete.');
      sttWarning.textContent = missingSummary + t(
        '请核对下方文字，手动补充遗漏后再生成总结。',
        ' Review the transcript and add missing points before summarizing.'
      );
      finishBtn.textContent = t('核对后生成总结', 'Summarize after review');
      transcriptEl.focus();
      return;
    }
    if (reviewRequested) sttWarning.textContent = missingSummary;
    finishBtn.disabled = true;
    finishBtn.textContent = t('⏳ 正在整理讨论记录…', '⏳ Preparing discussion notes…');
    recLabelEl.textContent = autoEnded
      ? t('⏰ 计时结束 · 已停止录音并开始自动总结', '⏰ Time’s up · Recording stopped, generating summary')
      : t('✓ 已结束计时 · 正在生成讨论总结', '✓ Timer ended · Generating summary');
    photoCardEl.classList.add('is-highlighted');

    const transcript = transcriptEl.value.trim();
    if ((autoEnded || opts.endVoicePrompt) && !(opts.startPaused && paused)) {
      opts.onSpeakReminder?.(
        opts.endVoicePrompt ||
          t(
            '时间到！请小组成员把白板和便利贴上的讨论成果拍照上传，我马上为你们总结刚才的讨论要点。',
            'Time is up! Please snap and upload photos of your whiteboard and sticky notes while I summarize your discussion.'
          )
      );
    }

    summaryBoxEl.hidden = false;
    summaryBoxEl.innerHTML = `
      <div class="activity-summary-head">${t('⏳ 正在保存本轮讨论记录…', '⏳ Saving discussion notes…')}</div>
      <div class="activity-summary-progress-msg" id="act-summary-progress-msg">${t('正在准备分析任务，请稍候…', 'Preparing analysis…')}</div>
      <div class="activity-summary-progress-track"><div class="activity-summary-progress-fill" id="act-summary-progress-fill" style="width:6%"></div></div>
    `;

    try {
      // Flush edits that are still waiting for the autosave debounce before archiving.
      transcriptEl.readOnly = true;
      if (saveTimerId !== null) {
        window.clearTimeout(saveTimerId);
        saveTimerId = null;
      }
      await persistTranscriptNow();
      const result = await opts.onSummarize(
        transcript,
        Math.max(elapsedSeconds, 1),
        title,
        (msg, pct) => {
          const msgEl = summaryBoxEl.querySelector('#act-summary-progress-msg') as HTMLElement | null;
          const fillEl = summaryBoxEl.querySelector('#act-summary-progress-fill') as HTMLElement | null;
          if (msgEl && msg) msgEl.textContent = `${msg} (${Math.round(pct)}%)`;
          if (fillEl) fillEl.style.width = `${Math.max(5, Math.min(100, Math.round(pct)))}%`;
          finishBtn.textContent = `⏳ ${Math.round(pct)}%`;
        },
        photos.map((p) => p.id)
      );
      const summary = typeof result === 'string' ? result : result.summary;
      const excerptsOnly = typeof result !== 'string' && result.aiPowered === false;
      const completed = excerptsOnly
        ? t('✓ 已保存录音摘录', '✓ Transcript excerpts saved')
        : t('✓ 已生成总结', '✓ Summary Ready');
      recLabelEl.textContent = completed;
      summaryBoxEl.hidden = false;
      summaryBoxEl.innerHTML = `
        <div class="activity-summary-head">${excerptsOnly ? t('本轮仅录音摘录，未生成 AI 总结', 'Transcript excerpts only. No AI summary was generated.') : t('本轮讨论记录（已写入本步对话）', 'Discussion record (saved to this step)')}</div>
        <div class="activity-summary-text">${escHtml(summary).replace(/\n/g, '<br>')}</div>
      `;
      finishBtn.textContent = completed;
      doneBtn.hidden = false;
      footHintEl.textContent =
        photos.length > 0
          ? t(
              `✓ 已上传 ${photos.length} 张白板照片，点击右侧「完成并返回工作坊」继续下一步。`,
              `✓ ${photos.length} whiteboard photo(s) uploaded. Click "Done & Return" to continue.`
            )
          : t(
              '📸 别忘了在右侧上传小组的白板 / 便利贴照片，完成后点击「完成并返回工作坊」。',
              '📸 Don’t forget to upload your whiteboard / sticky-note photos on the right, then click "Done & Return".'
            );
    } catch (err) {
      transcriptEl.readOnly = false;
      summaryBoxEl.hidden = false;
      summaryBoxEl.innerHTML = `<div class="activity-summary-head">${t('⚠ 总结请求失败', '⚠ Summary Request Failed')}</div><div class="activity-summary-text">${escHtml((err as Error).message || t('请稍后重试', 'Please try again later'))}</div>`;
      finishBtn.disabled = false;
      finishBtn.textContent = t('重试保存', 'Retry saving');
      doneBtn.hidden = true;
      recLabelEl.textContent = t('本轮记录尚未保存，请检查内容后重试。', 'This round was not saved. Review your notes and try again.');
    } finally {
      summarizing = false;
    }
  };

  const cleanupAndClose = () => {
    finished = true;
    if (timerId !== null) {
      window.clearInterval(timerId);
      timerId = null;
    }
    if (saveTimerId !== null) {
      window.clearTimeout(saveTimerId);
      saveTimerId = null;
    }
    if (!transcriptEl.readOnly) {
      if (interimLine) appendCommittedText(interimLine);
      else void persistTranscriptNow();
    }
    window.removeEventListener('keydown', onOverlayKeydown, true);
    stopRecording();
    overlay.remove();
    opts.onClose?.();
  };

  pauseBtn.addEventListener('click', () => {
    if (finished) return;
    paused = !paused;
    pauseBtn.textContent = paused ? t('▶ 继续计时', '▶ Resume') : t('⏸ 暂停', '⏸ Pause');
    if (startShareNowBtn) startShareNowBtn.disabled = paused;
    if (paused && (hasWorkspaceHost() || !recording || recognition)) {
      if (interimLine) appendCommittedText(interimLine);
      stopRecording();
    }
    svStream?.getTracks().forEach(track => { track.enabled = !paused; });
    if (usingNativeSpeech) {
      try {
        (window as any).webkit?.messageHandlers?.aidtSpeech?.postMessage({ action: 'setMuted', muted: paused });
      } catch {}
    }
    recStatusEl.classList.toggle('is-recording', !paused && recording);
    if (paused) {
      if (vuFillEl) vuFillEl.style.width = '0%';
      recLabelEl.textContent = t('⏸ 计时与录音已暂停', '⏸ Timer & recording paused');
    } else if (inSilentPhase) showSketchClock();
    else if (recording) recLabelEl.textContent = t('录音中', 'Recording');
    else startRecording();
  });

  const audioBtn = overlay.querySelector<HTMLButtonElement>('#act-btn-audio')!;
  const audioInput = overlay.querySelector<HTMLInputElement>('#act-audio-input')!;
  audioBtn.onclick = () => audioInput.click();
  audioInput.onchange = async () => {
    const file = audioInput.files?.[0];
    audioInput.value = '';
    const current = () => overlay.isConnected && !finished && opts.isCurrent?.() !== false;
    if (!file || importingAudio || !current()) return;
    // Pause the clock and drain any live audio first. Never start a mic for a file.
    if (!paused) pauseBtn.click();
    importingAudio = true;
    testMicBtn.disabled = audioBtn.disabled = finishBtn.disabled = pauseBtn.disabled = true;
    audioBtn.textContent = t('正在转写…', 'Transcribing…');
    try {
      await draining;
      await svFlushNow?.();
      if (!current()) return;
      const text = await transcribeAudioFile(file);
      if (!current()) return;
      if (interimLine) appendCommittedText(interimLine);
      appendCommittedText(text);
      await saveQueue;
      if (current()) showToast(t('录音已转写，请核对后结束并总结。', 'Audio transcribed. Review before finishing.'));
    } catch (err) {
      if (current()) showToast((err as Error).message, 'error');
    } finally {
      importingAudio = false;
      testMicBtn.disabled = audioBtn.disabled = finishBtn.disabled = pauseBtn.disabled = finished;
      audioBtn.textContent = t('↑ 上传录音', '↑ Upload Audio');
    }
  };

  addMinBtn.addEventListener('click', () => {
    if (finished) return;
    remainingSeconds += 60;
    totalSeconds += 60;
    updateClockUI();
  });

  finishBtn.addEventListener('click', () => {
    void finishAndSummarize(false);
  });

  doneBtn.addEventListener('click', cleanupAndClose);
  closeBtn.addEventListener('click', async () => {
    if (finished && !doneBtn.hidden) {
      cleanupAndClose();
      return;
    }
    const ok = await showConfirmDialog(
      t('确认退出计时器？', 'Close Discussion Timer?'),
      t(
        '已实时保存的文字可在本步重新打开。计时进度和仍在转写的录音不会保留。要归档本轮成果，请先结束并总结。',
        'Saved notes can be reopened in this step. Timer progress and audio still being transcribed will be lost. Finish and summarize to archive this round.'
      ),
      t('仍要退出', 'Close Anyway'),
      true
    );
    if (ok) cleanupAndClose();
  });

  const isImageFile = (file: File) => {
    if (file.type && file.type.startsWith('image/')) return true;
    return /\.(png|jpe?g|webp|gif|bmp|heic|heif|tiff?)$/i.test(file.name || '');
  };

  let uploadingPhotos = false;
  const pendingPhotoQueue: File[] = [];
  const handlePhotoFiles = async (rawFiles: File[]) => {
    const files = rawFiles.filter(isImageFile);
    if (!files.length) {
      if (rawFiles.length > 0) {
        setPhotoStatus(t('请选择或拖入图片文件（JPG / PNG / WebP / HEIC）', 'Please select or drop image files (JPG / PNG / WebP / HEIC)'), 'error');
      }
      return;
    }
    pendingPhotoQueue.push(...files);
    if (uploadingPhotos) {
      setPhotoStatus(
        t(`已加入上传队列，等待处理（队列中还有 ${pendingPhotoQueue.length} 张）…`, `Queued ${pendingPhotoQueue.length} photo(s) for upload…`),
        'info'
      );
      return;
    }
    uploadingPhotos = true;
    let okCount = 0;
    let totalProcessed = 0;
    let lastErr = '';
    try {
      while (pendingPhotoQueue.length > 0) {
        const file = pendingPhotoQueue.shift()!;
        totalProcessed += 1;
        const remainingInQueue = pendingPhotoQueue.length;
        setPhotoStatus(
          t(
            `⏳ 正在上传第 ${totalProcessed} 张照片（队列剩余 ${remainingInQueue} 张）：${file.name}…`,
            `⏳ Uploading photo #${totalProcessed} (${remainingInQueue} queued): ${file.name}…`
          ),
          'info'
        );
        try {
          photos = await opts.onUploadPhoto(file);
          okCount += 1;
          renderPhotos();
        } catch (err) {
          lastErr = (err as Error).message || t('上传失败，请重试', 'Upload failed, please retry');
        }
      }
      if (okCount > 0 && !lastErr) {
        setPhotoStatus(
          opts.serverTranscription
            ? t(`✓ 已上传 ${okCount} 张照片，请在讨论区补充要点。`, `✓ Uploaded ${okCount} photo(s). Add key points to your notes.`)
            : t(`✓ 已成功上传 ${okCount} 张照片（AI 正在后台按批次排队识别文字）`, `✓ Uploaded ${okCount} photo(s) (AI OCR queued in background)`),
          'ok'
        );
      } else if (okCount > 0 && lastErr) {
        setPhotoStatus(
          t(`已上传 ${okCount} 张，部分失败：${lastErr}`, `Uploaded ${okCount}, some failed: ${lastErr}`),
          'error'
        );
      } else if (lastErr) {
        setPhotoStatus(t(`⚠ 上传失败：${lastErr}`, `⚠ Upload failed: ${lastErr}`), 'error');
      }
      if (finished && photos.length > 0) {
        footHintEl.textContent = t(
          `✓ 已上传 ${photos.length} 张白板照片并完成总结，点击「完成并返回工作坊」继续。`,
          `✓ ${photos.length} whiteboard photo(s) uploaded and summary complete. Click "Done & Return" to continue.`
        );
      }
    } finally {
      uploadingPhotos = false;
      photoInputEl.value = '';
    }
  };

  // Click / keyboard activation for file picker (works reliably in macOS WKWebView & all browsers)
  photoDropzoneEl.addEventListener('click', (ev) => {
    if (ev.target === photoInputEl) return;
    photoInputEl.click();
  });
  photoDropzoneEl.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      photoInputEl.click();
    }
  });

  photoInputEl.addEventListener('change', () => {
    const files = Array.from(photoInputEl.files || []);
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
    dragDepth += 1;
    setDragActive(true);
  });
  photoCardEl.addEventListener('dragover', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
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

  const beginSharingPhase = (manual = false) => {
    if (!inSilentPhase || finished) return;
    inSilentPhase = false;
    silentPrefixRemaining = 0;
    if (startShareNowBtn) startShareNowBtn.hidden = true;
    if (!manual) playGentleChime();
    startRecording();
    if (opts.phaseSwitchVoicePrompt) {
      opts.onSpeakReminder?.(opts.phaseSwitchVoicePrompt);
    }
  };

  startShareNowBtn?.addEventListener('click', () => beginSharingPhase(true));
  overlay.querySelector('#act-btn-stop-voice')?.addEventListener('click', () => {
    opts.onStopVoice?.();
  });
  overlay.querySelector('#act-btn-replay-guide')?.addEventListener('click', () => {
    if (opts.startVoicePrompt) opts.onSpeakReminder?.(opts.startVoicePrompt);
  });
  testMicBtn.addEventListener('click', async () => {
    if (finished || importingAudio || opts.isCurrent?.() === false) return;
    if (!paused) pauseBtn.click();
    opts.onStopVoice?.();
    testMicBtn.disabled = audioBtn.disabled = finishBtn.disabled = pauseBtn.disabled = true;
    recLabelEl.textContent = t('已暂停，正在完成讨论转写…', 'Paused. Finishing the discussion transcript…');
    // Standalone keeps its track disabled on pause. Release it so the test
    // and the next recording can open the selected device independently.
    const flush = svFlushNow;
    if (recording) stopRecording();
    await draining;
    await flush?.();
    if (finished || !overlay.isConnected || opts.isCurrent?.() === false) return;
    overlay.inert = true;
    openMicDiagnosticsModal(released => {
      // Closing midway through a test can leave Chat waiting on the last frame.
      // Reuse the same queue as pause/resume, keeping test words out of notes.
      draining = released;
      overlay.inert = false;
      testMicBtn.disabled = audioBtn.disabled = finishBtn.disabled = pauseBtn.disabled = finished;
      recLabelEl.textContent = t('计时与录音已暂停，点击「继续计时」恢复讨论', 'Timer and recording paused. Click Resume to continue.');
      pauseBtn.focus();
    });
  });

  const showSketchClock = () => {
    recLabelEl.textContent = t('🤫 静默速写 ', '🤫 Sketch ') + formatClock(silentPrefixRemaining);
  };
  updateClockUI();
  if (opts.startPaused) {
    opts.onStopVoice?.();
    pauseBtn.click();
    recLabelEl.textContent = t('计时已暂停，请上传本轮录音', 'Timer paused. Upload this round’s recording.');
    audioBtn.focus();
  } else {
    if (inSilentPhase) showSketchClock();
    else startRecording();
    if (opts.startVoicePrompt) opts.onSpeakReminder?.(opts.startVoicePrompt);
  }
  timerId = window.setInterval(() => {
    if (paused || finished) return;
    remainingSeconds -= 1;
    elapsedSeconds += 1;
    if (inSilentPhase) {
      silentPrefixRemaining -= 1;
      if (silentPrefixRemaining <= 0) {
        beginSharingPhase(false);
      } else {
        showSketchClock();
      }
    }
    updateClockUI();
    if (remainingSeconds <= 0) {
      remainingSeconds = 0;
      updateClockUI();
      void finishAndSummarize(true);
    }
  }, 1000);
}

function encodeMono16kWavBytes(samples: Float32Array, srcRate: number): Uint8Array {
  const targetRate = 16000;
  let mono: Float32Array;
  if (srcRate === targetRate) {
    mono = samples;
  } else {
    const ratio = srcRate / targetRate;
    const outLen = Math.max(1, Math.floor(samples.length / ratio));
    mono = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const start = Math.floor(i * ratio);
      const end = Math.min(samples.length, Math.max(start + 1, Math.floor((i + 1) * ratio)));
      let sum = 0;
      for (let j = start; j < end; j++) sum += samples[j];
      mono[i] = sum / (end - start);
    }
  }
  const pcmBytes = mono.length * 2;
  const buf = new ArrayBuffer(44 + pcmBytes);
  const view = new DataView(buf);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + pcmBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, pcmBytes, true);
  let peak = 0;
  for (let i = 0; i < mono.length; i++) {
    const a = Math.abs(mono[i]);
    if (a > peak) peak = a;
  }
  const gain = peak > 0.002 && peak < 0.7 ? Math.min(4.0, 0.7 / peak) : 1.0;
  let offset = 44;
  for (let i = 0; i < mono.length; i++) {
    const v = Math.max(-1, Math.min(1, mono[i] * gain));
    view.setInt16(offset, v < 0 ? v * 0x8000 : v * 0x7fff, true);
    offset += 2;
  }
  return new Uint8Array(buf);
}

function uint8ToBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export const AUDIO_FILE_ACCEPT = 'audio/*,.mp3,.m4a,.wav,.aac,.ogg,.opus,.webm,.flac,.wma,.amr,.mp4,.mov';

/** Same STT endpoint for interviews, group discussions and facilitator messages. */
export async function transcribeAudioFile(file: File): Promise<string> {
  if (file.size > 45 * 1024 * 1024) {
    throw new Error(t('单个音频文件请控制在 45 MB 以内', 'Audio file must be under 45 MB'));
  }
  let audioBase64 = '';
  const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (AudioCtor) {
    try {
      const ctx = new AudioCtor();
      try {
        const audio = await ctx.decodeAudioData(await file.arrayBuffer());
        const mono = new Float32Array(audio.length);
        for (let c = 0; c < audio.numberOfChannels; c++) {
          const samples = audio.getChannelData(c);
          for (let i = 0; i < mono.length; i++) mono[i] += samples[i] / audio.numberOfChannels;
        }
        audioBase64 = 'data:audio/wav;base64,' + uint8ToBase64(encodeMono16kWavBytes(mono, audio.sampleRate));
      } finally {
        void ctx.close().catch(() => {});
      }
    } catch {
      // Preserve the native afconvert / ffmpeg fallback for unsupported codecs.
    }
  }
  if (!audioBase64) {
    audioBase64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error(t('读取音频文件失败', 'Failed to read audio file')));
      reader.readAsDataURL(file);
    });
  }
  const res = await fetch(resolveApiUrl('/api/voice/stt'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ audioBase64, lang: isEn() ? 'en' : 'zh' }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || data?.ok === false || typeof data?.text !== 'string') {
    throw new Error(data?.error || (res.ok ? t('转写结果异常', 'Invalid transcript') : `HTTP ${res.status}`));
  }
  const text = data.text.trim();
  if (!text) throw new Error(t('音频已处理，但未识别到清晰人声，请检查音频内容或尝试转为 WAV/MP3 后重试', 'No clear speech detected in audio'));
  return text;
}

export function openMicDiagnosticsModal(onClose?: (released: Promise<void>) => void): void {
  document.querySelector<HTMLButtonElement>('#mic-diag-overlay #mic-diag-close')?.click();

  const overlay = document.createElement('div');
  overlay.id = 'mic-diag-overlay';
  overlay.className = 'activity-overlay';
  overlay.style.zIndex = '10050';
  overlay.innerHTML = `
    <div class="activity-modal" role="dialog" aria-modal="true" style="max-width:620px">
      <div class="activity-modal-head">
        <div>
          <span class="activity-step-badge">🩺 ${t('麦克风与语音识别诊断', 'Mic & STT Diagnostics')}</span>
          <h2 style="margin:4px 0 2px">${t('一键排查录音不出字的原因', 'Diagnose Microphone & Speech-to-Text')}</h2>
          <p class="activity-guide-tip" style="margin:0">${t('3 秒实测麦克风权限、拾音音量、原声回放与SenseVoice 识别引擎，快速定位硬件或软件问题。', '3-second live check of mic permission, input level, audio playback, and SenseVoice STT engine.')}</p>
        </div>
        <button type="button" class="ghost" id="mic-diag-close">✕</button>
      </div>
      <div style="padding:16px 20px;display:flex;flex-direction:column;gap:12px">
        <div style="display:flex;flex-direction:column;gap:6px;padding:10px 12px;background:#faf8f4;border:1px solid var(--border);border-radius:10px">
          <label style="font-size:12.5px;font-weight:700" for="mic-diag-select">① ${t('选择输入麦克风（自动记住，解决多麦克风选错问题）', 'Select Input Microphone (Saved Automatically)')}</label>
          <select id="mic-diag-select" style="padding:7px 10px;border:1px solid var(--border);border-radius:8px;font-size:13px;background:#fff">
            <option value="">${t('系统默认麦克风', 'System Default Microphone')}</option>
          </select>
          <div id="mic-diag-engine" style="font-size:12px;color:var(--muted)">⏳ ${t('正在检查语音识别引擎状态…', 'Checking STT engine status…')}</div>
        </div>

        <div style="padding:12px;background:#18181b;color:#fff;border-radius:10px;display:flex;flex-direction:column;gap:10px">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
            <span id="mic-diag-prompt" style="font-size:13px">${t('点击右侧按钮后，请对着麦克风说：「测试一二三，今天头脑风暴」', 'Click Start and say: "Testing one two three"')}</span>
            <button type="button" class="accent" id="mic-diag-start" style="font-size:13px;padding:7px 14px;white-space:nowrap">🎙 ${t('开始 3 秒录音诊断', 'Start 3s Mic Test')}</button>
          </div>
          <div style="display:flex;align-items:center;gap:10px">
            <span style="font-size:12px;opacity:.85;white-space:nowrap">${t('实时拾音电平：', 'Input Level:')}</span>
            <div style="flex:1;height:10px;background:rgba(255,255,255,.16);border-radius:999px;overflow:hidden">
              <div id="mic-diag-vu" style="width:0%;height:100%;background:#22c55e;transition:width 60ms linear"></div>
            </div>
            <span id="mic-diag-peak" class="tabular-nums" style="font-size:12px;opacity:.85;min-width:66px;text-align:right">0%</span>
          </div>
        </div>

        <div id="mic-diag-playback" hidden style="padding:10px 12px;background:#f4f7fb;border:1px solid #d7e3f4;border-radius:10px">
          <div style="font-size:12px;font-weight:700;margin-bottom:6px;color:#1e3a5f">🔊 ${t('② 原声回放（点击播放确认麦克风确实录到了人声）', '② Recorded Audio Playback (Verify mic captured voice)')}</div>
          <audio id="mic-diag-audio" controls style="width:100%;height:36px"></audio>
        </div>

        <div id="mic-diag-report" style="padding:12px;background:#fff;border:1px solid var(--border);border-radius:10px;font-size:12.5px;line-height:1.65;display:flex;flex-direction:column;gap:6px">
          <div style="color:var(--muted)">${t('点击上方「开始 3 秒录音诊断」查看完整 4 项排查结论。', 'Click "Start 3s Mic Test" above to run full 4-point diagnostics.')}</div>
        </div>
      </div>
    </div>
  `;
  document.body.append(overlay);

  const closeBtn = overlay.querySelector('#mic-diag-close') as HTMLButtonElement;
  const selectEl = overlay.querySelector('#mic-diag-select') as HTMLSelectElement;
  const engineEl = overlay.querySelector('#mic-diag-engine') as HTMLElement;
  const startBtn = overlay.querySelector('#mic-diag-start') as HTMLButtonElement;
  const vuEl = overlay.querySelector('#mic-diag-vu') as HTMLElement;
  const peakEl = overlay.querySelector('#mic-diag-peak') as HTMLElement;
  const playbackWrap = overlay.querySelector('#mic-diag-playback') as HTMLElement;
  const audioEl = overlay.querySelector('#mic-diag-audio') as HTMLAudioElement;
  const reportEl = overlay.querySelector('#mic-diag-report') as HTMLElement;

  let diagnostic: ReturnType<typeof startWorkspaceDictation> | undefined;
  let activeStream: MediaStream | null = null;
  let activeCtx: AudioContext | null = null;
  let activeTimer: number | null = null;
  let lastBlobUrl = '';

  const cleanup = () => {
    diagnostic?.cancel();
    diagnostic = undefined;
    if (activeTimer) { clearTimeout(activeTimer); activeTimer = null; }
    if (activeStream) { activeStream.getTracks().forEach((tr) => tr.stop()); activeStream = null; }
    if (activeCtx) { void activeCtx.close().catch(() => {}); activeCtx = null; }
  };

  closeBtn.onclick = () => {
    const released = onClose && diagnostic?.stop();
    if (released) diagnostic = undefined;
    cleanup();
    if (lastBlobUrl) URL.revokeObjectURL(lastBlobUrl);
    overlay.remove();
    onClose?.(released ?? Promise.resolve());
  };
  overlay.addEventListener('click', (ev) => {
    if (ev.target === overlay) closeBtn.click();
  });

  const refreshDevices = async () => {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const mics = devices.filter((d) => d.kind === 'audioinput');
      const saved = localStorage.getItem('aidt_preferred_mic_id') || '';
      selectEl.innerHTML = `<option value="">${t('系统默认麦克风', 'System Default Microphone')}</option>`;
      mics.forEach((m, idx) => {
        const opt = document.createElement('option');
        opt.value = m.deviceId;
        opt.textContent = m.label || `${t('麦克风设备', 'Microphone')} #${idx + 1}`;
        if (saved && m.deviceId === saved) opt.selected = true;
        selectEl.append(opt);
      });
    } catch {}
  };
  selectEl.addEventListener('change', () => {
    if (selectEl.value) localStorage.setItem('aidt_preferred_mic_id', selectEl.value);
    else localStorage.removeItem('aidt_preferred_mic_id');
  });

  if (hasWorkspaceHost()) {
    const menu = microphoneMenu();
    menu.id = selectEl.id;
    selectEl.replaceWith(menu);
    overlay.querySelector('.activity-guide-tip')!.textContent = t(
      '测试 3 秒拾音和实时转写。测试内容不会写入讨论记录。',
      'Test your microphone and live transcript for 3 seconds. Test speech stays out of discussion notes.'
    );
    reportEl.textContent = t('选择麦克风后点击「开始 3 秒录音诊断」。', 'Select a microphone, then start the 3-second test.');
    engineEl.textContent = t('使用与 Chat 相同的实时语音识别。', 'Using Chat live dictation.');
  } else void (async () => {
    await refreshDevices();
    try {
      const r = await fetch(resolveApiUrl('/api/voice/status'));
      const st = (await r.json()) as { sttReady?: boolean; ok?: boolean; mode?: string; message?: string };
      if (st.mode === 'cloud-web') {
        engineEl.textContent = st.sttReady
          ? t('语音识别已就绪。录音将发送到工作坊服务器，由 SenseVoice 转写。', 'Speech recognition is ready. Recordings are sent to the workshop server for SenseVoice transcription.')
          : t('服务器未配置语音识别，请联系管理员或改用粘贴文字。', 'Speech recognition is unavailable. Contact your administrator or paste a transcript.');
      } else if (st.sttReady || st.mode === 'sensevoice-local') {
        engineEl.innerHTML = `<span style="color:#0a7a61;font-weight:600">✓ ${t('本地离线识别引擎 SenseVoice-Small INT8 已就绪', 'Local SenseVoice-Small INT8 STT Ready')}</span>`;
      } else {
        engineEl.innerHTML = `<span style="color:#b45309;font-weight:600">⚠ ${t('本地离线识别引擎未就绪：', 'Local STT not ready: ')}${escHtml(st.message || 'stt-runtime missing')}</span>`;
      }
    } catch (e) {
      engineEl.innerHTML = `<span style="color:#b91c1c;font-weight:600">✕ ${t('无法连接语音服务 /api/voice/status', 'Cannot reach /api/voice/status')}: ${escHtml((e as Error).message)}</span>`;
    }
  })();

  startBtn.onclick = async () => {
    cleanup();
    startBtn.disabled = true;
    startBtn.textContent = t('🎙 录音中 (3s)…请说话', '🎙 Recording (3s)… Speak now');
    playbackWrap.hidden = true;
    vuEl.style.width = '0%';
    peakEl.textContent = '0%';
    reportEl.innerHTML = `<div>⏳ ${t('正在采集 3 秒音频，请对着麦克风清晰说一句中文…', 'Capturing 3s of audio — please speak clearly…')}</div>`;

    if (hasWorkspaceHost()) {
      let peak = 0;
      let confirmed = '';
      const finish = (message: string) => {
        cleanup();
        reportEl.textContent = message;
        startBtn.disabled = false;
        startBtn.textContent = t('重新测试', 'Test again');
      };
      diagnostic = startWorkspaceDictation({
        owner: overlay,
        onStatus: message => { engineEl.textContent = message; },
        onLevel: level => {
          peak = Math.max(level, peak);
          peakEl.textContent = Math.round(peak * 100) + '%';
          vuEl.style.width = Math.round(level * 100) + '%';
          if (activeTimer === null) activeTimer = window.setTimeout(async () => {
            const current = diagnostic;
            await current?.stop();
            if (diagnostic === current) finish(confirmed || t('未识别到语音', 'No speech detected'));
          }, 3000);
        },
        onText: text => { confirmed += text; reportEl.textContent = confirmed; },
        onPartial: text => { reportEl.textContent = confirmed + text; },
        onError: finish,
      });
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      startBtn.disabled = false;
      startBtn.textContent = t('🎙 重新测试', '🎙 Retry Test');
      reportEl.innerHTML = `<div style="color:#b91c1c"><strong>✕ ${t('浏览器不支持麦克风接口 (getUserMedia 不可用)', 'Browser does not expose getUserMedia')}</strong><br/>${t('请确认通过 http://127.0.0.1:13456 打开，或改用最新版 Edge / Chrome。', 'Ensure you opened via http://127.0.0.1:13456 in Edge or Chrome.')}</div>`;
      return;
    }

    try {
      const AudioCtxCtor = window.AudioContext || (window as any).webkitAudioContext;
      const preCtx = AudioCtxCtor ? new AudioCtxCtor() : null;
      if (preCtx && preCtx.state === 'suspended') {
        void preCtx.resume().catch(() => {});
      }
      const audioConstraints: MediaTrackConstraints = {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      };
      if (selectEl.value) audioConstraints.deviceId = { exact: selectEl.value };
      const stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: false });
      if (!overlay.isConnected) {
        stream.getTracks().forEach(track => track.stop());
        void preCtx?.close().catch(() => {});
        return;
      }
      activeStream = stream;
      await refreshDevices();

      const track = stream.getAudioTracks()[0];
      const micLabel = track?.label || t('默认麦克风', 'Default Microphone');
      const ctx = preCtx || new AudioContext();
      if (ctx.state === 'suspended') {
        await Promise.race([
          ctx.resume().catch(() => {}),
          new Promise<void>((resolve) => setTimeout(resolve, 250)),
        ]);
      }
      activeCtx = ctx;

      const src = ctx.createMediaStreamSource(stream);
      const proc = ctx.createScriptProcessor(4096, 1, 1);
      const mute = ctx.createGain();
      mute.gain.value = 0;

      const frames: Float32Array[] = [];
      let maxRms = 0;

      proc.onaudioprocess = (ev) => {
        const ch = ev.inputBuffer.getChannelData(0);
        frames.push(new Float32Array(ch));
        let sum = 0;
        for (let i = 0; i < ch.length; i++) sum += ch[i] * ch[i];
        const rms = Math.sqrt(sum / ch.length);
        if (rms > maxRms) maxRms = rms;
        const pct = Math.min(100, Math.round(rms * 360));
        vuEl.style.width = `${pct}%`;
        vuEl.style.background = pct > 8 ? '#22c55e' : '#f59e0b';
        peakEl.textContent = `${Math.min(100, Math.round(maxRms * 360))}%`;
      };

      src.connect(proc);
      proc.connect(mute);
      mute.connect(ctx.destination);

      await new Promise<void>((resolve) => {
        activeTimer = window.setTimeout(resolve, 3200);
      });

      const sampleRate = ctx.sampleRate;
      cleanup();

      const totalLen = frames.reduce((a, b) => a + b.length, 0);
      const merged = new Float32Array(totalLen);
      let off = 0;
      for (const f of frames) { merged.set(f, off); off += f.length; }

      const wavBytes = encodeMono16kWavBytes(merged, sampleRate);
      if (lastBlobUrl) URL.revokeObjectURL(lastBlobUrl);
      lastBlobUrl = URL.createObjectURL(new Blob([wavBytes.buffer as ArrayBuffer], { type: 'audio/wav' }));
      audioEl.src = lastBlobUrl;
      playbackWrap.hidden = false;

      const levelStatus =
        maxRms < 0.002
          ? `<span style="color:#b91c1c;font-weight:700">✕ ${t('完全无声音信号（峰值 0%）— 请检查麦克风硬件静音键、系统声音输入音量，或在上方下拉框切换另一个麦克风', 'No audio signal (0%) — check hardware mute switch, OS input volume, or switch microphone above')}</span>`
          : maxRms < 0.012
            ? `<span style="color:#b45309;font-weight:700">⚠ ${t(`声音偏小（峰值 ${Math.round(maxRms * 360)}%）— 建议靠近麦克风或在系统设置调高输入增益`, `Low signal (${Math.round(maxRms * 360)}%) — move closer or raise OS mic gain`)}</span>`
            : `<span style="color:#0a7a61;font-weight:700">✓ ${t(`麦克风拾音正常（峰值 ${Math.min(100, Math.round(maxRms * 360))}%）`, `Microphone level healthy (${Math.min(100, Math.round(maxRms * 360))}%)`)}</span>`;

      reportEl.innerHTML = `
        <div><strong>1. ${t('麦克风权限与设备', 'Mic Permission & Device')}：</strong><span style="color:#0a7a61;font-weight:700">✓ ${t('已授权', 'Granted')}</span>（${escHtml(micLabel)} · ${sampleRate}Hz）</div>
        <div><strong>2. ${t('硬件拾音电平', 'Hardware Input Level')}：</strong>${levelStatus}</div>
        <div><strong>3. ${t('语音识别 (SenseVoice)', 'SenseVoice STT')}：</strong>⏳ ${t('正在转写刚才的 3 秒录音…', 'Testing SenseVoice STT engine…')}</div>
      `;

      const t0 = performance.now();
      let sttHtml = '';
      try {
        const audioBase64 = uint8ToBase64(wavBytes);
        const res = await fetch(resolveApiUrl('/api/voice/stt'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ audioBase64, lang: isEn() ? 'en' : 'zh' }),
        });
        const elapsed = Math.round(performance.now() - t0);
        if (!res.ok) {
          const errTxt = await res.text();
          sttHtml = `<span style="color:#b91c1c;font-weight:700">✕ ${t(`识别引擎报错 (HTTP ${res.status}, ${elapsed}ms)`, `STT Engine Error (HTTP ${res.status}, ${elapsed}ms)`)}</span><br/><code style="font-size:11.5px;color:#991b1b">${escHtml(errTxt.slice(0, 220))}</code>`;
        } else {
          const data = (await res.json()) as { text?: string; transcript?: string };
          const recognized = String(data.text || data.transcript || '').trim();
          if (recognized) {
            sttHtml = `<span style="color:#0a7a61;font-weight:700">✓ ${t(`识别成功（耗时 ${elapsed}ms）`, `Recognized (${elapsed}ms)`)}</span><br/><div style="margin-top:4px;padding:6px 10px;background:#ecfdf5;border:1px solid #a7f3d0;border-radius:7px;color:#065f46;font-weight:600">「${escHtml(recognized)}」</div>`;
          } else {
            sttHtml = `<span style="color:#b45309;font-weight:700">⚠ ${t(`引擎已正常响应（${elapsed}ms），但未识别到有效语音`, `Engine responded (${elapsed}ms) but returned empty text`)}</span><br/><small style="color:var(--muted)">${t('请点击上方「② 原声回放」听一下是否录到了清晰人声；若回放无声则是麦克风硬件/静音问题。', 'Play back audio above to check if your voice was captured clearly.')}</small>`;
          }
        }
      } catch (err) {
        sttHtml = `<span style="color:#b91c1c;font-weight:700">✕ ${t('请求识别接口失败', 'STT request failed')}：${escHtml((err as Error).message)}</span>`;
      }

      reportEl.innerHTML = `
        <div><strong>1. ${t('麦克风权限与设备', 'Mic Permission & Device')}：</strong><span style="color:#0a7a61;font-weight:700">✓ ${t('已授权', 'Granted')}</span>（${escHtml(micLabel)} · ${sampleRate}Hz）</div>
        <div><strong>2. ${t('硬件拾音电平', 'Hardware Input Level')}：</strong>${levelStatus}</div>
        <div><strong>3. ${t('语音识别 (SenseVoice)', 'SenseVoice STT')}：</strong>${sttHtml}</div>
      `;
    } catch (err) {
      const e = err as Error;
      const isDenied = /NotAllowed|PermissionDenied/i.test(e.name || e.message);
      const isNotFound = /NotFound|DevicesNotFound/i.test(e.name || e.message);
      reportEl.innerHTML = `
        <div style="color:#b91c1c;font-weight:700">✕ ${t('无法打开麦克风', 'Cannot open microphone')}：${escHtml(e.name || 'Error')} — ${escHtml(e.message)}</div>
        <div style="color:var(--ink)">${
          isDenied
            ? t('👉 排查建议：请打开 Windows「设置 → 隐私和安全性 → 麦克风」，开启「麦克风访问权限」与「允许桌面应用访问麦克风」，并允许 Edge/Chrome 使用麦克风。', '👉 Fix: Enable Microphone access in Windows Settings → Privacy & Security → Microphone and allow browser mic access.')
            : isNotFound
              ? t('👉 排查建议：当前电脑未检测到可用麦克风硬件，请插入耳麦或 USB 麦克风后重试。', '👉 Fix: No microphone detected. Plug in a headset or USB mic and retry.')
              : t('👉 排查建议：可能被其他会议软件占用，请在上方切换麦克风或关闭占用程序后重试。', '👉 Fix: Mic may be in use by another app. Switch mic above or close other apps.')
        }</div>
      `;
    } finally {
      startBtn.disabled = false;
      startBtn.textContent = t('🎙 重新进行 3 秒诊断', '🎙 Run 3s Test Again');
    }
  };
}

export interface LiveRecorderHandle {
  stop: () => Promise<void>;
}

/**
 * Standalone SenseVoice-Small INT8 live recorder for Step 02 per-participant interviews.
 * Creates & resumes AudioContext synchronously inside click handler so Safari/WKWebView never hangs.
 */
export function startSenseVoiceLiveRecorder(callbacks: {
  owner?: HTMLElement;
  onPartial?: (text: string) => void;
  onText: (chunk: string) => void;
  onStatus?: (msg: string) => void;
  onError?: (msg: string) => void;
  onDrainError?: (msg: string) => void;
}): LiveRecorderHandle {
  if (hasWorkspaceHost()) return startWorkspaceDictation(callbacks);
  let stopped = false;
  let stream: MediaStream | null = null;
  let ctx: AudioContext | null = null;
  let processor: ScriptProcessorNode | null = null;
  const transcription = createTranscriptionQueue();
  let flushFn: (() => void) | null = null;

  const AudioCtxCtor = window.AudioContext || (window as any).webkitAudioContext;
  const preCtx = AudioCtxCtor ? new AudioCtxCtor() : null;
  if (preCtx && preCtx.state === 'suspended') {
    void preCtx.resume().catch(() => {});
  }

  const releaseMic = async () => {
    try { processor?.disconnect(); } catch {}
    try { stream?.getTracks().forEach((tr) => tr.stop()); } catch {}
    try { await (ctx || preCtx)?.close(); } catch {}
  };
  let failed = false;
  const failRecording = (message: string) => {
    if (failed) return;
    failed = true;
    if (stopped) {
      // The last chunk can finish after switching participants. Do not stop the new recorder.
      if (callbacks.onDrainError) callbacks.onDrainError(message);
      else showToast(message, 'error');
      return;
    }
    stopped = true;
    void releaseMic();
    callbacks.onError?.(message);
  };

  if (navigator.mediaDevices?.getUserMedia) {
    void (async () => {
      try {
        const preferredMic = localStorage.getItem('aidt_preferred_mic_id') || '';
        const audioConstraints: MediaTrackConstraints = {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        };
        if (preferredMic) audioConstraints.deviceId = { ideal: preferredMic };
        const s = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: false });
        if (stopped) {
          s.getTracks().forEach((tr) => tr.stop());
          return;
        }
        stream = s;
        ctx = preCtx || new AudioContext();
        if (ctx.state === 'suspended') {
          await Promise.race([
            ctx.resume().catch(() => {}),
            new Promise<void>((resolve) => setTimeout(resolve, 250)),
          ]);
        }
        const source = ctx.createMediaStreamSource(s);
        processor = ctx.createScriptProcessor(4096, 1, 1);
        const mute = ctx.createGain();
        mute.gain.value = 0;

        const sampleRate = ctx.sampleRate;
        const preRollMax = Math.max(2, Math.ceil((0.25 * sampleRate) / 4096));
        const silenceLimit = Math.max(2, Math.ceil((0.28 * sampleRate) / 4096));
        const maxSpeechFrames = Math.max(5, Math.ceil((1.4 * sampleRate) / 4096));
        const overlapFrames = Math.max(1, Math.ceil((0.18 * sampleRate) / 4096));

        let preRoll: Float32Array[] = [];
        let chunks: Float32Array[] = [];
        let heardSpeech = false;
        let silenceFrames = 0;
        let speechFrames = 0;
        let noiseFloor = 0.004;
        let nextSeq = 0;
        let commitSeq = 0;
        const pendingResults = new Map<number, string>();

        const flushOrdered = () => {
          while (pendingResults.has(commitSeq)) {
            const txt = pendingResults.get(commitSeq) || '';
            pendingResults.delete(commitSeq);
            commitSeq += 1;
            if (txt) callbacks.onText(txt);
          }
        };

        const enqueue = (merged: Float32Array) => {
          if (merged.length < sampleRate * 0.2) return;
          let sumSq = 0;
          for (let i = 0; i < merged.length; i++) sumSq += merged[i] * merged[i];
          const chunkRms = Math.sqrt(sumSq / merged.length);
          if (chunkRms < Math.max(0.006, noiseFloor * 1.75)) return;

          const seq = nextSeq++;
          const wavBytes = encodeMono16kWavBytes(merged, sampleRate);
          let bin = '';
          for (let i = 0; i < wavBytes.length; i += 0x8000) {
            bin += String.fromCharCode(...wavBytes.subarray(i, i + 0x8000));
          }
          const audioBase64 = btoa(bin);
          const lang = isEn() ? 'en' : 'zh';
          callbacks.onStatus?.(t('转写中…', 'Transcribing…'));
          transcription.enqueue(async () => {
            try {
              const res = await fetch(resolveApiUrl('/api/voice/stt'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ audioBase64, lang }),
              });
              if (!res.ok) {
                pendingResults.set(seq, '');
                const error = await res.json().catch(() => null);
                if (res.status === 422 && error?.code === 'STT_NO_SPEECH') return;
                failRecording(typeof error?.error === 'string' && error.error
                  ? error.error : t('录音转写失败，请重试或上传录音文件', 'Transcription failed. Retry or upload a recording.'));
                return;
              }
              const data = (await res.json()) as { text?: string };
              const txt = String(data?.text || '').trim();
              const cleaned = /^[a-zA-Z]?[.,!?。，！？\s]*$/.test(txt) ? '' : txt;
              pendingResults.set(seq, cleaned);
            } catch {
              pendingResults.set(seq, '');
              failRecording(t('录音转写中断，请检查网络后重试', 'Transcription interrupted. Check your connection and retry.'));
            } finally {
              flushOrdered();
              if (!stopped) callbacks.onStatus?.(t('录音中', 'Recording'));
            }
          });
        };

        const flushChunks = (keepOverlap: boolean) => {
          if (!chunks.length) return;
          const totalLen = chunks.reduce((a, b) => a + b.length, 0);
          const merged = new Float32Array(totalLen);
          let off = 0;
          for (const c of chunks) {
            merged.set(c, off);
            off += c.length;
          }
          const tail = keepOverlap ? chunks.slice(-overlapFrames) : [];
          chunks = keepOverlap ? [...tail] : [];
          preRoll = [];
          heardSpeech = keepOverlap && tail.length > 0;
          silenceFrames = 0;
          speechFrames = keepOverlap ? tail.length : 0;
          enqueue(merged);
        };
        flushFn = () => {
          if (chunks.length && heardSpeech) flushChunks(false);
        };

        processor.onaudioprocess = (ev) => {
          if (stopped) return;
          const block = ev.inputBuffer.getChannelData(0);
          let sum = 0;
          for (let i = 0; i < block.length; i++) sum += block[i] * block[i];
          const rms = Math.sqrt(sum / block.length);
          const vadThreshold = Math.max(0.0065, noiseFloor * 2.1);
          if (rms > vadThreshold) {
            if (!heardSpeech && preRoll.length) {
              chunks.push(...preRoll);
              preRoll = [];
            }
            heardSpeech = true;
            silenceFrames = 0;
            speechFrames += 1;
            chunks.push(new Float32Array(block));
            if (speechFrames >= maxSpeechFrames) flushChunks(true);
          } else if (heardSpeech) {
            chunks.push(new Float32Array(block));
            silenceFrames += 1;
            if (silenceFrames >= silenceLimit) flushChunks(false);
          } else {
            noiseFloor = noiseFloor * 0.96 + Math.min(rms, 0.02) * 0.04;
            preRoll.push(new Float32Array(block));
            if (preRoll.length > preRollMax) preRoll.shift();
          }
        };

        source.connect(processor);
        processor.connect(mute);
        mute.connect(ctx.destination);
        callbacks.onStatus?.(t('录音中', 'Recording'));
      } catch (err) {
        if (!stopped) {
          failRecording((err as Error)?.message || t('无法打开麦克风，请点击右上角测麦克风', 'Cannot open microphone'));
        }
      }
    })();
  } else {
    failRecording(t('当前环境不支持麦克风录音，可直接上传录音文件或输入访谈文本', 'Microphone unavailable; upload audio or type transcript'));
  }

  return {
    stop: async () => {
      if (!stopped) {
        stopped = true;
        flushFn?.();
        await releaseMic();
      }
      // A failed segment stops the mic immediately, but other segments may still succeed.
      await transcription.drain();
    },
  };
}
