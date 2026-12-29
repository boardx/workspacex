"use client";

/**
 * #946 · V9-a F152 —— 活路由 composer 的附件能力（📎 / 拖拽落区 / 预览条 / 上传态 /
 * 就地报错 / 移除二次确认）。**接真实端点**，不是原型 mock：
 *   · 选/拖文件 → `uploadAttachment`（multipart，POST /chat/threads/:id/attachments）
 *   · 发送时把已上传附件的 serverId 作为 `attachmentIds` 交给 `createMessage`
 *
 * 视觉沿用签核原型（`chat-file-upload-preview.tsx`）；签核数值来自契约单源（经 live-chat
 * 再导出），展示助手来自 `chat-attachment-format`（与原型同一份）。
 *
 * ⚠ 上传进度：fetch 不暴露上传字节进度，故上传态用**不确定态 spinner**（不伪造百分比）。
 */
import { AttachmentExtractionNotice } from "./attachment-extraction-notice";
import * as React from "react";
import { ChatPhotoUploadSlot } from "./chat-photo-upload-slot";
import { createPortal } from "react-dom";
import {
  AlertCircle, File as FileIcon, FileImage, FileSpreadsheet, FileText, Loader2, Paperclip,
  Plus, Presentation, RotateCw, Trash2, UploadCloud, X, type LucideIcon,
} from "lucide-react";
import { ApiError, getStoredSessionToken } from "@/lib/api-client";
import {
  ATTACHMENT_LIMITS, ATTACHMENT_MIME_ALLOWLIST, uploadAttachment, cancelPendingAttachment, type ChatAttachment,
} from "@/lib/live-chat";
import {
  attachmentTextStatus, formatBytes, iconKindForMime, WHITELIST_LABELS, type AttachmentIconKind,
} from "@/lib/chat-attachment-format";
import {
  EXTRA_EXTRACTABLE_ACCEPT_EXTENSIONS,
  extractAttachmentText,
  inferCanonicalAttachmentMime,
  isSupportedDocumentOrTextFile,
  type AttachmentExtractionResult,
} from "@/lib/chat-attachment-extractor";
import {
  createLocalAttachmentId,
  getLocalAttachmentFile,
  isLocalAttachmentId,
  registerExtractedAttachment,
} from "@/lib/chat-attachment-local-store";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Modal } from "@/components/files/overlay";
import { ChatAttachmentPreviewModal } from "./chat-attachment-preview-modal";
import { isSkillDraftFile } from "@/lib/chat-skill-draft";
import { apiUrl } from "@/lib/api-client";
import { useAuthedImageSrc } from "@/lib/use-authed-image-src";

import { useI18n } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";
import { translate, type MessageKey, type MessageParams } from "@/lib/i18n/messages";

interface AttachmentCopy { readonly key: MessageKey; readonly params?: MessageParams }
function attachmentCopy(key: MessageKey, params?: MessageParams): { text: string; copy: AttachmentCopy } {
  return { text: translate("zh-CN", key, params), copy: { key, params } };
}

const MAX_FILE_BYTES = ATTACHMENT_LIMITS.maxBytesPerFile;
const MAX_ATTACHMENTS = ATTACHMENT_LIMITS.maxAttachmentsPerMessage;
const WHITELIST = new Set<string>(ATTACHMENT_MIME_ALLOWLIST as readonly string[]);
const FILE_INPUT_ACCEPT = [
  ...(ATTACHMENT_MIME_ALLOWLIST as readonly string[]),
  ...EXTRA_EXTRACTABLE_ACCEPT_EXTENSIONS,
].join(",");

const TYPE_ICON: Record<AttachmentIconKind, LucideIcon> = {
  pdf: FileText, doc: FileText, sheet: FileSpreadsheet, slides: Presentation,
  image: FileImage, text: FileText, file: FileIcon,
};

/** composer 里一个附件的活态。`serverId` 在上传成功后填，是发送时交给 createMessage 的 id。 */
export interface LiveAttachment {
  readonly localId: string;
  readonly filename: string;
  readonly mime: string;
  readonly bytes: number;
  readonly status: "uploading" | "uploaded" | "error";
  readonly serverId?: string;
  readonly undoPosition?: number;
  readonly removalRequested?: boolean;
  readonly removing?: boolean;
  readonly removalError?: string;
  readonly removalCopy?: AttachmentCopy;
  readonly error?: string;
  readonly errorCopy?: AttachmentCopy;
  readonly retryable?: boolean;
  /** 上传已发送比例 0..1（XHR upload.onprogress）。用于真实进度条。 */
  readonly progress?: number;
  /**
   * 上传成功时服务端回的**那一行附件实体本身**（`uploadAttachment` 的返回值原样存下）。
   *
   * ⚠ 不是"再造一份"：`serverId`/`bytes`/`mime` 这三项本来就是从它身上摘下来的
   * （见 `doUpload` 的 `patch`）。之所以还要整行留着，是因为消息气泡上的附件展示件
   * （`MessageAttachments`）吃的是 `ChatAttachment`，缺 `createdAt` 一项——发送那一刻
   * 若在前端现编一个时间戳，就是把服务端权威字段伪造成本地猜测值。整行留着，
   * 「这条消息带了哪些附件」与「服务端回读到的同一行」逐字段相同。
   */
  readonly remote?: ChatAttachment;
  /** 保留原 File 供重试。 */
  readonly file?: File;
  /** 客户端预提取的可读文本（PDF / TXT / MD / CSV / JSON 等），供本地与云端兜底接地。 */
  readonly extractedText?: string;
  readonly extractedChars?: number;
  readonly isScannedPdf?: boolean;
  readonly isLocalFile?: boolean;
}

export interface BannerState {
  readonly kind: "oversize" | "type" | "count";
  readonly copy?: AttachmentCopy;
  readonly text: string;
}

/**
 * issue #3347 —— 「材料」面板（右栏页签）需要的**最小**上传能力面。
 *
 * 刻意不是整个 `ChatAttachmentsController`：v2 工作台里控制器活在
 * `CopilotKitV2Panel` 内部，而「材料」页签是外壳的兄弟节点（`ChatTaskInspector`），
 * 中间要跨一层桥。桥上只搬这三样——`pickFiles` 是 `useCallback` 稳定身份、`banner`
 * 只在被拒时变、`disabled` 跟随写权限，都不会随上传进度高频抖动（`attachments`
 * 会，所以**不**搬它）。
 *
 * ⚠ 这不是第二套上传逻辑：`pickFiles` 就是 composer 那一个控制器的同一个函数，
 * 拖进右栏的文件和点 📎 选的文件进的是**同一条 pending 队列**、同一次
 * `POST /chat/threads/:id/attachments`、同一批 `attachmentIds` 随下一条消息发出。
 * `ChatAttachmentsController` 结构上满足本接口，旧轨道（`chat-read-screen` /
 * `personal-chat-screen`）继续直接把控制器本体传进来，无需改。
 */
export interface ChatMaterialsUploadPort {
  readonly pickFiles: (files: FileList | File[] | null) => void;
  readonly banner: BannerState | null;
}

/** ApiError.reasonCode → 就地报错文案 + 是否可重试。 */
function describeUploadError(err: unknown): { text: string; copy: AttachmentCopy; retryable: boolean } {
  if (err instanceof ApiError) {
    switch (err.reasonCode) {
      case "FILE_TOO_LARGE": return { ...attachmentCopy("chatAttachments.tooLarge", { limit: formatBytes(MAX_FILE_BYTES) }), retryable: false };
      case "FILE_TYPE_REJECTED": return { ...attachmentCopy("chatAttachments.typeRejected", { types: WHITELIST_LABELS }), retryable: false };
      case "MIME_MISMATCH": return { ...attachmentCopy("chatAttachments.mimeMismatch"), retryable: false };
      case "ATTACHMENT_LIMIT_EXCEEDED": return { ...attachmentCopy("chatAttachments.limitExceeded", { count: MAX_ATTACHMENTS }), retryable: false };
      case "NO_WRITE_ROLE": return { ...attachmentCopy("chatAttachments.noWrite"), retryable: false };
      case "STORAGE_UNAVAILABLE": return { ...attachmentCopy("chatAttachments.storageUnavailable"), retryable: true };
      default: break;
    }
  }
  return { ...attachmentCopy("chatAttachments.uploadFailed"), retryable: true };
}

let localSeq = 0;
function nextLocalId(): string {
  localSeq += 1;
  return `att-${localSeq}-${globalThis.crypto?.randomUUID?.() ?? String(localSeq)}`;
}

/**
 * 文件落区（drag & drop）的**唯一**实现。composer 的全屏落区与 issue #3347 右栏
 * 「材料」落区都用它——两处落区、一份进出判定，不许各写一遍。
 *
 * #1492 的计数器语义原样保留：dragEnter/dragLeave 在大面积容器上，鼠标每跨一层子
 * 元素边界都会各触发一次 leave+enter，只用 over/leave 判进出会在边界上闪烁。每次
 * enter +1、leave −1，归零才算真的离开——同层级的 enter/leave 成对出现，跨子元素的
 * 中间态相互抵消。
 *
 * `onNonFile`：**拖进来的不是文件**（纯文本 / 链接 / 文件夹）时的回调。浏览器对这三
 * 种情况给的 `dataTransfer.files` 都是空的（文件夹在多数浏览器里进不了 `files`），
 * 不给这个回调就等于"用户松了手、系统一声不吭"——本仓刚修过一批这种（#3311 / #3317）。
 * composer 那侧不传（保持既有行为，它另有全屏遮罩在说话），右栏落区必须传。
 */
