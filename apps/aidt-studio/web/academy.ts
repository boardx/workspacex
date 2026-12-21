import { narratorVoice } from './voice';
import { resolveApiUrl, resolveMediaUrl } from './runtimeConfig';
// AIDT 学习中心 (Learning Center) — organized as Step → Tool → one short video per tool.
// Public API used by main.ts:
//   renderAcademyPage(container, opts)          full learning-center page (page === 9)
//   openStepMethodModal(stepIndex, onOpenHub)   in-step guide listing that step's tools
//   openMicroVideoPlayer(videoId, ...)          fullscreen short-video player
//   getAcademyConceptsForStep / renderAcademyConceptChipsHtml / openAcademyConcept / bindAcademyConceptChips
//                                               embeddable "learn while you work" API

import { getSpeechLocale, isEn, t } from './i18n';
import {
  DOUBLE_DIAMOND_SVG,
  FOUNDATION_VIDEOS,
  FRAMEWORK_MAP_SVG,
  HISTORY_MILESTONES,
  MICRO_VIDEOS,
  MINDSET_ITEMS,
  type BiText,
  type MicroVideoItem,
} from './academyData';
import { ACADEMY_CONCEPTS, ACADEMY_STEPS, conceptsForStep, findConcept, type AcademyConcept } from './academyContent/concepts';
import { conceptVideoId, estimateSceneSeconds, staticCover } from './academyContent/conceptVideos';
import { ACADEMY_CSS } from './academyContent/styles';

const PROGRESS_KEY = 'aidt_learn_progress_v1';
const Z_MODAL = 2100;

export type AcademyTab = 'overview' | 'step-0' | 'step-1' | 'step-2' | 'step-3' | 'step-4' | 'step-5' | 'basics' | 'videos';

let currentTab: AcademyTab = 'overview';
let searchQuery = '';
let activeDiamondPhase = 0;

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------
function bi(v: BiText): string {
  return isEn() ? v.en : v.zh;
}

function esc(s: string): string {
  return s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function ensureAcademyStyles(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById('acx-styles')) return;
  const st = document.createElement('style');
  st.id = 'acx-styles';
  st.textContent = ACADEMY_CSS;
  document.head.appendChild(st);
}

function stepLabel(stepIndex: number): string {
  const s = ACADEMY_STEPS[stepIndex];
  return s ? t(`${s.num} ${s.name.zh}`, `${s.num} ${s.name.en}`) : '';
}

function videoForConcept(c: AcademyConcept): MicroVideoItem | undefined {
  return MICRO_VIDEOS.find((v) => v.id === conceptVideoId(c.id));
}

function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    return navigator.clipboard
      .writeText(text)
      .then(() => true)
      .catch(() => fallbackCopy(text));
  }
  return Promise.resolve(fallbackCopy(text));
}

function fallbackCopy(text: string): boolean {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

function buildFacilitationPrompt(c: AcademyConcept): string {
  const en = isEn();
  const L = (v: BiText) => (en ? v.en : v.zh);
  const steps = c.steps.map((s, i) => `${i + 1}. ${L(s.t)} — ${L(s.d)}`).join('\n');
  const mistakes = c.mistakes.map((m) => `• ${L(m)}`).join('\n');
  return en
    ? [
        `[AIDT Facilitation Script · ${c.name.en}]`,
        `Step ${ACADEMY_STEPS[c.stepIndex].num} ${ACADEMY_STEPS[c.stepIndex].name.en} | ⏱ ${c.timeBox.en}`,
        `What it is: ${c.summary.en}`,
        `When to use: ${c.whenToUse.en}`,
        `How to run:\n${steps}`,
        `Example: ${c.example.en}`,
        `Pitfalls:\n${mistakes}`,
      ].join('\n')
    : [
        `【AIDT 引导话术 · ${c.name.zh}】`,
        `第 ${ACADEMY_STEPS[c.stepIndex].num} 步 ${ACADEMY_STEPS[c.stepIndex].name.zh} ｜ ⏱ ${c.timeBox.zh}`,
        `是什么：${c.summary.zh}`,
        `何时用：${c.whenToUse.zh}`,
        `怎么做：\n${steps}`,
        `案例：${c.example.zh}`,
        `避坑：\n${mistakes}`,
      ].join('\n');
}

// ---------------------------------------------------------------------------
// Learning progress
// ---------------------------------------------------------------------------
function curriculumIds(): Set<string> {
  return new Set<string>([
    ...ACADEMY_CONCEPTS.map((c) => c.id),
    ...FOUNDATION_VIDEOS.map((v) => v.id),
    ...HISTORY_MILESTONES.map((m) => m.id),
    ...MINDSET_ITEMS.map((m) => m.id),
  ]);
}

export function loadLearnProgress(): Set<string> {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr.filter((x) => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export function markLearned(id: string): Set<string> {
  const set = loadLearnProgress();
  set.add(id);
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(Array.from(set)));
  } catch {}
  return set;
}

export function getTotalCurriculumCount(): number {
  return curriculumIds().size;
}

function learnedCurriculumCount(learned: Set<string>): number {
  let n = 0;
  curriculumIds().forEach((id) => {
    if (learned.has(id)) n++;
  });
  return n;
}

// ---------------------------------------------------------------------------
// Short-video player (animated SVG/HTML scenes + narration)
// Studio audio is used only when the video declares a recorded track for the
// current language; otherwise the browser's speech synthesis reads the narration.
// ---------------------------------------------------------------------------
const PLAYBACK_SPEEDS = [
  { rate: 1.0, label: '1.0x' },
  { rate: 1.25, label: '1.25x' },
  { rate: 1.5, label: '1.5x' },
  { rate: 0.85, label: '0.85x' },
];

let activeAudio: HTMLAudioElement | null = null;
let activeTimer: number | null = null;
let activeProgressTimer: number | null = null;

function stopVideoNarration() {
  if (activeAudio) {
    try {
      activeAudio.onended = null;
      activeAudio.onerror = null;
      activeAudio.ontimeupdate = null;
      activeAudio.pause();
      activeAudio.src = '';
    } catch {}
    activeAudio = null;
  }
  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
  } catch {}
  if (activeTimer !== null) {
    clearTimeout(activeTimer);
    activeTimer = null;
  }
  if (activeProgressTimer !== null) {
    clearInterval(activeProgressTimer);
    activeProgressTimer = null;
  }
}

function speakWithWebSpeech(text: string, rate: number, onEnd: () => void, isCancelled: () => boolean): boolean {
  if (isCancelled()) return false;
  // Use Qwen3-TTS Q5_K via /api/voice/tts as the default TTS engine (no system speechSynthesis fallback)
  void (async () => {
    try {
      const res = await fetch(resolveApiUrl('/api/voice/tts'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voice: narratorVoice() }),
      });
      const data = res.ok ? await res.json() : null;
      if (isCancelled()) return;
      if (data?.audioBase64) {
        const audio = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
        audio.playbackRate = rate;
        activeAudio = audio;
        audio.onended = () => { if (!isCancelled()) onEnd(); };
        audio.onerror = () => { if (!isCancelled()) onEnd(); };
        await audio.play();
        return;
      }
    } catch {}
    if (!isCancelled()) onEnd();
  })();
  return true;
}

function videoTotalSeconds(v: MicroVideoItem): number {
  return v.scenes.reduce((s, sc) => s + Math.max(sc.durationSec, estimateSceneSeconds(sc.narration)), 0);
}

function fmtDuration(sec: number): string {
  return `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.round(sec % 60)).padStart(2, '0')}`;
}

interface PlayerOptions {
  autoplay: boolean;
  compact?: boolean;
  nextVideo?: MicroVideoItem | null;
  onNextVideo?: (v: MicroVideoItem) => void;
  onPractice?: () => void;
  onComplete?: () => void;
}

interface PlayerHandle {
  destroy: () => void;
  togglePlay: () => void;
  prev: () => void;
  next: () => void;
  toggleVoice: () => void;
  toggleFullscreen?: () => void;
  isFullscreen?: () => boolean;
}

