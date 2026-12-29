"use client";
import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import type { Locale } from "@/lib/i18n/locale";
import { Ellipsis, Copy, Check, CircleAlert, Sparkles, Volume2, Square } from "lucide-react";
import { isBriefReply } from "@/lib/chat/reply-experience";
import { stripThinkTags } from "@/lib/guest-chat-store";
import { MessageRating } from "@/components/chat/message-rating";
import { PersistedAgentFeedback } from "@/components/chat/workbench/persisted-agent-feedback";
import type { ChatMessageIdentityIndex } from "@/lib/copilotkit-v2-message-identity";
import {
  MessageLandingTrigger, MessageLandingPanel, type MessageLandingState,
} from "@/components/chat/message-landing";
import { requestRememberStatement } from "@/lib/knowledge-graph-events";

/**
 * CK-P3（issue #2054）—— v2 轨道逐条 AI 消息的操作条：复制 / 👍👎 评分 / 对 agent 提反馈。
 *
 * 差距单一事实源 `.harness/state/chat-feature-parity-gap-2026-08-25.md` 第 7 项。
 *
 * ## 接哪一层 slot：`assistantMessage` 整组件，不是 `markdownRenderer`
 *
 * `markdownRenderer` 子 slot 的类型签名是 `Omit<ComponentProps<Streamdown>,"children">
 * & {content: string}`——只有正文，**不带 `messageId`**，逐条操作在那一层根本接不上
 * （#2046 已排除这条路，别再从那里进）。而 `CopilotChatAssistantMessageProps` 在
 * **整组件**这一层是携带 `message` 的（读 `@copilotkit/react-core@1.66.4` 的
 * `dist/copilotkit-D0aAnD3i.d.mts:757` 确认）。所以这里覆盖整个 `assistantMessage`
 * slot，内部仍然渲染框架默认的 `CopilotChatAssistantMessage`，只是补三样东西——
 * 不是本仓另写一个气泡组件（那会让两条轨道的消息渲染各自漂移）。
 *
 * ## 复制：框架**已经**有一个能用的，这里只是给它本仓的锚点
 *
 * 差距表把复制记成"全无"，实测代码更正：`CopilotChatAssistantMessage` 默认就渲染
 * toolbar，其中 `CopyButton` 的 `onClick` 是真的
 * `copyToClipboard(message.content)`（`dist/copilotkit-nRjRp2_5.mjs:5892`）。它缺的
 * 是**被验证过**和**本仓的 testid**——旧轨道 e2e 靠 `chat-message-copy` 定位。
 * 所以这里覆盖 `copyButton` slot、**沿用框架传进来的 `onClick`**（不是自己再写一次
 * `navigator.clipboard.writeText`，那就成了同一件事的第二份实现），只换外观与锚点。
 *
 * ## 评分：`resolve` 拿不到真实落库 id 就**不画**
 *
 * `rateMessage` 要求 `messageId` 指向真实 `chat_messages` 行且可归因，否则 404
 * （`submit-message-rating.ts` 三道门）。而流式消息在视图里的 `id` 是临时聚合 id。
 * 完整取证与索引怎么来的见 `lib/copilotkit-v2-message-identity.ts` 文件头。
 * 这里的纪律只有一句：`index.resolve(...)` 返回 `null` → 不渲染评分按钮。
 * 「入口消失比入口失灵诚实」——与同目录 `FeedbackButton` 在没有 `FeedbackProvider`
 * 时返回 `null` 是同一条既有裁决。
 *
 * ## 反馈：按 agent 归因，与评分不是一件事
 *
 * 消息级 👍/👎 答的是"这一条回答好不好"；`FeedbackButton` 答的是"这个 agent 老是
 * 漏掉附件"这类跨很多条消息的话，两者在下游走两条不同的路（旧轨道
 * `chat-live-message-panel.tsx` 同一段注释）。它只需要 agent id，**不**需要
 * messageId。工作台先确认该回复的持久消息身份，再从所属 run 解析真实 agent。
 * 当前 composer 的选择不会改变历史回复的反馈归属；未持久化或无法核实归属时不显示。
 */

