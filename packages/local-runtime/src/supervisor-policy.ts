/**
 * Policy for unexpected child-process exits — **pure policy, no process I/O**, directly testable.
 *
 * ## Why this is needed
 * Verified 2026-09-23: every local service spawned by `startManaged` (API / deep-agent /
 * skill-sandbox / ASR gateway / Ollama) **neither restarted nor notified anyone on crash**,
 * writing only a single log line. Users saw the UI stuck on "Thinking..." forever — defect #3 in
 * the top-10 offline app failures and the most common local-LLM failure mode.
 *
 * ## Why not blind infinite restarts
 * Restarting a broken service forever turns "stuck" into "stuck while burning CPU" and obscures
 * diagnosis. Instead: **bounded restarts within a window + backoff, then give up and say so
 * honestly**. Giving up clearly matters more than retrying forever — the user needs to know
 * something on their machine is broken.
 *
 * ## Why deterministic backoff instead of jitter
 * Single-machine apps have no thundering-herd problem; random jitter only makes "will it retry
 * again?" unpredictable. Predictability beats load spreading when diagnosing a local app.
 */

export interface RestartWindow {
  /** Window length: exits older than this do not count. */
  readonly windowMs: number;
  /** Maximum restarts allowed within the window. */
  readonly maxRestarts: number;
  /** Delay before the n-th restart (1-indexed). */
  readonly backoffMs: readonly number[];
}

/**
 * Default policy: at most 3 restarts in 60 s, with 1 s / 3 s / 8 s backoff.
 *
 * Why 3: common local startup failures are port conflicts, locked data dir, or unready
 * dependencies. The first two fail identically on retry; the third clears within seconds. If it
 * still fails after 3 attempts, waiting longer will not fix it.
 */
export const DEFAULT_RESTART_WINDOW: RestartWindow = {
  windowMs: 60_000,
  maxRestarts: 3,
  backoffMs: [1_000, 3_000, 8_000],
};

export interface ExitRecord {
  readonly at: number;
  readonly code: number | null;
}

export type RestartDecision =
  | { readonly action: "restart"; readonly delayMs: number; readonly attempt: number }
  | { readonly action: "give-up"; readonly reason: string };

/**
 * Decide what to do after an unexpected exit.
 *
 * `history` **includes the current exit** (caller appends it first), keeping this function stateless.
 */
export function decideRestart(
  history: readonly ExitRecord[],
  now: number,
  w: RestartWindow = DEFAULT_RESTART_WINDOW,
): RestartDecision {
  const recent = history.filter((e) => now - e.at <= w.windowMs);
  const attempt = recent.length;                       // Current exit is already in history
  if (attempt > w.maxRestarts) {
    return {
      action: "give-up",
      reason: `${Math.round(w.windowMs / 1000)} 秒内退出了 ${attempt} 次，不再自动重启`,
    };
  }
  const delayMs = w.backoffMs[Math.min(attempt - 1, w.backoffMs.length - 1)] ?? 0;
  return { action: "restart", delayMs, attempt };
}

/**
 * User-facing failure copy. **Three parts: what happened, what it means for you, what you can do now.**
 *
 * Never mention exit codes, ECONNREFUSED, or EOF — they convey no useful action to users and
 * alienate them. Technical details belong in exportable logs.
 */
export function describeServiceFailure(
  service: string,
  decision: RestartDecision,
  impact: string,
): { readonly title: string; readonly body: string; readonly transient: boolean } {
  const label = SERVICE_LABELS[service] ?? service;
  if (decision.action === "restart") {
    return {
      title: `${label}刚刚停了，正在重新启动`,
      body: `${impact}\n正在第 ${decision.attempt} 次重试，请稍候。`,
      transient: true,
    };
  }
  return {
    title: `${label}起不来`,
    body: `${impact}\n已经连续试过几次都没成功，不再自动重试，以免一直占着这台机器。\n`
      + `重开一次应用通常能解决；如果还是不行，用「帮助 → 打开数据目录」里的日志联系我们。`,
    transient: false,
  };
}

/** Plain-language service names — users do not know what `deep-agent` is. */
export const SERVICE_LABELS: Readonly<Record<string, string>> = {
  api: "本地服务",
  "deep-agent": "智能体运行时",
  "skill-sandbox": "技能沙箱",
  "asr-gateway": "语音转写",
  ollama: "本地模型",
  model: "本地模型的装载",
  web: "界面服务",
};

/** Concrete user-visible impact when a service is down — helps users decide whether to act now. */
export const SERVICE_IMPACT: Readonly<Record<string, string>> = {
  api: "在这期间，打开的页面会读不到数据。",
  "deep-agent": "在这期间，发给 AI 的消息不会有回复。",
  "skill-sandbox": "在这期间，需要跑脚本的技能（生成文档、表格等）用不了。",
  model: "在这期间，发给 AI 的消息会等在那里——模型没能装进内存。其余功能不受影响。",
  "asr-gateway": "在这期间，录音转写用不了。已经录好的内容不受影响。",
  ollama: "在这期间，AI 不会回复。你的对话记录都还在。",
  web: "在这期间，界面可能打不开。",
};
