/**
 * use-asr-draft.ts —— issue #726：composer 麦克风按钮的语音转录状态机。
 *
 * 验收标准（`.harness/instructions/chat-ux-acceptance-criteria.md` 第 5 项）："麦克风按钮是否
 * 能实时把语音转成文字填进输入框，转录过程中用户能看到实时文字更新（不是录完一段才整体填入），
 * 且转录结果可编辑后再发送"。
 *
 * 底层是服务端代理的 `WS /chat/asr-draft`（`live-asr-draft.ts` → 阿里云百炼实时 ASR，
 * key 只在服务端）——不是浏览器直连、也不是浏览器原生 `SpeechRecognition`。这份文件只是
 * 把"采音开始/结束/转录进来"这几件事包成一个状态机，方便渲染层订阅，不直接碰 DOM。
 */
"use client";
import * as React from "react";
import { ASR_DRAFT_ERROR_TEXT as ERROR_TEXT } from "./asr-draft-error-text";
import { openAsrDraftStream, type AsrDraftErrorReason } from "./live-asr-draft";
import { LiveRecordingError } from "./live-recording";
import { RealtimeReconnect } from "./realtime-reconnect";
import { encodePcm16Wav16k, transcribeLocalAudioWav } from "./guest-chat-store";
import { isCloudWebRuntime } from "./model-routing-policy";
import { translate } from "./i18n/messages";

interface BrowserSpeechRecognitionResultItem {
  readonly transcript?: string;
}

interface BrowserSpeechRecognitionResult {
  readonly isFinal?: boolean;
  readonly length: number;
  readonly [index: number]: BrowserSpeechRecognitionResultItem | undefined;
}

interface BrowserSpeechRecognitionEvent {
  readonly resultIndex?: number;
  readonly results: {
    readonly length: number;
    readonly [index: number]: BrowserSpeechRecognitionResult | undefined;
  };
}

interface BrowserSpeechRecognitionErrorEvent {
  readonly error?: string;
}

interface BrowserSpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type BrowserSpeechRecognitionCtor = new () => BrowserSpeechRecognitionInstance;

