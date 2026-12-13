import { chat } from "@repo/contracts";
/**
 * Session-level thread title algorithm -- when to recompute, which messages to feed the model,
 * and whether to accept the new title. Pure functions, zero I/O (2026-09-16 human directive).
 *
 * Naming solely from the first message produced greeting-only titles ("hi", "what can you do?"),
 * while recomputing on every message hurts cost, latency, and sidebar stability. Three
 * independent pure gates solve this:
 *   1. `planTitleRefresh`   -- fixed monotonic checkpoint ladder (`TITLE_REFRESH_LADDER`)
 *   2. `buildTitleEvidence` -- bounded digest (first informative human msg + recent N + first agent reply)
 *   3. `shouldReplaceTitle` -- information-gain gate preventing title flicker
 *
 * Concurrency-safe persistence remains in SQL (`autoTitleThread`: `title_source <> 'user'`
 * and `auto_title_stage < $stage`).
 */

/** Current title owner; matches `chat_threads.title_source` from migration `20260916030000`. */
export type ThreadTitleSource = "default" | "auto" | "user";

/**
 * Checkpoint ladder: recompute title when cumulative human messages reach each threshold
 * (1-based `auto_title_stage`). Caps model calls at 3 per thread lifetime:
 *   - 1: immediate first title (preserves #2094 behavior)
 *   - 4: captures real intent after initial greetings
 *   - 12: one final refinement for longer sessions, then freezes for stability
 */
export const TITLE_REFRESH_LADDER: readonly number[] = [1, 4, 12];

/** Number of recent human messages included in the digest at each ladder stage. */
const RECENT_HUMAN_BY_STAGE: readonly number[] = [1, 3, 5];

/** Per-message code-point cap in the title evidence digest. */
export const EVIDENCE_PER_MESSAGE_MAX = 180;

/** Total code-point budget for the title evidence digest (drops lowest-priority items first). */
export const EVIDENCE_TOTAL_MAX = 1_200;

/** Minimum code-point gain required to replace an existing auto title when one contains the other. */
const MIN_TITLE_GAIN = 4;

export interface ThreadTitleState {
  /** Current title owner (`title_source`). */
  readonly source: ThreadTitleSource;
  /** Highest completed ladder stage (`auto_title_stage`; 0 = never auto-titled). */
  readonly stage: number;
  /** Cumulative human message count, including the message just persisted. */
  readonly humanMessageCount: number;
}

export type TitleRefreshPlan =
  | {
      readonly refresh: true;
      /** Target ladder stage (1-based), passed as `$stage` in `auto_title_stage < $stage`. */
      readonly stage: number;
      /** Number of recent human messages to include in the digest. */
      readonly recentHumanLimit: number;
    }
  | {
      readonly refresh: false;
      /** Logged reason for skipping refresh. */
      readonly reason: "user-owned" | "not-at-checkpoint" | "ladder-exhausted";
    };

/**
 * Decides whether to refresh the thread title at this turn.
 * Monotonicity (`stage > state.stage`) prevents duplicate or backward updates; short-circuiting
 * `source === "user"` avoids wasted model calls (SQL `title_source <> 'user'` remains the guard).
 */
export function planTitleRefresh(state: ThreadTitleState): TitleRefreshPlan {
  if (state.source === "user") return { refresh: false, reason: "user-owned" };

  // Find the highest reached checkpoint (ladder is ascending, so scan from the end).
  let stage = 0;
  for (let i = TITLE_REFRESH_LADDER.length - 1; i >= 0; i -= 1) {
    if (state.humanMessageCount >= (TITLE_REFRESH_LADDER[i] as number)) {
      stage = i + 1;
      break;
    }
  }
  if (stage === 0) return { refresh: false, reason: "not-at-checkpoint" };
  if (stage <= state.stage) {
    return {
      refresh: false,
      reason: state.stage >= TITLE_REFRESH_LADDER.length ? "ladder-exhausted" : "not-at-checkpoint",
    };
  }
  return {
    refresh: true,
    stage,
    recentHumanLimit: RECENT_HUMAN_BY_STAGE[stage - 1] as number,
  };
}

export interface TitleEvidenceMessage {
  readonly role: "human" | "agent";
  readonly body: string;
}

/**
 * Compresses conversation history into a fixed-budget evidence digest for title generation.
 *
 * Priority order (lowest priority dropped first when budget is tight):
 *   1. First informative human message (intent anchor)
 *   2. Last `recentHumanLimit` informative human messages
 *   3. First informative agent reply (for disambiguation; droppable)
 *
 * Low-information messages (`isLowInformation`) are excluded; returns `null` if none remain.
 */