export function useFileDropSurface(opts: {
  onFiles: (files: FileList) => void;
  onNonFile?: () => void;
  enabled?: boolean;
}): { dragActive: boolean; dragHandlers: {
  onDragOver: (e: React.DragEvent) => void;
  onDragEnter: (e: React.DragEvent) => void;
  onDragLeave: (e: React.DragEvent) => void;
  onDrop: (e: React.DragEvent) => void;
} } {
  const { onFiles, onNonFile, enabled = true } = opts;
  const [dragActive, setDragActive] = React.useState(false);
  const dragCounter = React.useRef(0);
  const enabledRef = React.useRef(enabled); enabledRef.current = enabled;
  const onFilesRef = React.useRef(onFiles); onFilesRef.current = onFiles;
  const onNonFileRef = React.useRef(onNonFile); onNonFileRef.current = onNonFile;

  React.useEffect(() => {
    if (!enabled) { dragCounter.current = 0; setDragActive(false); }
  }, [enabled]);

  const dragHandlers = React.useMemo(() => ({
    // dragOver 仍要 preventDefault——浏览器默认不让 drop，这是允许落区生效的必要条件
    // （不用它来切 active，只用来"保持允许 drop"，避免每次 mousemove 都触发 setState）。
    onDragOver: (e: React.DragEvent) => { if (enabledRef.current) e.preventDefault(); },
    onDragEnter: (e: React.DragEvent) => {
      if (!enabledRef.current) return;
      e.preventDefault();
      dragCounter.current += 1;
      setDragActive(true);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!enabledRef.current) return;
      e.preventDefault();
      dragCounter.current = Math.max(0, dragCounter.current - 1);
      if (dragCounter.current === 0) setDragActive(false);
    },
    onDrop: (e: React.DragEvent) => {
      if (!enabledRef.current) return;
      // ⚠ 无条件 preventDefault：不拦的话浏览器会**直接打开拖进来的文件**，把用户
      //   从这条对话里导航走（未发出的草稿、正在跑的一轮全没了）。拖进来的东西
      //   合不合法是下一步的事，"不要把页面弄丢"是先决条件。
      e.preventDefault();
      dragCounter.current = 0;
      setDragActive(false);
      const files = e.dataTransfer.files;
      if (files && files.length > 0) onFilesRef.current(files);
      else onNonFileRef.current?.();
    },
  }), []);

  return { dragActive, dragHandlers };
}

/**
 * 右栏「材料」页签的拖拽落区遮罩（issue #3347）。数值与白名单来自契约单源，
 * 与 composer 那两个遮罩同一份常量——不在这里复述第二遍。
 */
export function ChatMaterialsDropOverlay({ active }: { active: boolean }) {
  const { t } = useI18n();
  if (!active) return null;
  return (
    <div
      className="pointer-events-none absolute inset-0 z-20 grid place-items-center border-2 border-dashed border-primary bg-card/90 p-2 text-center backdrop-blur-sm"
      data-testid="chat-materials-dropzone"
    >
      <div className="flex flex-col items-center gap-1.5 text-primary">
        <UploadCloud aria-hidden className="h-7 w-7" />
        <span className="text-12 font-medium">{t("chatAttachments.dropNext")}</span>
        <span className="text-10 text-muted-foreground">
          {t("chatAttachments.limits", { limit: formatBytes(MAX_FILE_BYTES), count: MAX_ATTACHMENTS, types: WHITELIST_LABELS })}
        </span>
      </div>
    </div>
  );
}

/**
 * composer 附件状态机。`threadId` 变（切线程）会清空——一个线程的 pending 附件不该带到另一个。
 */