/**
 * issue #2052（CK-P7）—— 「落地为产物」这一件的状态机接口。
 *
 * `null` = 这次挂载不具备落地条件（没有真实线程 id 或没有 bearer）⇒ 入口整个不渲染。
 * ⚠ 这里**没有** id 解析函数：那件事由上面同一个 context 里的 `identity` 回答。
 *   评分与落地问的是同一个问题（"这条气泡在 `chat_messages` 里的主键是什么"），
 *   各存一份就是同一事实两处声明。
 */
export interface AssistantMessageLandingValue {
  readonly stateFor: (chatMessageId: string) => MessageLandingState | undefined;
  readonly open: (message: { readonly id: string; readonly text: string }, locale?: Locale) => void;
  readonly updateTitle: (chatMessageId: string, title: string) => void;
  readonly cancel: (chatMessageId: string) => void;
  readonly submit: (message: { readonly id: string; readonly text: string }) => void;
}

export interface CopilotKitV2MessageActionsContextValue {
  readonly identity: ChatMessageIdentityIndex;
  /** 当前发送 agent 的真实 id；用户未选择（走服务端默认）时为 `null`。 */
  readonly agentId: string | null;
  readonly agentLabel: string | null;
  /** issue #2052（CK-P7）—— 「落地为产物」；`null` = 本次挂载不具备落地条件。 */
  readonly landing: AssistantMessageLandingValue | null;
}

const Ctx = React.createContext<CopilotKitV2MessageActionsContextValue | null>(null);

export function CopilotKitV2MessageActionsProvider({
  value,
  children,
}: {
  value: CopilotKitV2MessageActionsContextValue;
  children: React.ReactNode;
}): JSX.Element {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCopilotKitV2MessageActions(): CopilotKitV2MessageActionsContextValue | null {
  return React.useContext(Ctx);
}

/** Keep native Tab order. Only focused action buttons opt into moving between turns. */
export function useMessageToolbar(author: "user" | "assistant"): React.HTMLAttributes<HTMLDivElement> {
  const { t } = useI18n();
  return {
    role: "group",
    "aria-label": t(author === "user" ? "chatInteractions.userActions" : "chatInteractions.assistantActions"),
    "aria-keyshortcuts": "Alt+ArrowUp Alt+ArrowDown",
    "aria-description": t("chatInteractions.moveMessage"),
    onKeyDown(event) {
      if (event.defaultPrevented || !event.altKey || event.metaKey || event.ctrlKey || event.shiftKey ||
          event.nativeEvent.isComposing || !(event.target instanceof HTMLButtonElement) ||
          !event.currentTarget.contains(event.target)) return;
      const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
      const list = event.currentTarget.closest(".chat-workspace-messages");
      if (!step || !list) return;
      const groups = Array.from(list.querySelectorAll('[data-testid="copilot-assistant-toolbar"], [data-testid="copilot-user-toolbar"]'));
      for (let i = groups.indexOf(event.currentTarget) + step; i >= 0 && i < groups.length; i += step) {
        const target = groups[i]?.querySelector<HTMLButtonElement>(
          '[data-testid="chat-message-copy"], [data-testid="copilot-user-copy-button"]',
        );
        if (!target || !target.getClientRects().length) continue;
        event.preventDefault();
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: "center", inline: "nearest" });
        break;
      }
    },
  };
}

function ActionStatus({ message }: { message: string }) {
  return (
    <span role="status" data-action-status aria-atomic="true"
      className={message ? "ml-1 min-w-0 self-center text-12 text-muted-foreground" : "sr-only"}>
      {message}
    </span>
  );
}

// Keep one transient clipboard receipt. A delayed older operation cannot replace a newer one.
let clearLatestCopy: (() => void) | null = null;