function mountVideoPlayer(host: HTMLElement, video: MicroVideoItem, opts: PlayerOptions): PlayerHandle {
  ensureAcademyStyles();
  stopVideoNarration();
  const lang: 'zh' | 'en' = isEn() ? 'en' : 'zh';
  const useRecorded = Boolean(video.recordedAudio?.includes(lang));
  let sceneIdx = 0;
  let started = false;
  let playing = false;
  let finished = false;
  let voiceOn = true;
  let bilingualSubs = false;
  let speedIdx = 0;
  let cancelled = false;
  let sceneStartedAt = Date.now();
  let sceneToken = 0;
  const total = videoTotalSeconds(video);

  host.innerHTML = `
    <div class="acx-player ${opts.compact ? 'is-compact' : ''}">
      <div class="acx-stage acx-lang-${lang}" data-r="stage"></div>
      <div class="acx-cap">
        <div class="acx-cap-head"><span class="acx-cap-idx" data-r="idx"></span><strong data-r="headline"></strong></div>
        <div class="acx-sub" data-r="sub"></div>
      </div>
      <div class="acx-track"><div class="acx-fill" data-r="fill"></div></div>
      <div class="acx-ctrl">
        <div class="acx-ctrl-l">
          <button type="button" class="acx-pbtn acx-pbtn-main" data-r="play" aria-label="${t('播放/暂停', 'Play/Pause')}">▶</button>
          <button type="button" class="acx-pbtn" data-r="prev" aria-label="${t('上一幕', 'Previous scene')}">⏮</button>
          <button type="button" class="acx-pbtn" data-r="next" aria-label="${t('下一幕', 'Next scene')}">⏭</button>
          <div class="acx-dots">${video.scenes
            .map((sc, i) => `<button type="button" class="acx-dot" data-scene="${i}" title="${esc(bi(sc.headline))}" aria-label="${t(`第 ${i + 1} 幕`, `Scene ${i + 1}`)}"></button>`)
            .join('')}</div>
        </div>
        <div class="acx-ctrl-r">
          <button type="button" class="acx-pill" data-r="speed" title="${t('倍速', 'Speed')}">${PLAYBACK_SPEEDS[0].label}</button>
          <button type="button" class="acx-pill" data-r="subs" title="${t('双语字幕', 'Bilingual subtitles')}">${t('中/EN', 'EN/中')}</button>
          <button type="button" class="acx-pill" data-r="voice" title="${t('旁白开关 (M)', 'Narration (M)')}">🔊</button>
          <button type="button" class="acx-pill" data-r="fullscreen" title="${t('全屏播放 (F)', 'Fullscreen (F)')}" aria-label="${t('全屏播放', 'Fullscreen')}">⛶</button>
        </div>
      </div>
    </div>`;

  const q = <T extends HTMLElement>(r: string) => host.querySelector(`[data-r="${r}"]`) as T;
  const stageEl = q<HTMLElement>('stage');
  const headlineEl = q<HTMLElement>('headline');
  const idxEl = q<HTMLElement>('idx');
  const subEl = q<HTMLElement>('sub');
  const fillEl = q<HTMLElement>('fill');
  const playBtn = q<HTMLButtonElement>('play');
  const voiceBtn = q<HTMLButtonElement>('voice');
  const speedBtn = q<HTMLButtonElement>('speed');
  const subsBtn = q<HTMLButtonElement>('subs');
  const fsBtn = q<HTMLButtonElement>('fullscreen');
  const playerRoot = host.querySelector('.acx-player') as HTMLElement;
  let isPlayerFs = false;
  let fsPlaceholder: Comment | null = null;
  const applyPlayerFsState = (nextFs: boolean, syncNative: boolean) => {
    if (nextFs === isPlayerFs) return;
    isPlayerFs = nextFs;
    if (isPlayerFs) {
      fsPlaceholder = document.createComment('acx-player-fs-slot');
      playerRoot.parentNode?.insertBefore(fsPlaceholder, playerRoot);
      document.body.appendChild(playerRoot);
    } else if (fsPlaceholder && fsPlaceholder.parentNode) {
      fsPlaceholder.parentNode.insertBefore(playerRoot, fsPlaceholder);
      fsPlaceholder.remove();
      fsPlaceholder = null;
    }
    playerRoot.classList.toggle('is-fullscreen', isPlayerFs);
    fsBtn.textContent = isPlayerFs ? '⤢' : '⛶';
    fsBtn.title = isPlayerFs ? t('退出全屏 (Esc / F)', 'Exit Fullscreen (Esc / F)') : t('全屏播放 (F)', 'Fullscreen (F)');
    fsBtn.classList.toggle('is-on', isPlayerFs);
    if (syncNative) {
      if (isPlayerFs) {
        const req =
          playerRoot.requestFullscreen?.bind(playerRoot) ||
          (playerRoot as unknown as { webkitRequestFullscreen?: () => Promise<void> }).webkitRequestFullscreen?.bind(playerRoot);
        if (req) {
          Promise.resolve(req()).catch(() => {});
        }
      } else if (document.fullscreenElement === playerRoot) {
        document.exitFullscreen?.().catch(() => {});
      }
    }
  };
  const setPlayerFullscreen = (nextFs: boolean) => applyPlayerFsState(nextFs, true);
  const onNativeFsChange = () => {
    const activeEl =
      document.fullscreenElement ||
      (document as unknown as { webkitFullscreenElement?: Element | null }).webkitFullscreenElement ||
      null;
    if (!activeEl && isPlayerFs) {
      applyPlayerFsState(false, false);
    }
  };
  document.addEventListener('fullscreenchange', onNativeFsChange);
  document.addEventListener('webkitfullscreenchange', onNativeFsChange);
  const toggleFullscreen = () => setPlayerFullscreen(!isPlayerFs);

  const speed = () => PLAYBACK_SPEEDS[speedIdx].rate;
  const sceneSeconds = (i: number) => {
    const sc = video.scenes[i];
    return Math.max(sc.durationSec, estimateSceneSeconds(sc.narration));
  };
  const setPct = (sceneFrac: number) => {
    let before = 0;
    for (let i = 0; i < sceneIdx; i++) before += sceneSeconds(i);
    const pct = ((before + sceneFrac * sceneSeconds(sceneIdx)) / total) * 100;
    fillEl.style.width = `${Math.min(100, pct)}%`;
  };
  const syncPlayBtn = () => {
    playBtn.textContent = finished ? '↺' : playing ? '❚❚' : '▶';
  };

  const renderSubtitle = () => {
    const sc = video.scenes[sceneIdx];
    if (!sc) return;
    if (bilingualSubs) {
      const a = lang === 'en' ? sc.subtitle.en : sc.subtitle.zh;
      const b2 = lang === 'en' ? sc.subtitle.zh : sc.subtitle.en;
      subEl.innerHTML = `<p>${esc(a)}</p><p class="is-second">${esc(b2)}</p>`;
    } else {
      subEl.innerHTML = `<p>${esc(bi(sc.subtitle))}</p>`;
    }
  };

  const paintScene = () => {
    const sc = video.scenes[sceneIdx];
    stageEl.style.background = sc.bg;
    stageEl.innerHTML = `<div class="acx-stage-inner">${sc.visualSvg}</div>`;
    headlineEl.textContent = bi(sc.headline);
    idxEl.textContent = `${sceneIdx + 1}/${video.scenes.length}`;
    renderSubtitle();
    host.querySelectorAll<HTMLButtonElement>('.acx-dot').forEach((d, i) => {
      d.classList.toggle('is-on', i === sceneIdx);
      d.classList.toggle('is-done', i < sceneIdx);
    });
  };

  const showPoster = () => {
    paintScene();
    const inner = stageEl.querySelector('.acx-stage-inner') as HTMLElement | null;
    if (inner) {
      inner.innerHTML = staticCover(video.scenes[0].visualSvg);
      inner.style.animation = 'none';
    }
    const poster = document.createElement('button');
    poster.type = 'button';
    poster.className = 'acx-poster';
    poster.innerHTML = `<span class="acx-poster-play">▶</span><span class="acx-poster-t">${t('播放短视频', 'Play video')} · ${fmtDuration(total)}</span>`;
    poster.addEventListener('click', (e) => {
      e.stopPropagation();
      start();
    });
    stageEl.appendChild(poster);
    setPct(0);
  };

  const complete = () => {
    finished = true;
    playing = false;
    fillEl.style.width = '100%';
    syncPlayBtn();
    markLearned(video.id);
    if (video.conceptId) markLearned(video.conceptId);
    opts.onComplete?.();
    const done = document.createElement('div');
    done.className = 'acx-done';
    done.innerHTML = `
      <div class="acx-done-card">
        <div class="acx-done-emoji">🎉</div>
        <strong>${t('学完了！', 'Done!')}</strong>
        <span>${esc(bi(video.title))}</span>
        <div class="acx-done-btns">
          <button type="button" data-d="replay">↺ ${t('重播', 'Replay')}</button>
          ${opts.nextVideo ? `<button type="button" class="is-primary" data-d="next">▶ ${t('下一支', 'Next')}：${esc(bi(opts.nextVideo.title))}</button>` : ''}
          ${opts.onPractice ? `<button type="button" data-d="practice">🎯 ${t('去实践', 'Practice')}</button>` : ''}
        </div>
      </div>`;
    stageEl.appendChild(done);
    done.querySelector('[data-d="replay"]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      finished = false;
      playing = true;
      syncPlayBtn();
      renderScene(0, true);
    });
    done.querySelector('[data-d="next"]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (opts.nextVideo) opts.onNextVideo?.(opts.nextVideo);
    });
    done.querySelector('[data-d="practice"]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      opts.onPractice?.();
    });
  };

  const renderScene = (idx: number, autoSpeak: boolean) => {
    const token = ++sceneToken;
    stopVideoNarration();
    finished = false;
    sceneIdx = Math.max(0, Math.min(video.scenes.length - 1, idx));
    paintScene();
    syncPlayBtn();
    if (!playing) {
      setPct(0);
      return;
    }
    const sc = video.scenes[sceneIdx];
    const durationMs = Math.round((sceneSeconds(sceneIdx) * 1000) / speed());
    let advanced = false;
    // Stale callbacks (e.g. the 'interrupted' error fired by cancelling the previous utterance)
    // must never advance the new scene.
    const stale = () => cancelled || !playing || token !== sceneToken;
    const safeAdvance = () => {
      if (advanced || stale()) return;
      advanced = true;
      if (sceneIdx < video.scenes.length - 1) renderScene(sceneIdx + 1, true);
      else complete();
    };
    const startTimer = (withSpeech: boolean) => {
      if (stale()) return;
      sceneStartedAt = Date.now();
      if (activeProgressTimer !== null) clearInterval(activeProgressTimer);
      activeProgressTimer = window.setInterval(() => {
        if (stale()) return;
        setPct(Math.min(1, (Date.now() - sceneStartedAt) / durationMs));
      }, 120);
      if (withSpeech && voiceOn) {
        activeTimer = window.setTimeout(safeAdvance, durationMs + 6000);
        const spokeAt = Date.now();
        const spoke = speakWithWebSpeech(
          bi(sc.narration),
          speed(),
          () => {
            if (activeTimer !== null) clearTimeout(activeTimer);
            const elapsed = Date.now() - spokeAt;
            // Speech that "ends" almost instantly means TTS is unavailable (no voices / blocked):
            // keep the visual timeline instead of racing through the scenes.
            const wait = elapsed < 1500 ? durationMs - elapsed : Math.max(500, durationMs * 0.5 - elapsed);
            activeTimer = window.setTimeout(safeAdvance, Math.max(500, wait));
          },
          stale
        );
        if (!spoke) {
          if (activeTimer !== null) clearTimeout(activeTimer);
          activeTimer = window.setTimeout(safeAdvance, durationMs);
        }
      } else {
        activeTimer = window.setTimeout(safeAdvance, durationMs);
      }
    };

    if (autoSpeak && voiceOn && useRecorded) {
      const audio = new Audio(resolveMediaUrl(`/academy-audio/${video.id}-${sceneIdx}-${lang}.m4a?v=bailian267`));
      audio.playbackRate = speed();
      activeAudio = audio;
      let fellBack = false;
      const fallback = () => {
        if (fellBack || stale() || activeAudio !== audio) return;
        fellBack = true;
        try {
          audio.pause();
          audio.src = '';
        } catch {}
        activeAudio = null;
        startTimer(true);
      };
      audio.ontimeupdate = () => {
        if (stale() || activeAudio !== audio) return;
        if (audio.duration && Number.isFinite(audio.duration) && audio.duration > 0) setPct(Math.min(1, audio.currentTime / audio.duration));
      };
      audio.onended = () => {
        if (stale() || activeAudio !== audio) return;
        setPct(1);
        activeTimer = window.setTimeout(safeAdvance, 450);
      };
      audio.onerror = fallback;
      audio.play().catch(fallback);
    } else {
      startTimer(autoSpeak);
    }
  };

  function start() {
    started = true;
    playing = true;
    renderScene(0, true);
  }

  const togglePlay = () => {
    if (!started) {
      start();
      return;
    }
    if (finished) {
      finished = false;
      playing = true;
      renderScene(0, true);
      return;
    }
    playing = !playing;
    syncPlayBtn();
    if (!playing) {
      if (activeAudio && !activeAudio.ended) {
        try {
          activeAudio.pause();
        } catch {}
        if (activeProgressTimer !== null) clearInterval(activeProgressTimer);
      } else {
        stopVideoNarration();
      }
    } else if (activeAudio && activeAudio.paused && !activeAudio.ended && voiceOn) {
      activeAudio.playbackRate = speed();
      activeAudio.play().catch(() => renderScene(sceneIdx, true));
    } else {
      renderScene(sceneIdx, true);
    }
  };

  const jump = (idx: number) => {
    started = true;
    finished = false;
    playing = true;
    renderScene(idx, true);
  };
  const prev = () => jump(Math.max(0, sceneIdx - 1));
  const next = () => jump(Math.min(video.scenes.length - 1, sceneIdx + 1));
  const toggleVoice = () => {
    voiceOn = !voiceOn;
    voiceBtn.textContent = voiceOn ? '🔊' : '🔇';
    voiceBtn.classList.toggle('is-off', !voiceOn);
    if (started && !finished && playing) renderScene(sceneIdx, voiceOn);
  };

  playBtn.addEventListener('click', togglePlay);
  q<HTMLButtonElement>('prev').addEventListener('click', prev);
  q<HTMLButtonElement>('next').addEventListener('click', next);
  voiceBtn.addEventListener('click', toggleVoice);
  speedBtn.addEventListener('click', () => {
    speedIdx = (speedIdx + 1) % PLAYBACK_SPEEDS.length;
    speedBtn.textContent = PLAYBACK_SPEEDS[speedIdx].label;
    if (activeAudio) activeAudio.playbackRate = speed();
  });
  subsBtn.addEventListener('click', () => {
    bilingualSubs = !bilingualSubs;
    subsBtn.classList.toggle('is-on', bilingualSubs);
    renderSubtitle();
  });
  fsBtn.addEventListener('click', toggleFullscreen);
  host.querySelectorAll<HTMLButtonElement>('.acx-dot').forEach((d) => {
    d.addEventListener('click', () => jump(Number(d.dataset.scene || 0)));
  });
  stageEl.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('button')) return;
    togglePlay();
  });

  if (opts.autoplay) start();
  else showPoster();

  return {
    destroy: () => {
      cancelled = true;
      document.removeEventListener('fullscreenchange', onNativeFsChange);
      document.removeEventListener('webkitfullscreenchange', onNativeFsChange);
      setPlayerFullscreen(false);
      stopVideoNarration();
      host.innerHTML = '';
    },
    togglePlay,
    prev,
    next,
    toggleVoice,
    toggleFullscreen,
    isFullscreen: () => isPlayerFs,
  };
}