export function useChatAttachments(opts: {
  canWrite?: boolean;
  threadId: string;
  bearer?: string;
  /**
   * 2026-09-02（issue #2520）—— `threadId` 为空串时的按需解析器：第一次真的有文件要
   * 上传时才调用，拿到真实线程 id 再发上传请求。给 v2 面板的"全新对话"用：此前它在
   * 挂载时就 `createPersonalThread` 预建一条附件专用线程，用户每打开一次裸 `/chat`
   * 列表里就多一条空的「新对话」。不传时行为与从前完全一样（`threadId` 为空就上传失败）。
   */
  resolveThreadId?: () => Promise<string>;
  /** 访客 / 本地离线模式：无需云端建线程或 `/attachments` 上传，直接在本地解析文本并登记 `local_file_<uuid>`。 */
  localOnly?: boolean;
  /** 已登录态遇到 401 或网络离线 `TypeError` 时，平滑降级为本地附件并保留已解析文本。 */
  fallbackToLocalOnUnauthorized?: boolean;
}) {
  const {
    threadId,
    bearer,
    resolveThreadId,
    canWrite = true,
    localOnly = false,
    fallbackToLocalOnUnauthorized = false,
  } = opts;
  const canWriteRef = React.useRef(canWrite); canWriteRef.current = canWrite;
  const localOnlyRef = React.useRef(localOnly); localOnlyRef.current = localOnly;
  const fallbackToLocalRef = React.useRef(fallbackToLocalOnUnauthorized);
  fallbackToLocalRef.current = fallbackToLocalOnUnauthorized;
  const [rows, setAttachments] = React.useState<LiveAttachment[]>([]);
  // Preserve the original order and remote ids. Only visible rows may be submitted.
  const attachments = React.useMemo(() => rows.filter(a => !a.undoPosition || a.removalError), [rows]);
  const lastRemoved = rows.reduce<LiveAttachment | null>((latest, row) =>
    !row.removalRequested && (row.undoPosition ?? 0) > (latest?.undoPosition ?? 0) ? row : latest, null);
  const sequence = React.useRef(0);
  const deferred = React.useRef(new Map<string, number>());
  /**
   * `pickFiles` 需要"当前有几个附件"来判数量上限，但不能靠把 `attachments` 塞进
   * `useCallback` 依赖数组来读最新值——那会让 `pickFiles` 在每次上传进度更新
   * （`patch` 高频调 `setAttachments`）时都换一个新的函数身份，级联打穿所有吃它当
   * 依赖的下游（拖拽 handlers 等）。改用一个跟 `attachments` 同步的 ref，`pickFiles`
   * 读它而不进依赖数组，函数身份保持稳定，读到的又不是过期值。
   */
  const attachmentsRef = React.useRef<LiveAttachment[]>([]);
  React.useEffect(() => { attachmentsRef.current = rows; }, [rows]);
  const [banner, setBanner] = React.useState<BannerState | null>(null);
  const [confirmingId, setConfirmingId] = React.useState<string | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const previousThreadIdRef = React.useRef(threadId);
  const uploads = React.useRef(new Map<string, {threadId: string; bearer?: string; serverId?: string}>());
  const removals = React.useRef(new Set<string>());
  const cancelling = React.useRef(new Map<string, Promise<boolean>>());
  // A replacement reserves its predecessor's slot until the server confirms DELETE.
  const replacements = React.useRef(new Map<string, string>());
  React.useEffect(() => {
    // 切线程：清空本地附件态（不影响服务端已落的 pending 行，那些随线程/未挂而存在）。
    // ⚠ "还没有线程"（空串）→ 按需解析出真实 id 不是切线程，是同一段对话刚刚有了
    //   id——正在上传/已上传的附件就挂在这条新线程上，不能清。
    const previous = previousThreadIdRef.current;
    previousThreadIdRef.current = threadId;
    if (previous === "" || previous === threadId) return;
    replacements.current.clear();
    setAttachments([]);
    setBanner(null);
    setConfirmingId(null);
  }, [threadId]);

  const patch = React.useCallback((localId: string, next: Partial<LiveAttachment>) => {
    setAttachments((cur) => cur.map((a) => (a.localId === localId ? { ...a, ...next } : a)));
  }, []);

  const cancelUploaded = React.useCallback((localId: string): Promise<boolean> => {
    const pending = cancelling.current.get(localId);
    if (pending) return pending;
    const origin = uploads.current.get(localId);
    if (!origin?.serverId) return Promise.resolve(false);
    if (isLocalAttachmentId(origin.serverId)) {
      setAttachments(cur => cur.filter(a => a.localId !== localId));
      uploads.current.delete(localId); removals.current.delete(localId);
      return Promise.resolve(true);
    }
    patch(localId, {removing: true, removalRequested: true, removalError: undefined, removalCopy: undefined});
    const cancellation = cancelPendingAttachment(origin.threadId, origin.serverId, origin.bearer).then(() => {
      setAttachments(cur => cur.filter(a => a.localId !== localId));
      uploads.current.delete(localId); removals.current.delete(localId);
      return true;
    }, (error: unknown) => {
      const display = attachmentCopy(error instanceof ApiError && error.status === 409
        ? "chatAttachments.alreadySent" : "chatAttachments.removeFailed");
      patch(localId, {removing: false, removalError: display.text, removalCopy: display.copy});
      return false;
    }).finally(() => { cancelling.current.delete(localId); });
    cancelling.current.set(localId, cancellation);
    return cancellation;
  }, [patch]);

  // Delay only the existing cancellation call. A retry after a server error still
  // uses the immediate path. Leaving this draft commits outstanding removals.
  const commitRemovals = React.useCallback(() => {
    for (const [id, timer] of deferred.current) {
      window.clearTimeout(timer);
      void cancelUploaded(id);
    }
    deferred.current.clear();
  }, [cancelUploaded]);
  React.useEffect(() => {
    const waiting = replacements.current;
    return () => waiting.clear();
  }, []);
  React.useEffect(() => {
    window.addEventListener("pagehide", commitRemovals);
    return () => {
      window.removeEventListener("pagehide", commitRemovals);
      commitRemovals();
    };
  }, [threadId, commitRemovals]);
  const deferRemoval = React.useCallback((id: string) => {
    if (deferred.current.has(id) || !uploads.current.get(id)?.serverId) return;
    patch(id, { undoPosition: ++sequence.current });
    deferred.current.set(id, window.setTimeout(() => {
      deferred.current.delete(id);
      void cancelUploaded(id);
    }, 7000));
  }, [cancelUploaded, patch]);
  const undoRemoval = React.useCallback((id: string) => {
    const timer = deferred.current.get(id);
    if (timer === undefined) return;
    window.clearTimeout(timer);
    deferred.current.delete(id);
    patch(id, { undoPosition: 0 });
  }, [patch]);

  const finalizeLocalAttachment = React.useCallback(async (
    localId: string,
    file: File,
    extraction: AttachmentExtractionResult | null,
  ) => {
    if (!canWriteRef.current) return;
    const localServerId = createLocalAttachmentId();
    const resolvedMime = inferCanonicalAttachmentMime(file.name, file.type);
    const hasReadableExtraction = Boolean(
      extraction && (extraction.charCount > 0 || extraction.isScannedPdf),
    );
    const localRemote: ChatAttachment = {
      id: localServerId,
      filename: file.name,
      mime: WHITELIST.has(resolvedMime) ? resolvedMime : "text/plain",
      bytes: file.size,
      createdAt: new Date().toISOString(),
      ...(hasReadableExtraction ? { extractionStatus: "extracted" as const } : {}),
    };
    if (extraction) {
      registerExtractedAttachment(localServerId, extraction, file);
    }
    uploads.current.set(localId, { threadId: threadId || "local-thread", serverId: localServerId });
    patch(localId, {
      status: "uploaded",
      serverId: localServerId,
      bytes: localRemote.bytes,
      mime: localRemote.mime,
      progress: 1,
      remote: localRemote,
      isLocalFile: true,
      extractedText: extraction?.extractedText,
      extractedChars: extraction?.charCount,
      isScannedPdf: extraction?.isScannedPdf,
    });
    if (removals.current.has(localId)) await cancelUploaded(localId);
  }, [cancelUploaded, patch, threadId]);

  const doUpload = React.useCallback(async (localId: string, file: File) => {
    if (!canWriteRef.current) return;
    const extractionPromise = extractAttachmentText(file).catch(() => null);
    if (localOnlyRef.current) {
      const extraction = await extractionPromise;
      await finalizeLocalAttachment(localId, file, extraction);
      return;
    }
    try {
      const targetThreadId = threadId !== "" ? threadId : await resolveThreadId?.();
      if (!canWriteRef.current) return;
      if (!targetThreadId) throw new Error("no thread to attach to");
      const uploadBearer = bearer !== undefined ? bearer : getStoredSessionToken() ?? undefined;
      uploads.current.set(localId, {threadId: targetThreadId, bearer: uploadBearer});
      const uploadFile =
        file.type && !WHITELIST.has(file.type) && isSupportedDocumentOrTextFile(file.name, file.type)
          ? new File([file], file.name, { type: "text/plain", lastModified: file.lastModified })
          : file;
      const [uploaded, extraction] = await Promise.all([
        uploadAttachment(
          targetThreadId, uploadFile, uploadBearer,
          (fraction) => patch(localId, { progress: fraction }),
        ),
        extractionPromise,
      ]);
      if (extraction) {
        registerExtractedAttachment(uploaded.id, extraction, file);
      }
      uploads.current.set(localId, {threadId: targetThreadId, bearer: uploadBearer, serverId: uploaded.id});
      patch(localId, {
        status: "uploaded", serverId: uploaded.id, bytes: uploaded.bytes, mime: uploaded.mime,
        progress: 1, remote: uploaded,
        extractedText: extraction?.extractedText,
        extractedChars: extraction?.charCount,
        isScannedPdf: extraction?.isScannedPdf,
      });
      if (removals.current.has(localId)) await cancelUploaded(localId);
    } catch (err) {
      if (
        fallbackToLocalRef.current &&
        ((err instanceof ApiError && err.status === 401) || err instanceof TypeError)
      ) {
        const extraction = await extractionPromise;
        await finalizeLocalAttachment(localId, file, extraction);
        return;
      }
      const { text, copy, retryable } = describeUploadError(err);
      patch(localId, { status: "error", error: text, errorCopy: copy, retryable });
    }
  }, [threadId, bearer, patch, resolveThreadId, cancelUploaded, finalizeLocalAttachment]);

  /**
   * 选择/拖入文件：客户端预检（数量/大小/类型，只为快反馈，服务端仍权威）→ 逐个并发上传。
   *
   * ⚠ 2026-08-19 实测修复：这里以前把 `nextLocalId()`（有副作用——自增计数器 +
   * `crypto.randomUUID()`）、`setBanner`、`queueMicrotask` 触发真实上传，全部塞在
   * `setAttachments` 的 updater 函数体里。React 18 StrictMode（开发环境）会刻意把
   * updater 调用两次来抓不纯的 reducer；由于 `nextLocalId()` 本身不纯，两次调用生成
   * **两个不同的** localId，各自触发一次真实 `POST .../attachments`——每选一次文件，
   * 真实上传发生两次，产出两个不同的服务端 id，最终"发消息时用哪个"纯属两次网络请求
   * 谁先落地的竞态（#1584 e2e 新断言第一次照到这个角落）。
   * 修法：把全部不纯的部分（id 生成、banner 提示、上传触发）挪到 updater **外面**，
   * `setAttachments` 只传一个纯合并函数——不管 StrictMode 调用它几次，结果都一样，
   * 副作用只在 `pickFiles` 本体（一次真实点击只调一次）里跑一遍。
   */
  const pickFiles = React.useCallback((files: FileList | File[] | null) => {
    if (!canWriteRef.current || !files) return;
    const list = Array.from(files);
    if (list.length === 0) return;

    const visible = attachmentsRef.current.filter(a => !a.undoPosition || a.removalError).length;
    let running = visible;
    let nextBanner: BannerState | null = null;
    const toUpload: Array<{ localId: string; file: File }> = [];
    const added: LiveAttachment[] = [];
    for (const file of list) {
      if (running >= MAX_ATTACHMENTS) {
        nextBanner = { kind: "count", ...attachmentCopy("chatAttachments.countBanner", { count: MAX_ATTACHMENTS }) };
        break;
      }
      if (file.size > MAX_FILE_BYTES) {
        nextBanner = { kind: "oversize", ...attachmentCopy("chatAttachments.oversizeBanner", { name: file.name, limit: formatBytes(MAX_FILE_BYTES) }) };
        continue;
      }
      if (file.type && !WHITELIST.has(file.type) && !isSupportedDocumentOrTextFile(file.name, file.type)) {
        nextBanner = { kind: "type", ...attachmentCopy("chatAttachments.typeBanner", { name: file.name, types: WHITELIST_LABELS }) };
        continue;
      }
      const localId = nextLocalId();
      added.push({
        localId, filename: file.name, mime: file.type || "application/octet-stream",
        bytes: file.size, status: "uploading", progress: 0, file,
      });
      toUpload.push({ localId, file });
      running += 1;
    }

    setBanner(nextBanner);
    if (!added.length) return;
    // Reserve the visible rows before a second pick, even within one render.
    const reserved = new Set(replacements.current.values());
    const hidden = attachmentsRef.current.filter(a => a.undoPosition && !a.removalError && !reserved.has(a.localId))
      .sort((a, b) => a.undoPosition! - b.undoPosition!);
    const free = Math.max(0, MAX_ATTACHMENTS - visible - hidden.length);
    attachmentsRef.current = attachmentsRef.current.concat(added);
    setAttachments((cur) => cur.concat(added));
    for (const [index, { localId, file }] of toUpload.entries()) {
      const previous = hidden[index - free];
      if (!previous) {
        queueMicrotask(() => void doUpload(localId, file));
        continue;
      }
      // Only end the undo windows needed for this batch. A timer may already
      // have fired, in which case cancelUploaded joins the in-flight request.
      replacements.current.set(localId, previous.localId);
      window.clearTimeout(deferred.current.get(previous.localId));
      deferred.current.delete(previous.localId);
      void cancelUploaded(previous.localId).then((released) => {
        if (!replacements.current.delete(localId)) return;
        if (!released || !canWriteRef.current) {
          setAttachments(cur => cur.filter(a => a.localId !== localId));
          if (!released) setBanner({ kind: "count", ...attachmentCopy("chatAttachments.countBanner", { count: MAX_ATTACHMENTS }) });
          return;
        }
        void doUpload(localId, file);
      });
    }
  }, [cancelUploaded, doUpload]);

  const retry = React.useCallback((localId: string) => {
    if (!canWriteRef.current) return;
    // 同 `pickFiles` 那处 2026-08-19 修复的道理：真实上传的触发不能挂在 `setAttachments`
    // 的 updater 函数体里（StrictMode 双调用会真的重传两次）。用 `attachmentsRef` 读现状，
    // updater 只做纯合并，`doUpload` 调用在 updater 外面、只发生一次。
    const target = attachmentsRef.current.find((a) => a.localId === localId);
    if (!target?.file) return;
    setAttachments((cur) => cur.map(
      (a) => (a.localId === localId ? { ...a, status: "uploading", error: undefined, errorCopy: undefined, progress: 0 } : a),
    ));
    queueMicrotask(() => void doUpload(localId, target.file!));
  }, [doUpload]);

  const removeAttachment = React.useCallback(async (localId: string) => {
    const target = attachmentsRef.current.find(a => a.localId === localId);
    if (!target) return;
    setConfirmingId(null);
    removals.current.add(localId);
    patch(localId, {removalRequested: true});
    if (uploads.current.get(localId)?.serverId) await cancelUploaded(localId);
    else if (replacements.current.delete(localId) || target.status !== "uploading") {
      setAttachments(cur => cur.filter(a => a.localId !== localId));
      uploads.current.delete(localId); removals.current.delete(localId);
    }
  }, [cancelUploaded, patch]);

  const clear = React.useCallback(() => {
    replacements.current.clear();
    commitRemovals();
    setAttachments([]);
    setBanner(null);
    setConfirmingId(null);
  }, [commitRemovals]);

  // #1492 的计数器落区实现已抽成 `useFileDropSurface`（本文件上方），composer 与
  // issue #3347 的右栏「材料」落区共用同一份；这里只是它的一个使用者。
  const { dragActive, dragHandlers } = useFileDropSurface({ onFiles: pickFiles });

  /**
   * 已上传成功、尚未随消息发出的附件**实体行**（服务端回的原始 `ChatAttachment`）。
   * 发送路径要两样东西——交给 `createMessage` 的 id 列表，以及发出后挂到消息气泡上
   * 展示的那几行——它们是同一批附件的两种读法，这里只保留一份状态，`uploadedIds`
   * 从它派生（同一事实不声明两处）。
   */
  const uploadedAttachments = React.useMemo(
    () => attachments.filter((a) => a.status === "uploaded" && a.remote && !a.removalRequested).map((a) => a.remote!),
    [attachments],
  );

  /** 已上传附件的 serverId（发送时作为 attachmentIds）——由上面那一份派生，不另数一遍。 */
  const uploadedIds = React.useMemo(() => uploadedAttachments.map((a) => a.id), [uploadedAttachments]);

  /**
   * issue #3347 后续（人类实测：从右栏「材料」页签的「+」传文件，上传中的进度卡只出现
   * 在 composer 里——「材料 (0)」这边在文件真正上传完之前一个字都不说，用户在右栏点的
   * 动作，反馈却出现在屏幕另一端）。`hasUploading` 早就有了，但只是个布尔值，材料面板
   * 想说清楚「正在传几个」得自己数——从这里派生出计数，不新起第二份判断。
   */
  const uploadingCount = React.useMemo(() => attachments.filter((a) => a.status === "uploading").length, [attachments]);

  return {
    attachments, banner, dragActive, confirmingId, fileInputRef,
    atLimit: attachments.length >= MAX_ATTACHMENTS,
    hasUploading: attachments.some((a) => a.status === "uploading"),
    uploadingCount,
    uploadedIds, uploadedAttachments,
    dragHandlers,
    pickFiles, retry, removeAttachment, clear, lastRemoved, deferRemoval, undoRemoval, commitRemovals,
    askRemove: setConfirmingId,
    cancelRemove: () => setConfirmingId(null),
    openFileDialog: () => fileInputRef.current?.click(),
  };
}