function getBrowserSpeechRecognitionCtor(): BrowserSpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: BrowserSpeechRecognitionCtor;
    webkitSpeechRecognition?: BrowserSpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function isLocalMicCaptureSupported(): boolean {
  if (typeof window === "undefined") return false;
  const hasAudioContext =
    typeof window.AudioContext === "function" ||
    typeof (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext === "function";
  return Boolean(navigator.mediaDevices?.getUserMedia) && hasAudioContext;
}

/**
 * ⚠ 2026-08-20 人类实测反馈（devapp）：「点击 mic 图标以后要反应半天」「终止转录也不能
 * 正常终止」——根因是这个状态机原来只有 idle/listening 两头，中间没有任何"正在连接"/
 * "正在停止"的过渡态。真实上游（DashScope realtime ASR）的握手 + `getUserMedia`
 * 权限弹窗、以及收尾时等最后一段 `asr.final`（`configured-realtime-asr-provider.ts`
 * 的 `FINISH_GRACE_MS`，默认 15 秒上限）都是真实网络延迟，不是 0——旧状态机在这整段
 * 时间里界面**没有任何变化**，用户看到的就是"点了没反应""点了停不下来"。
 * 加 `connecting`/`stopping` 两态，让按钮在等待网络的这段时间里明确说出"正在连接"/
 * "正在停止"，不是沉默。
 */
export type AsrDraftStatus = "idle" | "connecting" | "listening" | "stopping" | "denied" | "unsupported" | "error";

export interface UseAsrDraftOptions {
  /** 每次转录内容更新时调用，参数是"基线文本 + 已提交的最终转录 + 当前临时转录"拼接后的完整文本。 */
  readonly onTranscript: (fullText: string) => void;
  /** 开始录音那一刻读取一次，作为追加的基线（保留用户已经手打的文字，不覆盖）。 */
  readonly getBaseText: () => string;
  readonly sessionToken: string;
  readonly locale?: string;
  /**
   * 选中的输入设备 `deviceId`（contract.md §7.1）。在**开始录音那一刻**读取一次
   * 传给采音层——所以空闲时换设备，下次点开始即生效。空/未传 = 系统默认设备。
   */
  readonly deviceId?: string;
  /** Resume live dictation after transient failures, retaining confirmed text. */
  readonly autoReconnect?: boolean;
}

export interface UseAsrDraftResult {
  readonly status: AsrDraftStatus;
  readonly listening: boolean;
  /** 已点开始，采音/WS 握手还没完成——真实上游下这段不是 0 秒，界面必须说话。 */
  readonly connecting: boolean;
  /** 已点停止，正在等最后一段 `asr.final` 落定——同样不是 0 秒（见上面文件头注）。 */
  readonly stopping: boolean;
  readonly error: string | null;
  /**
   * 2026-09-23 本地真栈实测：`error` 只有一句话，调用方分不出「暂时不可用」和「这个环境根本
   * 没开通」——于是两种都给了「重试」，而后者点多少次都一样（本地版没下转写模型时就是这样）。
   * 服务端给了闭集原因时带上它；浏览器侧的失败（权限、不支持）仍是 `null`，走原来的判断。
   */
  readonly errorReason: AsrDraftErrorReason | null;
  readonly start: () => void;
  /** 停止并**保留**已转录的文字（追加进输入框）——TW-P0-5⑥ 的「确认」。 */
  readonly stop: () => void;
  /**
   * TW-P0-5⑥ —— 停止并**丢弃**这一段录音期间产生的转录，把输入框内容还原到开始
   * 录音那一刻（`baseTextRef`）。仍然真的调用底层 `handle.stop()` 收尾采音/WS，
   * 只是不把随后到达的 `onPartial`/`onFinal` 写回输入框——真实取消，不是假装。
   */
  readonly cancel: () => void;
  /** 本轮录音已进行的整数秒数；未在录音时为 0。纯本地计时，不是伪造进度条。 */
  readonly elapsedSeconds: number;
  /** 0..1，来自 `pcm16Level()` 对真实采到的帧求 RMS；未在录音时为 0。 */
  readonly level: number;
  /**
   * 2026-09-02 composer 重设计（转录方式：已确认为深色、识别中为浅灰带光标）——
   * 把"这一段录音"的三截文本分开暴露，渲染层才能区分颜色：
   * `baseText` 开始录音那一刻输入框里已有的文字；`committedText` 本段已落定的转录
   * （`asr.final` 累积）；`partialText` 当前还在识别中的临时片段。`onTranscript` 收到的
   * 完整文本 = base ⊕ committed ⊕ partial，三者只是同一份数据的拆分，不是第二份事实。
   * 录音结束后 `committedText` 保留到下一次 `start()`，供"撤销转录"把输入框还原到 `baseText`。
   */
  readonly baseText: string;
  readonly committedText: string;
  readonly partialText: string;
  readonly reconnecting?: boolean;
  readonly connectionInterrupted?: boolean;
  readonly retry?: () => void;
}



/**
 * 浏览器是否具备"能开一条这样的录音"的基本能力——麦克风采音 + WebSocket。
 * 具体的权限被拒绝/无设备等失败态由 `startCapture()`（`live-recording.ts`）
 * 在真正尝试时以 `LiveRecordingError` 报出，这里只挡"压根没有这些 API"的极端环境。
 */
function isCaptureSupported(): boolean {
  if (typeof window === "undefined") return false;
  const hasAudioContext = typeof window.AudioContext === "function"
    || typeof (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext === "function";
  return Boolean(window.WebSocket) && Boolean(navigator.mediaDevices?.getUserMedia) && hasAudioContext;
}

/** 把已提交的转录追加到基线之后——"追加，不覆盖用户已经手打的文字"。 */
export function appendTranscript(base: string, addition: string): string {
  if (addition === "") return base;
  if (base === "") return addition;
  return /\s$/.test(base) ? `${base}${addition}` : `${base} ${addition}`;
}

/**
 * issue #2637 ⑤ —— 人类实测反馈：转录结果里混进很多多余的中文顿号/句号。根因：
 * `turn_detection: server_vad` 把一段连续的话按静音切成多个"轮次"，上游模型对
 * **每一轮**单独给出带标点的转写（`conversation.item.input_audio_transcription.completed`），
 * 而不是对整段话统一断句——于是同一句话被切成几段各自"、"/"。"收尾之后，`appendTranscript`
 * 原样拼接，读起来就是「早上好。我想说的是、今天…」这种每隔几个字就断一次标点的样子。
 *
 * 这里在**每一段转写落地时**清理，而不是等最终整段文本出来再清理一遍——用户是
 * 边说边看着「详细说说」实时更新的（`onTranscript`），伪影必须在它第一次出现的
 * 那一刻就被处理掉，不能只在录音结束后才回头改。
 *
 *   1. 折叠连续标点为最后一个（模型偶尔对同一处停顿重复给标点，如"。、"→"、"）。
 *   2. 去掉一段转写**开头**孤立的顿号/逗号——几乎总是上一轮刚结束、这一轮刚起时
 *      模型对静音的误判，不是说话人真的从标点开始说。
 *
 * 不处理段落**中间**的标点（那些多半是模型对真实停顿的合理判断，贸然剥掉会把
 * "我想说的是，今天" 变成读不断句的病句，比多几个标点更糟）。
 */
export function sanitizeAsrSegment(text: string): string {
  return text
    .replace(/[、。，,.!！?？;；:：]{2,}/g, (run) => run.slice(-1))
    .replace(/^[、，,]+/, "");
}

/**
 * 2026-09-04 review fix（PR #2644 reviewer diagnostic）—— `sanitizeAsrSegment` 只清理
 * **单个** final 段内部的标点，人类实测反馈报的其实是**跨段**的标点：一次连续的话被
 * server VAD 切成"早上好。"/"我想说的是。"/"今天…"这几个独立 final，每一段自己收尾时
 * 上游都会补一个句号——这些句号标的是"这一轮 VAD 判定的静音到了"，不是说话人真的在
 * 那里断句。原来的 `onFinal` 处理器把 `sanitizeAsrSegment` 只套在新到的这一段上，
 * 前面已经落定的 `committedRef.current` 末尾那个句号原样留着，于是拼起来还是
 * "早上好。我想说的是。今天…"——句号数量没变，只是从段内变成了段间。
 *
 * 修法：在**追加下一段之前**，剥掉已落定文本末尾那个"轮次边界"标点——这样只有真正
 * 说完整段话、后面再也没有新 final 追加进来的那一个末尾标点会被保留，中间每一轮的
 * 收尾标点在下一轮到达的那一刻就被去掉。不动段落**中间**的标点（那还是
 * `sanitizeAsrSegment` 的职责），也不动引导性的省略号"…"——那通常是说话人自己停顿，
 * 不是轮次边界的产物。
 *
 * 2026-09-04 review fix 第二轮（PR #2644 reviewer diagnostic）—— 第一版把
 * "！"/"？"也一并剥了：`turn_detection: server_vad` 完全可能真的在一句问句/感叹句
 * 说完的地方断出一轮（"你好吗？" 后面接"我很好。"就是两句独立、边界真实存在的话），
 * 这种情况下"？"/"！"标的不是"这一轮静音到了"这种噪音，是说话人的语气本身——
 * 剥掉它，"你好吗？"变成"你好吗"，问句读成了陈述句，语义被改写了，比多几个句号
 * 更糟。人类实测反馈原文只提到"很多中文句号"，没提丢失问号/感叹号，所以这里只处理
 * report 里那一类**弱标点**，"！"/"？"这两个**改变句子语气**的标点一律保留，即便
 * 它们出现在轮次边界上——宁可多留一个可能是伪影的问号，也不平白抹掉一个真的问句。
 *
 * 2026-09-04 review fix 第三轮（PR #2644 reviewer diagnostic）—— "：" / "；" 同样
 * 划错了范围：冒号引出的是结构（"有三项：" 后面接"第一项…"，冒号标的是"下面是
 * 一个列表/说明"这个结构关系，不是停顿），分号连接的是两个有真实语义关联的分句——
 * 都不是"这一轮静音到了"式的噪音，剥掉会丢结构信息，跟"？"/"！"是同一类问题。
 * 收窄到只剩报告里真正描述的那两类：顿号/逗号（列举、短停顿）与句号（单纯断句，
 * 两句独立陈述合并只是少一个视觉分隔，不改变任何一句本身的意思）。
 */
function stripTrailingTurnBoundaryPunctuation(text: string): string {
  return text.replace(/[、。，,.]+$/, "");
}

export function useAsrDraft({ onTranscript, getBaseText, sessionToken, locale, deviceId, autoReconnect = false }: UseAsrDraftOptions): UseAsrDraftResult {
  const [status, setStatus] = React.useState<AsrDraftStatus>("idle");
  const [error, setError] = React.useState<string | null>(null);
  const [errorReason, setErrorReason] = React.useState<AsrDraftErrorReason | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = React.useState(0);
  const [level, setLevel] = React.useState(0);
  const [segments, setSegments] = React.useState({ baseText: "", committedText: "", partialText: "" });
  const handleRef = React.useRef<{ stop: () => Promise<void> } | null>(null);
  const startingRef = React.useRef(false);
  const generationRef = React.useRef(0);
  const startupAbortRef = React.useRef<AbortController | null>(null);
  // 防"停止过程中又点了开始"：UI 层已经在 stopping 态禁用按钮，这里是第二道防线
  // （直接调用 hook、不经过按钮的调用方也不该在这个窗口里重新起一条新的采音管线）。
  const stoppingRef = React.useRef(false);
  const baseTextRef = React.useRef("");
  const committedRef = React.useRef("");
  const partialRef = React.useRef("");
  const onTranscriptRef = React.useRef(onTranscript);
  onTranscriptRef.current = onTranscript;
  // 与 baseText 同理：`start` 是稳定回调，用 ref 让它在被调用那一刻读到**最新**选中的
  // 设备，而不是闭包捕获的旧值——否则空闲时换设备不会生效。
  const deviceIdRef = React.useRef(deviceId);
  deviceIdRef.current = deviceId;
  /**
   * TW-P0-5⑥ —— `cancel()` 与 `stop()` 共用同一条底层收尾路径，唯一区别是这个标记：
   * 置位后 `onPartial`/`onFinal` 到达时不再写回输入框，`onFinished` 把输入框强制
   * 复原到 `baseTextRef`（开始录音那一刻的文本）。不是另起一条采音/WS 逻辑。
   */
  const discardRef = React.useRef(false);
  const [reconnecting, setReconnecting] = React.useState(false);
  const [connectionInterrupted, setConnectionInterrupted] = React.useState(false);
  const recoveryRef = React.useRef(false);
  const continuingRef = React.useRef(false);
  const attemptRef = React.useRef<() => void>(() => undefined);
  const policyRef = React.useRef<RealtimeReconnect | null>(null);
  if (!policyRef.current) policyRef.current = new RealtimeReconnect(
    () => { continuingRef.current = true; attemptRef.current(); },
    () => { recoveryRef.current = false; setReconnecting(false); setStatus("error"); setError("暂时无法恢复语音连接，请重新连接或手动输入。"); },
  );

  const endSession = React.useCallback((discard: boolean) => {
    policyRef.current?.cancel();
    const wasRecovering = recoveryRef.current;
    recoveryRef.current = false;
    continuingRef.current = false;
    setReconnecting(false);
    const handle = handleRef.current;
    handleRef.current = null;
    if (handle === null) {
      if (!startingRef.current && !wasRecovering) return;
      generationRef.current += 1;
      startupAbortRef.current?.abort();
      startingRef.current = false;
      if (discard) onTranscriptRef.current(baseTextRef.current);
      if (discard) { committedRef.current = ""; setSegments((s) => ({ ...s, committedText: "", partialText: "" })); }
      setError(null);
      setStatus("idle");
      setLevel(0);
      return;
    }
    discardRef.current = discard;
    if (discard) {
      onTranscriptRef.current(baseTextRef.current);
      setSegments((s) => ({ ...s, committedText: "", partialText: "" }));
    }
    // 同步置位：`handle.stop()` 要等上游确认收尾（真实上游下不是 0 秒），界面必须
    // 立刻说"正在停止"，不能等到 promise resolve 才有反应——那正是 devapp 实测反馈的
    // "终止转录也不能正常终止"（不是真没终止，是终止过程中界面看起来像没反应）。
    setStatus("stopping");
    stoppingRef.current = true;
    void handle.stop();
  }, []);

  const stop = React.useCallback(() => endSession(false), [endSession]);
  const cancel = React.useCallback(() => endSession(true), [endSession]);

  const start = React.useCallback(() => {
    if (handleRef.current !== null || startingRef.current || stoppingRef.current) return;

    const SpeechRecognitionCtor = getBrowserSpeechRecognitionCtor();
    const isGuestOrNoSession = !sessionToken || sessionToken === "guest-local-offline";

    if (!SpeechRecognitionCtor && isGuestOrNoSession && !isLocalMicCaptureSupported()) {
      setStatus("unsupported");
      setError("当前浏览器不支持语音输入（缺少麦克风采音能力），请手动输入或改用 Chrome / Safari。");
      return;
    }
    if (!SpeechRecognitionCtor && !isGuestOrNoSession && !isCaptureSupported()) {
      setStatus("unsupported");
      setError("你的浏览器不支持语音输入（缺少麦克风采音或 WebSocket 能力），请手动输入或改用 Chrome 等支持的浏览器。");
      return;
    }

    const generation = ++generationRef.current;
    const startupAbort = new AbortController();
    startupAbortRef.current = startupAbort;
    const current = () => generationRef.current === generation;
    const continuing = continuingRef.current;
    continuingRef.current = false;
    if (!continuing) {
      policyRef.current?.begin();
      recoveryRef.current = false;
      setReconnecting(false);
      setConnectionInterrupted(false);
      baseTextRef.current = getBaseText();
      committedRef.current = "";
      setElapsedSeconds(0);
    }
    discardRef.current = false;
    partialRef.current = "";
    setSegments({ baseText: baseTextRef.current, committedText: committedRef.current, partialText: "" });
    setError(null);
    setErrorReason(null);
    setLevel(0);
    startingRef.current = true;
    setStatus("connecting");

    // Local-first path 1 (AIDT Voice Algorithm Parity — UB-18):
    // On Desktop / Local Edition, prefer local Qwen3-ASR 0.6B INT8 (`/_core/audio/transcribe` with Aliyun fallback)
    // using AIDT's exact audio pipeline: echoCancellation/noiseSuppression/autoGainControl, native AudioContext,
    // zero-gain mute sink, RMS VAD (> 0.016), ~170ms pre-roll (2 frames), and 1.0s silence turn segmentation.
    const preferLocalCoreAsr =
      typeof navigator !== "undefined" &&
      Boolean(navigator.mediaDevices?.getUserMedia) &&
      (process.env.NEXT_PUBLIC_EDITION === "local" || isGuestOrNoSession);

    if (preferLocalCoreAsr) {
      void (async () => {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              ...(deviceIdRef.current ? { deviceId: { exact: deviceIdRef.current } } : {}),
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
            video: false,
          });
          if (!current()) {
            stream.getTracks().forEach((track) => track.stop());
            return;
          }
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          const ctx = new AudioCtx();
          if (ctx.state === "suspended") {
            await Promise.race([
              ctx.resume().catch(() => undefined),
              new Promise<void>((resolve) => window.setTimeout(resolve, 250)),
            ]);
          }
          const source = ctx.createMediaStreamSource(stream);
          const frameSize = 2048;
          const processor = ctx.createScriptProcessor(frameSize, 1, 1);
          const mute = ctx.createGain();
          mute.gain.value = 0;

          const sampleRate = ctx.sampleRate;
          let preRoll: Float32Array[] = [];
          let chunks: Float32Array[] = [];
          let heardSpeech = false;
          let silenceFrames = 0;
          let speechFrames = 0;
          let maxRmsSeen = 0;
          let consecutiveFailures = 0;
          let captureFailed = false;
          let inFlightCount = 0;
          let transcribeChain: Promise<void> = Promise.resolve();
          // Low-latency streaming VAD (UB-24): flush every ~3.0s during continuous speech or ~450ms breath pause.
          const maxContinuousFrames = Math.ceil((3.0 * sampleRate) / frameSize);
          const silenceEndFrames = Math.ceil((0.45 * sampleRate) / frameSize);
          const preRollMaxFrames = Math.max(2, Math.round((0.17 * sampleRate) / frameSize));
          const silenceWarnTimer = window.setTimeout(() => {
            if (!current() || discardRef.current) return;
            if (maxRmsSeen < 0.002 && committedRef.current === "") {
              setError("未检测到麦克风声音，请检查系统麦克风权限、输入设备或是否静音。");
            }
          }, 5000);

          const callTranscribeWithTimeout = async (
            wav: Blob,
          ): ReturnType<typeof transcribeLocalAudioWav> => {
            const timeoutPromise = new Promise<{ ok: false; text: string; error: string }>(
              (resolve) =>
                window.setTimeout(
                  () => resolve({ ok: false, text: "", error: "TRANSCRIBE_TIMEOUT" }),
                  15_000,
                ),
            );
            return Promise.race([transcribeLocalAudioWav(wav), timeoutPromise]);
          };

          const enqueueTranscribe = (merged: Float32Array): Promise<void> => {
            if (merged.length < sampleRate * 0.25) return transcribeChain;
            const wav = encodePcm16Wav16k(merged, sampleRate);
            inFlightCount += 1;
            if (current() && !discardRef.current && partialRef.current === "") {
              partialRef.current = "…";
              setSegments({
                baseText: baseTextRef.current,
                committedText: committedRef.current,
                partialText: "…",
              });
            }
            transcribeChain = transcribeChain.then(async () => {
              try {
                if (!current() || discardRef.current || captureFailed) return;
                let res = await callTranscribeWithTimeout(wav);
                // One automatic retry on transient local ASR failure/timeout
                if (!res.ok && res.code !== "SENSEVOICE_NOT_INSTALLED" && current() && !discardRef.current) {
                  res = await callTranscribeWithTimeout(wav);
                }
                if (!current() || discardRef.current) return;
                if (res.ok) {
                  consecutiveFailures = 0;
                  const seg = sanitizeAsrSegment(res.text);
                  if (seg) {
                    setError(null);
                    committedRef.current = appendTranscript(committedRef.current, seg);
                    partialRef.current = inFlightCount > 1 ? "…" : "";
                    setSegments({
                      baseText: baseTextRef.current,
                      committedText: committedRef.current,
                      partialText: partialRef.current,
                    });
                    onTranscriptRef.current(appendTranscript(baseTextRef.current, committedRef.current));
                  }
                } else {
                  consecutiveFailures += 1;
                  const missingModel = res.code === "SENSEVOICE_NOT_INSTALLED";
                  setError(missingModel
                    ? translate(locale === "en" ? "en" : "zh-CN", "rec.error.localAsrUnavailable")
                    : res.error === "TRANSCRIBE_TIMEOUT"
                      ? "本地语音转写超时，请缩短单句时长或检查模型状态。"
                      : `语音转写失败（${res.error ?? "服务暂不可用"}），请检查「模型管理」中的语音模型或重试。`,
                  );
                  if (missingModel || consecutiveFailures >= 3) {
                    captureFailed = true;
                    // Release the microphone without flushing into this failing queue.
                    endSession(false);
                    setErrorReason(missingModel ? "ASR_NOT_CONFIGURED" : "ASR_PROVIDER_UNAVAILABLE");
                    setStatus("error");
                  }
                }
              } finally {
                inFlightCount = Math.max(0, inFlightCount - 1);
                if (inFlightCount === 0 && current() && !discardRef.current && partialRef.current === "…") {
                  partialRef.current = "";
                  setSegments({
                    baseText: baseTextRef.current,
                    committedText: committedRef.current,
                    partialText: "",
                  });
                }
              }
            });
            return transcribeChain;
          };

          const flushCurrentSpeech = (): Promise<void> => {
            if (chunks.length === 0) return transcribeChain;
            const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
            const merged = new Float32Array(totalLen);
            let offset = 0;
            for (const c of chunks) {
              merged.set(c, offset);
              offset += c.length;
            }
            chunks = [];
            preRoll = [];
            heardSpeech = false;
            silenceFrames = 0;
            speechFrames = 0;
            if (totalLen > sampleRate * 0.25) {
              return enqueueTranscribe(merged);
            }
            return transcribeChain;
          };

          processor.onaudioprocess = (event) => {
            if (!current() || discardRef.current) return;
            const block = event.inputBuffer.getChannelData(0);
            let sum = 0;
            for (let i = 0; i < block.length; i++) {
              const v = block[i] ?? 0;
              sum += v * v;
            }
            const rms = Math.sqrt(sum / Math.max(1, block.length));
            if (rms > maxRmsSeen) maxRmsSeen = rms;
            setLevel(Math.min(1, rms * 8));

            if (rms > 0.016) {
              if (!heardSpeech && preRoll.length > 0) {
                chunks.push(...preRoll);
                preRoll = [];
              }
              heardSpeech = true;
              silenceFrames = 0;
              speechFrames += 1;
              chunks.push(new Float32Array(block));
              // Auto-flush every ~3.0s during continuous speech for low-latency progressive text.
              if (speechFrames >= maxContinuousFrames) {
                void flushCurrentSpeech();
              }
            } else if (heardSpeech) {
              chunks.push(new Float32Array(block));
              silenceFrames += 1;
              // ~450ms natural breath pause flushes the phrase immediately.
              if (silenceFrames >= silenceEndFrames) {
                void flushCurrentSpeech();
              }
            } else {
              // Keep ~170ms pre-roll buffer so initial consonant is never clipped
              preRoll.push(new Float32Array(block));
              if (preRoll.length > preRollMaxFrames) preRoll.shift();
            }
          };

          source.connect(processor);
          processor.connect(mute);
          mute.connect(ctx.destination);

          startingRef.current = false;
          handleRef.current = {
            stop: async () => {
              window.clearTimeout(silenceWarnTimer);
              try {
                processor.onaudioprocess = null;
                processor.disconnect();
                mute.disconnect();
                stream.getTracks().forEach((track) => track.stop());
                void ctx.close().catch(() => undefined);
                if (!discardRef.current && !captureFailed) {
                  await Promise.race([
                    flushCurrentSpeech(),
                    new Promise<void>((resolve) => window.setTimeout(resolve, 12_000)),
                  ]);
                  if (current() && consecutiveFailures > 0) setStatus("error");
                }
              } finally {
                if (current()) {
                  handleRef.current = null;
                  stoppingRef.current = false;
                  if (discardRef.current) onTranscriptRef.current(baseTextRef.current);
                  setSegments((s) => ({ ...s, partialText: "" }));
                  setLevel(0);
                  setStatus((cur) => (cur === "error" || cur === "denied" ? cur : "idle"));
                }
              }
            },
          };
          setStatus("listening");
        } catch (err) {
          if (!current()) return;
          startingRef.current = false;
          handleRef.current = null;
          setLevel(0);
          const errName = (err as { name?: string })?.name ?? "";
          if (errName === "NotAllowedError" || errName === "PermissionDeniedError") {
            setStatus("denied");
            setError("未获得麦克风权限，请在浏览器或系统设置中允许访问麦克风。");
          } else {
            setStatus("error");
            setError("无法启动本地麦克风录音，请检查麦克风权限或手动输入。");
          }
        }
      })();
      return;
    }

    // Local-first path 2: Browser Web Speech API fallback (web browser edition without local Core ASR).
    if (SpeechRecognitionCtor) {
      try {
        const recognition = new SpeechRecognitionCtor();
        recognition.lang = locale === "en" ? "en-US" : "zh-CN";
        recognition.continuous = true;
        recognition.interimResults = true;

        const sessionInitialCommitted = committedRef.current;
        recognition.onstart = () => {
          if (!current()) return;
          startingRef.current = false;
          setStatus("listening");
          setLevel(0.25);
        };
        recognition.onresult = (event) => {
          if (!current() || discardRef.current) return;
          let finalized = "";
          let interim = "";
          for (let i = 0; i < event.results.length; i++) {
            const res = event.results[i];
            const text = res?.[0]?.transcript ?? "";
            if (!text) continue;
            if (res?.isFinal) {
              finalized = appendTranscript(finalized, sanitizeAsrSegment(text));
            } else {
              interim = appendTranscript(interim, sanitizeAsrSegment(text));
            }
          }
          committedRef.current = appendTranscript(sessionInitialCommitted, finalized);
          partialRef.current = interim;
          setLevel(interim ? 0.55 : 0.35);
          setSegments({
            baseText: baseTextRef.current,
            committedText: committedRef.current,
            partialText: partialRef.current,
          });
          onTranscriptRef.current(
            appendTranscript(
              baseTextRef.current,
              appendTranscript(committedRef.current, partialRef.current),
            ),
          );
        };
        recognition.onerror = (event) => {
          if (!current()) return;
          const errCode = event.error ?? "unknown";
          if (errCode === "aborted" && (stoppingRef.current || discardRef.current)) return;
          if (errCode === "no-speech") return;
          startingRef.current = false;
          stoppingRef.current = false;
          handleRef.current = null;
          setLevel(0);
          if (errCode === "not-allowed" || errCode === "service-not-allowed") {
            setStatus("denied");
            setError("未获得麦克风权限，请在浏览器或系统设置中允许访问麦克风。");
          } else {
            setStatus("error");
            setError("语音识别暂不可用，请重试或手动输入。");
          }
        };
        recognition.onend = () => {
          if (!current()) return;
          startingRef.current = false;
          stoppingRef.current = false;
          handleRef.current = null;
          if (discardRef.current) {
            onTranscriptRef.current(baseTextRef.current);
          } else if (partialRef.current !== "") {
            committedRef.current = appendTranscript(committedRef.current, partialRef.current);
            partialRef.current = "";
            onTranscriptRef.current(appendTranscript(baseTextRef.current, committedRef.current));
          }
          setSegments((s) => ({ ...s, committedText: committedRef.current, partialText: "" }));
          setLevel(0);
          setStatus((cur) => (cur === "error" || cur === "denied" ? cur : "idle"));
        };

        handleRef.current = {
          stop: async () => {
            try {
              if (discardRef.current) recognition.abort();
              else recognition.stop();
            } catch {
              /* ignore duplicate stop */
            }
          },
        };
        recognition.start();
        return;
      } catch {
        startingRef.current = false;
        handleRef.current = null;
        setStatus("error");
        setError("无法启动本地语音识别，请检查麦克风权限或手动输入。");
        return;
      }
    }

    // Local-first path 2: Guest / unauthenticated fallback via local microphone + /_core/audio/transcribe.
    if (isGuestOrNoSession) {
      void (async () => {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          if (!current()) {
            stream.getTracks().forEach((track) => track.stop());
            return;
          }
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          const ctx = new AudioCtx({ sampleRate: 16_000 });
          const source = ctx.createMediaStreamSource(stream);
          const processor = ctx.createScriptProcessor(4096, 1, 1);
          const samples: Float32Array[] = [];
          processor.onaudioprocess = (event) => {
            const data = event.inputBuffer.getChannelData(0);
            samples.push(new Float32Array(data));
            let sum = 0;
            for (let i = 0; i < data.length; i++) sum += (data[i] ?? 0) * (data[i] ?? 0);
            const rms = Math.sqrt(sum / Math.max(1, data.length));
            if (current()) setLevel(Math.min(1, rms * 4));
          };
          source.connect(processor);
          processor.connect(ctx.destination);

          const flushLocalAudio = async (): Promise<void> => {
            if (!current() || discardRef.current || samples.length === 0) return;
            const totalLen = samples.reduce((acc, s) => acc + s.length, 0);
            if (totalLen === 0) return;
            const merged = new Float32Array(totalLen);
            let offset = 0;
            for (const chunk of samples) {
              merged.set(chunk, offset);
              offset += chunk.length;
            }
            const wav = encodePcm16Wav16k(merged, ctx.sampleRate);
            const res = await transcribeLocalAudioWav(wav);
            if (!current() || discardRef.current) return;
            if (res.ok && res.text) {
              committedRef.current = sanitizeAsrSegment(res.text);
              partialRef.current = "";
              setSegments({
                baseText: baseTextRef.current,
                committedText: committedRef.current,
                partialText: "",
              });
              onTranscriptRef.current(appendTranscript(baseTextRef.current, committedRef.current));
            }
          };

          const intervalId = window.setInterval(() => {
            void flushLocalAudio();
          }, 3500);

          startingRef.current = false;
          handleRef.current = {
            stop: async () => {
              window.clearInterval(intervalId);
              if (!discardRef.current) {
                await flushLocalAudio();
              }
              processor.disconnect();
              stream.getTracks().forEach((track) => track.stop());
              void ctx.close().catch(() => undefined);
              if (!current()) return;
              handleRef.current = null;
              stoppingRef.current = false;
              if (discardRef.current) onTranscriptRef.current(baseTextRef.current);
              setSegments((s) => ({ ...s, partialText: "" }));
              setLevel(0);
              setStatus("idle");
            },
          };
          setStatus("listening");
        } catch (err) {
          if (!current()) return;
          startingRef.current = false;
          handleRef.current = null;
          setLevel(0);
          const isDenied =
            err instanceof DOMException &&
            (err.name === "NotAllowedError" || err.name === "PermissionDeniedError");
          setStatus(isDenied ? "denied" : "error");
          setError(
            isDenied
              ? "未获得麦克风权限，请在浏览器或系统设置中允许访问麦克风。"
              : "本地语音转写暂不可用，请重试或手动输入。",
          );
        }
      })();
      return;
    }

    const tryBrowserCloudSpeechFallback = (): boolean => {
      if (!isCloudWebRuntime() || stoppingRef.current || discardRef.current) return false;
      const BrowserSpeechCtor = getBrowserSpeechRecognitionCtor();
      if (!BrowserSpeechCtor) return false;
      try {
        const recognition = new BrowserSpeechCtor();
        recognition.lang = locale?.startsWith("en") ? "en-US" : "zh-CN";
        recognition.continuous = true;
        recognition.interimResults = true;
        const sessionInitialCommitted = committedRef.current;
        recognition.onstart = () => {
          if (!current()) return;
          startingRef.current = false;
          recoveryRef.current = false;
          setReconnecting(false);
          setError(null);
          setErrorReason(null);
          setLevel(0.25);
          setStatus("listening");
        };
        recognition.onresult = (event) => {
          if (!current() || discardRef.current) return;
          let finalized = "";
          let interim = "";
          for (let i = 0; i < event.results.length; i++) {
            const res = event.results[i];
            const text = res?.[0]?.transcript ?? "";
            if (!text) continue;
            if (res?.isFinal) finalized = appendTranscript(finalized, sanitizeAsrSegment(text));
            else interim = appendTranscript(interim, sanitizeAsrSegment(text));
          }
          committedRef.current = appendTranscript(sessionInitialCommitted, finalized);
          partialRef.current = interim;
          setLevel(interim ? 0.55 : 0.35);
          setSegments({
            baseText: baseTextRef.current,
            committedText: committedRef.current,
            partialText: partialRef.current,
          });
          onTranscriptRef.current(
            appendTranscript(
              baseTextRef.current,
              appendTranscript(committedRef.current, partialRef.current),
            ),
          );
        };
        recognition.onerror = (event) => {
          if (!current()) return;
          const errCode = event.error ?? "unknown";
          if (errCode === "aborted" && (stoppingRef.current || discardRef.current)) return;
          if (errCode === "no-speech") return;
          startingRef.current = false;
          stoppingRef.current = false;
          handleRef.current = null;
          setLevel(0);
          if (errCode === "not-allowed" || errCode === "service-not-allowed") {
            setStatus("denied");
            setError("未获得麦克风权限，请在浏览器或系统设置中允许访问麦克风。");
          } else {
            setStatus("error");
            setError("语音识别暂不可用，请重试或手动输入。");
          }
        };
        recognition.onend = () => {
          if (!current()) return;
          startingRef.current = false;
          stoppingRef.current = false;
          handleRef.current = null;
          if (discardRef.current) {
            onTranscriptRef.current(baseTextRef.current);
          } else if (partialRef.current !== "") {
            committedRef.current = appendTranscript(committedRef.current, partialRef.current);
            partialRef.current = "";
            onTranscriptRef.current(appendTranscript(baseTextRef.current, committedRef.current));
          }
          setSegments((s) => ({ ...s, committedText: committedRef.current, partialText: "" }));
          setLevel(0);
          setStatus((cur) => (cur === "error" || cur === "denied" ? cur : "idle"));
        };
        handleRef.current = {
          stop: async () => {
            try {
              if (discardRef.current) recognition.abort();
              else recognition.stop();
            } catch {
              /* ignore duplicate stop */
            }
          },
        };
        recognition.start();
        return true;
      } catch {
        return false;
      }
    };

    const recover = (reason: AsrDraftErrorReason) => {
      if (!autoReconnect || stoppingRef.current || discardRef.current || reason !== "ASR_PROVIDER_UNAVAILABLE") return false;
      generationRef.current += 1;
      startingRef.current = false;
      handleRef.current = null;
      recoveryRef.current = true;
      setReconnecting(true);
      setConnectionInterrupted(true);
      setLevel(0);
      setStatus("connecting");
      setError(null);
      setErrorReason(reason);
      policyRef.current?.failed(true);
      return true;
    };

    let hasFinalInConnection = false;
    void openAsrDraftStream(
      {
        onPartial: (rawText) => {
          if (!current() || discardRef.current) return;
          const text = sanitizeAsrSegment(rawText);
          partialRef.current = text;
          setSegments((s) => ({ ...s, partialText: text }));
          onTranscriptRef.current(appendTranscript(baseTextRef.current, appendTranscript(committedRef.current, text)));
        },
        onFinal: (rawText) => {
          if (!current() || discardRef.current) return;
          const text = sanitizeAsrSegment(rawText);
          partialRef.current = "";
          const previous = hasFinalInConnection
            ? stripTrailingTurnBoundaryPunctuation(committedRef.current)
            : committedRef.current;
          committedRef.current = appendTranscript(previous, text);
          hasFinalInConnection = true;
          setSegments((s) => ({ ...s, committedText: committedRef.current, partialText: "" }));
          onTranscriptRef.current(appendTranscript(baseTextRef.current, committedRef.current));
        },
        onError: (reason) => {
          if (!current()) return;
          // A new socket cannot finalize the previous socket's last visible words.
          // Keep that snapshot once, before accepting deltas from the replacement socket.
          if (!discardRef.current && partialRef.current !== "") {
            if (reason !== "AUDIO_FORMAT_REJECTED") {
              committedRef.current = appendTranscript(committedRef.current, partialRef.current);
            }
            partialRef.current = "";
            setSegments((s) => ({ ...s, committedText: committedRef.current, partialText: "" }));
            onTranscriptRef.current(appendTranscript(baseTextRef.current, committedRef.current));
          }
          if (
            (reason === "ASR_PROVIDER_UNAVAILABLE" || reason === "ASR_NOT_CONFIGURED") &&
            tryBrowserCloudSpeechFallback()
          ) {
            return;
          }
          if (recover(reason)) return;
          policyRef.current?.cancel();
          recoveryRef.current = false; setReconnecting(false);
          handleRef.current = null;
          stoppingRef.current = false;
          setStatus("error");
          setError(ERROR_TEXT[reason] ?? `语音识别出错：${reason}`);
          setErrorReason(reason);
        },
        onFinished: () => {
          if (!current()) return;
          handleRef.current = null;
          stoppingRef.current = false;
          if (discardRef.current) onTranscriptRef.current(baseTextRef.current);
          setSegments((s) => ({ ...s, partialText: "" }));
          setLevel(0);
          setStatus((current) => (current === "error" || current === "denied" ? current : "idle"));
        },
        // TW-P0-5⑥ —— 真实音量指示：每一帧真实采到的 PCM16 求一次 RMS，
        // 不是渲染层自己画的假动画（见 `pcm16Level()` 头注）。
        onLevel: (value) => { if (current()) setLevel(value); },
      },
      { sessionToken, deviceId: deviceIdRef.current, signal: startupAbort.signal },
    ).then((handle) => {
      if (!current()) { void handle.stop().catch(() => undefined); return; }
      startingRef.current = false;
      handleRef.current = handle;
      recoveryRef.current = false;
      setReconnecting(false);
      if (autoReconnect) policyRef.current?.connected();
      setStatus("listening");
    }).catch((caught: unknown) => {
      if (!current()) return;
      startingRef.current = false;
      handleRef.current = null;
      if (caught instanceof Error && (caught.message === "CREDIT_REQUIRED" || caught.message === "CREDIT_ACCOUNTING_UNAVAILABLE")) {
        policyRef.current?.cancel(); recoveryRef.current = false; setReconnecting(false);
        setStatus("error"); setErrorReason(caught.message); setError(ERROR_TEXT[caught.message]); return;
      }
      if (caught instanceof LiveRecordingError) {
        policyRef.current?.cancel(); recoveryRef.current = false; setReconnecting(false);
        // `live-recording.ts` 已经把权限被拒绝/无设备/采音起不来分成具名的中文提示，
        // 这里原样透传，不重新发明第二套错误分类。
        setStatus(caught.kind === "permission-denied" ? "denied" : "error");
        setError(caught.message);
        return;
      }
      if (
        caught instanceof Error &&
        ["asr_draft_stream_handshake_failed", "asr_draft_stream_closed_during_capture_start", "ws_handshake_timeout"].includes(caught.message)
      ) {
        if (tryBrowserCloudSpeechFallback()) return;
        if (recover("ASR_PROVIDER_UNAVAILABLE")) return;
      }
      policyRef.current?.cancel(); recoveryRef.current = false; setReconnecting(false);
      setStatus("error");
      setError("无法启动语音识别，请重试。");
    });
  }, [getBaseText, sessionToken, locale, autoReconnect, endSession]);
  attemptRef.current = start;
  const retry = React.useCallback(() => {
    if (handleRef.current || startingRef.current || stoppingRef.current) return;
    policyRef.current?.begin();
    continuingRef.current = true;
    recoveryRef.current = true;
    setReconnecting(true);
    attemptRef.current();
  }, []);

  React.useEffect(() => {
    const online = () => policyRef.current?.online();
    window.addEventListener("online", online);
    return () => window.removeEventListener("online", online);
  }, []);

  React.useEffect(() => () => {
    policyRef.current?.cancel();
    generationRef.current += 1;
    startupAbortRef.current?.abort();
    startingRef.current = false;
    const handle = handleRef.current;
    handleRef.current = null;
    void handle?.stop().catch(() => undefined);
  }, []);

  // TW-P0-5⑥ —— 录音计时：`listening` 期间每秒 +1，不在录音时归零。纯本地
  // `setInterval`，不依赖服务端回传的任何时间戳（上游没有提供，也不需要）。
  React.useEffect(() => {
    if (status !== "listening") return;
    const timer = window.setInterval(() => setElapsedSeconds((s) => s + 1), 1_000);
    return () => window.clearInterval(timer);
  }, [status]);

  return {
    status,
    listening: status === "listening",
    connecting: status === "connecting",
    stopping: status === "stopping",
    error,
    errorReason,
    start,
    stop,
    cancel,
    elapsedSeconds,
    level,
    baseText: segments.baseText,
    committedText: segments.committedText,
    partialText: segments.partialText,
    reconnecting,
    connectionInterrupted,
    retry,
  };
}