/** Keyboard shortcuts shared by every overlay that hosts a player. */
function playerKeyHandler(getPlayer: () => PlayerHandle | null, close: () => void) {
  return (e: KeyboardEvent) => {
    const el = e.target as HTMLElement | null;
    const tag = el?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || el?.isContentEditable) return;
    const p = getPlayer();
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (p?.isFullscreen?.()) {
        p.toggleFullscreen?.();
      } else {
        close();
      }
      return;
    }
    if (!p) return;
    if (e.key === 'f' || e.key === 'F') {
      e.preventDefault();
      p.toggleFullscreen?.();
      return;
    }
    if ((e.code === 'Space' || e.key === ' ') && tag !== 'BUTTON') {
      e.preventDefault();
      p.togglePlay();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      p.prev();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      p.next();
    } else if (e.key === 'm' || e.key === 'M') {
      e.preventDefault();
      p.toggleVoice();
    }
  };
}

export function openMicroVideoPlayer(videoId: string, onComplete?: () => void, onGoPractice?: () => void) {
  const video = MICRO_VIDEOS.find((v) => v.id === videoId);
  if (!video) return;
  ensureAcademyStyles();
  document.getElementById('dt-video-modal')?.remove();
  const idx = MICRO_VIDEOS.findIndex((v) => v.id === video.id);
  const nextVideo = idx >= 0 && idx < MICRO_VIDEOS.length - 1 ? MICRO_VIDEOS[idx + 1] : null;

  const overlay = document.createElement('div');
  overlay.id = 'dt-video-modal';
  overlay.className = 'acx-backdrop is-dark';
  overlay.style.zIndex = String(Z_MODAL + 50);
  overlay.innerHTML = `
    <div class="acx-vdialog" role="dialog" aria-modal="true" aria-label="${esc(bi(video.title))}">
      <div class="acx-vhead">
        <div>
          <span class="acx-vcat">${esc(bi(video.category))} · ${esc(fmtDuration(videoTotalSeconds(video)))}</span>
          <h3>${esc(bi(video.title))}</h3>
        </div>
        <button type="button" class="acx-x is-light" data-r="close" aria-label="${t('关闭', 'Close')}">✕</button>
      </div>
      <div data-r="host"></div>
      <div class="acx-vfoot">${t('Space 播放/暂停 · ← → 切换镜头 · M 旁白 · Esc 关闭', 'Space play/pause · ← → scenes · M narration · Esc close')}</div>
    </div>`;
  document.body.appendChild(overlay);

  let player: PlayerHandle | null = null;
  const close = () => {
    window.removeEventListener('keydown', onKey, true);
    player?.destroy();
    player = null;
    overlay.remove();
  };
  const onKey = playerKeyHandler(() => player, close);
  window.addEventListener('keydown', onKey, true);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
  overlay.querySelector('[data-r="close"]')?.addEventListener('click', close);

  player = mountVideoPlayer(overlay.querySelector('[data-r="host"]') as HTMLElement, video, {
    autoplay: true,
    nextVideo,
    onNextVideo: (nv) => {
      close();
      openMicroVideoPlayer(nv.id, onComplete, onGoPractice);
    },
    onPractice: onGoPractice
      ? () => {
          close();
          onGoPractice();
        }
      : undefined,
    onComplete,
  });
}