export type ChatAttachmentsController = ReturnType<typeof useChatAttachments>;

/* ── 展示件 ────────────────────────────────────────────────────────────── */

export function ChatAttachmentBanner(
  { banner, testId = "chat-attachment-error" }: { banner: BannerState | null; testId?: string },
) {
  const { t } = useI18n();
  if (!banner) return null;
  return (
    <div
      className="mb-2 flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-2 text-11 text-destructive"
      data-testid={testId}
      data-error-kind={banner.kind}
      role="alert"
    >
      <AlertCircle aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span>{banner.copy ? t(banner.copy.key, banner.copy.params) : banner.text}</span>
    </div>
  );
}

/** 拖拽高亮落区——覆盖在 composer 上，明确「松手即添加」。 */
export function ChatAttachmentDropzone({ active }: { active: boolean }) {
  const { t } = useI18n();
  if (!active) return null;
  return (
    <div
      className="pointer-events-none absolute inset-1 z-10 grid place-items-center rounded-xl border-2 border-dashed border-primary bg-primary/5"
      data-testid="chat-attachment-dropzone"
    >
      <div className="flex flex-col items-center gap-1 text-primary">
        <UploadCloud aria-hidden className="h-6 w-6" />
        <span className="text-12 font-medium">{t("chatAttachments.dropMessage")}</span>
        <span className="text-10 text-muted-foreground">
          {t("chatAttachments.limits", { limit: formatBytes(MAX_FILE_BYTES), count: MAX_ATTACHMENTS, types: WHITELIST_LABELS })}
        </span>
      </div>
    </div>
  );
}

/**
 * #1492 —— chat 主界面（消息列表 + composer 整个可视区）拖文件时的全屏悬浮层，
 * 对标 Codex：不再局限于 composer 那个小盒子，是「文件上传按钮」的简化/加速版本，
 * 不新增上传机制——松手仍走 `pickFiles`，文件仍落在 composer 下方的附件列表。
 * `pointer-events-none`：悬浮层只是视觉提示，真正接住 dragOver/dragLeave/drop 的
 * 是挂了 `dragHandlers` 的父容器，盖在上面的这层不能挡住那些事件继续冒泡。
 */
export function ChatFullSurfaceDropOverlay({ active }: { active: boolean }) {
  const { t } = useI18n();
  if (!active) return null;
  return (
    <div
      className="pointer-events-none absolute inset-0 z-20 grid place-items-center rounded-2xl border-2 border-dashed border-primary bg-card/90 backdrop-blur-sm"
      data-testid="chat-fullsurface-drop-overlay"
    >
      <div className="flex flex-col items-center gap-2 text-primary">
        <UploadCloud aria-hidden className="h-8 w-8" />
        <span className="text-14 font-medium">{t("chatAttachments.dropFull")}</span>
        <span className="text-11 text-muted-foreground">
          {t("chatAttachments.limits", { limit: formatBytes(MAX_FILE_BYTES), count: MAX_ATTACHMENTS, types: WHITELIST_LABELS })}
        </span>
      </div>
    </div>
  );
}

export function ChatAttachmentList({
  ctl, disabled, canRetry = true, testId = "chat-attachment-list", idPrefix = "chat-attachment",
}: {
  ctl: ChatAttachmentsController; disabled?: boolean; canRetry?: boolean; testId?: string; idPrefix?: string;
}) {
  if (ctl.attachments.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1.5 px-1 pb-1.5 pt-1" data-testid={testId}>
      {ctl.attachments.map((att) => (
        <AttachmentRow
          key={att.localId}
          att={canRetry ? att : { ...att, retryable: false }}
          idPrefix={idPrefix}
          disabled={disabled}
          confirming={ctl.confirmingId === att.localId}
          onAskRemove={() => ctl.askRemove(att.localId)}
          onCancelRemove={ctl.cancelRemove}
          onConfirmRemove={() => ctl.removeAttachment(att.localId)}
          onRetry={() => ctl.retry(att.localId)}
        />
      ))}
    </ul>
  );
}

/**
 * 📎 按钮 + 隐藏文件输入 + 计数。放在 composer 底部控件行左侧。
 *
 * 点 📎 **先弹「加材料进这一轮」面板**（`ChatAttachMaterialModal`），不再直接开系统文件框——
 * 由面板里的「从本机文件选择」才触发隐藏 input。拖拽落区行为不变（仍在 composer 上）。
 * 隐藏 input 留在这里渲染，供面板经 `ctl.openFileDialog` 复用。
 */
/**
 * 2026-09-02（composer 三层结构）—— 附件能力的"无按钮"落点：隐藏文件输入 + 「加材料」
 * 面板。触发入口由调用方自己渲染（v2 composer 里是「+」菜单的一项，testid
 * `chat-attachment-input` 跟着搬过去），`open`/`onClose` 受控。`ChatAttachmentButton`
 * （旧轨道 composer 仍在用）内部也用它，隐藏 input 与 Modal 只有这一份实现。
 */
