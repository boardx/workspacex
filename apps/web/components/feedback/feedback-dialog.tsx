"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { X, Bug, Lightbulb, Check, Loader2, ThumbsUp, Paperclip, FileText, PencilRuler, Maximize2, Minimize2, AlertTriangle, Pause } from "lucide-react";
import { ApiError, getStoredSessionToken } from "@/lib/api-client";
import { describeFailure as describeGenericFailure } from "@/lib/design-failure";
import { useAsrDraft } from "@/lib/use-asr-draft";
import { useAudioInputDevices } from "@/lib/use-audio-input-devices";
import { useComposerVoiceSession, SILENCE_AUTO_PAUSE_AFTER_SECONDS } from "@/lib/use-composer-voice-session";
import { ComposerVoiceControl, formatElapsed } from "@/components/chat/chat-composer-voice-control";
import { ComposerStatusBar, voiceErrorStatus, type ComposerStatusAction } from "@/components/chat/chat-composer-status-bar";
import {
  FEEDBACK_ATTACHMENT_ACCEPT,
  FEEDBACK_ATTACHMENT_LIMIT,
  FEEDBACK_KINDS,
  createFeedbackDraft,
  currentAppVersion,
  fetchFeedbackAttachmentObjectUrl,
  isImageAttachmentMime,
  listFeedback,
  resolveFeedbackAttachmentMime,
  structureFeedbackDraft,
  submitFeedback,
  uploadFeedbackAttachment,
  type FeedbackAttachmentMime,
  type FeedbackItem,
  type FeedbackKind,
  type FeedbackStatus,
  type FeedbackStructured,
  type FeedbackTarget,
} from "@/lib/live-feedback";
import { FeedbackTagsInput, commitFeedbackTags } from "./feedback-tags";
import { useFeedbackScreenshot } from "./feedback-screenshot";
import { FeedbackStructuredView, STRUCTURED_FIELDS, feedbackStructuredFieldLabel } from "./feedback-structured";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/files/overlay";
import { TextAttachmentPreview } from "@/components/chat/chat-attachment-preview-modal";
import { useI18n } from "@/lib/i18n/provider";
import { useOptionalSession } from "@/components/session/session-provider";
import { translate, type MessageKey } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/locale";
import { cn } from "@/lib/utils";

/** 附件上限与类型白名单都从契约来（UC-17.8 D3），本文件不写第二份。 */
const MAX_ATTACHMENTS = FEEDBACK_ATTACHMENT_LIMIT;

/** 把一次失败翻译成人能读的一句话（统一走 `lib/design-failure.ts` 单源，不上屏内部错误码或裸 `Failed to fetch`）。 */
const describeFailure = describeGenericFailure;

/**
 * FB-2 —— 提交反馈的弹层（两个标签页：提交 / 我提过的）。
 * 1) 提交成功后自动切到「我提过的」，立刻看到排第一行的记录与状态；
 * 2) 上下文（当前页面、版本、账号）显式展示（I-F1），不暗中收集；
 * 3) 不做乐观提交：先等服务端，失败如实说明未保存，成功后才切标签页。
 */

const KIND_ICON: Record<FeedbackKind, typeof Bug> = { 缺陷: Bug, 需求: Lightbulb };

const TITLE_MAX = 120;
const DETAIL_MAX = 4000;

/**
 * 2026-09-10 人类反馈：提交表单**不再单开一排结构化输入框**（使用场景 / 期望能力 /
 * 优先级 …）。review 阶段只留「标题」+「详细说说」两个东西，AI 整理出来的结构化内容
 * **按模板铺进「详细说说」**——用户在一个框里改完，而不是在三个小框和一个大框之间
 * 来回跳。字段名与顺序仍然只有一份（`STRUCTURED_FIELDS`），这里只是把它渲染成文本。
 *
 * 值为空的字段直接跳过：一个「期望能力：」后面空着的小节，读的人分不清是"没填"还是
 * "AI 漏了"，不如不出现。
 */
export function structuredToText(kind: FeedbackKind, structured: FeedbackStructured | null | undefined): string {
  if (structured == null) return "";
  const blocks: string[] = [];
  for (const f of STRUCTURED_FIELDS[kind]) {
    const v = (structured as Record<string, string | undefined>)[f.key];
    if (typeof v !== "string" || v.trim() === "") continue;
    blocks.push(`${f.label}：\n${v.trim()}`);
  }
  return blocks.join("\n\n");
}

/**
 * 把 AI 整理出的正文与结构化小节合成一段「详细说说」。两边都可能为空——
 * 只有正文就是正文，只有小节就是小节，都有就用一个空行隔开。
 * ⚠ 超出 `DETAIL_MAX` 时截断到上限：这段文本会直接进 `maxLength` 受控的 textarea，
 * 留着超长内容会让「提交」按钮永远点不动，用户还看不出为什么。
 */
export function composeReviewDetail(kind: FeedbackKind, detail: string, structured: FeedbackStructured | null | undefined): string {
  const body = detail.trim();
  const tail = structuredToText(kind, structured);
  const merged = body !== "" && tail !== "" ? `${body}\n\n${tail}` : body !== "" ? body : tail;
  return merged.slice(0, DETAIL_MAX);
}

const STATUS_TONE: Record<FeedbackStatus, "warning" | "ai" | "primary" | "neutral"> = {
  待处理: "warning",
  已进入迭代: "ai",
  已修复: "primary",
  不做: "neutral",
  已归档: "neutral",
};

/**
 * 「套用模板」——空白骨架，小节标题**从 `STRUCTURED_FIELDS` 派生**，与 AI 整理出的内容
 * 铺进正文时用的标题（`structuredToText`）是同一份。
 *
 * ⚠ 此前这里手写着另一套措辞（「背景 / 想解决的问题」「期望的效果」），与字段表的
 * 「使用场景」「期望能力」是同一件事的第二份副本——用户自己按模板写的和 AI 整理出来的
 * 长得不一样，后台分诊的人读到两种小节名。同一事实不写第二处（见 AGENTS.md）。
 *
 * 复现步骤这类多行字段给一个 `1. 2. 3.` 的编号骨架，其余留一行空白让人填。
 */
function feedbackTemplates(locale: Locale): Record<FeedbackKind, string> { return Object.fromEntries(
  FEEDBACK_KINDS.map((k) => [
    k,
    STRUCTURED_FIELDS[k].map((f) => `${feedbackStructuredFieldLabel(f, locale)}：\n${f.multiline === true ? "1. \n2. \n3. \n" : "\n"}`).join("\n"),
  ]),
) as Record<FeedbackKind, string>; }

/**
 * 2026-09-02 人类要求：表单去掉「一句话说清楚」，只留「详细说说」。契约的 `title` 仍然
 * 必填（`.min(1).max(120)`，后台列表靠它），所以标题从正文**派生**：AI 整理过就用 AI 给的
 * 标题；否则取正文第一句（到第一个句号/换行为止），截到 120 字。这里不发明第二个字段。
 */
export function deriveFeedbackTitle(detail: string): string {
  const firstLine = detail.trim().split(/\r?\n/).find((l) => l.trim() !== "") ?? "";
  const firstSentence = firstLine.split(/[。！？!?]/)[0] ?? "";
  const picked = (firstSentence.trim() !== "" ? firstSentence : firstLine).trim();
  return picked.slice(0, TITLE_MAX);
}

/**
 * FB-5——一张待提交的图片附件。`previewUrl` 是**本地** `URL.createObjectURL(file)`，
 * 不是后端下载地址：上传成功之前后端还没有这个字节，上传成功之后也没必要再多打
 * 一次下载请求去显示一张浏览器已经有原始 `File` 的图——同 `fetchFeedbackAttachmentObjectUrl`
 * 只用于「我提过的」列表里回看**别的**（已经离开这次会话的）反馈的既有附件。
 */
interface PendingAttachment {
  readonly localId: string;
  readonly file: File;
  /** UC-17.8 D3：经 `resolveFeedbackAttachmentMime` 解出的真实类型，上传时原样带上。 */
  readonly mime: FeedbackAttachmentMime;
  /** 图片才有本地预览；PDF/文本没有 blob 缩略图，用文件类型图标 + 文件名。 */
  readonly previewUrl: string | null;
  readonly status: "uploading" | "done" | "failed";
  readonly attachmentId?: string;
  readonly error?: { cause: unknown };
}