// ---------------------------------------------------------------------------
// Embeddable concept API (learn inside the workflow)
// ---------------------------------------------------------------------------
export function getAcademyConceptsForStep(stepIndex: number): { id: string; title: string; summary: string }[] {
  return conceptsForStep(stepIndex).map((c) => ({ id: c.id, title: bi(c.short), summary: bi(c.summary) }));
}

export function renderAcademyConceptChipsHtml(stepIndex: number, max?: number): string {
  ensureAcademyStyles();
  const list = conceptsForStep(stepIndex);
  if (!list.length) return '';
  const step = ACADEMY_STEPS[stepIndex];
  const limit = typeof max === 'number' && max > 0 ? Math.min(max, list.length) : list.length;
  const shown = list.slice(0, limit);
  const rest = list.slice(limit);
  const style = `--acx-acc:${step.accent};--acx-acc-bg:${step.accent}12;--acx-acc-bd:${step.accent}38`;
  const chips = shown
    .map(
      (c) =>
        `<button type="button" class="acx-chip" data-academy-concept="${esc(c.id)}" style="${style}" title="${esc(bi(c.summary))}">📘 ${esc(bi(c.short))} <span class="acx-chip-arrow" aria-hidden="true">▸</span></button>`
    )
    .join('');
  const more = rest.length
    ? `<span class="acx-more-wrap">
        <button type="button" class="acx-chip is-more" data-academy-more="1" style="${style}" aria-expanded="false" title="${t(`展开其余 ${rest.length} 个学习视频`, `Show ${rest.length} more learning videos`)}">+${rest.length}</button>
        <div class="acx-more-menu" hidden>
          <div class="acx-more-menu-head">${t(`更多本步学习视频（${rest.length}）`, `More Videos for This Step (${rest.length})`)}</div>
          ${rest
            .map(
              (c) =>
                `<button type="button" class="acx-more-item" data-academy-concept="${esc(c.id)}">
                  <span class="acx-more-item-icon">${c.icon}</span>
                  <span class="acx-more-item-body">
                    <strong>${esc(bi(c.short))}</strong>
                    <small>${esc(bi(c.summary))}</small>
                  </span>
                  <span class="acx-more-item-play" aria-hidden="true">▶</span>
                </button>`
            )
            .join('')}
        </div>
      </span>`
    : '';
  return `<span class="acx-chips" aria-label="${t('本步学习卡', 'Learn this step')}">${chips}${more}</span>`;
}

export function bindAcademyConceptChips(root: HTMLElement): void {
  if (!root) return;
  const closeAllMoreMenus = () => {
    document.querySelectorAll<HTMLElement>('.acx-more-menu').forEach((m) => {
      m.hidden = true;
      const btn = m.parentElement?.querySelector<HTMLButtonElement>('[data-academy-more]');
      if (btn) btn.setAttribute('aria-expanded', 'false');
    });
  };
  if (!(window as unknown as { __acxMoreMenuBound?: boolean }).__acxMoreMenuBound) {
    (window as unknown as { __acxMoreMenuBound?: boolean }).__acxMoreMenuBound = true;
    document.addEventListener('pointerdown', (ev) => {
      if (ev.target instanceof Node) {
        const openWrap = (ev.target as HTMLElement).closest?.('.acx-more-wrap');
        if (openWrap) return;
      }
      closeAllMoreMenus();
    }, true);
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') closeAllMoreMenus();
    });
  }
  root.querySelectorAll<HTMLButtonElement>('[data-academy-more]').forEach((btn) => {
    if (btn.dataset.acxBound === '1') return;
    btn.dataset.acxBound = '1';
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const menu = btn.parentElement?.querySelector<HTMLElement>('.acx-more-menu');
      if (!menu) return;
      const willOpen = menu.hidden;
      closeAllMoreMenus();
      menu.hidden = !willOpen;
      btn.setAttribute('aria-expanded', String(willOpen));
    });
  });
  root.querySelectorAll<HTMLElement>('[data-academy-concept]').forEach((el) => {
    if (el.dataset.acxBound === '1') return;
    el.dataset.acxBound = '1';
    el.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      closeAllMoreMenus();
      const id = el.dataset.academyConcept;
      if (id) openAcademyConcept(id);
    });
  });
}

export function openAcademyConcept(conceptId: string): void {
  openConceptModal(conceptId, {});
}

interface ConceptModalOptions {
  onPracticeStep?: (stepIdx: number) => void;
  onChange?: () => void;
  autoplay?: boolean;
}

function conceptBodyHtml(c: AcademyConcept, learned: boolean): string {
  const step = ACADEMY_STEPS[c.stepIndex];
  return `
    <div class="acx-cm-title">
      <span class="acx-cm-icon" style="background:${step.accent}14">${c.icon}</span>
      <div>
        <h2>${esc(bi(c.name))}</h2>
        ${c.origin ? `<p class="acx-cm-origin">${esc(bi(c.origin))}</p>` : ''}
      </div>
      ${learned ? `<span class="acx-badge-ok">✓ ${t('已学会', 'Learned')}</span>` : ''}
    </div>
    <p class="acx-cm-def">${esc(bi(c.summary))}</p>
    <div class="acx-cm-meta">
      <div><span>🕐 ${t('什么时候用', 'When to use')}</span><p>${esc(bi(c.whenToUse))}</p></div>
      <div><span>⏱ ${t('时间盒', 'Time box')}</span><p><strong>${esc(bi(c.timeBox))}</strong></p></div>
    </div>
    <h3 class="acx-cm-h">${t(`怎么做 · ${c.steps.length} 步`, `How · ${c.steps.length} steps`)}</h3>
    <ol class="acx-cm-steps">
      ${c.steps.map((s, i) => `<li><b style="background:${step.accent}">${i + 1}</b><div><strong>${esc(bi(s.t))}</strong><span>${esc(bi(s.d))}</span></div></li>`).join('')}
    </ol>
    <h3 class="acx-cm-h">${t('学生案例 · 午高峰食堂', 'Student example · Lunch-rush canteen')}</h3>
    <div class="acx-cm-example">${esc(bi(c.example))}</div>
    <h3 class="acx-cm-h">${t('常见错误', 'Common mistakes')}</h3>
    <ul class="acx-cm-mistakes">${c.mistakes.map((m) => `<li><i>✕</i><span>${esc(bi(m))}</span></li>`).join('')}</ul>
    ${c.tip ? `<div class="acx-cm-tip">💡 <strong>${t('教授提示：', 'Professor’s tip: ')}</strong>${esc(bi(c.tip))}</div>` : ''}`;
}