export function ChatAttachmentDock({
  ctl, open, disabled, onClose,
}: { ctl: ChatAttachmentsController; open: boolean; disabled?: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const photoSlot = React.useContext(ChatPhotoUploadSlot);
  const audioAccept = [".wav", ".mp3", ...ATTACHMENT_MIME_ALLOWLIST.filter(mime => mime.startsWith("audio/"))].join(",");
  const photoAccept = "image/jpeg,image/png,image/webp";
  const audioPicker = React.useRef<HTMLInputElement>(null);
  const photoPicker = React.useRef<HTMLInputElement>(null);
  return (
    <>
      {photoSlot && createPortal(<>
        {photoSlot.dataset.interviewMaterials && <>
          <Button type="button" size="sm" variant="outline" disabled={disabled || ctl.atLimit}
            onClick={() => audioPicker.current?.click()}>{t("bilingualR13R14.chat.attach.uploadInterviewAudio")}</Button>
          <input ref={audioPicker} hidden type="file" accept={audioAccept}
            aria-label={t("bilingualR13R14.chat.attach.selectInterviewAudioAria")} disabled={disabled || ctl.atLimit}
            onChange={event => { ctl.pickFiles(event.currentTarget.files); event.currentTarget.value = ""; }} />
        </>}
        <Button type="button" size="sm" variant="outline" disabled={disabled || ctl.atLimit}
          onClick={() => photoPicker.current?.click()}>{t("bilingualR13R14.chat.attach.uploadWhiteboard")}</Button>
        <input ref={photoPicker} hidden multiple type="file" accept={photoSlot.dataset.interviewMaterials ? photoAccept + "," + audioAccept : photoAccept}
          aria-label={photoSlot.dataset.interviewMaterials ? t("bilingualR13R14.chat.attach.selectWhiteboardOrAudioAria") : t("bilingualR13R14.chat.attach.selectWhiteboardAria")} disabled={disabled || ctl.atLimit}
          onChange={event => { ctl.pickFiles(event.currentTarget.files); event.currentTarget.value = ""; }} />
      </>, photoSlot)}
      <input
        ref={ctl.fileInputRef}
        type="file"
        multiple
        accept={FILE_INPUT_ACCEPT}
        className="hidden"
        data-testid="chat-attachment-file-input"
        disabled={disabled}
        onChange={(e) => { ctl.pickFiles(e.target.files); e.target.value = ""; }}
      />
      <ChatAttachMaterialModal ctl={ctl} open={open} disabled={disabled} onClose={onClose} />
    </>
  );
}

export function ChatAttachmentButton({
  ctl, disabled, showLabel = false,
}: {
  ctl: ChatAttachmentsController;
  disabled?: boolean;
  /**
   * 2026-08-29 Claude Design 重设计稿——composer 里的这颗按钮是带"材料"二字的
   * 胶囊，不是纯图标。默认 `false`：其余调用方（若有）与既有截图/快照不受影响，
   * 只有显式要这份视觉的调用方才看得到文字。
   */
  showLabel?: boolean;
}) {
  const { t } = useI18n();
  const [open, setOpen] = React.useState(false);
  // 线程归档 / 提交中途 → 关面板，避免停在一个不能操作的壳上。
  React.useEffect(() => { if (disabled) setOpen(false); }, [disabled]);
  return (
    <div className="flex items-center gap-1.5">
      <Button
        type="button"
        size={showLabel ? "xs" : "icon"}
        variant="outline"
        // issue #2130 —— 命名胶囊圆角 token（`tailwind.config.ts` 的
        // `borderRadius.pill`），composer 胶囊类控件本轮统一迁移。
        className={showLabel ? "gap-1 rounded-pill" : "rounded-pill"}
        data-testid="chat-attachment-input"
        aria-label={t("chatAttachments.add")}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={t("chatAttachments.addTitle", { limit: formatBytes(MAX_FILE_BYTES), count: MAX_ATTACHMENTS })}
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        <Paperclip aria-hidden className="h-3.5 w-3.5" />
        {showLabel ? <span>{t("chatAttachments.materials")}</span> : null}
      </Button>
      {ctl.attachments.length > 0 ? (
        <span
          className={`text-10 ${ctl.atLimit ? "text-warning" : "text-muted-foreground"}`}
          data-testid="chat-attachment-count"
        >
          {ctl.attachments.length}/{MAX_ATTACHMENTS}
        </span>
      ) : null}
      <ChatAttachmentDock ctl={ctl} open={open} disabled={disabled} onClose={() => setOpen(false)} />
    </div>
  );
}

/**
 * 「加材料进这一轮」面板 —— **第一版从简**（人类 2026-08-11 裁决，coord-main 转达）。
 *
 * 复用 `files/overlay` 的 `Modal` 壳（不另造）。只做已落地的上传：拖拽/选择 → 25MB+白名单校验 →
 * 真实上传（带进度条），面板列出全部已传文件，全部随消息进上下文（文件**内容**进模型等 W1/F153
 * anydoc 落地）。**砍掉且不留占位**：token 计数 / 逐文件勾选进上下文 / 机密→本地模型路由——不做假开关。
 *
 * 选/拖即上传，文件同时落在 composer 的 pending 预览条上。「取消」「加入这一轮」都只关面板；
 * 上传未完时「加入这一轮」禁用，与发送键同一诚实约束。
 */
export function ChatAttachMaterialModal({
  ctl, open, disabled, onClose,
}: { ctl: ChatAttachmentsController; open: boolean; disabled?: boolean; onClose: () => void }) {
  const { t } = useI18n();
  // Modal 壳是 `absolute inset-0`（贴最近定位祖先）。composer 输入框那层是 `relative`，直接挂会被
  // 困在输入框小盒里。portal 到 body 的 `fixed inset-0` 宿主，才能像 files 页那样铺满视口。
  // mounted 门：SSR 与 client 首帧都渲 null（避免 portal 造成 hydration 不匹配），挂载后再出 portal。
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);
  if (!open || !mounted) return null;
  const count = ctl.attachments.length;
  return createPortal(
    <div className="fixed inset-0 z-40" data-testid="chat-attach-material-portal">
    <Modal
      testid="chat-attach-material"
      title={t("chatAttachments.materialTitle")}
      subtitle={t("chatAttachments.materialSubtitle", { limit: formatBytes(MAX_FILE_BYTES), count: MAX_ATTACHMENTS })}
      onClose={onClose}
      footer={
        <>
          <Button
            type="button" size="sm" variant="ghost"
            data-testid="chat-attach-material-cancel" onClick={onClose}
          >
            {t("common.cancel")}
          </Button>
          <Button
            type="button" size="sm" variant="primary"
            data-testid="chat-attach-material-confirm"
            disabled={ctl.hasUploading}
            onClick={onClose}
          >
            {t("chatAttachments.addTurn")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3" {...ctl.dragHandlers}>
        {/* 拖拽落区 + 从本机选择 */}
        <div
          className={`grid place-items-center gap-1 rounded-lg border-2 border-dashed px-4 py-6 text-center transition-colors ${
            ctl.dragActive ? "border-primary bg-primary/5" : "border-border"
          }`}
          data-testid="chat-attach-material-dropzone"
        >
          <UploadCloud aria-hidden className="h-6 w-6 text-muted-foreground" />
          <p className="text-12 font-medium">{t("chatAttachments.dragHere")}</p>
          <p className="text-10 text-muted-foreground">
            {t("chatAttachments.limits", { limit: formatBytes(MAX_FILE_BYTES), count: MAX_ATTACHMENTS, types: WHITELIST_LABELS })}
          </p>
          <Button
            type="button" size="sm" variant="outline" className="mt-1 rounded-full"
            data-testid="chat-attach-material-pick"
            disabled={disabled || ctl.atLimit}
            onClick={ctl.openFileDialog}
          >
            {t("chatAttachments.chooseLocal")}
          </Button>
          {ctl.atLimit ? <p className="text-10 text-warning">{t("chatAttachments.atLimit", { count: MAX_ATTACHMENTS })}</p> : null}
        </div>

        <ChatAttachmentBanner banner={ctl.banner} />

        <div>
          <p className="px-1 text-11 text-muted-foreground" data-testid="chat-attach-material-selected-count">
            {t("chatAttachments.selected", { count })}
          </p>
          <ChatAttachmentList
            ctl={ctl}
            disabled={disabled}
            testId="chat-attach-material-list"
            idPrefix="chat-attach-material-att"
          />
        </div>
      </div>
    </Modal>
    </div>,
    document.body,
  );
}

/**
 * issue #1758（人类给参考截图后裁决 C）—— 右栏「材料」区块头部的直传入口。
 *
 * 点了它选出的文件，走的是**同一个** `ctl.pickFiles`（与 composer 的 📎 完全同一条路径、
 * 同一次真实 `uploadAttachment` 调用），效果就是"加进 composer 的 pending 队列"——
 * **不**自动发消息、**不**触发 agent run。上传后文件出现在输入框下方的 composer 附件区
 * （`ChatAttachmentList`），不会立刻出现在"材料"列表里；材料列表的语义仍是"已随某条
 * 消息发出的附件"（`chat-materials-panel.tsx` 头注），用户仍需真正发一条消息才会进材料
 * 列表。这个语义差异是刻意的（人类裁决：自动发消息会让"上传参考文件"这个动作意外触发
 * 一次真实 AI 回合，见 #1758 架构调查——`acceptHumanMessage` 把附件转正与 `kick` 一次
 * 真实 agent run 是同一次调用，没有"只挂附件不触发 AI"的旁路）。
 *
 * 用自己的本地 `<input>`+ref，**不**复用 `ctl.fileInputRef`——那个 ref 已经被 composer
 * 自己的隐藏 input（`ChatAttachmentButton`）占用；两处若共用同一个 ref 对象，后挂载的
 * 一方会覆盖前者的 DOM 节点引用，`ctl.openFileDialog()` 与这里的本地点击各自只能点中
 * 其中一个，是入口互相打架的角落，所以给这个入口另开一个独立 ref。
 */
export function ChatSidebarUploadButton({
  ctl, disabled,
}: { ctl: ChatMaterialsUploadPort; disabled?: boolean }) {
  const { t } = useI18n();
  const localInputRef = React.useRef<HTMLInputElement | null>(null);
  return (
    <span className="inline-flex items-center">
      <Button
        type="button"
        size="icon"
        variant="ghost"
        className="h-6 w-6 rounded-md"
        data-testid="chat-materials-upload-trigger"
        aria-label={t("chatAttachments.sidebarUpload")}
        title={t("chatAttachments.sidebarUploadTitle", { limit: formatBytes(MAX_FILE_BYTES), count: MAX_ATTACHMENTS })}
        disabled={disabled}
        onClick={() => localInputRef.current?.click()}
      >
        <Plus aria-hidden className="h-3.5 w-3.5" />
      </Button>
      <input
        ref={localInputRef}
        type="file"
        multiple
        accept={FILE_INPUT_ACCEPT}
        className="hidden"
        data-testid="chat-materials-upload-input"
        onChange={(e) => { ctl.pickFiles(e.target.files); e.target.value = ""; }}
      />
    </span>
  );
}

/**
 * #946 · V9-a F152：消息气泡下的附件展示（listMessages 的 attachments 投影）。
 * 没有移除/重试（那是 composer 可编辑预览条的事）——只有文件名 + 类型图标 + 大小 +
 * #1584 起：点击弹窗预览/下载（`ChatAttachmentPreviewModal`）。
 */
/**
 * 2026-09-19 人类实测反馈（截图）——「如果是图片的话，需要展示出来图片」：用户消息上挂的
 * 截图此前只显示成一张"文件名 + 119.1 KB"的卡片，看不到图本身。图片类附件改为内联缩略图
 * （点开仍是同一个 `ChatAttachmentPreviewModal`）；字节走与预览弹窗**同一条**受鉴权路由
 * （`GET /chat/threads/:threadId/attachments/:id/content`），同一个 `useAuthedImageSrc`，
 * 不另起第二份取图实现。取不到（还在加载 / 401 / 网络失败）时回落到原来的文件卡片，
 * 不留一块裂图。
 */
function ImageAttachmentThumb({
  att, threadId, onOpen, fallback,
}: { att: ChatAttachment; threadId: string; onOpen: () => void; fallback: React.ReactNode }) {
  const localFile = isLocalAttachmentId(att.id) ? getLocalAttachmentFile(att.id) : undefined;
  const localSrc = useLocalFileUrl(localFile);
  const { src: authedSrc, failed } = useAuthedImageSrc(
    localFile ? null : apiUrl(`/chat/threads/${threadId}/attachments/${att.id}/content`),
  );
  const src = localSrc ?? authedSrc;
  if (!src || (!localSrc && failed)) return <>{fallback}</>;
  return (
    <button
      type="button"
      className="group flex max-w-full flex-col items-start gap-1 rounded-lg border border-border-subtle bg-panel p-1 text-left transition-colors duration-fast hover:bg-muted/60 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      data-testid={`chat-message-attachment-${att.id}`}
      title={`${att.filename} · ${formatBytes(att.bytes)}`}
      onClick={onOpen}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- blob URL，不是可优化的远程图 */}
      <img
        src={src}
        alt={att.filename}
        className="max-h-48 max-w-full rounded-md object-contain md:max-h-64"
        data-testid={`chat-message-attachment-image-${att.id}`}
      />
      <span className="flex w-full min-w-0 items-center gap-2 px-1">
        <span className="min-w-0 truncate text-11 text-card-foreground">{att.filename}</span>
        <span className="ml-auto shrink-0 text-10 text-muted-foreground">{formatBytes(att.bytes)}</span>
      </span>
    </button>
  );
}

export function MessageAttachments({
  attachments, threadId,
}: { attachments: readonly ChatAttachment[]; threadId: string }) {
  const { t } = useI18n();
  const [previewing, setPreviewing] = React.useState<ChatAttachment | null>(null);
  if (attachments.length === 0) return null;
  return (
    <>
      <ul className="mt-1 flex flex-col gap-1" data-testid="chat-message-attachments">
        {attachments.map((att) => {
          const kind = iconKindForMime(att.mime);
          const Icon = TYPE_ICON[kind];
          const isSkillDraft = isSkillDraftFile(att.filename, att.mime);
          const card = (
              <button
                type="button"
                className="flex w-full items-center gap-2 rounded-lg border border-border-subtle bg-panel px-2 py-1 text-left transition-colors duration-fast hover:bg-muted/60 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                data-testid={`chat-message-attachment-${att.id}`}
                onClick={() => setPreviewing(att)}
              >
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground" aria-hidden>
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <span className="min-w-0 truncate text-11 text-card-foreground" title={att.filename}>{att.filename}</span>
                {isSkillDraft ? <Badge tone="outline" data-testid={`chat-skill-draft-${att.id}`}>{t("chatInspector.file.skill")}</Badge> : null}
                <span className="ml-auto shrink-0 text-10 text-muted-foreground">{formatBytes(att.bytes)}</span>
              </button>
          );
          return (
            <li key={att.id}>
              {kind === "image"
                ? <ImageAttachmentThumb att={att} threadId={threadId} onOpen={() => setPreviewing(att)} fallback={card} />
                : card}
              <AttachmentExtractionNotice attachment={att}/>
            </li>
          );
        })}
      </ul>
      {previewing ? (
        <ChatAttachmentPreviewModal
          threadId={threadId}
          attachment={previewing}
          onClose={() => setPreviewing(null)}
        />
      ) : null}
    </>
  );
}

function AttachmentRow({
  att, confirming, disabled, idPrefix = "chat-attachment",
  onAskRemove, onCancelRemove, onConfirmRemove, onRetry,
}: {
  att: LiveAttachment;
  confirming: boolean;
  disabled?: boolean;
  idPrefix?: string;
  onAskRemove: () => void;
  onCancelRemove: () => void;
  onConfirmRemove: () => void;
  onRetry: () => void;
}) {
  const { t } = useI18n();
  const errorText = att.errorCopy ? t(att.errorCopy.key, att.errorCopy.params) : att.error;
  const removalText = att.removalCopy ? t(att.removalCopy.key, att.removalCopy.params) : att.removalError;
  const Icon = TYPE_ICON[iconKindForMime(att.mime)];
  const isError = att.status === "error";
  const isUploading = att.status === "uploading";
  return (
    <li
      className={`relative rounded-lg border bg-panel px-2 py-1.5 transition-colors duration-base ${
        isError ? "border-destructive/40" : "border-border-subtle"
      }`}
      data-testid={`${idPrefix}-chip-${att.localId}`}
      data-status={att.status}
    >
      <div className="flex items-center gap-2">
        <div
          className={`grid h-7 w-7 shrink-0 place-items-center rounded-md ${
            isError ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground"
          }`}
          aria-hidden
        >
          {isUploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Icon aria-hidden className="h-3.5 w-3.5" />}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-12 font-medium text-card-foreground" title={att.filename}>
            {att.filename}
          </span>
          <div className="flex items-center gap-1.5 text-10 text-muted-foreground">
            <span>{formatBytes(att.bytes)}</span>
            {isUploading ? (
              <span data-testid={`${idPrefix}-progress-label-${att.localId}`}>
                · {t("chatAttachments.uploading", { percent: Math.round((att.progress ?? 0) * 100) })}
              </span>
            ) : null}
            {att.status === "uploaded" ? <Badge tone="outline">{att.remote?.extractionStatus === "extracted" ? t("chatAttachments.ready") : t("chatAttachments.uploaded")}</Badge> : null}
            {isError ? <span className="text-destructive">· {errorText}</span> : null}
          </div>
          {att.remote && <AttachmentExtractionNotice attachment={att.remote}/>}
          {isUploading ? (
            <Progress
              value={Math.round((att.progress ?? 0) * 100)}
              className="mt-1"
              label={t("chatAttachments.progressAria", { name: att.filename })}
            />
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {isError && att.retryable ? (
            <Button
              type="button" size="xs" variant="outline" className="rounded-md"
              data-testid={`${idPrefix}-retry-${att.localId}`}
              disabled={disabled}
              onClick={onRetry}
            >
              <RotateCw aria-hidden className="h-3 w-3" />
              {t("ui.retry")}
            </Button>
          ) : null}
          <Button
            type="button" size="icon" variant="ghost" className="h-6 w-6 rounded-md"
            data-testid={`${idPrefix}-remove-${att.localId}`}
            aria-label={t("chatAttachments.removeAria", { name: att.filename })}
            title={removalText ?? t("chatAttachments.remove")}
            disabled={disabled}
            onClick={onAskRemove}
          >
            <X aria-hidden className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {confirming ? (
        <div
          className="mt-2 flex items-center justify-between gap-2 rounded-md border border-border bg-card px-2 py-1.5"
          data-testid={`${idPrefix}-remove-confirm-${att.localId}`}
          role="alertdialog"
          aria-label={t("chatAttachments.confirmRemove")}
        >
          <span className="flex items-center gap-1.5 text-11 text-card-foreground">
            <Trash2 aria-hidden className="h-3.5 w-3.5 text-destructive" />
            {t("chatAttachments.confirmRemoveBody", { name: att.filename })}
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              type="button" size="xs" variant="ghost"
              data-testid={`${idPrefix}-remove-cancel-${att.localId}`}
              onClick={onCancelRemove}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button" size="xs" variant="destructive"
              data-testid={`${idPrefix}-remove-yes-${att.localId}`}
              onClick={onConfirmRemove}
            >
              {t("chatAttachments.removeAction")}
            </Button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

/* ── issue #3373 · composer 内联附件条（Claude Code 式紧凑 chip / 缩略图） ────── */

/**
 * 一个待发附件的**本机** blob URL。
 *
 * 缩略图与放大预览的字节都来自 `att.file`——`pickFiles` 早就把原始 `File` 留着供重试
 * （`LiveAttachment.file`），所以**不需要新端点、也不需要等上传完成**：图片选进来的那一
 * 刻就能显示真实缩略图，上传中/失败时同样看得见自己选了什么。
 *
 * ⚠ 这是**唯一**一处为待发草稿造 object URL 的地方。已发出的附件（`message_id NOT NULL`）
 * 走的是另一条既有路径（`ChatAttachmentPreviewModal` + `useAuthedImageSrc`，带 Bearer 取
 * 服务端字节）——两条路径服务两种不同的事实，不是同一件事声明了两遍。
 *
 * 每个 URL 在 file 变化或组件卸载时 `revokeObjectURL`：不 revoke 的 blob URL 会把整份文件
 * 字节钉在内存里直到整页卸载（25MB × 最多 N 个）。
 */
function useLocalFileUrl(file: File | undefined): string | null {
  const [url, setUrl] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!file || typeof URL.createObjectURL !== "function") { setUrl(null); return; }
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => { URL.revokeObjectURL(next); };
  }, [file]);
  return url;
}

/** 待发附件能不能出真实缩略图：得是图片，且原始 `File` 还在手上。 */
function isThumbnailable(att: LiveAttachment): boolean {
  return iconKindForMime(att.mime) === "image" && att.file !== undefined;
}

/**
 * issue #3373 —— 待发草稿的放大预览。
 *
 * 字节用**本机 blob URL**（见 `useLocalFileUrl` 头注），所以上传中/上传失败的图片一样能
 * 放大看——这正是「点了没反应的东西」的反面：只要用户选进来了，点它就一定能看到它。
 *
 * 关闭方式三条都有，且都由 `Modal`（Radix Dialog）本体提供，不在这里另写一份：
 * Esc（`onOpenChange(false)`）、点遮罩（同上）、右上角 `-close` 图标按钮；页脚再给一颗
 * 文字「关闭」按钮（`-dismiss`），与 `ChatAttachmentPreviewModal` 同一套命名约定。
 *
 * `data-preview-local-id` / `alt` 是判据锚点：预览打开的**是哪一张**必须可断言——
 * 「点了第 2 张却打开第 1 张」是这类实现最典型的失效形状，只判「预览容器存在」抓不到它。
 */
const DRAFT_EXCERPT_BYTES = 8192;

export function ChatDraftAttachmentPreview({
  attachment, onClose,
}: { attachment: LiveAttachment; onClose: () => void }) {
  const { t } = useI18n();
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);
  const src = useLocalFileUrl(attachment.file);
  const isText = /^(text\/(plain|markdown))(;|$)/i.test(attachment.mime) || /\.(md|txt)$/i.test(attachment.filename);
  const [excerpt, setExcerpt] = React.useState<string | null>(null);
  React.useEffect(() => {
    const file = attachment.file;
    if (!isText || !file) return;
    let active = true;
    // Read a bounded local excerpt. Never interpret a draft as Markdown or HTML.
    const fragment = file.slice(0, DRAFT_EXCERPT_BYTES);
    if (typeof fragment.text !== "function") { setExcerpt(""); return; }
    void fragment.text().then(
      (text) => { if (active) setExcerpt(text); },
      () => { if (active) setExcerpt(""); },
    );
    return () => { active = false; };
  }, [attachment.file, isText]);
  const isImage = iconKindForMime(attachment.mime) === "image";
  const Icon = TYPE_ICON[iconKindForMime(attachment.mime)];
  if (!mounted) return null;

  return createPortal(
    <div className="fixed inset-0 z-40" data-testid="chat-attachment-draft-preview-portal">
      <Modal
        testid="chat-attachment-draft-preview"
        title={attachment.filename}
        subtitle={`${attachment.mime} · ${formatBytes(attachment.bytes)}${
          attachment.status === "uploaded" ? " · " + t("chatAttachments.uploaded") : attachment.status === "uploading" ? " · " + t("chatAttachments.uploadingShort") : " · " + t("chatAttachments.failedShort")
        }`}
        onClose={onClose}
        width="lg"
        footer={
          <Button
            type="button" size="sm" variant="ghost"
            data-testid="chat-attachment-draft-preview-dismiss"
            onClick={onClose}
          >
            {t("common.close")}
          </Button>
        }
      >
        <div
          className="grid min-h-[240px] min-w-0 grid-cols-1 place-items-center"
          data-preview-local-id={attachment.localId}
          data-preview-filename={attachment.filename}
          data-testid="chat-attachment-draft-preview-body"
        >
          {isImage && src ? (
            // eslint-disable-next-line @next/next/no-img-element -- blob URL，不是可优化的远程图
            <img
              src={src}
              alt={attachment.filename}
              data-testid="chat-attachment-draft-preview-image"
              data-local-id={attachment.localId}
              className="max-h-[60vh] max-w-full rounded-md object-contain"
            />
          ) : isText && attachment.file && excerpt !== "" ? (
            <div className="w-full min-w-0 self-start">
              <pre className="max-h-[45dvh] overflow-auto whitespace-pre-wrap text-13 [overflow-wrap:anywhere]" data-testid="chat-attachment-draft-preview-text">{excerpt ?? t("chatComposer.previewingText")}</pre>
              {attachment.bytes > DRAFT_EXCERPT_BYTES ? <p className="mt-2 text-12 text-muted-foreground">{t("chatComposer.excerptLimit")}</p> : null}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2 text-muted-foreground" data-testid="chat-attachment-draft-preview-unsupported">
              <Icon aria-hidden className="h-10 w-10" />
              <p className="text-13">{attachment.filename}</p>
              <p className="text-11">{t("chatAttachments.beforeSendPreview")}</p>
            </div>
          )}
        </div>
      </Modal>
    </div>,
    document.body,
  );
}

/**
 * issue #3373 —— composer **内部**的待发附件条：紧凑 chip / 真实缩略图，横向排布、
 * 自动换行，不再是浮在输入框上方那张占一整行的宽卡片。
 *
 * 与被它取代的 `ChatAttachmentList` 的关系：**不是第二份状态**。两者吃同一个
 * `useChatAttachments` 控制器、同一条 pending 队列、同一批 `uploadedIds`；差别只在渲染。
 * `ChatAttachmentList`（宽卡片）仍留给「加材料进这一轮」弹窗与旧轨道 composer——那两处
 * 有横向空间，宽卡片在那里是合适的；输入框里没有。
 *
 * 锚点刻意与旧渲染逐字相同（`chat-attachment-list` / `chat-attachment-chip-<localId>` +
 * `data-status` / `chat-attachment-remove-<localId>` / `chat-attachment-retry-<localId>`）：
 * 既有 e2e（`chat-vision-honest-degrade` / `copilotkit-v2-attachments`）钉的是"待发队列的
 * 真实上传状态机"，那件事没变，不该因为换了个视觉就换一套锚点。
 *
 * 各态：
 *   · uploading —— 缩略图/图标压暗 + 转圈 + 底部细进度条（真实 `progress`，不伪造百分比）
 *   · uploaded  —— 正常，可点开放大预览
 *   · error     —— 红环 + 一句原因（tooltip/aria）+ **重试**按钮（可重试时）+ 移除按钮
 * 每个 chip 都至少有一个真的会响应的动作，没有"点了没反应"的东西（#3311 / #3317 / #3372）。
 *
 * 移除是**一步**，不再二次确认：待发草稿还没发出去，重新拖一次的代价远低于每次删都多点
 * 一次；宽卡片那份二次确认（`ChatAttachmentList`）原样保留，两处各自成立。
 */
export function ChatComposerAttachmentStrip({
  ctl, disabled, canRetry = true, disabledReason, compact, onRemoved,
  testId = "chat-attachment-list", idPrefix = "chat-attachment",
}: {
  ctl: ChatAttachmentsController;
  disabled?: boolean;
  canRetry?: boolean;
  compact?: boolean;
  onRemoved?: () => void;
  /** #3347 约定：只读/归档时入口仍渲染，但禁用并**写出理由**，不静默消失。 */
  disabledReason?: string;
  testId?: string;
  idPrefix?: string;
}) {
  const { t } = useI18n();
  const count = ctl.attachments.length;
  const removed = compact ? ctl.lastRemoved : null;
  const { commitRemovals } = ctl;
  React.useEffect(() => {
    if (disabled && removed) commitRemovals();
  }, [disabled, removed, commitRemovals]);
  const listRef = React.useRef<HTMLUListElement>(null);
  const [overflow, setOverflow] = React.useState({ above: 0, below: 0 });
  React.useEffect(() => {
    const list = listRef.current;
    if (!compact || !list || count < 2) {
      setOverflow({ above: 0, below: 0 });
      return;
    }
    const measure = () => {
      const bounds = list.getBoundingClientRect();
      const boxes = Array.from(list.children, row => row.getBoundingClientRect());
      setOverflow({
        above: boxes.filter(row => row.top < bounds.top - 1).length,
        below: boxes.filter(row => row.bottom > bounds.bottom + 1).length,
      });
    };
    measure();
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    resize?.observe(list);
    for (const row of Array.from(list.children)) resize?.observe(row);
    list.addEventListener("scroll", measure, { passive: true });
    return () => { resize?.disconnect(); list.removeEventListener("scroll", measure); };
  }, [compact, count]);
  const [previewId, setPreviewId] = React.useState<string | null>(null);
  const previewing = ctl.attachments.find((a) => a.localId === previewId) ?? null;
  // 附件被移除/发送清空后，预览必须跟着关——否则会停在一张已经不属于这条消息的图上。
  React.useEffect(() => {
    if (previewId !== null && !ctl.attachments.some((a) => a.localId === previewId)) setPreviewId(null);
  }, [ctl.attachments, previewId]);

  if (!count && !removed) return null;
  return (
    <>
      {compact && <div className="flex min-w-0 items-center gap-2 px-1 text-12 text-muted-foreground">
        <span role="status" aria-atomic="true" className="shrink-0">
          {t("chatAttachments.thisSend")} · <span data-testid="chat-attachment-count">{count}</span> {t(count === 1 ? "chatAttachments.fileCount.one" : "chatAttachments.fileCount")}
        </span>
        {removed && !disabled && <>
          <span className="truncate" role="status" title={removed.filename}>{t("chatAttachments.removed", { name: removed.filename })}</span>
          <button type="button" className="transition-colors duration-fast ml-auto min-h-8 shrink-0 rounded-control px-2 font-medium text-primary hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
            data-testid="chat-attachment-undo" onClick={() => { ctl.undoRemoval(removed.localId); onRemoved?.(); }}>
            {t("chatAttachments.undo")}
          </button>
        </>}
      </div>}
      {count > 1 && overflow.above > 0 && <span className="block text-center text-11 text-muted-foreground" data-testid="chat-attachment-above">
        ↑ {t("chatAttachments.above", { count: overflow.above })}
      </span>}
      {count > 0 && <ul ref={listRef}
        onFocusCapture={event => {
          if (!compact) return;
          const box = event.currentTarget.getBoundingClientRect();
          const row = event.target.closest("li")?.getBoundingClientRect();
          if (!row) return;
          if (row.top < box.top) event.currentTarget.scrollTop += row.top - box.top;
          else if (row.bottom > box.bottom) event.currentTarget.scrollTop += row.bottom - box.bottom;
        }}
        className={compact
          ? "grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,17rem),1fr))] gap-1.5 overflow-y-auto overscroll-contain px-1 py-1 max-h-[min(10rem,24dvh)]"
          : "flex flex-wrap items-start gap-2 pb-1"}
        data-testid={testId}
        data-disabled={disabled ? "true" : "false"}
      >
        {ctl.attachments.map((att) => (
          <ComposerAttachmentChip
            key={att.localId}
            compact={compact}
            att={canRetry ? att : { ...att, retryable: false }}
            idPrefix={idPrefix}
            disabled={disabled}
            onOpen={() => setPreviewId(att.localId)}
            onRemove={() => {
              if (compact && att.status === "uploaded" && !att.removalRequested) ctl.deferRemoval(att.localId);
              else void ctl.removeAttachment(att.localId);
              onRemoved?.();
            }}
            onRetry={() => ctl.retry(att.localId)}
          />
        ))}
      </ul>}
      {count > 1 && overflow.below > 0 && <span className="block text-center text-11 text-muted-foreground" data-testid="chat-attachment-below">
        ↓ {t("chatAttachments.below", { count: overflow.below })}
      </span>}
      {disabledReason ? (
        <p className="pb-1 text-10 text-muted-foreground" data-testid={`${idPrefix}-disabled-reason`}>
          {disabledReason}
        </p>
      ) : null}
      {previewing ? (
        <ChatDraftAttachmentPreview key={previewing.localId} attachment={previewing} onClose={() => setPreviewId(null)} />
      ) : null}
    </>
  );
}

function ComposerAttachmentChip({
  att, idPrefix, disabled, onOpen, onRemove, onRetry, compact,
}: {
  att: LiveAttachment;
  compact?: boolean;
  idPrefix: string;
  disabled?: boolean;
  onOpen: () => void;
  onRemove: () => void;
  onRetry: () => void;
}) {
  const kind = iconKindForMime(att.mime);
  const Icon = TYPE_ICON[kind];
  const thumbUrl = useLocalFileUrl(isThumbnailable(att) ? att.file : undefined);
  const isError = att.status === "error";
  const isUploading = att.status === "uploading";
  const percent = Math.round((att.progress ?? 0) * 100);
  const { t } = useI18n();
  const errorText = att.errorCopy ? t(att.errorCopy.key, att.errorCopy.params) : att.error;
  const removalText = att.removalCopy ? t(att.removalCopy.key, att.removalCopy.params) : att.removalError;
  const statusWord = removalText ?? (att.removing ? t("chatAttachments.removing") : isUploading ? t("chatAttachments.uploading", { percent }) : isError ? t("chatAttachments.failedStatus", { reason: errorText ?? t("chatAttachments.unknownReason") }) : t("chatAttachments.ready"));
  const hasParsedText =
    att.status === "uploaded" &&
    !att.isScannedPdf &&
    ((att.extractedChars ?? 0) > 0 || att.remote?.extractionStatus === "extracted");
  const dot = att.filename.lastIndexOf(".");
  const extension = compact && att.filename.length > 12 && dot > 0 && att.filename.length - dot <= 10 ? att.filename.slice(dot) : "";
  const stem = extension ? att.filename.slice(0, dot) : att.filename;
  const suffix = compact && stem.length > 12 ? Array.from(stem).slice(-8).join("") : "";
  const textStatus = att.status === "uploaded"
    ? attachmentTextStatus(att.mime, hasParsedText ? "extracted" : att.remote?.extractionStatus, att.isScannedPdf)
    : null;
  const description = [statusWord, textStatus && t(textStatus), compact && t("chatAttachments.scopeTurn")].filter(Boolean).join(" · ");

  return (
    <li
      className={cn("relative", compact && "flex min-w-0 flex-wrap items-center rounded-card border border-border-subtle bg-card")}
      data-testid={`${idPrefix}-chip-${att.localId}`}
      data-status={att.status}
      data-kind={thumbUrl ? "image" : kind}
    >
      <button
        type="button"
        onClick={onOpen}
        title={`${att.filename} · ${formatBytes(att.bytes)} · ${description}`}
        aria-label={t("chatAttachments.previewAria", { name: att.filename, status: description })}
        data-testid={`${idPrefix}-open-${att.localId}`}
        className={cn(
          "group relative flex items-center overflow-hidden rounded-lg border bg-panel text-left transition-colors duration-fast",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring hover:bg-muted/60",
          thumbUrl ? "h-16 w-16" : "h-16 max-w-[13rem] gap-2 px-2",
          isError ? "border-destructive/60" : "border-border-subtle",
          compact && "h-12 min-w-0 max-w-none flex-1 gap-2 border-0 bg-transparent px-2",
        )}
      >
        {thumbUrl ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- blob URL，不是可优化的远程图 */}
            <img
              src={thumbUrl}
              alt={att.filename}
              data-testid={`${idPrefix}-thumb-${att.localId}`}
              data-local-id={att.localId}
              className={cn("object-cover transition-opacity", compact ? "h-9 w-9 shrink-0 rounded-md" : "h-full w-full", isUploading && "opacity-50")}
            />
            {isUploading ? (
              <span className="absolute inset-0 grid place-items-center" aria-hidden>
                <Loader2 className="h-4 w-4 animate-spin text-card-foreground" />
              </span>
            ) : null}
            {isError ? (
              <span className="absolute inset-0 grid place-items-center bg-destructive/20" aria-hidden>
                <AlertCircle className="h-4 w-4 text-destructive" />
              </span>
            ) : null}
          </>
        ) : (
          <>
            <span
              className={cn(
                "grid shrink-0 place-items-center rounded-md",
                compact ? "h-5 w-5" : "h-8 w-8 bg-muted",
                isError ? "bg-destructive/10 text-destructive" : "text-muted-foreground",
              )}
              aria-hidden
            >
              {isUploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Icon className="h-4 w-4" />}
            </span>
          </>
        )}
        {(!thumbUrl || compact) && (
          <span className="flex min-w-0 flex-col">
            <span className={cn("flex min-w-0 text-11 font-medium text-card-foreground", compact && "text-13 font-normal")}>
              <span className="truncate">{suffix ? stem.slice(0, -suffix.length) : stem}</span>
              {suffix && <span className="shrink-0" data-testid="chat-attachment-version">{suffix}</span>}
              {extension && <span className="shrink-0" data-testid="chat-attachment-extension">{extension}</span>}
            </span>
            <span className={cn("flex gap-1 text-11", isError ? "text-destructive" : "text-muted-foreground")}>
              {compact && <span className="shrink-0">{t("chatAttachments.scopeTurn")}</span>}
              <span className="truncate">
                {isError ? errorText : isUploading ? t("chatAttachments.uploading", { percent }) : (
                  <>
                    {textStatus && <span data-testid={`${idPrefix}-parsed-badge-${att.localId}`}>{t(textStatus)} · </span>}
                    {formatBytes(att.bytes)}
                  </>
                )}
              </span>
            </span>
          </span>
        )}
        {isUploading ? (
          <span
            className="absolute inset-x-0 bottom-0 h-0.5 bg-muted"
            role="progressbar"
            aria-valuenow={percent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={t("chatAttachments.progressAria", { name: att.filename })}
            data-testid={`${idPrefix}-progress-${att.localId}`}
          >
            <span className="block h-full bg-primary" style={{ width: `${percent}%` }} />
          </span>
        ) : null}
      </button>

      <span className={cn("flex items-center gap-0.5", compact ? "shrink-0 border-l border-border-subtle" : "absolute -right-1.5 -top-1.5")}>
        {isError && att.retryable ? (
          <button
            type="button"
            onClick={onRetry}
            disabled={disabled}
            aria-label={t("chatAttachments.retryAria", { name: att.filename })}
            title={t("chatAttachments.retry")}
            data-testid={`${idPrefix}-retry-${att.localId}`}
            className={cn("grid h-5 w-5 place-items-center rounded-full border border-border bg-card text-muted-foreground shadow-sm transition-colors duration-fast hover:bg-muted disabled:bg-disabled disabled:text-disabled-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              compact && "h-11 w-11 rounded-control border-0 shadow-none")}
          >
            <RotateCw aria-hidden className="h-3 w-3" />
          </button>
        ) : null}
        <button
          type="button"
          onClick={onRemove}
          disabled={disabled || att.removing}
          aria-label={t("chatAttachments.removeAria", { name: att.filename })}
          title={removalText ?? t(compact ? "chatAttachments.removeTurn" : "chatAttachments.remove")}
          data-testid={`${idPrefix}-remove-${att.localId}`}
          className={cn(
            "grid h-5 w-5 place-items-center rounded-full border border-border bg-card text-muted-foreground shadow-sm transition-colors duration-fast hover:bg-destructive/10 hover:text-destructive disabled:bg-disabled disabled:text-disabled-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            compact && "h-11 w-11 rounded-control border-0 shadow-none",
          )}
        >
          <X aria-hidden className="h-4 w-4" />
        </button>
      </span>
      {removalText ? <span role="alert" className="text-10 text-destructive">{removalText}</span> : null}
    </li>
  );
}