/** Both SDK slots supply a Promise<boolean> at runtime despite the public void handler type. */
export function CopilotKitV2CopyButton({
  onClick,
  messageId,
  user = false,
}: {
  onClick?: (event: React.MouseEvent<HTMLButtonElement>) => unknown;
  messageId?: string;
  user?: boolean;
}): JSX.Element {
  const { t } = useI18n();
  const [state, setState] = React.useState<"idle" | "busy" | "copied" | "failed">("idle");
  const busy = React.useRef(false);
  const clear = React.useCallback(() => setState("idle"), []);
  React.useEffect(() => () => {
    if (clearLatestCopy === clear) clearLatestCopy = null;
  }, [clear]);
  React.useEffect(() => {
    if (state !== "copied" && state !== "failed") return;
    const timer = window.setTimeout(() => setState("idle"), state === "copied" ? 2000 : 4000);
    return () => window.clearTimeout(timer);
  }, [state]);

  const result = state === "copied" ? t("chatInteractions.copyDone")
    : state === "failed" ? t("chatInteractions.copyFailed") : "";
  return (
    <span className="inline-flex min-w-0 max-w-full items-center">
      <button
        type="button"
        data-testid={user ? "copilot-user-copy-button" : "chat-message-copy"}
        data-message-id={messageId}
        aria-label={t("chatInteractions.copyMessage")}
        aria-busy={state === "busy"}
        title={result || t("chatInteractions.copyMessage")}
        onClick={async (event) => {
          if (busy.current) return;
          clearLatestCopy?.();
          clearLatestCopy = clear;
          busy.current = true;
          setState("busy");
          try {
            const copied = await onClick?.(event);
            if (clearLatestCopy === clear) setState(copied === true ? "copied" : "failed");
          } catch {
            if (clearLatestCopy === clear) setState("failed");
          } finally {
            busy.current = false;
          }
        }}
        className="inline-grid h-5 w-5 place-items-center rounded text-muted-foreground transition-colors duration-fast hover:bg-muted hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {state === "copied" ? <Check aria-hidden className="h-3 w-3 text-primary" />
          : state === "failed" ? <CircleAlert aria-hidden className="h-3 w-3 text-warning" />
          : <Copy aria-hidden className="h-3 w-3" />}
      </button>
      <ActionStatus message={result} />
    </span>
  );
}

type ReadState = "idle" | "preparing" | "playing" | "failed";
// Ownership is per playback, not per message. Replaying the same answer creates a new request.
let activeReading: AbortController | null = null;

function cancelSpeech() {
  try {
    window.speechSynthesis?.cancel();
  } catch {
    // The browser may expose an unusable speech service. Local playback can still work.
  }
}

/** The local voice endpoint limits a single request. Continue at a sentence or code point boundary. */
function nextSegment(text: string) {
  if (text.length <= 1200) return text;
  const prefix = text.slice(0, 1200);
  const stop = Math.max(...["。", "！", "？", "\n", ". "].map((p) => prefix.lastIndexOf(p)));
  if (stop >= 600) return prefix.slice(0, stop + 1);
  return prefix.replace(/[\uD800-\uDBFF]$/, "");
}

function readMessage(text: string, request: AbortController, update: (state: ReadState) => void) {
  const { signal } = request;
  let releaseAudio: (() => void) | undefined;
  const finish = (state: "failed" | "idle") => {
    if (activeReading !== request) return;
    activeReading = null;
    releaseAudio?.();
    update(state);
  };
  signal.addEventListener("abort", () => {
    finish("idle");
    cancelSpeech();
  }, { once: true });

  function speak(remaining: string) {
    if (signal.aborted || activeReading !== request) return;
    if (!remaining) return finish("idle");
    const part = nextSegment(remaining);
    try {
      const utterance = new SpeechSynthesisUtterance(part);
      utterance.lang = /[\u4e00-\u9fa5]/.test(part) ? "zh-CN" : "en-US";
      utterance.onend = () => speak(remaining.slice(part.length));
      utterance.onerror = () => finish("failed");
      update("playing");
      window.speechSynthesis.speak(utterance);
    } catch {
      finish("failed");
    }
  }

  async function local(remaining: string): Promise<void> {
    if (signal.aborted) return;
    if (!remaining) return finish("idle");
    update("preparing");
    const part = nextSegment(remaining);
    let settled = false;
    const fallback = () => {
      if (signal.aborted || settled) return;
      settled = true;
      releaseAudio?.();
      speak(remaining);
    };
    try {
      const response = await fetch("/_core/audio/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: part }),
        signal,
      });
      if (signal.aborted) return;
      if (!response.ok || !response.headers.get("content-type")?.startsWith("audio/")) return fallback();
      const blob = await response.blob();
      if (signal.aborted) return;
      if (blob.size < 64) return fallback();
      const audio = new Audio();
      const url = URL.createObjectURL(blob);
      releaseAudio = () => {
        releaseAudio = undefined;
        audio.onended = audio.onerror = null;
        audio.pause();
        audio.removeAttribute("src");
        URL.revokeObjectURL(url);
      };
      audio.onended = () => {
        if (settled || signal.aborted) return;
        settled = true;
        releaseAudio?.();
        void local(remaining.slice(part.length));
      };
      audio.onerror = fallback;
      audio.src = url;
      await audio.play();
      if (!signal.aborted && !settled) update("playing");
    } catch {
      fallback();
    }
  }

  if (window.location.hostname === "127.0.0.1" || window.location.hostname === "localhost") {
    void local(text);
  } else {
    speak(text);
  }
}