function openConceptModal(conceptId: string, opts: ConceptModalOptions): void {
  const first = findConcept(conceptId);
  if (!first) return;
  ensureAcademyStyles();
  document.getElementById('acx-concept-modal')?.remove();

  let concept: AcademyConcept = first;
  let player: PlayerHandle | null = null;
  const prevFocus = document.activeElement as HTMLElement | null;

  const overlay = document.createElement('div');
  overlay.id = 'acx-concept-modal';
  overlay.className = 'acx-backdrop';
  overlay.style.zIndex = String(Z_MODAL);
  overlay.innerHTML = `<div class="acx-cm" role="dialog" aria-modal="true"></div>`;
  document.body.appendChild(overlay);
  const dialog = overlay.querySelector('.acx-cm') as HTMLElement;

  const close = () => {
    window.removeEventListener('keydown', onKey, true);
    player?.destroy();
    player = null;
    overlay.remove();
    opts.onChange?.();
    if (prevFocus && document.contains(prevFocus)) prevFocus.focus({ preventScroll: true });
  };
  const onKey = playerKeyHandler(() => player, close);
  window.addEventListener('keydown', onKey, true);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });

  const render = (autoplay: boolean) => {
    player?.destroy();
    player = null;
    const step = ACADEMY_STEPS[concept.stepIndex];
    const siblings = conceptsForStep(concept.stepIndex);
    const pos = siblings.findIndex((s) => s.id === concept.id);
    const prevC = pos > 0 ? siblings[pos - 1] : null;
    const nextC = pos < siblings.length - 1 ? siblings[pos + 1] : null;
    const learned = loadLearnProgress();
    const video = videoForConcept(concept);
    dialog.setAttribute('aria-label', bi(concept.name));
    dialog.style.setProperty('--acx-acc', step.accent);
    dialog.innerHTML = `
      <header class="acx-cm-head">
        <span class="acx-step-pill" style="background:${step.accent}">${esc(stepLabel(concept.stepIndex))}</span>
        <nav class="acx-cm-tabs" aria-label="${t('本步工具', 'Tools in this step')}">
          ${siblings
            .map(
              (s) =>
                `<button type="button" class="acx-cm-tab ${s.id === concept.id ? 'is-on' : ''}" data-cm-go="${s.id}">${s.icon} ${esc(bi(s.short))}${learned.has(s.id) ? ' <i>✓</i>' : ''}</button>`
            )
            .join('')}
        </nav>
        <button type="button" class="acx-x" data-r="close" aria-label="${t('关闭', 'Close')}">✕</button>
      </header>
      <div class="acx-cm-body">
        <div class="acx-cm-player" data-r="player"></div>
        ${conceptBodyHtml(concept, learned.has(concept.id))}
      </div>
      <footer class="acx-cm-foot">
        <button type="button" class="acx-btn-ghost" data-cm-go="${prevC ? prevC.id : ''}" ${prevC ? '' : 'disabled'}>← ${prevC ? esc(bi(prevC.short)) : t('上一个', 'Previous')}</button>
        <div class="acx-cm-foot-mid">
          <button type="button" class="acx-btn-ghost" data-r="copy">📋 ${t('复制引导话术', 'Copy guide')}</button>
          <button type="button" class="acx-btn-ghost ${learned.has(concept.id) ? 'is-done' : ''}" data-r="learned">${learned.has(concept.id) ? `✓ ${t('已学会', 'Learned')}` : t('✓ 标记已学会', '✓ Mark learned')}</button>
          ${opts.onPracticeStep ? `<button type="button" class="acx-btn-primary" data-r="practice">🎯 ${t(`去第 ${step.num} 步实践`, `Practice in Step ${step.num}`)}</button>` : ''}
        </div>
        <button type="button" class="acx-btn-ghost" data-cm-go="${nextC ? nextC.id : ''}" ${nextC ? '' : 'disabled'}>${nextC ? esc(bi(nextC.short)) : t('下一个', 'Next')} →</button>
      </footer>`;

    const playerHost = dialog.querySelector('[data-r="player"]') as HTMLElement;
    if (video) {
      const nextVideo = nextC ? videoForConcept(nextC) || null : null;
      player = mountVideoPlayer(playerHost, video, {
        autoplay,
        compact: true,
        nextVideo,
        onNextVideo: () => {
          if (nextC) {
            concept = nextC;
            render(true);
          }
        },
        onComplete: () => {
          dialog.querySelectorAll<HTMLElement>(`[data-cm-go="${concept.id}"].acx-cm-tab`).forEach((tab) => {
            if (!tab.querySelector('i')) tab.insertAdjacentHTML('beforeend', ' <i>✓</i>');
          });
          const lb = dialog.querySelector('[data-r="learned"]') as HTMLButtonElement | null;
          if (lb) {
            lb.classList.add('is-done');
            lb.textContent = `✓ ${t('已学会', 'Learned')}`;
          }
        },
      });
    } else {
      playerHost.remove();
    }

    dialog.querySelector('[data-r="close"]')?.addEventListener('click', close);
    dialog.querySelectorAll<HTMLButtonElement>('[data-cm-go]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.cmGo;
        const c = id ? findConcept(id) : undefined;
        if (!c || c.id === concept.id) return;
        concept = c;
        render(false);
        (dialog.querySelector('.acx-cm-body') as HTMLElement | null)?.scrollTo({ top: 0 });
      });
    });
    dialog.querySelector('[data-r="learned"]')?.addEventListener('click', () => {
      markLearned(concept.id);
      render(false);
    });
    dialog.querySelector('[data-r="copy"]')?.addEventListener('click', (e) => {
      const btn = e.currentTarget as HTMLButtonElement;
      void copyTextToClipboard(buildFacilitationPrompt(concept)).then((ok) => {
        if (!ok) return;
        btn.textContent = `✓ ${t('已复制', 'Copied')}`;
        window.setTimeout(() => {
          btn.textContent = `📋 ${t('复制引导话术', 'Copy guide')}`;
        }, 1600);
      });
    });
    dialog.querySelector('[data-r="practice"]')?.addEventListener('click', () => {
      const idx = concept.stepIndex;
      close();
      opts.onPracticeStep?.(idx);
    });
  };

  render(Boolean(opts.autoplay));
  (dialog.querySelector('[data-r="close"]') as HTMLButtonElement | null)?.focus({ preventScroll: true });
}

// ---------------------------------------------------------------------------
// In-step guide modal (called from main.ts with the current step index)
// ---------------------------------------------------------------------------
export function openStepMethodModal(stepIndex: number, onOpenAcademy: () => void) {
  ensureAcademyStyles();
  document.getElementById('dt-step-method-modal')?.remove();
  const step = ACADEMY_STEPS[stepIndex];
  if (!step) {
    onOpenAcademy();
    return;
  }
  const tools = conceptsForStep(stepIndex);
  const learned = loadLearnProgress();

  const overlay = document.createElement('div');
  overlay.id = 'dt-step-method-modal';
  overlay.className = 'acx-backdrop';
  overlay.style.zIndex = String(Z_MODAL);
  overlay.innerHTML = `
    <div class="acx-sm" role="dialog" aria-modal="true" aria-label="${esc(stepLabel(stepIndex))}" style="--acx-acc:${step.accent}">
      <header class="acx-sm-head" style="background:linear-gradient(135deg, ${step.accentDark}, ${step.accent})">
        <div>
          <span class="acx-sm-kicker">${t(`第 ${step.num} 步 · 边做边学`, `Step ${step.num} · Learn as you go`)}</span>
          <h2>${esc(bi(step.name))} · ${esc(bi(step.question))}</h2>
          <p>${esc(bi(step.goal))}</p>
        </div>
        <button type="button" class="acx-x is-light" data-r="close" aria-label="${t('关闭', 'Close')}">✕</button>
      </header>
      <div class="acx-sm-body">
        <div class="acx-sm-out">📦 ${t('本步产出：', 'Output: ')}<strong>${esc(bi(step.outputs))}</strong></div>
        <div class="acx-sm-list">
          ${tools
            .map((c) => {
              const v = videoForConcept(c);
              return `<button type="button" class="acx-sm-item" data-open="${c.id}">
                <span class="acx-sm-icon" style="background:${step.accent}14">${c.icon}</span>
                <span class="acx-sm-txt"><strong>${esc(bi(c.short))}${learned.has(c.id) ? ' <i class="acx-ok">✓</i>' : ''}</strong><small>${esc(bi(c.summary))}</small></span>
                <span class="acx-sm-play">▶ ${v ? fmtDuration(videoTotalSeconds(v)) : ''}</span>
              </button>`;
            })
            .join('')}
        </div>
      </div>
      <footer class="acx-sm-foot">
        <span>${t('每个工具 = 1 支约 1 分钟短视频 + 图文步骤', 'Each tool = one ~1-min video + steps')}</span>
        <button type="button" class="acx-btn-ghost" data-r="hub">📚 ${t('打开完整学习中心', 'Open Learning Center')} →</button>
      </footer>
    </div>`;
  document.body.appendChild(overlay);

  const close = () => {
    window.removeEventListener('keydown', onKey, true);
    overlay.remove();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  };
  window.addEventListener('keydown', onKey, true);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
  overlay.querySelector('[data-r="close"]')?.addEventListener('click', close);
  overlay.querySelector('[data-r="hub"]')?.addEventListener('click', () => {
    close();
    onOpenAcademy();
  });
  overlay.querySelectorAll<HTMLButtonElement>('[data-open]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.open;
      close();
      if (id) openConceptModal(id, { autoplay: true });
    });
  });
}

// ---------------------------------------------------------------------------
// Double Diamond explorer data (basics tab)
// ---------------------------------------------------------------------------
interface DiamondPhaseInfo {
  label: BiText;
  mode: BiText;
  accent: string;
  goal: BiText;
  aidtStep: BiText;
  practiceStepIdx: number;
  deliverable: BiText;
  tip: BiText;
}

