/**
 * ViewX Speech Lip-Sync Rhythm & Motion Pose Engine
 * (adapted & typed from viewx.us/avatar/{motion,speech}.js).
 *
 * Provides:
 * - User-tunable playback & expression multipliers (`speed`, `jaw`, `head`, `blink`, `pitch`)
 *   persisted locally per user without mutating the canonical server AvatarConfig.
 * - Syllable-level speech cadence estimation (`buildSpeechRhythm` + `sampleSpeechFrame`)
 *   driving real-time 3D lip-ribbon mouth opening, horizontal eyeball gaze shifts,
 *   micro-smiles, and conversational head nods — both with browser Web Speech TTS
 *   and deterministic silent rhythm fallback.
 */

export interface AvatarMotionSettings {
  readonly speed: number;
  readonly jaw: number;
  readonly head: number;
  readonly blink: number;
  readonly pitch: number;
}

export const DEFAULT_AVATAR_MOTION: AvatarMotionSettings = {
  speed: 1,
  jaw: 1,
  head: 1,
  blink: 1,
  pitch: 1,
};

export const AVATAR_MOTION_RANGES: Record<
  keyof AvatarMotionSettings,
  { readonly min: number; readonly max: number; readonly step: number; readonly zh: string; readonly en: string }
> = {
  speed: { min: 0.65, max: 1.5, step: 0.05, zh: "说话语速", en: "Speech rate" },
  jaw: { min: 0, max: 1.5, step: 0.05, zh: "嘴形开合", en: "Jaw movement" },
  head: { min: 0, max: 1.5, step: 0.05, zh: "头部动作", en: "Head movement" },
  blink: { min: 0, max: 2.0, step: 0.05, zh: "眨眼频率", en: "Blink rate" },
  pitch: { min: 0.86, max: 1.14, step: 0.02, zh: "语音音高", en: "Voice pitch" },
};

export function normalizeAvatarMotion(input?: Partial<AvatarMotionSettings> | null): AvatarMotionSettings {
  const clampKey = (key: keyof AvatarMotionSettings): number => {
    const spec = AVATAR_MOTION_RANGES[key];
    const raw = input?.[key];
    if (typeof raw !== "number" || !Number.isFinite(raw)) return DEFAULT_AVATAR_MOTION[key];
    const stepped = Math.round(raw / spec.step) * spec.step;
    return Number(Math.max(spec.min, Math.min(spec.max, stepped)).toFixed(2));
  };
  return {
    speed: clampKey("speed"),
    jaw: clampKey("jaw"),
    head: clampKey("head"),
    blink: clampKey("blink"),
    pitch: clampKey("pitch"),
  };
}

export function isDefaultAvatarMotion(motion: AvatarMotionSettings): boolean {
  return (
    motion.speed === DEFAULT_AVATAR_MOTION.speed &&
    motion.jaw === DEFAULT_AVATAR_MOTION.jaw &&
    motion.head === DEFAULT_AVATAR_MOTION.head &&
    motion.blink === DEFAULT_AVATAR_MOTION.blink &&
    motion.pitch === DEFAULT_AVATAR_MOTION.pitch
  );
}

const MOTION_STORAGE_PREFIX = "wsx.viewx.motion.v1:";

export function loadSavedAvatarMotion(userId?: string | null): AvatarMotionSettings {
  if (typeof window === "undefined") return DEFAULT_AVATAR_MOTION;
  try {
    const raw = window.localStorage.getItem(`${MOTION_STORAGE_PREFIX}${userId || "local"}`);
    if (!raw) return DEFAULT_AVATAR_MOTION;
    return normalizeAvatarMotion(JSON.parse(raw) as Partial<AvatarMotionSettings>);
  } catch {
    return DEFAULT_AVATAR_MOTION;
  }
}

export function saveAvatarMotion(userId: string | null | undefined, motion: AvatarMotionSettings): AvatarMotionSettings {
  const normalized = normalizeAvatarMotion(motion);
  if (typeof window !== "undefined") {
    try {
      const key = `${MOTION_STORAGE_PREFIX}${userId || "local"}`;
      if (isDefaultAvatarMotion(normalized)) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, JSON.stringify(normalized));
    } catch {
      // Ignore private-mode storage quota errors
    }
  }
  return normalized;
}

export interface SpeechBeat {
  readonly start: number;
  readonly end: number;
  readonly amplitude: number;
}

export interface SpeechRhythm {
  readonly beats: readonly SpeechBeat[];
  readonly duration: number;
  readonly rate: number;
}

export function buildSpeechRhythm(text: string, rate = 1): SpeechRhythm {
  const beats: SpeechBeat[] = [];
  let end = 0;
  const tokens = String(text ?? "")
    .slice(0, 1024)
    .match(/[a-z]+|[^\s]/giu) ?? [];

  for (const word of tokens) {
    const isPause = /[。！？!?；;.，,、：:…]/u.test(word);
    const syllableCount = /^[a-z]/i.test(word) ? Math.max(1, Math.ceil(word.length / 3)) : 1;
    const weight = word.codePointAt(0) ?? 65;
    for (let i = 0; i < syllableCount; i++) {
      const duration = isPause
        ? /[。！？!?.…]/u.test(word)
          ? 0.34
          : 0.18
        : 0.175 + ((weight + i) % 5) * 0.015;
      const amplitude = isPause ? 0 : 0.48 + ((weight + 3 * i) % 9) * 0.05;
      beats.push({ start: end, end: end + duration, amplitude });
      end += duration;
    }
  }
  return {
    beats,
    duration: end,
    rate: Number.isFinite(rate) && rate > 0 ? rate : 1,
  };
}