export function CopilotKitV2ReadAloudButton({
  messageId,
  text,
}: {
  readonly messageId: string;
  readonly text: string;
}): JSX.Element | null {
  const { t } = useI18n();
  const [state, setState] = React.useState<ReadState>("idle");
  const owner = React.useRef<AbortController | null>(null);
  React.useEffect(() => () => {
    if (activeReading === owner.current) owner.current?.abort();
  }, [messageId]);
  React.useEffect(() => {
    if (state !== "failed") return;
    const timer = window.setTimeout(() => setState("idle"), 4000);
    return () => window.clearTimeout(timer);
  }, [state]);

  const cleaned = stripThinkTags(text);
  if (cleaned === "") return null;
  const speaking = state === "preparing" || state === "playing";
  const label = speaking
    ? t("bilingualR13R14.chat.ux.stopReadAloud")
    : t("bilingualR13R14.chat.ux.readAloud");
  return (
    <span className="inline-flex min-w-0 max-w-full items-center">
      <button
        type="button"
        data-testid="assistant-read-aloud-btn"
        data-message-id={messageId}
        data-speaking={speaking ? "true" : "false"}
        aria-label={label}
        aria-pressed={speaking}
        aria-busy={state === "preparing"}
        title={label}
        onClick={() => {
          const stopping = activeReading !== null && activeReading === owner.current;
          if (activeReading) activeReading.abort();
          else cancelSpeech();
          if (stopping) return;
          const request = new AbortController();
          activeReading = owner.current = request;
          readMessage(cleaned, request, setState);
        }}
        className="inline-grid h-5 w-5 place-items-center rounded text-muted-foreground transition-colors duration-fast hover:bg-muted hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {speaking ? <Square aria-hidden className="h-3 w-3 fill-current text-primary" />
          : <Volume2 aria-hidden className="h-3 w-3" />}
      </button>
      <ActionStatus message={state === "preparing" ? t("chatInteractions.readPreparing")
        : state === "failed" ? t("chatInteractions.readFailed") : ""} />
    </span>
  );
}

/**
 * 挂进 `additionalToolbarItems` 的那一组：反馈 + 评分。
 * 两者的渲染条件各自独立（见文件头），不是一个开关控制两个。
 */