const DOUBLE_DIAMOND_PHASES: DiamondPhaseInfo[] = [
  {
    label: { zh: '01 Discover 发现 · 发散', en: '01 Discover · Diverge' },
    mode: { zh: '问题空间 · 发散探索', en: 'Problem space · Diverge' },
    accent: '#b83a3a',
    goal: {
      zh: '暂缓预设，通过桌面研究、实地观察与访谈收集一手故事、行为与情绪痛点。',
      en: 'Suspend assumptions; gather stories, behaviors and pain points through desk research, observation and interviews.',
    },
    aidtStep: { zh: '第 01 步 理解 · 第 02 步 共情', en: 'Step 01 Understand · Step 02 Empathize' },
    practiceStepIdx: 0,
    deliverable: { zh: '设计命题卡、访谈提纲、用户发现卡、共情图', en: 'Proposition card, interview guide, discovery cards, empathy maps' },
    tip: { zh: '多问“最近一次发生时是什么情景？”，少问“你喜不喜欢这个功能？”。', en: 'Ask “Tell me about the last time…” instead of “Would you like this feature?”' },
  },
  {
    label: { zh: '02 Define 定义 · 收敛', en: '02 Define · Converge' },
    mode: { zh: '问题空间 · 收敛聚焦', en: 'Problem space · Converge' },
    accent: '#c2410c',
    goal: {
      zh: '把调研碎片综合为用户画像与洞察，收敛为一句 POV 和一条“刚刚好”的 HMW。',
      en: 'Synthesize research into personas and insights, converging on a POV and a well-scoped HMW.',
    },
    aidtStep: { zh: '第 03 步 定义', en: 'Step 03 Define' },
    practiceStepIdx: 2,
    deliverable: { zh: '用户画像卡、洞察句、POV、HMW 问题卡', en: 'Persona cards, insights, POV, HMW card' },
    tip: { zh: '这是双钻的“中点”——问题定偏了，后面做得再精美也会南辕北辙。', en: 'This is the pivot—solve the wrong problem and polish won’t save you.' },
  },
  {
    label: { zh: '03 Develop 开发 · 发散', en: '03 Develop · Diverge' },
    mode: { zh: '方案空间 · 发散共创', en: 'Solution space · Diverge' },
    accent: '#0a7a61',
    goal: {
      zh: '围绕 HMW 暂缓评判，用 Crazy 8s、头脑风暴、SCAMPER 产出大量方案，再做成低保真原型。',
      en: 'Defer judgment around the HMW: Crazy 8s, brainstorming and SCAMPER, then low-fi prototypes.',
    },
    aidtStep: { zh: '第 04 步 创意 · 第 05 步 原型', en: 'Step 04 Ideate · Step 05 Prototype' },
    practiceStepIdx: 3,
    deliverable: { zh: 'Crazy 8s 草图、便利贴墙、Top 3 方案、故事板 / 原型', en: 'Crazy 8s sheets, sticky wall, Top 3, storyboard / prototypes' },
    tip: { zh: '先追求数量，用“是的，而且……”接住队友的疯狂点子。', en: 'Go for quantity—build on wild ideas with “Yes, and…”.' },
  },
  {
    label: { zh: '04 Deliver 交付 · 收敛', en: '04 Deliver · Converge' },
    mode: { zh: '方案空间 · 收敛验证', en: 'Solution space · Converge' },
    accent: '#1d4ed8',
    goal: {
      zh: '把原型交给真实用户测试，用四象限记录反馈，排出迭代优先级并沉淀为报告。',
      en: 'Test prototypes with real users, capture 4-quadrant feedback, prioritize iterations and write the report.',
    },
    aidtStep: { zh: '第 06 步 测试 · 最终报告', en: 'Step 06 Test · Final report' },
    practiceStepIdx: 5,
    deliverable: { zh: '测试清单、四象限反馈表、Top 3 改进项、项目报告', en: 'Test checklist, feedback grid, Top 3 fixes, project report' },
    tip: { zh: '测试时管住想解释的嘴——用户犹豫、皱眉的地方，就是迭代线索。', en: 'Don’t explain—every pause or frown is an iteration clue.' },
  },
];