export interface SpeechFrameSignals {
  readonly mouth: number;
  readonly gazeX: number;
  readonly smile: number;
  readonly nod: number;
}

export function sampleSpeechFrame(
  rhythm: SpeechRhythm,
  elapsedSec: number,
  gesture = { smile: 0.42, gaze: 0.45, nod: 0.34 },
): SpeechFrameSignals {
  const t = Math.max(0, elapsedSec) * rhythm.rate;
  const { beats, duration } = rhythm;
  let mouth = 0;
  if (beats.length > 0 && t < duration) {
    let lo = 0;
    let hi = beats.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (t < beats[mid]!.end) hi = mid;
      else lo = mid + 1;
    }
    const beat = beats[lo]!;
    const phase = (t - beat.start) / Math.max(1e-4, beat.end - beat.start);
    mouth = beat.amplitude * Math.pow(Math.sin(Math.PI * Math.max(0, Math.min(1, phase))), 1.25);
  } else if (duration > 0) {
    mouth = (0.35 + 0.08 * Math.sin(t * 5)) * Math.pow(Math.sin((t - duration) * 13), 2);
  }

  const enter = Math.min(1, t * 5);
  const gaze = Math.sin(2.4 * t) * 0.54 + Math.sin(5.2 * t) * 0.17;
  const nod = Math.pow(Math.max(0, Math.sin(t * 3.35 + 0.2)), 5);
  return {
    mouth,
    gazeX: enter * gesture.gaze * gaze,
    smile: enter * gesture.smile * (0.68 + 0.27 * Math.sin(t * 2.7)),
    nod: enter * gesture.nod * nod * 0.075,
  };
}

export interface ComputedViewxHeadPose {
  readonly mouth: number;
  readonly blink: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly roll: number;
  readonly gazeX: number;
  readonly smile: number;
}

export function computeViewxHeadPose(
  input: {
    readonly time: number;
    readonly seed?: number;
    readonly mouth?: number;
    readonly userPitch?: number;
    readonly signals?: SpeechFrameSignals | null;
  },
  motion: AvatarMotionSettings = DEFAULT_AVATAR_MOTION,
): ComputedViewxHeadPose {
  const { time, seed = 0.37, mouth = 0, userPitch = 0, signals } = input;
  const phase = (time * motion.blink + seed) % 4.25;
  const blink =
    time > 0 && motion.blink > 0
      ? Math.max(0, 1 - Math.abs(phase - 3.45) / (0.11 * Math.max(0.35, motion.blink)))
      : 0;
  const scaledMouth = Math.min(1, mouth * motion.jaw);
  const nodOffset = signals ? signals.nod * motion.head : 0;

  return {
    mouth: scaledMouth,
    blink,
    yaw: 0.055 * Math.sin(1.15 * time) * motion.head,
    pitch: userPitch + (0.017 * Math.sin(0.86 * time) + 0.031 * scaledMouth) * motion.head + nodOffset,
    roll: 0.018 * Math.sin(time * 0.93) * motion.head,
    gazeX: signals ? signals.gazeX : Math.sin(time * 0.62) * 0.14 * motion.head,
    smile: signals ? signals.smile : 0.28 + 0.08 * Math.sin(time * 0.8),
  };
}

/**
 * Starts an audible Web Speech API voice preview (when supported) paired with
 * a guaranteed lifecycle timer so 3D lip-sync works even in muted or headless browsers.
 */
export function startAvatarSpeechAudition(opts: {
  readonly text: string;
  readonly locale: string;
  readonly motion: AvatarMotionSettings;
  readonly onStart: (rhythm: SpeechRhythm) => void;
  readonly onEnd: () => void;
}): () => void {
  const cleanText = opts.text.trim();
  if (!cleanText) return () => {};

  const rhythm = buildSpeechRhythm(cleanText, opts.motion.speed);
  let finished = false;
  let fallbackTimer: ReturnType<typeof setTimeout> | null = null;

  const finish = () => {
    if (finished) return;
    finished = true;
    if (fallbackTimer) clearTimeout(fallbackTimer);
    opts.onEnd();
  };

  opts.onStart(rhythm);
  const estimatedMs = Math.max(1200, Math.ceil((rhythm.duration / rhythm.rate) * 1000) + 260);
  fallbackTimer = setTimeout(finish, estimatedMs + 1600);

  if (typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined") {
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(cleanText);
      utterance.lang = opts.locale === "zh-CN" ? "zh-CN" : "en-US";
      utterance.rate = opts.motion.speed;
      utterance.pitch = opts.motion.pitch;
      utterance.onend = finish;
      utterance.onerror = finish;
      window.speechSynthesis.speak(utterance);
      return () => {
        window.speechSynthesis.cancel();
        finish();
      };
    } catch {
      // Fall back to deterministic silent lip-sync timer below
    }
  }

  if (fallbackTimer) clearTimeout(fallbackTimer);
  fallbackTimer = setTimeout(finish, estimatedMs);
  return finish;
}