export function CopilotKitV2MessageExtraActions({ messageId, projectId = null, text }: {
  messageId: string;
  projectId?: string | null;
  text?: string;
}): JSX.Element | null {
  const ctx = useCopilotKitV2MessageActions();
  const chatMessageId = ctx?.identity.resolve(messageId) ?? null;
  const { t } = useI18n();
  const [open, setOpen] = React.useState(false);
  const trigger = React.useRef<HTMLButtonElement>(null);
  const region = React.useId();
  const compact = text !== undefined && isBriefReply(text);
  const extra = (
    <>
      {text !== undefined && <CopilotKitV2ReadAloudButton messageId={messageId} text={text} />}
      {ctx && <PersistedAgentFeedback messageId={ctx.identity.resolvePersisted(messageId)} projectId={projectId} />}
      {text !== undefined && <CopilotKitV2MessageLandingTrigger messageId={messageId} text={text} />}
    </>
  );
  return (
    <>
      {chatMessageId !== null && <MessageRating messageId={chatMessageId} revealOnHover={false} />}
      {compact ? (
        <span className="inline-flex flex-wrap items-center gap-1"
          onKeyDown={(event) => {
            if (!open || event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing) return;
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
            trigger.current?.focus();
          }}
        >
          <button type="button" ref={trigger} data-testid="chat-reply-more" aria-expanded={open} aria-controls={region}
            aria-label={t("chatInteractions.moreReplyActions")} title={t("chatInteractions.moreReplyActions")}
            onClick={() => setOpen(value => !value)}>
            <Ellipsis aria-hidden className="h-4 w-4" />
          </button>
          <span id={region} hidden={!open} className={open ? "inline-flex flex-wrap items-center gap-1" : undefined}>{extra}</span>
        </span>
      ) : extra}
    </>
  );
}

/**
 * issue #2052（CK-P7）—— 逐条 AI 消息的「落地为产物（草稿）」。
 *
 * ## 为什么在这个文件里，而不是自己再换一次 `assistantMessage` slot
 *
 * CK-P3（#2054）已经为了复制/评分/反馈换过一次这个 slot 了。同一个 slot 换两次
 * 会渲染出**两个气泡外壳**——两条并行线撞在同一层的既知风险，先合入的那份是骨架，
 * 后来的挂件并进去。所以这里只是那条操作条上的第四件，与它们共用同一份 context。
 *
 * ## 2026-08-27：入口拆成 Trigger（进 `additionalToolbarItems`）+ Panel（仍是兄弟节点）
 *
 * 此前整块（含"未打开"态的整行文字按钮）都作为气泡的兄弟节点挂在下方，人类反馈
 * 这个入口应该读作"消息操作条上的一个图标"，不是自成一行的文字按钮（对照 Claude
 * Design 原型）。落地的完整交互仍然是「触发 → 标题表单 → 已落地卡片」三态，后两态
 * 需要的宽度（输入框/错误文案/结构化卡片）塞不进行内工具栏，所以只有**触发器**
 * 这一态挪进 `additionalToolbarItems`（与复制/反馈/评分同一排），表单/完成态仍是
 * 块级兄弟节点渲染在下方（见 `V2AssistantMessageImpl`）——不是把整个三态交互塞进
 * 工具栏撑变形。
 *
 * ## 渲染门（与评分同一条纪律，不是新发明的）
 *
 * 三者俱全才画：真实线程 id + bearer（两者合成 `ctx.landing !== null`）+ 这条消息的
 * 真实落库 id（`ctx.identity.resolve(...)`）。缺任何一件都不渲染——正在流的那条消息
 * 还没落库，它本来就不该能被落地；画出来点了必 404 才是本仓反复判 0 的那种假入口。
 *
 * ⚠ 用 `resolvePersisted` 而**不是** `resolve`：后者额外过一道归因门（`agentRunId`），
 *   那是**评分**的服务端判据（`submit-message-rating.ts` 第三道
 *   `ratings.resolveForMessage`）。落地为产物的服务端门里没有这一条
 *   （`land-as-artifact.ts` 只做 `findMessageLocation` + 可见性），用 `resolve` 会把
 *   一条合法可落地、只是没有 `agentRunId` 的历史消息的入口**静默藏掉**——按钮不
 *   出现、不报错、不留痕，是最难被发现的那种假阴性。两个出口的完整依据见
 *   `lib/copilotkit-v2-message-identity.ts` 的 `resolvePersisted` 文档。
 */
function resolveLandableMessage(
  ctx: CopilotKitV2MessageActionsContextValue,
  messageId: string,
  text: string,
): { chatMessageId: string; message: { id: string; text: string } } | null {
  if (ctx.landing === null) return null;
  const chatMessageId = ctx.identity.resolvePersisted(messageId);
  if (chatMessageId === null || text === "") return null;
  return { chatMessageId, message: { id: chatMessageId, text } };
}