// ---------------------------------------------------------------------------
// Full Learning Center page (page === 9)
// ---------------------------------------------------------------------------
export function renderAcademyPage(
  container: HTMLElement,
  opts: { onPracticeStep: (stepIdx: number) => void; onBackToLobby: () => void }
) {
  ensureAcademyStyles();
  const learned = loadLearnProgress();
  const totalItems = getTotalCurriculumCount();
  const learnedCount = learnedCurriculumCount(learned);
  const pct = Math.min(100, Math.round((learnedCount / Math.max(1, totalItems)) * 100));
  const en = isEn();
  const rerender = () => renderAcademyPage(container, opts);

  const stepDone = (i: number) => conceptsForStep(i).filter((c) => learned.has(c.id)).length;

  const conceptCard = (c: AcademyConcept) => {
    const step = ACADEMY_STEPS[c.stepIndex];
    const v = videoForConcept(c);
    const done = learned.has(c.id);
    return `<button type="button" class="acx-card ${done ? 'is-done' : ''}" data-acx-open="${c.id}" style="--acx-acc:${step.accent}">
      <span class="acx-card-thumb" style="background:${v ? v.coverBg : step.accent}">
        ${v ? v.coverSvg : ''}
        <span class="acx-card-play">▶</span>
        ${v ? `<span class="acx-card-dur">${fmtDuration(videoTotalSeconds(v))}</span>` : ''}
      </span>
      <span class="acx-card-body">
        <span class="acx-card-top"><span class="acx-card-icon">${c.icon}</span><strong>${esc(bi(c.short))}</strong>${done ? `<span class="acx-badge-ok">✓</span>` : ''}</span>
        <span class="acx-card-sum">${esc(bi(c.summary))}</span>
        <span class="acx-card-meta">⏱ ${esc(bi(c.timeBox))} · ${t(`${c.steps.length} 步`, `${c.steps.length} steps`)}</span>
      </span>
    </button>`;
  };

  const videoCard = (v: MicroVideoItem) => {
    const done = learned.has(v.id) || (v.conceptId ? learned.has(v.conceptId) : false);
    return `<button type="button" class="acx-vcard ${done ? 'is-done' : ''}" ${v.conceptId ? `data-acx-open="${v.conceptId}" data-acx-autoplay="1"` : `data-acx-video="${v.id}"`}>
      <span class="acx-card-thumb" style="background:${v.coverBg}">${v.coverSvg}<span class="acx-card-play">▶</span><span class="acx-card-dur">${fmtDuration(videoTotalSeconds(v))}</span></span>
      <span class="acx-vcard-t">${esc(bi(v.title))}</span>
      <span class="acx-vcard-c">${esc(bi(v.category))}${done ? ` · <b class="acx-ok">✓ ${t('已学', 'Done')}</b>` : ''}</span>
    </button>`;
  };

  // ---- Tab bodies ----
  const overviewHtml = () => `
    <section class="acx-sec">
      <div class="acx-sec-head"><h2>${t('六步地图：每一步用什么工具？', 'The six-step map: which tool for which step?')}</h2><p>${t('点任意工具，看 1 分钟短视频与图文步骤；点步骤卡进入该步完整工具箱。', 'Tap any tool for a 1-minute video and steps; tap a step to open its full toolbox.')}</p></div>
      <div class="acx-map">
        ${ACADEMY_STEPS.map((s) => {
          const tools = conceptsForStep(s.index);
          const d = stepDone(s.index);
          return `<article class="acx-map-card" style="--acx-acc:${s.accent}">
            <button type="button" class="acx-map-head" data-acx-tab="step-${s.index}">
              <span class="acx-map-num">${s.num}</span>
              <span class="acx-map-name"><strong>${esc(bi(s.name))}</strong><small>${esc(bi(s.question))}</small></span>
              <span class="acx-map-go">→</span>
            </button>
            <div class="acx-map-tools">
              ${tools.map((c) => `<button type="button" class="acx-map-tool ${learned.has(c.id) ? 'is-done' : ''}" data-acx-open="${c.id}">${c.icon} ${esc(bi(c.short))}</button>`).join('')}
            </div>
            <div class="acx-map-foot"><span class="acx-mini-bar"><i style="width:${Math.round((d / Math.max(1, tools.length)) * 100)}%"></i></span><span>${d}/${tools.length}</span></div>
          </article>`;
        }).join('')}
      </div>
      <p class="acx-map-note">📄 ${t('完成第 06 步后，AIDT 会把六步成果整合成一份图文项目报告（最终报告）。', 'After Step 06, AIDT compiles all six steps into an illustrated project report (final step).')}</p>
    </section>
    <section class="acx-sec">
      <div class="acx-sec-head"><h2>${t('第一次来？先看这 3 支基础短视频', 'New here? Start with 3 basics')}</h2></div>
      <div class="acx-vgrid">${FOUNDATION_VIDEOS.filter((v) => v.id !== 'vid-interview').map(videoCard).join('')}</div>
    </section>`;

  const stepHtml = (i: number) => {
    const s = ACADEMY_STEPS[i];
    const tools = conceptsForStep(i);
    const extra = FOUNDATION_VIDEOS.filter((v) => v.stepIndex === i);
    return `
      <section class="acx-step-head" style="--acx-acc:${s.accent};background:linear-gradient(135deg, ${s.accentDark} 0%, ${s.accent} 100%)">
        <div class="acx-step-head-main">
          <span class="acx-step-kicker">${t(`第 ${s.num} 步`, `Step ${s.num}`)} · ${esc(bi(s.mode))}</span>
          <h2>${esc(bi(s.name))}<span>${en ? '' : ` ${s.enName}`}</span></h2>
          <p class="acx-step-q">${esc(bi(s.question))}</p>
          <p class="acx-step-goal">${esc(bi(s.goal))}</p>
          <div class="acx-step-out">📦 ${t('AIDT 本步产出：', 'AIDT output: ')}<strong>${esc(bi(s.outputs))}</strong></div>
        </div>
        <button type="button" class="acx-btn-white" data-practice-step="${i}">${t(`去第 ${s.num} 步实践 →`, `Practice Step ${s.num} →`)}</button>
      </section>
      <div class="acx-flow" aria-label="${t('推荐使用顺序', 'Suggested order')}">
        <span>${t('推荐顺序', 'Suggested order')}</span>
        ${tools.map((c, k) => `${k ? '<i>→</i>' : ''}<button type="button" data-acx-open="${c.id}">${c.icon} ${esc(bi(c.short))}</button>`).join('')}
      </div>
      <div class="acx-grid">${tools.map(conceptCard).join('')}</div>
      ${extra.length ? `<section class="acx-sec"><div class="acx-sec-head"><h2>${t('延伸短视频', 'Bonus videos')}</h2></div><div class="acx-vgrid">${extra.map(videoCard).join('')}</div></section>` : ''}`;
  };

  const basicsHtml = () => `
    <section class="acx-sec">
      <div class="acx-sec-head"><h2>${t('🎬 基础短视频', '🎬 Foundation videos')}</h2><p>${t('历史、双钻、Mindset 与访谈技巧——每支只讲一个主题。', 'History, Double Diamond, mindsets and interviewing—one topic per video.')}</p></div>
      <div class="acx-vgrid">${FOUNDATION_VIDEOS.map(videoCard).join('')}</div>
    </section>
    <section class="acx-sec" id="dt-sec-framework">
      <div class="acx-sec-head"><h2>${t('💎 框架：d.school 五模式 → AIDT 六步', '💎 Frameworks: d.school 5 modes → AIDT 6 steps')}</h2><p>${t('AIDT 在 d.school 五模式前加了“理解”（与 HPI 六步模型一致），最后用报告沉淀成果。', 'AIDT adds “Understand” before the five d.school modes (as in the HPI six-step model) and ends with a report.')}</p></div>
      <div class="dt-diagram-card"><div class="dt-svg-box">${FRAMEWORK_MAP_SVG(en)}</div></div>
      <div class="dt-diagram-card" style="margin-top:14px">
        <h4>${t('英国设计委员会 · 双钻模型（2005）', 'UK Design Council · Double Diamond (2005)')}</h4>
        <div class="dt-svg-box">${DOUBLE_DIAMOND_SVG(en)}</div>
        <div class="acx-dd-tabs" role="tablist">
          ${DOUBLE_DIAMOND_PHASES.map((p, idx) => `<button type="button" role="tab" aria-selected="${activeDiamondPhase === idx}" class="acx-dd-tab ${activeDiamondPhase === idx ? 'is-on' : ''}" style="--acx-acc:${p.accent}" data-diamond-phase="${idx}">${esc(bi(p.label))}</button>`).join('')}
        </div>
        <div id="acx-dd-detail">${diamondDetailHtml(activeDiamondPhase)}</div>
      </div>
    </section>
    <section class="acx-sec" id="dt-sec-mindset">
      <div class="acx-sec-head"><h2>${t('🧠 六大核心 Mindset', '🧠 Six core mindsets')}</h2><p>${t('工具是招式，Mindset 是内功。挑一条今天在小组里践行。', 'Tools are moves; mindsets are the craft. Practice one today.')}</p></div>
      <div class="dt-mindset-grid">
        ${MINDSET_ITEMS.map((m) => {
          const done = learned.has(m.id);
          return `<article class="dt-mindset-card ${done ? 'is-done' : ''}">
            <div class="dt-ms-top"><div class="dt-ms-icon" style="color:${m.color}">${m.iconSvg}</div><span class="dt-ms-num tabular-nums">${m.num}</span></div>
            <h4>${esc(bi(m.title))}</h4>
            <div class="dt-ms-tag">${esc(bi(m.tagline))}</div>
            <p>${esc(bi(m.desc))}</p>
            ${m.badDialogue && m.goodDialogue ? `<div class="dt-dialogue-box"><div class="dt-dialogue-bad"><span class="dt-dialogue-tag">✕ ${t('常见误区', 'Avoid')}</span><p>${esc(bi(m.badDialogue))}</p></div><div class="dt-dialogue-good"><span class="dt-dialogue-tag">✓ ${t('高手这样说', 'Try')}</span><p>${esc(bi(m.goodDialogue))}</p></div></div>` : ''}
            <div class="dt-ms-footer"><button type="button" class="dt-practice-mindset-btn ${done ? 'is-done' : ''}" data-practice-mindset="${m.id}">${done ? t('✓ 今天已践行', '✓ Practiced') : t('✓ 我今天践行了', '✓ I practiced this')}</button></div>
          </article>`;
        }).join('')}
      </div>
    </section>
    <section class="acx-sec" id="dt-sec-history">
      <div class="acx-sec-head"><h2>${t('📜 设计思维发展简史（1969 — 今天）', '📜 A short history (1969 — today)')}</h2><p>${t('点击展牌标记已读。', 'Tap a plaque to mark it read.')}</p></div>
      <div class="dt-museum-timeline">
        ${HISTORY_MILESTONES.map((m) => {
          const done = learned.has(m.id);
          return `<article class="dt-museum-item ${done ? 'is-done' : ''}" data-learn-id="${m.id}" style="--era-accent:${m.accent}">
            <div class="dt-museum-rail"><div class="dt-museum-node" style="background:${m.accent};box-shadow:0 0 0 5px ${m.accent}24"><span class="tabular-nums">${esc(m.year)}</span></div></div>
            <div class="dt-museum-card">
              <div class="dt-museum-head"><div><h4>${esc(bi(m.title))}</h4><span class="dt-museum-figure">${esc(bi(m.figure))}</span></div><span class="dt-read-pill ${done ? 'is-done' : ''}">${done ? t('✓ 已读', '✓ Read') : t('标记已读', 'Mark read')}</span></div>
              <p class="dt-museum-summary">${esc(bi(m.summary))}</p>
              ${m.quote ? `<blockquote class="dt-quote-box">${esc(bi(m.quote))}</blockquote>` : ''}
              <div class="dt-museum-foot"><div class="dt-tl-impact">✦ ${esc(bi(m.impact))}</div>${m.whyNow ? `<div class="dt-why-now"><strong>💡 ${t('为什么今天仍重要：', 'Why it matters: ')}</strong>${esc(bi(m.whyNow))}</div>` : ''}</div>
            </div>
          </article>`;
        }).join('')}
      </div>
    </section>`;

  const videosHtml = () => `
    <section class="acx-sec">
      <div class="acx-sec-head"><h2>${t(`🎬 全部短视频（${MICRO_VIDEOS.length} 支）`, `🎬 All videos (${MICRO_VIDEOS.length})`)}</h2><p>${t('一支视频只讲一个概念：是什么 → 何时用 → 怎么做 → 学生案例 → 避坑。', 'One video, one concept: what → when → how → example → pitfalls.')}</p></div>
      <h3 class="acx-group-h">${t('基础', 'Basics')}</h3>
      <div class="acx-vgrid">${FOUNDATION_VIDEOS.map(videoCard).join('')}</div>
      ${ACADEMY_STEPS.map((s) => {
        const vids = conceptsForStep(s.index)
          .map((c) => videoForConcept(c))
          .filter((v): v is MicroVideoItem => Boolean(v));
        return `<h3 class="acx-group-h" style="--acx-acc:${s.accent}"><span class="acx-dotc"></span>${esc(stepLabel(s.index))}</h3><div class="acx-vgrid">${vids.map(videoCard).join('')}</div>`;
      }).join('')}
    </section>`;

  const searchHtml = () => {
    const qy = searchQuery.trim().toLowerCase();
    const hits = ACADEMY_CONCEPTS.filter((c) =>
      [c.name.zh, c.name.en, c.short.zh, c.short.en, c.summary.zh, c.summary.en, c.whenToUse.zh, c.whenToUse.en, c.origin?.zh || '', c.origin?.en || '']
        .join(' ')
        .toLowerCase()
        .includes(qy)
    );
    return `<section class="acx-sec"><div class="acx-sec-head"><h2>${t(`搜索“${esc(searchQuery)}”：${hits.length} 个工具`, `“${esc(searchQuery)}”: ${hits.length} tools`)}</h2></div>
      ${hits.length ? `<div class="acx-grid">${hits.map(conceptCard).join('')}</div>` : `<p class="acx-empty">${t('没有找到，试试“访谈”“HMW”“原型”。', 'Nothing found—try “interview”, “HMW”, “prototype”.')}</p>`}</section>`;
  };

  const tabs: Array<{ id: AcademyTab; label: string; sub?: string; accent?: string }> = [
    { id: 'overview', label: t('总览', 'Overview') },
    ...ACADEMY_STEPS.map((s) => ({
      id: `step-${s.index}` as AcademyTab,
      label: bi(s.name),
      sub: s.num,
      accent: s.accent,
    })),
    { id: 'basics', label: t('基础理论', 'Basics') },
    { id: 'videos', label: t('全部视频', 'All videos') },
  ];

  let body = '';
  if (searchQuery.trim()) body = searchHtml();
  else if (currentTab === 'overview') body = overviewHtml();
  else if (currentTab === 'basics') body = basicsHtml();
  else if (currentTab === 'videos') body = videosHtml();
  else body = stepHtml(Number(currentTab.split('-')[1]) || 0);

  container.className = `academy-wrap acx-page acx-lang-${en ? 'en' : 'zh'}`;
  container.innerHTML = `
    <header class="acx-hero">
      <div class="acx-hero-main">
        <span class="acx-kicker">${t('设计思维学习中心', 'Design Thinking Learning Center')}</span>
        <h1>${t('六步学会设计思维', 'Learn design thinking in six steps')}</h1>
        <p>${t(`${ACADEMY_CONCEPTS.length} 个工作坊工具，每个配一支约 1 分钟的短视频：是什么、何时用、怎么做、学生案例、常见错误。`, `${ACADEMY_CONCEPTS.length} workshop tools, each with a ~1-minute video: what, when, how, a student example and common mistakes.`)}</p>
        <div class="acx-progress"><span class="acx-mini-bar is-lg"><i style="width:${pct}%"></i></span><span class="tabular-nums">${t(`已学 ${learnedCount}/${totalItems}`, `${learnedCount}/${totalItems} learned`)}</span></div>
      </div>
      <div class="acx-hero-side">
        <label class="acx-search"><span aria-hidden="true">🔍</span><input type="search" id="acx-search" value="${esc(searchQuery)}" placeholder="${t('搜索工具：HMW、访谈、原型…', 'Search tools: HMW, interview…')}" aria-label="${t('搜索工具', 'Search tools')}"/></label>
        <button type="button" class="acx-btn-primary" id="acx-go-lobby">${t('进入工作坊 →', 'Go to workshop →')}</button>
      </div>
    </header>
    <nav class="acx-tabs" role="tablist" aria-label="${t('学习中心导航', 'Learning center navigation')}">
      ${tabs
        .map((tb) => {
          const on = !searchQuery.trim() && currentTab === tb.id;
          if (tb.sub) {
            const i = Number(tb.id.split('-')[1]);
            const n = conceptsForStep(i).length;
            const d = stepDone(i);
            return `<button type="button" role="tab" aria-selected="${on}" class="acx-tab is-step ${on ? 'is-on' : ''}" data-acx-tab="${tb.id}" style="--acx-acc:${tb.accent}"><span class="acx-tab-num">${tb.sub}</span><span class="acx-tab-l">${esc(tb.label)}</span><span class="acx-tab-c">${d}/${n}</span></button>`;
          }
          return `<button type="button" role="tab" aria-selected="${on}" class="acx-tab ${on ? 'is-on' : ''}" data-acx-tab="${tb.id}">${esc(tb.label)}</button>`;
        })
        .join('')}
    </nav>
    <div class="acx-body" id="acx-body">${body}</div>`;

  // ---- Bindings ----
  container.querySelectorAll<HTMLElement>('[data-acx-tab]').forEach((el) => {
    el.addEventListener('click', () => {
      currentTab = (el.dataset.acxTab as AcademyTab) || 'overview';
      searchQuery = '';
      rerender();
      container.querySelector('.acx-tabs')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  });
  container.querySelectorAll<HTMLElement>('[data-acx-open]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = el.dataset.acxOpen;
      if (id) openConceptModal(id, { onPracticeStep: opts.onPracticeStep, onChange: rerender, autoplay: el.dataset.acxAutoplay === '1' });
    });
  });
  container.querySelectorAll<HTMLElement>('[data-acx-video]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.dataset.acxVideo;
      if (!id) return;
      const v = MICRO_VIDEOS.find((m) => m.id === id);
      openMicroVideoPlayer(id, rerender, () => {
        if (v?.stepIndex !== undefined) opts.onPracticeStep(v.stepIndex);
        else opts.onBackToLobby();
      });
    });
  });
  container.querySelectorAll<HTMLButtonElement>('[data-practice-step]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      opts.onPracticeStep(Number(btn.dataset.practiceStep || 0));
    });
  });
  container.querySelector('#acx-go-lobby')?.addEventListener('click', () => opts.onBackToLobby());

  const searchInput = container.querySelector('#acx-search') as HTMLInputElement | null;
  const bodyEl = container.querySelector('#acx-body') as HTMLElement | null;
  if (searchInput && bodyEl) {
    let timer: number | null = null;
    searchInput.addEventListener('input', () => {
      if (timer !== null) clearTimeout(timer);
      timer = window.setTimeout(() => {
        searchQuery = searchInput.value;
        const pos = searchInput.selectionStart ?? searchQuery.length;
        rerender();
        const fresh = container.querySelector('#acx-search') as HTMLInputElement | null;
        if (fresh) {
          fresh.focus();
          fresh.setSelectionRange(pos, pos);
        }
      }, 220);
    });
  }

  container.querySelectorAll<HTMLButtonElement>('[data-practice-mindset]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = btn.dataset.practiceMindset;
      if (!id) return;
      markLearned(id);
      rerender();
    });
  });
  container.querySelectorAll<HTMLElement>('[data-learn-id]').forEach((card) => {
    card.addEventListener('click', () => {
      const id = card.dataset.learnId;
      if (!id || learned.has(id)) return;
      markLearned(id);
      rerender();
    });
  });
  container.querySelectorAll<HTMLButtonElement>('[data-diamond-phase]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeDiamondPhase = Number(btn.dataset.diamondPhase || 0);
      container.querySelectorAll<HTMLButtonElement>('[data-diamond-phase]').forEach((b2, i) => {
        b2.classList.toggle('is-on', i === activeDiamondPhase);
        b2.setAttribute('aria-selected', String(i === activeDiamondPhase));
      });
      const host = container.querySelector('#acx-dd-detail') as HTMLElement | null;
      if (host) {
        host.innerHTML = diamondDetailHtml(activeDiamondPhase);
        host.querySelectorAll<HTMLButtonElement>('[data-practice-step]').forEach((b3) => {
          b3.addEventListener('click', () => opts.onPracticeStep(Number(b3.dataset.practiceStep || 0)));
        });
      }
    });
  });
}