export function buildTitleEvidence(
  messages: readonly TitleEvidenceMessage[],
  recentHumanLimit: number,
): string | null {
  const usable = messages
    .map((m, index) => ({
      index,
      role: m.role,
      text: clampCodePoints(chat.stripControlMarkers(m.body).replace(/\s+/gu, " ").trim(), EVIDENCE_PER_MESSAGE_MAX),
    }))
    .filter((m) => m.text.length > 0 && !isLowInformation(m.text));
  const humans = usable.filter((m) => m.role === "human");
  const firstAgent = usable.find((m) => m.role === "agent") ?? null;

  if (humans.length === 0) return null;

  // Collect by priority, then emit in chronological order so the model sees conversation flow.
  const picked = new Map<number, TitleEvidenceMessage>();
  const take = (index: number, role: "human" | "agent", text: string): boolean => {
    if (picked.has(index)) return true;
    const spent = Array.from(picked.values())
      .reduce((n, p) => n + Array.from(p.body).length, 0);
    if (spent + Array.from(text).length > EVIDENCE_TOTAL_MAX) return false;
    picked.set(index, { role, body: text });
    return true;
  };

  take(humans[0]!.index, "human", humans[0]!.text);
  for (const h of humans.slice(-Math.max(1, recentHumanLimit))) take(h.index, "human", h.text);
  if (firstAgent !== null) take(firstAgent.index, "agent", firstAgent.text);

  const lines = Array.from(picked.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([, m]) => `${m.role === "human" ? "用户" : "助手"}：${m.body}`);
  return lines.length === 0 ? null : lines.join("\n");
}

/**
 * Detects low-information greetings or meta-questions using normalized exact matching
 * (not substring `includes`, so "Hi, please change login timeout to 30s" is kept).
 */
export function isLowInformation(text: string): boolean {
  const normalized = text
    .toLowerCase()
    .replace(/[\p{P}\p{S}\s]+/gu, "");
  if (normalized.length === 0) return true;
  if (Array.from(normalized).length <= 1) return true;
  if (LOW_INFORMATION_PHRASES.has(normalized)) return true;
  return LOW_INFORMATION_PATTERNS.some((re) => re.test(normalized));
}

/** Closed set of greeting/meta phrases matched for exact equality after normalization. */
const LOW_INFORMATION_PHRASES: ReadonlySet<string> = new Set([
  "你好", "您好", "你好啊", "你好呀", "哈喽", "喂", "在吗", "在不在", "有人吗",
  "早上好", "晚上好", "下午好", "谢谢", "多谢", "好的", "收到", "嗯嗯", "没事了",
  "测试", "试一下", "随便聊聊", "新对话", "请检查",
  "hi", "hello", "hey", "yo", "test", "testing", "ok", "okay", "thanks", "thankyou",
  "goodmorning", "goodevening", "help",
]);

/** Meta-questions asking "who are you / what can you do" rather than stating a task. */
const LOW_INFORMATION_PATTERNS: readonly RegExp[] = [
  /^你(是谁|叫什么|能做什么|可以做什么|会做什么|会什么|有什么功能|能干什么)$/u,
  /^(介绍一下|自我介绍)$/u,
  /^(what|who)(canyoudo|areyou|doyoudo)$/u,
  /^whatcanyoudo$/u,
];

/**
 * Anti-flicker information-gain gate for accepting a candidate title.
 * Rejects writes when: candidate is empty/low-info, unchanged, current title is user-owned,
 * or candidate and current contain each other with fewer than `MIN_TITLE_GAIN` new code points.
 */
export function shouldReplaceTitle(
  current: string,
  candidate: string | null,
  currentSource: ThreadTitleSource,
): boolean {
  if (currentSource === "user") return false;
  if (candidate === null) return false;
  const next = candidate.trim();
  if (next.length === 0 || isLowInformation(next)) return false;
  const prev = current.trim();
  if (prev === next) return false;
  if (currentSource === "default") return true;

  const shorter = prev.length <= next.length ? prev : next;
  const longer = prev.length <= next.length ? next : prev;
  if (longer.includes(shorter)) {
    const gain = Array.from(longer).length - Array.from(shorter).length;
    return gain >= MIN_TITLE_GAIN && longer === next;
  }
  return true;
}

/** Clamps by Unicode code points (not UTF-16 units) without ellipsis for model input digests. */
function clampCodePoints(text: string, max: number): string {
  const points = Array.from(text);
  return points.length <= max ? text : points.slice(0, max).join("");
}