/** 消息动作条里的图标触发器——与 `CopilotKitV2MessageExtraActions` 同一排。 */
export function CopilotKitV2MessageLandingTrigger({
  messageId,
  text,
}: {
  messageId: string;
  text: string;
}): JSX.Element | null {
  const { locale } = useI18n();
  const ctx = useCopilotKitV2MessageActions();
  if (ctx === null) return null;
  const resolved = resolveLandableMessage(ctx, messageId, text);
  if (resolved === null) return null;
  const landing = ctx.landing!;
  const { chatMessageId, message } = resolved;
  return (
    <MessageLandingTrigger
      message={message}
      state={landing.stateFor(chatMessageId)}
      onOpen={() => landing.open(message, locale)}
    />
  );
}

/**
 * issue #4179（F17 手动入口 ①）—— 用户自己发的消息旁的「记住这句」。
 *
 * ## 为什么只挂在 `userMessage` 一侧，不需要另外判断「是不是用户自己发的」
 *
 * 这个组件只由 `V2UserMessageImpl`（`copilotkit-v2-user-message.tsx`）在 `userMessage`
 * slot 里实例化——`assistantMessage` slot 是另一份组件（`V2AssistantMessage`），根本不会
 * 引用它，AI 回答旁天然不出现这个按钮（issue 要求的「AI 回答不该被用户『记住』成用户自己的
 * 陈述」由此满足，不是靠一个运行期判断）。而 v2 轨道的 `UserMessage`（AG-UI 协议，
 * `@ag-ui/core` 的 `UserMessageSchema`）本身只有 `id/role/content`，没有 authorId——这条轨道
 * 的每一条 `user` 消息，协议层面就是当前这个会话唯一的发言者，不存在"同一条 `role: user`
 * 消息可能是别人发的"这种情况，不需要也没有额外的身份字段可判。
 *
 * ## 点击之后发生了什么（不直接写入）
 *
 * `requestRememberStatement`（`lib/knowledge-graph-events.ts`）只是发一个请求：真正执行的
 * 是订阅方 `copilotkit-v2-panel-body.tsx` 的 `send()`——把这句话包成「记住：{原文}」当一条
 * 新消息发出去，走 F17 已有的 `detectMemoryIntent` → `cards.open` → 确认卡路径。回答下方
 * 出现的是**确认卡**，不是直接记住；用户要再点一次卡片上的「记住」才真正生效（F17 既有规矩，
 * 这里不新开一条能绕过确认卡的路）。
 */
export function CopilotKitV2RememberMessageButton({ text }: { text: string }): JSX.Element | null {
  const { t } = useI18n();
  const trimmed = text.trim();
  if (trimmed === "") return null;
  return (
    <button
      type="button"
      data-testid="chat-message-remember"
      aria-label={t("chatInteractions.remember")}
      title={t("chatInteractions.remember")}
      onClick={() => requestRememberStatement(trimmed)}
      className="inline-grid h-5 w-5 place-items-center rounded text-muted-foreground transition-colors duration-fast hover:bg-muted hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Sparkles aria-hidden className="h-3 w-3" />
    </button>
  );
}

/** 打开后的表单/提交中/出错/完成四态——仍是气泡下方的块级兄弟节点。 */
export function CopilotKitV2MessageLandingPanel({
  messageId,
  text,
}: {
  messageId: string;
  text: string;
}): JSX.Element | null {
  const ctx = useCopilotKitV2MessageActions();
  if (ctx === null) return null;
  const resolved = resolveLandableMessage(ctx, messageId, text);
  if (resolved === null) return null;
  const landing = ctx.landing!;
  const { chatMessageId, message } = resolved;
  return (
    <MessageLandingPanel
      message={message}
      state={landing.stateFor(chatMessageId)}
      onTitleChange={(title) => landing.updateTitle(chatMessageId, title)}
      onCancel={() => landing.cancel(chatMessageId)}
      onSubmit={() => landing.submit(message)}
    />
  );
}