const FEEDBACK_KIND_KEYS: Record<FeedbackKind, MessageKey> = { 缺陷: "feedbackOverlay.kind.bug", 需求: "feedbackOverlay.kind.request" };
const FEEDBACK_STATUS_KEYS: Record<FeedbackStatus, MessageKey> = { 待处理: "feedbackOverlay.status.pending", 已进入迭代: "feedbackOverlay.status.iteration", 已修复: "feedbackOverlay.status.fixed", 不做: "feedbackOverlay.status.declined", 已归档: "feedbackOverlay.status.archived" };

function targetHeading(target: FeedbackTarget, label: string | null, locale: Locale = "zh-CN"): string {
  if (target.kind === "product") return translate(locale, "feedbackOverlay.heading.product");
  const noun = target.kind === "agent" ? "Agent" : "Skill";
  const shown = label ?? (target.kind === "agent" ? target.agentId : target.skillId);
  return translate(locale, "feedbackOverlay.heading.object", { kind: noun, name: shown });
}

interface UnsentFeedbackDraft {
  readonly detail: string;
  readonly kind?: FeedbackKind;
  readonly tags?: readonly string[];
  readonly tagDraft?: string;
}

const memoryUnsentDrafts = new Map<string, UnsentFeedbackDraft>();

function buildUnsentDraftKey(target: FeedbackTarget, userId?: string | null, orgId?: string | null): string {
  const scope = `${encodeURIComponent(userId ?? "anon")}:${encodeURIComponent(orgId ?? "default")}`;
  const targetKey = target.kind === "product" ? "product" : `${target.kind}:${encodeURIComponent(target.kind === "agent" ? target.agentId : target.skillId)}`;
  return `wsx.feedback-unsent-draft:${scope}:${targetKey}`;
}

function readUnsentDraft(key: string): UnsentFeedbackDraft | null {
  try {
    const raw = window.sessionStorage.getItem(key);
    if (raw === null) { memoryUnsentDrafts.delete(key); return null; }
    const parsed = JSON.parse(raw) as Partial<UnsentFeedbackDraft>;
    if (typeof parsed?.detail !== "string" || parsed.detail.trim() === "") return null;
    const validKind = FEEDBACK_KINDS.includes(parsed.kind as FeedbackKind) ? (parsed.kind as FeedbackKind) : undefined;
    const validTags = Array.isArray(parsed.tags) ? parsed.tags.filter((x): x is string => typeof x === "string") : undefined;
    return { detail: parsed.detail.slice(0, DETAIL_MAX), kind: validKind, tags: validTags, tagDraft: typeof parsed.tagDraft === "string" ? parsed.tagDraft : undefined };
  } catch {
    const mem = memoryUnsentDrafts.get(key);
    return mem && mem.detail.trim() !== "" ? mem : null;
  }
}

function writeUnsentDraft(key: string, draft: UnsentFeedbackDraft): void {
  memoryUnsentDrafts.set(key, draft);
  try { window.sessionStorage.setItem(key, JSON.stringify(draft)); } catch { /* sessionStorage 不可用时退回内存态 */ }
}

function clearUnsentDraft(key: string): void {
  memoryUnsentDrafts.delete(key);
  try { window.sessionStorage.removeItem(key); } catch { /* ignore */ }
}