function diamondDetailHtml(idx: number): string {
  const p = DOUBLE_DIAMOND_PHASES[idx] || DOUBLE_DIAMOND_PHASES[0];
  return `<div class="acx-dd" style="--acx-acc:${p.accent}">
    <div class="acx-dd-row"><span class="acx-dd-mode">${esc(bi(p.mode))}</span><button type="button" class="acx-btn-ghost" data-practice-step="${p.practiceStepIdx}">${t('去对应步骤实践 →', 'Practice →')}</button></div>
    <div class="acx-dd-grid">
      <div><span>🎯 ${t('目标', 'Goal')}</span><p>${esc(bi(p.goal))}</p></div>
      <div><span>🧭 ${t('对应 AIDT 步骤', 'AIDT steps')}</span><p><strong>${esc(bi(p.aidtStep))}</strong></p></div>
      <div><span>📦 ${t('关键产出', 'Deliverables')}</span><p>${esc(bi(p.deliverable))}</p></div>
      <div><span>💡 ${t('新手提示', 'Tip')}</span><p>${esc(bi(p.tip))}</p></div>
    </div>
  </div>`;
}

// Debug / integration hook: lets QA scripts and other modules reach the embeddable API at runtime.
if (typeof window !== 'undefined') {
  (window as unknown as Record<string, unknown>).aidtAcademy = {
    getAcademyConceptsForStep,
    renderAcademyConceptChipsHtml,
    openAcademyConcept,
    bindAcademyConceptChips,
    openStepMethodModal,
  };
}