export function FeedbackDialog({
  target,
  targetLabel,
  onClose,
  onDraftSaved,
  afterSubmit,
  onSubmitted,
}: {
  afterSubmit?: "inbox";
  onSubmitted?: (feedbackId: string) => void;
  target: FeedbackTarget;
  targetLabel: string | null;
  onClose: () => void;
  /**
   * 存草稿成功后的去向。缺省 = 关弹层并跳 `/platform-admin/feedback-drafts`；
   * 取材页（`/preview/feedback-design-loop`）传一个不导航的回调好把「已存草稿」回执拍下来。
   */
  onDraftSaved?: (draftId: string) => void;
}) {
  const { locale, t } = useI18n();
  const session = useOptionalSession()?.session;
  const draftKey = buildUnsentDraftKey(target, session?.userId, session?.currentOrgId);
  const initialDraft = React.useMemo(() => readUnsentDraft(draftKey), [draftKey]);
  // Public links carry access tokens in their path. Only include the route template in feedback.
  const pathname = usePathname()?.replace(/^\/(share\/(?:board|chat)|surveys|d)\/[^/]+/, "/$1/[token]");
  const router = useRouter();
  const [tab, setTab] = React.useState<"submit" | "mine">("submit");
  const [fullscreen, setFullscreen] = React.useState(false);
  /** issue #2679 ②——两段式：compose（正文 + 语音 + 附件）→ AI 整理 → review（分类/标题/正文确认后提交）。 */
  const [stage, setStage] = React.useState<"compose" | "review">("compose");
  const [kind, setKind] = React.useState<FeedbackKind>(() => initialDraft?.kind ?? "缺陷");
  const [detail, setDetail] = React.useState(() => initialDraft?.detail ?? "");
  const [tags, setTags] = React.useState<readonly string[]>(() => initialDraft?.tags ?? []);
  const [tagDraft, setTagDraft] = React.useState(() => initialDraft?.tagDraft ?? "");
  const [draftPreserved, setDraftPreserved] = React.useState(() => initialDraft !== null);
  /** review 阶段可编辑的标题；compose 阶段还没有标题概念。 */
  const [title, setTitle] = React.useState("");
  const [draftSaved, setDraftSaved] = React.useState(false);
  const [draftBusy, setDraftBusy] = React.useState(false);
  const [draftError, setDraftError] = React.useState<{ cause: unknown } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<{ cause: unknown } | null>(null);
  const [justSubmitted, setJustSubmitted] = React.useState<string | null>(null);

  const [structuring, setStructuring] = React.useState(false);
  const [structureError, setStructureError] = React.useState<{ cause: unknown } | null>(null);
  const detailRef = React.useRef(detail);
  detailRef.current = detail;
  const updateDetail = React.useCallback((next: string) => {
    detailRef.current = next;
    setDetail(next);
  }, []);
  const mountedRef = React.useRef(true);
  React.useEffect(() => {
    // StrictMode 在首次挂载时会重放 effect，重新挂载后仍应接收整理结果。
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  const draftGenerationRef = React.useRef(0);
  const prevDraftKeyRef = React.useRef(draftKey);
  React.useEffect(() => {
    if (prevDraftKeyRef.current === draftKey) return;
    prevDraftKeyRef.current = draftKey;
    const nextDraft = readUnsentDraft(draftKey);
    draftGenerationRef.current += 1;
    setStructuring(false);
    setStage("compose");
    setTitle("");
    setKind(nextDraft?.kind ?? "缺陷");
    updateDetail(nextDraft?.detail ?? "");
    setTags(nextDraft?.tags ?? []);
    setTagDraft(nextDraft?.tagDraft ?? "");
    setDraftPreserved(nextDraft !== null);
  }, [draftKey, updateDetail]);

  // FB-5——图片附件。见 `PendingAttachment` 头注：上传发生在"选择文件"那一刻，
  // 不是"点提交"那一刻——用户可能边说边贴图，提交时只是把已经攒好的 id 列表带上。
  const [attachments, setAttachments] = React.useState<readonly PendingAttachment[]>([]);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  /** 图片区域正被拖着东西悬停——只用来切一下描边样式，不影响能不能放（`addAttachments` 自己会截到上限）。 */
  const [dragOver, setDragOver] = React.useState(false);
  /** issue #2679 ③——点开预览用：待提交附件的本地 blob URL，或「我提过的」列表里已加载出的 blob URL。 */
  const [preview, setPreview] = React.useState<{ url: string; name: string } | null>(null);

  const appVersion = currentAppVersion();
  const detailInputRef = React.useRef<HTMLTextAreaElement>(null);

  // issue #2679 ①——麦克风设备选择。复用 chat composer 同一套 hook（`wsx.micDeviceId`，
  // 记的是全站唯一一份选择，不在这里另开一份），只在开始录音那一刻把 `deviceId` 交给
  // `useAsrDraft`（同 chat composer 的既有边界：选择是纯 UI 状态，使用才触达采音层）。
  const micDevices = useAudioInputDevices();
  const speech = useAsrDraft({
    getBaseText: () => detailRef.current,
    onTranscript: (fullText) => updateDetail(fullText),
    sessionToken: getStoredSessionToken() ?? "",
    deviceId: micDevices.selectedDeviceId ?? undefined,
  });
  /** 复用 chat composer 的分段胶囊按钮 + 底部状态栏组件与语音会话状态机，不维护第二套录音 UI。 */
  const voice = useComposerVoiceSession(speech, {
    setDraft: (text) => updateDetail(text),
    getDraft: () => detailRef.current,
  });

  // 录音落到 `done`（用户点停止而非暂停/丢弃）时触发 AI 整理；若整理途中关窗或清空草稿则忽略过期结果。
  const prevVoicePhaseRef = React.useRef(voice.phase);
  React.useEffect(() => {
    const prev = prevVoicePhaseRef.current;
    prevVoicePhaseRef.current = voice.phase;
    if (prev === voice.phase) return;
    if (voice.phase !== "done") return;
    const transcript = detailRef.current.trim();
    if (transcript === "") return;
    const gen = draftGenerationRef.current;
    setStructuring(true);
    setStructureError(null);
    structureFeedbackDraft(transcript)
      .then((draft) => {
        if (!mountedRef.current || draftGenerationRef.current !== gen) return;
        setKind(draft.kind);
        setTitle(draft.title);
        updateDetail(composeReviewDetail(draft.kind, draft.detail, draft.structured));
      })
      .catch((err) => {
        if (!mountedRef.current || draftGenerationRef.current !== gen) return;
        setStructureError({ cause: err });
        setTitle(deriveFeedbackTitle(transcript));
      })
      .finally(() => {
        if (!mountedRef.current || draftGenerationRef.current !== gen) return;
        setStructuring(false);
        setStage("review");
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 只在 `voice.phase` 落到 done 的边沿触发，正文只在触发那一刻读一次快照（ref）。
  }, [voice.phase]);

  /**
   * 录音状态栏——与 chat composer 同一份文案/操作模式（`copilotkit-v2-panel-body.tsx`
   * 的 `composerStatusBar` 计算），只是砍掉本弹层用不到的两态（`stopping` 这里合并进
   * "整理中" 展示、`agent.isRunning`/附件上传中那两条属于 chat 场景不适用）。
   * `done` 态本弹层不需要单独一条状态栏——「已转录」之后紧接着就是 `structuring`
   * 把它整理进 review 阶段的字段，用户看到的是字段本身，不是再多一条「已转录 N 字」。
   */
  const voiceStatusBar: React.ReactNode = (() => {
    const chars = voice.transcribedChars;
    if (voice.phase === "connecting") {
      return (
        <ComposerStatusBar tone="neutral" testId="feedback-voice-connecting" icon={<Loader2 className="h-4 w-4 animate-spin" />}
          title={t("chatComposer.voiceConnecting")} description={t("chatComposer.voiceConnectingHint")}
          actions={[{ label: t("common.cancel"), onClick: voice.discard, testId: "feedback-voice-cancel" }]} />
      );
    }
    if (voice.phase === "listening" && voice.silenceHint) {
      return (
        <ComposerStatusBar tone="warning" testId="feedback-voice-listening" icon={<AlertTriangle className="h-4 w-4" />}
          title={t("chatComposer.voiceSilent", { seconds: voice.silentSeconds })}
          description={t("chatComposer.voiceSilentHint") + (voice.autoPause ? t("chatComposer.voiceAutoPauseHint", { seconds: SILENCE_AUTO_PAUSE_AFTER_SECONDS }) : "")}
          actions={[
            { label: t("chatComposer.changeMicrophone"), onClick: voice.requestDeviceMenu, testId: "feedback-voice-switch-device" },
            { label: t("chatComposer.stop"), onClick: voice.finish, variant: "solid-destructive", testId: "feedback-voice-stop" },
          ]} />
      );
    }
    if (voice.phase === "listening") {
      return (
        <ComposerStatusBar tone="destructive" testId="feedback-voice-listening"
          icon={<span className="h-2 w-2 animate-pulse rounded-pill bg-destructive" />}
          title={t("chatComposer.voiceListening", { elapsed: formatElapsed(voice.totalSeconds) })}
          description={t("feedbackOverlay.voice.listeningHint", { count: chars })}
          actions={[
            { label: t("chatComposer.pause"), onClick: voice.pause, testId: "feedback-voice-pause" },
            { label: t("chatComposer.stop"), onClick: voice.finish, variant: "solid-destructive", testId: "feedback-voice-stop" },
          ]} />
      );
    }
    if (voice.phase === "stopping" || structuring) {
      return (
        <ComposerStatusBar tone="neutral" testId="feedback-voice-stopping" icon={<Loader2 className="h-4 w-4 animate-spin" />}
          title={voice.phase === "stopping" ? t("chatComposer.voiceStopping") : t("feedbackOverlay.voice.structuring")}
          description={voice.phase === "stopping" ? t("chatComposer.voiceStoppingHint") : undefined} />
      );
    }
    if (voice.phase === "paused") {
      return (
        <ComposerStatusBar tone="neutral" testId="feedback-voice-paused" icon={<Pause className="h-4 w-4" />}
          title={t("chatComposer.voicePaused", { elapsed: formatElapsed(voice.totalSeconds) })}
          description={t("chatComposer.voicePausedHint", { count: chars })}
          actions={[
            { label: t("chatComposer.discard"), onClick: voice.discard, testId: "feedback-voice-cancel" },
            { label: t("chatComposer.continue"), onClick: voice.start, testId: "feedback-voice-resume" },
            { label: t("chatComposer.done"), onClick: voice.finish, variant: "solid", testId: "feedback-voice-finish" },
          ]} />
      );
    }
    if (voice.phase === "error") {
      // 说什么、给不给「重试」：与另一处 composer 共用 `voiceErrorStatus`（chat-composer-status-bar.tsx）。
      const bar = voiceErrorStatus(speech, { onRetry: voice.start, retryTestId: "feedback-voice-retry", helpTestId: "feedback-voice-permission-help" }, locale);
      return (
        <ComposerStatusBar tone="warning" testId="feedback-voice-error" icon={<AlertTriangle className="h-4 w-4" />}
          title={bar.title} description={bar.description} actions={bar.actions} />
      );
    }
    return null;
  })();

  // Updating upload status must not revoke a still-visible thumbnail or full-size preview.
  const previews = React.useRef(new Set<string>());
  React.useEffect(() => {
    const urls = previews.current;
    for (const url of urls) {
      if (!attachments.some(a => a.previewUrl === url)) {
        URL.revokeObjectURL(url);
        urls.delete(url);
      }
    }
  }, [attachments]);
  React.useEffect(() => {
    const urls = previews.current;
    return () => { urls.forEach(url => URL.revokeObjectURL(url)); };
  }, []);

  // 一张图的上传（首次与「重试」共用同一条路径）。⚠ 重试用的是当初选中的那个 `File`，
  // 不要求用户重新打开文件选择器——部署重启那种一分钟的失败窗口过后，点一下就能补上。
  const runUpload = React.useCallback((localId: string, file: File, mime: FeedbackAttachmentMime) => {
    setAttachments((prev) => prev.map((a) => (a.localId === localId ? { ...a, status: "uploading", error: undefined } : a)));
    uploadFeedbackAttachment(file, mime)
      .then((out) => {
        setAttachments((prev) =>
          prev.map((a) => (a.localId === localId ? { ...a, status: "done", attachmentId: out.attachmentId } : a)),
        );
      })
      .catch((err) => {
        const reason = { cause: err };
        setAttachments((prev) => prev.map((a) => (a.localId === localId ? { ...a, status: "failed", error: reason } : a)));
      });
  }, []);

  /** 被拒收的文件名（类型不在契约白名单）；再选一次或改正文就清掉。 */
  const [rejectedFiles, setRejectedFiles] = React.useState<readonly string[]>([]);
  /** 迭代 35：超量/已满这一类——与"类型不对"同样要说出来，不能只有一半会说话。 */
  const [quotaNotice, setQuotaNotice] = React.useState<{ accepted: number; extra: number } | null>(null);

  const addAttachments = React.useCallback((files: FileList | readonly File[] | null) => {
    if (files === null || files.length === 0) return;
    const room = MAX_ATTACHMENTS - attachments.length;
    /*
     * 迭代 35：超出剩余名额的那几个原来被 `slice` **静默丢掉**，而"类型不对"那一类明明是
     * 逐个点名说明的。同一个动作里，一部分被拒会说、另一部分被丢不说，用户只会以为
     * 那几个也传上去了。（"已经满 5 个"那种情况不在这里说：上传入口到上限就整个隐藏，
     * 旁边那句静态的「已到 5 个上限」已经把话说完了——再加一条是重复，不是修复。）
     */
    if (room <= 0) return;
    // UC-17.8 D3：客户端预检——类型不在契约白名单的文件**不上传**，并逐个点名说明。
    //   不是静默丢掉：用户拖了一个 zip 进来没反应，会以为是功能坏了。
    const rejected: string[] = [];
    const accepted: { file: File; mime: FeedbackAttachmentMime }[] = [];
    for (const file of Array.from(files)) {
      const mime = resolveFeedbackAttachmentMime(file);
      if (mime === null) rejected.push(file.name);
      else accepted.push({ file, mime });
    }
    setRejectedFiles(rejected);
    setQuotaNotice(
      accepted.length > room
        ? { accepted: room, extra: accepted.length - room }
        : null,
    );
    for (const { file, mime } of accepted.slice(0, room)) {
      const localId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const previewUrl = isImageAttachmentMime(mime) ? URL.createObjectURL(file) : null;
      if (previewUrl) previews.current.add(previewUrl);
      setAttachments((prev) => [...prev, { localId, file, mime, previewUrl, status: "uploading" }]);
      runUpload(localId, file, mime);
    }
  }, [attachments.length, runUpload]);

  const screenshot = useFeedbackScreenshot(addAttachments, busy || draftBusy);
  const { active: screenshotActive, cancel: cancelScreenshot } = screenshot;

  // Focus can be on the document after switching back from a screenshot tool.
  // Handle images before the underlying page's paste listeners, and leave text paste alone.
  React.useEffect(() => {
    function pasteImages(event: ClipboardEvent) {
      const clipboard = event.clipboardData;
      if (!clipboard) return;
      let images = Array.from(clipboard.files ?? []).filter(file => isImageAttachmentMime(file.type));
      if (!images.length) {
        images = Array.from(clipboard.items ?? [])
          .filter(item => item.kind === "file")
          .map(item => item.getAsFile())
          .filter((file): file is File => file !== null && isImageAttachmentMime(file.type));
      }
      if (!images.length) return;
      event.preventDefault();
      event.stopPropagation();
      if (tab === "submit" && !preview && !screenshotActive && !busy && !draftBusy) addAttachments(images);
    }
    document.addEventListener("paste", pasteImages, true);
    return () => document.removeEventListener("paste", pasteImages, true);
  }, [addAttachments, busy, draftBusy, preview, screenshotActive, tab]);

  const removeAttachment = React.useCallback((localId: string) => {
    // 去掉一个之后「已经有 5 个了」就不再成立——留着比不说更糟（静态痕迹不能当现状用）。
    setQuotaNotice(null);
    setAttachments((prev) => prev.filter((a) => a.localId !== localId));
  }, []);

  /** 剩余空间放不下完整模板时，说给用户听的一句话；套用成功或改了正文就清掉。 */
  const [templateNotice, setTemplateNotice] = React.useState<number | null>(null);

  /**
   * 把模板填进「详细说说」。正文是空的（或全是空白）就直接换成模板；已经写了点东西，
   * 追加在后面而不是覆盖——点错了不该把用户已经写的话吞掉。
   *
   * ⚠ 剩余空间不够放下**完整**模板时**不插入半截**——半截模板（比如「复现步骤：
   * 1. 」在第十个字被切断）看不出结构，用户会以为自己点坏了，比不给还糟。这里改成
   * 拒绝这次操作并如实说明，正文原样不动，不是静默截断。
   */
  const applyTemplate = React.useCallback(() => {
    const template = feedbackTemplates(locale)[kind];
    if (detail.trim() === "") {
      updateDetail(template);
      setTemplateNotice(null);
    } else {
      const merged = `${detail}\n\n${template}`;
      if (merged.length > DETAIL_MAX) {
        setTemplateNotice(merged.length - DETAIL_MAX);
        return; // 正文原样不动
      }
      updateDetail(merged);
      setTemplateNotice(null);
    }
    detailInputRef.current?.focus();
  }, [kind, detail, locale, updateDetail]);

  React.useEffect(() => {
    detailInputRef.current?.focus();
  }, []);

  /** 未提交关闭（含 AI 整理途中关闭）自动保留未发送草稿，绝不自动发送；仅提交成功或点「清空草稿」才清除。 */
  const handleClose = React.useCallback(() => {
    const currentDetail = detailRef.current;
    if (currentDetail.trim() !== "") {
      writeUnsentDraft(draftKey, { detail: currentDetail, kind, tags, tagDraft });
      setDraftPreserved(true);
    } else {
      clearUnsentDraft(draftKey);
      setDraftPreserved(false);
    }
    onClose();
  }, [draftKey, kind, onClose, tagDraft, tags]);

  // Esc 关闭挂在 window 上，焦点在遮罩或输入框内外都能命中，并走 handleClose 保留未发送草稿。
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (screenshotActive) cancelScreenshot();
      else if (preview) setPreview(null);
      else handleClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handleClose, preview, screenshotActive, cancelScreenshot]);

  const canSubmit = title.trim() !== "" && detail.trim() !== "" && detail.length <= DETAIL_MAX
    && !busy && !draftBusy && !screenshotActive && attachments.every(a => a.status === "done");

  const uploadedAttachmentIds = () =>
    attachments
      .filter((a): a is PendingAttachment & { attachmentId: string } => a.status === "done" && a.attachmentId !== undefined)
      .map((a) => a.attachmentId);

  const resetForm = () => {
    draftGenerationRef.current += 1;
    setTags([]);
    setTagDraft("");
    setTitle("");
    updateDetail("");
    setStage("compose");
    setAttachments([]);
  };

  const discardUnsentDraft = () => {
    setStructuring(false);
    setStructureError(null);
    setError(null);
    setDraftError(null);
    setTemplateNotice(null);
    clearUnsentDraft(draftKey);
    setDraftPreserved(false);
    resetForm();
    detailInputRef.current?.focus();
  };

  /** issue #2679 ②——compose → review：AI 整理分类/标题/正文；整理失败退回 deriveFeedbackTitle 仍进 review。 */
  const proceedToReview = async () => {
    const text = detail.trim();
    if (text === "") return;
    const gen = draftGenerationRef.current;
    setStructuring(true);
    setStructureError(null);
    try {
      const draft = await structureFeedbackDraft(text);
      if (!mountedRef.current || draftGenerationRef.current !== gen) return;
      setKind(draft.kind);
      setTitle(draft.title);
      updateDetail(composeReviewDetail(draft.kind, draft.detail, draft.structured));
    } catch (err) {
      if (!mountedRef.current || draftGenerationRef.current !== gen) return;
      setStructureError({ cause: err });
      setTitle(deriveFeedbackTitle(text));
    } finally {
      if (mountedRef.current && draftGenerationRef.current === gen) {
        setStructuring(false);
        setStage("review");
      }
    }
  };

  /**
   * UC-17.8 B1：「存为草稿」走真栈 `createFeedbackDraft`。成功 ⇒ 清空表单、去草稿列表；
   * 失败 ⇒ 明说「草稿没有被保存」且**不清空**（同直接提交的 V3 纪律：用户以为存上了就不会再存第二次）。
   */
  const saveDraft = async () => {
    setDraftBusy(true);
    setDraftError(null);
    try {
      const attachmentIds = uploadedAttachmentIds();
      // 2026-09-10 起表单不再单独收结构化字段（都在正文里），所以**不带 `structured` 键**
      // ——同 `attachmentIds` 的既有纪律：没有的东西不写成 `undefined`。
      const out = await createFeedbackDraft({
        kind,
        target,
        detail: detail.trim(),
        ...(tags.length || tagDraft.trim() ? { tags: commitFeedbackTags(tags, tagDraft) } : {}),
        occurredRoute: pathname ?? null,
        appVersion,
        ...(attachmentIds.length > 0 ? { attachmentIds } : {}),
      });
      clearUnsentDraft(draftKey);
      setDraftPreserved(false);
      resetForm();
      setDraftSaved(true);
      if (onDraftSaved) {
        onDraftSaved(out.draftId);
      } else {
        onClose();
        router.push("/platform-admin/feedback-drafts");
      }
    } catch (err) {
      setDraftError({ cause: err });
    } finally {
      setDraftBusy(false);
    }
  };

  const sending = React.useRef(false);
  const [inboxOpenFailed, setInboxOpenFailed] = React.useState(false);
  const send = async () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      // issue #2679 ②：进 review 之前已经跑过一次 `structureFeedbackDraft`（打字走
      // `proceedToReview`，语音走上方 `useEffect`），`title` 是那次结果（或其失败兜底
      // `deriveFeedbackTitle`），用户在 review 阶段还可能手改过——这里直接用当下的
      // `title` 状态，不再于提交时二次调用同一个 AI 用例（此前 issue #2638 加的那次
      // "打字路径顺手起标题"已经被 review 阶段的整理覆盖，留着会多打一次不必要的请求）。
      const finalTitle = title.trim();
      const attachmentIds = uploadedAttachmentIds();
      // ⚠ 没有附件时**不带这个键**（不是传 `undefined`）——同文件头「请求体恰好几个字段」的
      //   既有纪律：多一个值为 undefined 的键，`JSON.stringify` 之后看不出区别，但
      //   `Object.keys` 断言与任何按键名做的中间层处理都会看出区别。
      //   `structured` 同理：表单已不再单独收这些字段，内容都在正文里。
      const out = await submitFeedback({
        kind,
        target,
        title: finalTitle,
        detail: detail.trim(),
        ...(tags.length || tagDraft.trim() ? { tags: commitFeedbackTags(tags, tagDraft) } : {}),
        // I-F1：发生位置由客户端给——服务端不可能知道用户站在哪一屏。
        occurredRoute: pathname ?? null,
        appVersion,
        ...(attachmentIds.length > 0 ? { attachmentIds } : {}),
      });
      if (!out.feedbackId.trim()) throw new Error("提交响应缺少反馈编号");
      setJustSubmitted(out.feedbackId);
      clearUnsentDraft(draftKey);
      setDraftPreserved(false);
      resetForm();
      setTab("mine");
      if (afterSubmit === "inbox") {
        // The save is complete. Navigation failures must never enter the submit-error path.
        try {
          onSubmitted?.(out.feedbackId);
          router.push(`/platform-admin/inbox?open=${encodeURIComponent(out.feedbackId)}`);
          onClose();
        } catch {
          setInboxOpenFailed(true);
        }
      }
    } catch (err) {
      setError({ cause: err });
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  return (
    <div
      className={cn("fixed inset-0 z-50 flex items-center justify-center", fullscreen ? "p-0" : "p-4", screenshot.hideDialog && "opacity-0")}
      data-html2canvas-ignore={screenshot.hideDialog || undefined}
      data-testid="feedback-dialog-backdrop"
    >
      <div className="absolute inset-0 bg-inverse/40" onClick={screenshot.active ? undefined : handleClose} aria-hidden />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("feedbackOverlay.dialog")}
        data-testid="feedback-dialog"
        data-fullscreen={fullscreen}
        className={cn(
          "relative flex w-full flex-col overflow-hidden border-border bg-card shadow-lg",
          fullscreen ? "h-full max-w-none rounded-none border-0" : "h-[min(85vh,54rem)] max-w-2xl rounded-lg border",
        )}
      >
        <header className="flex items-start justify-between gap-3 border-b border-border p-4 pb-3">
          <div className="min-w-0">
            <h2 className="text-14 font-semibold" data-testid="feedback-dialog-title">
              {targetHeading(target, targetLabel, locale)}
            </h2>
            <p className="mt-0.5 text-11 text-muted-foreground">
              {t("feedbackOverlay.header.hint")}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setFullscreen((v) => !v)}
              aria-label={t(fullscreen ? "feedbackOverlay.exitFullscreen" : "feedbackOverlay.fullscreen")}
              data-testid="feedback-dialog-fullscreen-toggle"
            >
              {fullscreen ? <Minimize2 aria-hidden className="h-4 w-4" /> : <Maximize2 aria-hidden className="h-4 w-4" />}
            </Button>
            <Button variant="ghost" size="icon" onClick={handleClose} aria-label={t("feedbackOverlay.close")} data-testid="feedback-dialog-close">
              <X aria-hidden className="h-4 w-4" />
            </Button>
          </div>
        </header>

        <div className="flex gap-1 border-b border-border px-4 pt-2" role="tablist">
          <TabButton active={tab === "submit"} onClick={() => setTab("submit")} testid="feedback-tab-submit">
            {t("feedbackOverlay.submitTab")}
          </TabButton>
          <TabButton active={tab === "mine"} onClick={() => setTab("mine")} testid="feedback-tab-mine">
            {t("feedbackOverlay.mineTab")}
          </TabButton>
        </div>

        {tab === "submit" ? (
          <div className="flex min-h-0 flex-1 flex-col" data-testid="feedback-form" data-stage={stage}>
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4" data-testid="feedback-form-scroll">
            {draftPreserved && detail.trim() !== "" && (
              <div
                role="status"
                data-testid="feedback-draft-preserved"
                className="flex items-center justify-between gap-2 rounded-md border border-border-subtle bg-panel px-2.5 py-1.5 text-11 text-muted-foreground"
              >
                <span>{locale === "en" ? "Draft preserved automatically (not sent)" : "草稿已自动保留（未发送）"}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className="shrink-0 text-11 text-muted-foreground"
                  onClick={discardUnsentDraft}
                  data-testid="feedback-draft-discard"
                >
                  {locale === "en" ? "Discard draft" : "清空草稿"}
                </Button>
              </div>
            )}
            {/* issue #2679 ②——review 阶段才展示「这是什么」与「标题」；compose 阶段只有正文框
                + 语音 + 附件，见文件顶部 `stage` 头注。
                2026-09-10 人类反馈：review 阶段不再另开一排结构化输入框（使用场景 /
                期望能力 / 优先级 …）——只留「标题」和「详细说说」，AI 整理出的那些内容
                按模板铺在正文里（见 `composeReviewDetail`）。 */}
            {stage === "review" && (
              <>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-11 text-muted-foreground" data-testid="feedback-review-hint">
                    {t(structureError ? "feedbackOverlay.review.unavailable" : "feedbackOverlay.review.hint")}
                  </p>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="shrink-0 text-11 text-muted-foreground"
                    onClick={() => setStage("compose")}
                    data-testid="feedback-back-to-compose"
                  >
                    {t("feedbackOverlay.review.back")}
                  </Button>
                </div>

                <fieldset className="flex flex-col gap-1.5">
                  <legend className="text-11 font-medium text-muted-foreground">{t("feedbackOverlay.review.kind")}</legend>
                  <div className="flex gap-1.5">
                    {FEEDBACK_KINDS.map((k) => {
                      const Icon = KIND_ICON[k];
                      return (
                        <button
                          key={k}
                          type="button"
                          aria-pressed={kind === k}
                          onClick={() => setKind(k)}
                          data-testid={`feedback-kind-${k}`}
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-12 transition-colors",
                            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            kind === k
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border bg-card text-card-foreground hover:bg-muted",
                          )}
                        >
                          <Icon aria-hidden className="h-3.5 w-3.5" />
                          {t(FEEDBACK_KIND_KEYS[k])}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>

                {/* issue #2679 ②——review 阶段才有的可编辑标题；契约 `title` 必填，
                    此前一直是从正文派生、不给编辑入口，这里让用户能直接看到并改。 */}
                <label className="flex flex-col gap-1 text-11 font-medium text-muted-foreground">
                  {t("feedbackOverlay.review.title")} <span className="font-normal">（{title.length}/{TITLE_MAX}）</span>
                  <input
                    value={title}
                    maxLength={TITLE_MAX}
                    onChange={(e) => setTitle(e.target.value)}
                    data-testid="feedback-title-input"
                    className="rounded-md border border-border-subtle bg-panel px-2 py-1 text-13 text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </label>

              </>
            )}

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="feedback-detail-input" className="text-11 font-medium text-muted-foreground">
                  {t("feedbackOverlay.review.detail")} <span className="font-normal">（{detail.length}/{DETAIL_MAX}）</span>
                </label>
                {/* 按当前 kind 套用对应模板（复现步骤/期望结果/实际结果，或需求版）；已有内容不覆盖，追加在后面。
                    compose 阶段还没有 kind/结构化字段的概念，模板按钮跟着挪到 review 阶段。 */}
                {stage === "review" && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="gap-1 text-11 text-muted-foreground"
                    onClick={applyTemplate}
                    data-testid="feedback-template-button"
                  >
                    <FileText aria-hidden className="h-3 w-3" />
                    {t("feedbackOverlay.template")}
                  </Button>
                )}
              </div>
              <textarea
                id="feedback-detail-input"
                ref={detailInputRef}
                value={detail}
                maxLength={DETAIL_MAX}
                onChange={(e) => { updateDetail(e.target.value); setTemplateNotice(null); }}
                rows={stage === "compose" ? 8 : 6}
                placeholder={
                  stage === "compose"
                    ? t("feedbackOverlay.compose.placeholder")
                    : kind === "缺陷"
                      ? t("feedbackOverlay.review.bugPlaceholder")
                      : t("feedbackOverlay.review.requestPlaceholder")
                }
                data-testid="feedback-detail-input"
                className="resize-y rounded-md border border-border-subtle bg-panel p-2 text-13 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              {templateNotice !== null && (
                <p className="text-11 text-destructive" data-testid="feedback-template-notice">{t("feedbackOverlay.template.full", {
                  count: templateNotice,
                  fields: (["reproSteps", "expectedResult", "actualResult"] as const)
                    .map(key => STRUCTURED_FIELDS.缺陷.find(field => field.key === key))
                    .filter(field => field !== undefined)
                    .map(field => feedbackStructuredFieldLabel(field, locale)).join("/"),
                })}</p>
              )}
            </div>

            {/* FB-5——语音输入：**复用 chat composer 同一套组件**（分段胶囊按钮 + 底部状态栏），
                不再是本文件自己攒的一份，见上方 `voice` hook 头注。 */}
            <div className="flex flex-col gap-1.5">
              <div className="flex flex-col items-start justify-between gap-2 sm:flex-row sm:items-center [&>div]:shrink-0">
                <p className="text-11 text-muted-foreground">
                  {t("feedbackOverlay.voice.guidance")}
                </p>
                <ComposerVoiceControl
                  status={speech.status}
                  phase={voice.phase}
                  elapsedSeconds={voice.totalSeconds}
                  level={speech.level}
                  disabled={structuring}
                  onStart={voice.start}
                  onStop={voice.finish}
                  onResume={voice.start}
                  // 本弹层不像 chat composer 那样必须先有一条会话线程才谈得上"录音"——
                  // 未登录时点开始，`useAsrDraft` 自然会在真正连接时报出鉴权失败
                  // （同它此前的既有行为），这里不重复加一道前置拦截。
                  onRequireSession={() => true}
                  devices={micDevices.devices}
                  selectedDeviceId={micDevices.selectedDeviceId}
                  onSelectDevice={micDevices.select}
                  autoPause={voice.autoPause}
                  onAutoPauseChange={voice.setAutoPause}
                  deviceMenuRequest={voice.deviceMenuRequest}
                />
              </div>
              {voiceStatusBar !== null && (
                <div className="overflow-hidden rounded-md">{voiceStatusBar}</div>
              )}
              {structureError !== null && (
                <p role="alert" className="text-11 text-destructive" data-testid="feedback-structure-error">
                  {t("feedbackOverlay.structure.failed", { reason: describeFailure(structureError.cause, locale) })}
                </p>
              )}
            </div>

            {/* FB-5——附件：compose 与 review 阶段均可点击或拖拽上传（类型白名单来自 FeedbackAttachmentMime）。 */}
            <div
              className={cn(
                "flex flex-col gap-1.5 rounded-md border border-dashed p-2 transition-colors",
                dragOver ? "border-primary bg-ai-tint/20" : "border-border",
              )}
              data-testid="feedback-attachment-dropzone"
              onDragOver={(e) => {
                if (attachments.length >= MAX_ATTACHMENTS) return;
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                if (!screenshot.active && !busy && !draftBusy) addAttachments(e.dataTransfer.files);
              }}
            >
              {/* UC-17.8 R4.1：达到 5 个上限后，整个上传入口**隐藏**（不是置灰）。 */}
              {attachments.length < MAX_ATTACHMENTS ? (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept={FEEDBACK_ATTACHMENT_ACCEPT}
                    multiple
                    className="hidden"
                    data-testid="feedback-attachment-input"
                    onChange={(e) => {
                      addAttachments(e.target.files);
                      e.target.value = "";
                    }}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="gap-1"
                    disabled={screenshot.active || busy || draftBusy}
                    onClick={() => fileInputRef.current?.click()}
                    data-testid="feedback-attachment-add"
                  >
                    <Paperclip aria-hidden className="h-3.5 w-3.5" />
                    {t("feedbackOverlay.attachment.add", { count: attachments.length, limit: MAX_ATTACHMENTS })}
                  </Button>
                  {screenshot.controls}
                  <span className="basis-full text-11 text-muted-foreground">{t("feedbackOverlay.attachment.drop")}</span>
                </div>
              ) : (
                <p className="text-10 text-muted-foreground" data-testid="feedback-attachment-full">{t("feedbackOverlay.attachment.full", { limit: MAX_ATTACHMENTS })}</p>
              )}
              {quotaNotice !== null && (
                <p className="text-10 text-destructive" data-testid="feedback-attachment-quota">{t("feedbackOverlay.attachment.quota", { count: quotaNotice.accepted, limit: MAX_ATTACHMENTS, extra: quotaNotice.extra })}</p>
              )}
              {rejectedFiles.length > 0 && (
                <p className="text-10 text-destructive" data-testid="feedback-attachment-rejected">
                  {t("feedbackOverlay.attachment.rejected", { names: rejectedFiles.join("、") })}
                </p>
              )}
              {attachments.length > 0 && (
                <ul className="flex flex-wrap gap-2" data-testid="feedback-attachment-list">
                  {attachments.map((a) => (
                    <li key={a.localId} className="flex w-16 flex-col items-center gap-0.5" data-testid={`feedback-attachment-${a.localId}`}>
                      <div className="relative h-16 w-16">
                        {a.previewUrl !== null ? (
                          // issue #2679 ③——点开预览，不再是一张点不动的静态缩略图。
                          // `type="button"` 包一层：缩略图本身也在承担「移除」按钮的定位上下文，
                          // 点击区域与右上角的 X 分得开，不会互相抢事件。
                          <button
                            type="button"
                            className="block h-16 w-16 overflow-hidden rounded-md"
                            onClick={() => setPreview({ url: a.previewUrl!, name: a.file.name })}
                            aria-label={t("feedbackOverlay.attachment.previewNamed", { name: a.file.name })}
                            data-testid={`feedback-attachment-open-${a.localId}`}
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element -- blob URL，不是可优化的远程图（同 chat-attachment-preview-modal.tsx 既有先例） */}
                            <img
                              src={a.previewUrl}
                              alt=""
                              loading="lazy"
                              className={cn(
                                "h-16 w-16 border border-border-subtle object-cover",
                                a.status === "failed" && "opacity-40",
                              )}
                            />
                          </button>
                        ) : (
                          // PDF / 文本没有 blob 预览：文件类型图标 + 文件名（UC-17.8 D3）。
                          <div
                            className={cn(
                              "flex h-16 w-16 flex-col items-center justify-center gap-0.5 rounded-md border border-border-subtle bg-panel p-1",
                              a.status === "failed" && "opacity-40",
                            )}
                            data-testid={`feedback-attachment-file-${a.localId}`}
                            title={a.file.name}
                          >
                            <FileText aria-hidden className="h-5 w-5 text-muted-foreground" />
                            <span className="w-full truncate text-center text-9 text-muted-foreground">{a.file.name}</span>
                          </div>
                        )}
                        {a.status === "uploading" && (
                          <div className="absolute inset-0 flex items-center justify-center rounded-md bg-inverse/30">
                            <Loader2 aria-hidden className="h-4 w-4 animate-spin text-white" />
                          </div>
                        )}
                        <button
                          type="button"
                          aria-label={t("feedbackOverlay.attachment.remove")}
                          data-testid={`feedback-attachment-remove-${a.localId}`}
                          className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-inverse text-inverse-foreground"
                          onClick={() => removeAttachment(a.localId)}
                        >
                          <X aria-hidden className="h-2.5 w-2.5" />
                        </button>
                      </div>
                      {a.status === "failed" && (
                        <>
                          {/* 错误全文放 title；行内只留一行截断——64px 宽的缩略图下面放不下一整句。 */}
                          <p
                            className="w-16 truncate text-9 text-destructive"
                            title={a.error ? describeFailure(a.error.cause, locale) : undefined}
                            data-testid={`feedback-attachment-error-${a.localId}`}
                          >
                            {a.error ? describeFailure(a.error.cause, locale) : null}
                          </p>
                          <button
                            type="button"
                            className="text-9 text-primary underline-offset-2 transition-colors duration-fast hover:underline"
                            data-testid={`feedback-attachment-retry-${a.localId}`}
                            onClick={() => runUpload(a.localId, a.file, a.mime)}
                          >
                            {t("feedbackOverlay.attachment.retry")}
                          </button>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <FeedbackTagsInput tags={tags} onChange={setTags} draft={tagDraft} onDraftChange={setTagDraft} disabled={busy || draftBusy} />
            {stage === "review" && (
            <p className="text-10 text-muted-foreground" data-testid="feedback-context-notice">
              {t("feedbackOverlay.context.prefix")}<code className="font-mono">{pathname ?? t("feedbackOverlay.context.unknownRoute")}</code>
              {appVersion === null ? t("feedbackOverlay.context.unknownVersion") : t("feedbackOverlay.context.version", { version: appVersion })}{t("feedbackOverlay.context.account")}
              {" "}{t("feedbackOverlay.context.privacy")}
            </p>
            )}
          </div>
          <footer className="flex shrink-0 flex-col gap-2 border-t border-border bg-card px-4 py-3">
            {attachments.some(a => a.status === "failed") && (
              <p role="alert" className="text-11 text-destructive">{t("feedbackOverlay.attachment.failed")}</p>
            )}
            {stage === "compose" ? (
              <div className="flex items-center justify-end">
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={detail.trim() === "" || structuring}
                  onClick={() => void proceedToReview()}
                  data-testid="feedback-proceed-review"
                >
                  {structuring && <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />}
                  {t("feedbackOverlay.next")}
                </Button>
              </div>
            ) : (
            <>
            {error !== null && (
              <p role="alert" className="text-11 text-destructive" data-testid="feedback-submit-error">
                {t("feedbackOverlay.submitFailure", { reason: describeFailure(error.cause, locale) })}
              </p>
            )}
            {draftError !== null && (
              <p className="text-11 text-destructive" data-testid="feedback-draft-error">
                {t("feedbackOverlay.draft.failed", { reason: describeFailure(draftError.cause, locale) })}
              </p>
            )}
            {draftSaved && (
              <p className="text-11 text-primary" data-testid="feedback-draft-saved">
                {t("feedbackOverlay.draft.savedReceipt")}
              </p>
            )}

            {/* 底部左：更复杂的直接去工作台；右：存草稿 / 直接提交。
                UC-17.8 B6.1：「去 PM 设计工作台」是纯路由跳转——工作台 B4.5 起真栈化，
                原型 mock store（曾用 Provider 是否在场判这条入口可见）已删，链接恒可见。 */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Link
                href="/platform-admin/design-workbench"
                onClick={handleClose}
                data-testid="feedback-workbench-link"
                className="inline-flex items-center gap-1 text-11 text-primary transition-colors duration-fast hover:underline"
              >
                <PencilRuler aria-hidden className="h-3 w-3" />
                {t("feedbackOverlay.workbench")}
              </Link>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="ghost" size="sm" onClick={handleClose}>{t("feedbackOverlay.cancel")}</Button>
                {/* UC-17.8 B1：存草稿是真栈（不依赖 mock Provider）。草稿允许空正文（契约
                    `createFeedbackDraft.in.detail` 无 `.min(1)`），但一个什么都没写的草稿没有意义，
                    这里仍要求正文非空——「先占个位」由用户写第一句来占。 */}
                <Button
                  variant="primary"
                  size="sm"
                  disabled={!canSubmit || draftBusy}
                  onClick={() => void saveDraft()}
                  data-testid="feedback-save-draft"
                >
                  {draftBusy ? <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" /> : draftSaved ? <Check aria-hidden className="h-3.5 w-3.5" /> : null}
                  {draftSaved ? t("feedbackOverlay.draft.savedButton") : t("feedbackOverlay.draft.save")}
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={!canSubmit}
                  onClick={() => void send()}
                  data-testid="feedback-submit"
                >
                  {busy && <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />}
                  {t("feedbackOverlay.submit")}
                </Button>
              </div>
            </div>
            </>
            )}
          </footer>
          </div>
        ) : (
          <>
            {inboxOpenFailed && justSubmitted !== null && (
              <p role="status" className="p-3 text-12" data-testid="feedback-inbox-open-failed">
                {t("feedbackOverlay.inbox.failed", { id: justSubmitted })}
                <Link href={`/platform-admin/inbox?open=${encodeURIComponent(justSubmitted)}`}>{t("feedbackOverlay.open")}</Link>
                {t("feedbackOverlay.inbox.tail")}
              </p>
            )}
            <MyFeedbackList highlightId={justSubmitted} />
          </>
        )}
      </div>
      {screenshot.preview}
      {/* issue #2679 ③——点开待提交附件的预览；本地 blob URL 已经在浏览器里，不需要再发请求。 */}
      {preview !== null && (
        <Modal
          testid="feedback-attachment-preview"
          title={preview.name}
          onClose={() => setPreview(null)}
          width="lg"
        >
          <div className="grid min-h-[240px] place-items-center">
            {/* eslint-disable-next-line @next/next/no-img-element -- blob URL，不是可优化的远程图 */}
            <img
              src={preview.url}
              alt={preview.name}
              className="max-h-[60vh] max-w-full rounded-md object-contain"
              data-testid="feedback-attachment-preview-image"
            />
          </div>
        </Modal>
      )}
    </div>
  );
}

function TabButton({
  active, onClick, children, testid,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  testid: string;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      data-testid={testid}
      className={cn(
        "-mb-px rounded-t-md border-b-2 px-3 py-1.5 text-12 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active
          ? "border-primary font-medium text-card-foreground"
          : "border-transparent text-muted-foreground hover:text-card-foreground",
      )}
    >
      {children}
    </button>
  );
}

/**
 * 「我提过的」。
 *
 * ⚠ 空态说的是「你还没提过」，**不是**「暂无数据」——后者读起来像加载失败。
 * ⚠ 加载失败**不退化成空列表**：一个因为断网而空的列表，与一个真的什么都没有的
 *   列表，在界面上必须分得开，否则用户会以为自己提的那条丢了。
 */
function MyFeedbackList({ highlightId }: { highlightId: string | null }) {
  const { t, locale } = useI18n();
  const [state, setState] = React.useState<
    { kind: "loading" } | { kind: "ready"; items: readonly FeedbackItem[] } | { kind: "failed"; cause: unknown }
  >({ kind: "loading" });

  const load = React.useCallback(async () => {
    setState({ kind: "loading" });
    try {
      setState({ kind: "ready", items: await listFeedback({ kind: "mine" }) });
    } catch (err) {
      setState({ kind: "failed", cause: err });
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  if (state.kind === "loading") {
    return (
      <p className="p-4 text-12 text-muted-foreground" data-testid="feedback-mine-loading">{t("feedbackOverlay.mine.loading")}</p>
    );
  }
  if (state.kind === "failed") {
    return (
      <div className="flex flex-col items-start gap-2 p-4" data-testid="feedback-mine-failed">
        <p className="text-12 text-muted-foreground">
          {t("feedbackOverlay.mine.failed", { reason: describeFailure(state.cause, locale) })}
        </p>
        <Button size="sm" variant="outline" onClick={() => void load()}>{t("ui.retry")}</Button>
      </div>
    );
  }
  if (state.items.length === 0) {
    return (
      <p className="p-4 text-12 text-muted-foreground" data-testid="feedback-mine-empty">
        {t("feedbackOverlay.mine.empty")}
      </p>
    );
  }

  return (
    <ul className="flex flex-col gap-1 overflow-y-auto p-3" data-testid="feedback-mine-list">
      {state.items.map((item) => (
        <li
          key={item.id}
          data-testid={`feedback-mine-item-${item.id}`}
          className={cn(
            "flex flex-col gap-0.5 rounded-md border px-2.5 py-1.5",
            item.id === highlightId ? "border-primary bg-ai-tint/30" : "border-border-subtle bg-panel",
          )}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone={STATUS_TONE[item.status]}>{t(FEEDBACK_STATUS_KEYS[item.status])}</Badge>
            <Badge tone="outline">{t(FEEDBACK_KIND_KEYS[item.kind])}</Badge>
            <span className="min-w-0 flex-1 truncate text-12 font-medium">{item.title}</span>
            <span className="inline-flex items-center gap-1 text-11 text-muted-foreground">
              <ThumbsUp aria-hidden className="h-3 w-3" />
              {item.votes}
            </span>
            {item.id === highlightId && (
              <span className="inline-flex items-center gap-1 text-11 text-primary" data-testid="feedback-just-submitted">
                <Check aria-hidden className="h-3 w-3" />
                {t("feedbackOverlay.mine.justSubmitted")}
              </span>
            )}
          </div>
          {/* 提交人对自己那条恒可见正文（D3），所以这里 detail 必然非 null；
              仍然写成条件渲染而不是 `item.detail!`——一个断言在契约变化时会静默地
              变成运行时崩溃，而条件渲染只是少显示一行。
              issue #2637 ②——列表太长、单条太高：正文原来是不限行数的
              `whitespace-pre-wrap`，一条几百字的反馈能把整个列表撑到只剩一两条可见。
              这里收成最多两行（`line-clamp-2`），看全文回「提交」标签页自己那条记录，
              或者本来就在这条反馈的详情里——列表的职责是"扫一眼状态"，不是"重读一遍"。 */}
          {item.detail !== null && item.detail.trim() !== "" && (
            <p className="line-clamp-2 text-11 text-muted-foreground" title={item.detail}>{item.detail}</p>
          )}
          {/* UC-17.8 D1：结构化字段与正文同一条 D3 门控，null 不渲染区块。 */}
          <FeedbackStructuredView kind={item.kind} structured={item.structured} testid={`feedback-mine-structured-${item.id}`} compact />
          {/* 附件与正文同一条 D3 门控（见后端 `list-feedback.ts` 头注）——`attachments`
              非空必然伴随 `detail` 非空，这里不再重复判一次 detail！==null。
              issue #2637 ②——缩略图默认全加载：`AttachmentThumbnail` 内部已经改成
              进入视口才发起下载（见其头注），这里只是把尺寸从 48px 降到 36px，
              配合更矮的行高。 */}
          {item.attachments.length > 0 && (
            <ul className="flex flex-wrap gap-1" data-testid={`feedback-mine-attachments-${item.id}`}>
              {item.attachments.map((a) => (
                <li key={a.id}>
                  <AttachmentThumbnail url={a.url} mime={a.mime} />
                </li>
              ))}
            </ul>
          )}
          {item.statusReason !== null && (
            <p className="line-clamp-1 text-11 text-card-foreground" title={item.statusReason} data-testid={`feedback-status-reason-${item.id}`}>
              {t("feedbackOverlay.mine.reason", { reason: item.statusReason })}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}

/** 「我提过的」附件缩略图：通过 IntersectionObserver 进入视口才发起一次带鉴权下载（once 语义），避免全列表并发拉图。 */
/** `application/pdf` → `PDF`，`text/markdown` → `MD`——文件卡片上那个小标签。 */
function attachmentBadge(mime: string): string {
  if (mime === "application/pdf") return "PDF";
  if (mime === "text/markdown") return "MD";
  if (mime === "text/plain") return "TXT";
  return mime.split("/").pop()?.toUpperCase() ?? "文件";
}

/**
 * 非图片附件（PDF / 文本）的预览弹窗——PDF 走浏览器原生 viewer（`<iframe>`），文本
 * 走 `TextAttachmentPreview`，同 `chat-attachment-preview-modal.tsx` 的既有做法。
 * `src` 是已经拿到的 blob URL（本地 `File` 或带鉴权下载后的字节），本组件不发请求。
 */
function FeedbackFilePreviewModal({ src, mime, name, testid, onClose }: {
  src: string; mime: string; name: string; testid: string; onClose: () => void;
}) {
  return (
    <Modal testid={testid} title={name} onClose={onClose} width="lg">
      <div className="grid min-h-[240px] place-items-center">
        {mime === "application/pdf" ? (
          <iframe src={src} title={name} className="h-[60vh] w-full rounded-md border border-border-subtle" data-testid={`${testid}-pdf`} />
        ) : (
          <TextAttachmentPreview src={src} />
        )}
      </div>
    </Modal>
  );
}

/**
 * 「我提过的」列表里一个非图片附件（PDF / 文本）的卡片。2026-09-14 人类实测：提交了一个
 * PDF，历史里显示成一张裂图——`AttachmentThumbnail` 此前不看 `mime`，把什么都塞进 `<img>`。
 * 文件不预下载（没有缩略图可生成，滚进视口也不该白花一次带鉴权的下载），点开才拉字节。
 */
function AttachmentFileCard({ url, mime }: { url: string; mime: string }) {
  const { t } = useI18n();
  const [objectUrl, setObjectUrl] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const badge = attachmentBadge(mime);

  React.useEffect(() => {
    return () => {
      if (objectUrl !== null) URL.revokeObjectURL(objectUrl);
    };
  }, [objectUrl]);

  const open = () => {
    if (loading) return;
    setLoading(true);
    setFailed(false);
    fetchFeedbackAttachmentObjectUrl(url)
      .then((u) => setObjectUrl(u))
      .catch(() => setFailed(true))
      .finally(() => setLoading(false));
  };
  // 关闭只清 state；blob URL 由上面那个 effect 的 cleanup 负责释放（同一处释放，不重复 revoke）。
  const close = () => setObjectUrl(null);

  return (
    <>
      <button
        type="button"
        className={cn(
          "flex h-9 w-9 flex-col items-center justify-center gap-0 rounded-md border border-border-subtle bg-panel",
          failed && "border-destructive/60",
        )}
        onClick={open}
        aria-label={t("feedbackOverlay.attachment.previewFile", { badge })}
        title={failed ? t("feedbackOverlay.attachment.loadFailed") : t("feedbackOverlay.attachment.previewFileHint", { badge })}
        data-testid="feedback-mine-attachment-open"
        data-mime={mime}
      >
        {loading ? (
          <Loader2 aria-hidden className="h-4 w-4 animate-spin text-muted-foreground" />
        ) : (
          <>
            <FileText aria-hidden className="h-4 w-4 text-muted-foreground" />
            <span className="text-9 leading-none text-muted-foreground">{badge}</span>
          </>
        )}
      </button>
      {objectUrl !== null && (
        <FeedbackFilePreviewModal src={objectUrl} mime={mime} name={t("feedbackOverlay.attachment.fileTitle", { badge })} testid="feedback-mine-attachment-preview" onClose={close} />
      )}
    </>
  );
}

function AttachmentThumbnail({ url, mime }: { url: string; mime: string }) {
  if (!isImageAttachmentMime(mime)) return <AttachmentFileCard url={url} mime={mime} />;
  return <AttachmentImageThumbnail url={url} />;
}

function AttachmentImageThumbnail({ url }: { url: string }) {
  const { t } = useI18n();
  const [objectUrl, setObjectUrl] = React.useState<string | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [inView, setInView] = React.useState(false);
  // issue #2679 ③——点开预览，用的是同一份已经在骨架屏加载完的 objectUrl，
  // 点开不再多发一次请求（既有 `useAuthedImageSrc` 那套惯例：一份字节，多处复用）。
  const [open, setOpen] = React.useState(false);
  const rootRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    const node = rootRef.current;
    if (node === null) return;
    // 环境没有 IntersectionObserver（极老浏览器/测试环境）——退化为立即加载，
    // 而不是永远占位不出结果。
    if (typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: "120px" }, // 提前一点点触发，滚到眼前时图已经在路上，不是刚开始加载。
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  React.useEffect(() => {
    if (!inView) return;
    let cancelled = false;
    let created: string | null = null;
    fetchFeedbackAttachmentObjectUrl(url)
      .then((u) => {
        if (cancelled) {
          URL.revokeObjectURL(u);
          return;
        }
        created = u;
        setObjectUrl(u);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      if (created !== null) URL.revokeObjectURL(created);
    };
  }, [inView, url]);

  return (
    <div ref={rootRef} className="h-9 w-9">
      {failed ? (
        <div className="flex h-9 w-9 items-center justify-center rounded-md border border-border-subtle text-9 text-muted-foreground">?</div>
      ) : objectUrl === null ? (
        <div className="h-9 w-9 animate-pulse rounded-md bg-muted" aria-hidden />
      ) : (
        <>
          <button
            type="button"
            className="block h-9 w-9 overflow-hidden rounded-md border border-border-subtle"
            onClick={() => setOpen(true)}
            aria-label={t("feedbackOverlay.attachment.preview")}
            data-testid="feedback-mine-attachment-open"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- blob URL，不是可优化的远程图（同 chat-attachment-preview-modal.tsx 既有先例） */}
            <img src={objectUrl} alt="" loading="lazy" className="h-9 w-9 object-cover" />
          </button>
          {open && (
            <Modal testid="feedback-mine-attachment-preview" title={t("feedbackOverlay.attachment.previewTitle")} onClose={() => setOpen(false)} width="lg">
              <div className="grid min-h-[240px] place-items-center">
                {/* eslint-disable-next-line @next/next/no-img-element -- blob URL，不是可优化的远程图 */}
                <img src={objectUrl} alt="" className="max-h-[60vh] max-w-full rounded-md object-contain" data-testid="feedback-mine-attachment-preview-image" />
              </div>
            </Modal>
          )}
        </>
      )}
    </div>
  );
}

