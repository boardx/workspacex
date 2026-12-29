"use client";

import * as React from "react";
import {
  Check, ChevronDown, ChevronRight, ChevronUp, Copy, CornerUpLeft, Eye, File as FileIcon, FileImage,
  FileSpreadsheet, FileText, Loader2, Plus, Presentation, ScanText, Trash2,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { SourceMenu } from "./chat-overview-actions";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import { apiRequest } from "@/lib/api-client";
import { ingestEdgeKgText } from "@/lib/edge-knowledge-graph-api";
import { isCloudWebRuntime } from "@/lib/model-routing-policy";
import { uploadAttachment, type ChatAttachment } from "@/lib/live-chat";
import { useBeginSourceUpload } from "./chat-upload-progress";
import { attachmentTextStatus, formatBytes, iconKindForMime, type AttachmentIconKind } from "@/lib/chat-attachment-format";

export interface RightPanelMaterialItem {
  readonly id: string;
  readonly filename: string;
  readonly mime: string;
  readonly bytes: number;
  readonly createdAt: string;
  readonly uploadState: "uploading" | "ready" | "local-preview" | "error";
  readonly uploadError?: string | null;
  readonly extractionStatus?: "pending" | "processing" | "extracted" | "failed" | "unsupported";
  readonly extractionError?: string | null;
  readonly extractedExcerpt?: string | null;
  readonly kgClaimsIngested?: number | null;
}

interface ExtractionPollResponse {
  readonly id: string;
  readonly extractionStatus?: "pending" | "processing" | "extracted" | "failed" | "unsupported";
  readonly extractionError?: string | null;
  readonly extractedExcerpt?: string | null;
  readonly kgClaimsIngested?: number | null;
}

const STORAGE_PREFIX = "wsx.rightPanelMaterials.";
const DRAFT_THREAD_SCOPE = "draft-current-chat";
const MAX_LOCAL_ITEMS = 25;

const TYPE_ICON: Record<AttachmentIconKind, LucideIcon> = {
  pdf: FileText,
  doc: FileText,
  sheet: FileSpreadsheet,
  slides: Presentation,
  image: FileImage,
  text: FileText,
  file: FileIcon,
};

const FILE_TONE: Record<AttachmentIconKind, string> = {
  pdf: "bg-destructive/10 text-destructive",
  doc: "bg-info/10 text-info",
  sheet: "bg-success/10 text-success",
  slides: "bg-warning/10 text-warning",
  image: "bg-primary/10 text-primary",
  text: "bg-info/10 text-info",
  file: "bg-muted text-muted-foreground",
};

/** 产物和来源共用整行预览入口。上传中或上传失败的文件没有可打开的目标。 */
export function OverviewFileRow({ name, kind, detail, onPreview, wrapName = false }: {
  name: string;
  kind: AttachmentIconKind;
  detail: React.ReactNode;
  onPreview?: (() => void) | undefined;
  wrapName?: boolean;
}) {
  const Icon = TYPE_ICON[kind];
  const { t } = useI18n();
  const body = (
    <>
      <span aria-hidden className={`grid h-10 w-9 shrink-0 place-items-center rounded-container ${FILE_TONE[kind]}`}>
        <Icon className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className={wrapName ? "line-clamp-2 text-14 font-medium [overflow-wrap:anywhere]" : "block truncate text-14 font-medium"}>{name}</span>
        {onPreview && <span className="sr-only">{t("chatInspector.previewItem")}</span>}
        <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-12 text-muted-foreground">{detail}</span>
      </span>
      {onPreview && <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />}
    </>
  );
  const row = "flex min-w-0 w-full items-center gap-3 rounded-control px-0.5 py-2.5 text-left";
  return onPreview ? (
    <button type="button" title={name} onClick={onPreview}
      className={`${row} transition-colors duration-fast hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}>
      {body}
    </button>
  ) : <div className={row}>{body}</div>;
}

function storageKey(threadId: string): string {
  return `${STORAGE_PREFIX}${threadId}`;
}

function readStoredMaterials(threadId: string): RightPanelMaterialItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(storageKey(threadId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is RightPanelMaterialItem =>
        Boolean(item && typeof item === "object" && typeof (item as RightPanelMaterialItem).id === "string"),
    ).map((item): RightPanelMaterialItem => {
      // Older clients saved offline excerpts as "ready" with an optimistic id.
      // A server upload always replaces this id with the returned attachment id.
      if (item.uploadState === "ready" && item.extractedExcerpt && /^rp-\d{13}-[a-z0-9]{0,6}$/.test(item.id)) {
        return { ...item, uploadState: "local-preview" };
      }
      return item;
    });
  } catch {
    return [];
  }
}

function canStoreMaterial(item: RightPanelMaterialItem) {
  return item.uploadState === "ready" || item.uploadState === "local-preview";
}

function writeStoredMaterials(threadId: string, items: readonly RightPanelMaterialItem[]): void {
  if (typeof window === "undefined") return;
  try {
    const persistable = items.filter(canStoreMaterial).slice(0, MAX_LOCAL_ITEMS);
    window.localStorage.setItem(storageKey(threadId), JSON.stringify(persistable));
  } catch {
    /* ignore storage quota errors */
  }
}

async function extractTextLocally(file: File): Promise<string | null> {
  if (file.type.startsWith("text/") || /\.(txt|md|markdown|csv|json|xml|yaml|yml|log)$/i.test(file.name)) {
    try {
      const text = await file.text();
      return text.trim().slice(0, 4000) || null;
    } catch {
      return null;
    }
  }
  return null;
}

export function useRightPanelDirectMaterials(
  threadId: string | null,
  bearer?: string,
) {
  const beginUpload = useBeginSourceUpload();
  const effectiveThreadId = threadId && threadId.trim().length > 0 ? threadId : DRAFT_THREAD_SCOPE;
  // Async callbacks belong to the thread that started the operation. A panel survives
  // navigation, so its current React state may already contain a different thread's rows.
  type Snapshot = { owner: string; rows: RightPanelMaterialItem[] };
  const [snapshot, setSnapshot] = React.useState<Snapshot>(() => ({ owner: effectiveThreadId, rows: [] }));
  const visible = React.useRef(snapshot);
  const pending = React.useRef(new Map<string, RightPanelMaterialItem[]>());
  const mountedRef = React.useRef(false);
  const prevThreadRef = React.useRef<string | null>(threadId);

  React.useLayoutEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  React.useLayoutEffect(() => {
    const prev = prevThreadRef.current;
    prevThreadRef.current = threadId;
    let rows = pending.current.get(effectiveThreadId) ?? readStoredMaterials(effectiveThreadId);
    if (prev === null && threadId && threadId.trim().length > 0 && rows.length === 0) {
      // Preserve the existing transition from a draft to its first persistent chat.
      const draftStored = readStoredMaterials(DRAFT_THREAD_SCOPE);
      if (draftStored.length > 0) {
        rows = draftStored;
        writeStoredMaterials(threadId, rows);
        writeStoredMaterials(DRAFT_THREAD_SCOPE, []);
        const uploading = pending.current.get(DRAFT_THREAD_SCOPE);
        if (uploading) pending.current.set(DRAFT_THREAD_SCOPE, uploading.filter((row) => !canStoreMaterial(row)));
      }
    }
    visible.current = { owner: effectiveThreadId, rows };
    setSnapshot(visible.current);
  }, [effectiveThreadId, threadId]);

  const changeRows = React.useCallback((change: (rows: RightPanelMaterialItem[]) => RightPanelMaterialItem[]) => {
    if (!mountedRef.current) return;
    const active = visible.current.owner === effectiveThreadId;
    // Unfinished uploads are deliberately not persisted. Keep only these sessions
    // in memory and read the owning thread's storage for late extraction updates.
    const previous = active ? visible.current.rows
      : pending.current.get(effectiveThreadId) ?? readStoredMaterials(effectiveThreadId);
    const rows = change(previous);
    if (rows === previous) return;
    if (rows.some((row) => !canStoreMaterial(row))) pending.current.set(effectiveThreadId, rows);
    else pending.current.delete(effectiveThreadId);
    writeStoredMaterials(effectiveThreadId, rows);
    if (active) {
      visible.current = { owner: effectiveThreadId, rows };
      setSnapshot(visible.current);
    }
  }, [effectiveThreadId]);

  const updateItem = React.useCallback(
    (targetId: string, patch: Partial<RightPanelMaterialItem>) => {
      changeRows((rows) => rows.some((row) => row.id === targetId)
        ? rows.map((row) => row.id === targetId ? { ...row, ...patch } : row)
        : rows);
    },
    [changeRows],
  );

  const pollExtraction = React.useCallback(
    async (activeThreadId: string, attachmentId: string) => {
      for (let attempt = 0; attempt < 8; attempt += 1) {
        await new Promise((resolve) => window.setTimeout(resolve, 1800));
        if (!mountedRef.current) return;
        try {
          const res = await apiRequest<ExtractionPollResponse>(
            `/chat/threads/${encodeURIComponent(activeThreadId)}/attachments/${encodeURIComponent(attachmentId)}/extraction`,
            { method: "GET", sessionToken: bearer },
          );
          if (!mountedRef.current) return;
          updateItem(attachmentId, {
            extractionStatus: res.extractionStatus ?? "pending",
            extractionError: res.extractionError ?? null,
            extractedExcerpt: res.extractedExcerpt ?? null,
          });
          if (
            res.extractionStatus === "extracted" ||
            res.extractionStatus === "failed" ||
            res.extractionStatus === "unsupported"
          ) {
            if (res.extractionStatus === "extracted" && res.extractedExcerpt && !isCloudWebRuntime()) {
              void ingestEdgeKgText({
                scopeKind: "chat_session",
                scopeId: activeThreadId,
                sourceKind: "attachment",
                sourceRef: attachmentId,
                text: res.extractedExcerpt,
              })
                .then((kg) => {
                  const cnt = kg.outcome?.claimsWritten ?? 0;
                  if (cnt > 0) updateItem(attachmentId, { kgClaimsIngested: cnt });
                })
                .catch(() => {});
            }
            return;
          }
        } catch {
          return;
        }
      }
    },
    [bearer, updateItem],
  );

  const uploadFiles = React.useCallback(
    async (fileList: FileList | null) => {
      if (!fileList || fileList.length === 0) return;
      const files = Array.from(fileList);
      const report = beginUpload(effectiveThreadId, files.length);
      for (const file of files) {
        if (!mountedRef.current) return;
        const tempId = `rp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const optimistic: RightPanelMaterialItem = {
          id: tempId,
          filename: file.name,
          mime: file.type || "application/octet-stream",
          bytes: file.size,
          createdAt: new Date().toISOString(),
          uploadState: "uploading",
          extractionStatus: "processing",
        };
        changeRows((rows) => [optimistic, ...rows]);

        let succeeded = false;
        try {
          const uploaded = (await uploadAttachment(effectiveThreadId, file, bearer)) as ChatAttachment & {
            extractedExcerpt?: string | null;
            kgClaimsIngested?: number | null;
          };
          if (!mountedRef.current) return;
          const localExcerpt = uploaded.extractedExcerpt ?? (await extractTextLocally(file));
          const nextStatus: NonNullable<RightPanelMaterialItem["extractionStatus"]> =
            uploaded.extractionStatus ??
            (localExcerpt ? "extracted" : "pending");
          const readyItem: RightPanelMaterialItem = {
            id: uploaded.id,
            filename: uploaded.filename,
            mime: uploaded.mime,
            bytes: uploaded.bytes,
            createdAt: uploaded.createdAt,
            uploadState: "ready",
            extractionStatus: nextStatus,
            extractionError: uploaded.extractionError ?? null,
            extractedExcerpt: localExcerpt,
            kgClaimsIngested: uploaded.kgClaimsIngested ?? null,
          };
          updateItem(tempId, readyItem);
          succeeded = true;
          if (nextStatus === "extracted" && localExcerpt && !uploaded.kgClaimsIngested && !isCloudWebRuntime()) {
            void ingestEdgeKgText({
              scopeKind: "chat_session",
              scopeId: effectiveThreadId,
              sourceKind: "attachment",
              sourceRef: uploaded.id,
              sourceTitle: uploaded.filename,
              text: localExcerpt,
            })
              .then((kg) => {
                const cnt = kg.outcome?.claimsWritten ?? 0;
                if (cnt > 0) updateItem(uploaded.id, { kgClaimsIngested: cnt });
              })
              .catch(() => {});
          }
          if (nextStatus === "pending" || String(nextStatus) === "processing") {
            void pollExtraction(effectiveThreadId, uploaded.id);
          }
        } catch (err) {
          if (!mountedRef.current) return;
          const localExcerpt = await extractTextLocally(file);
          if (localExcerpt) {
            const localReady: RightPanelMaterialItem = {
              id: tempId,
              filename: file.name,
              mime: file.type || "application/octet-stream",
              bytes: file.size,
              createdAt: new Date().toISOString(),
              uploadState: "local-preview",
              extractionStatus: "extracted",
              extractedExcerpt: localExcerpt,
            };
            updateItem(tempId, localReady);
            if (!isCloudWebRuntime()) {
              void ingestEdgeKgText({
                scopeKind: "chat_session",
                scopeId: effectiveThreadId,
                sourceKind: "attachment",
                sourceRef: tempId,
                sourceTitle: file.name,
                text: localExcerpt,
              })
                .then((kg) => {
                  const cnt = kg.outcome?.claimsWritten ?? 0;
                  if (cnt > 0) updateItem(tempId, { kgClaimsIngested: cnt });
                })
                .catch(() => {});
            }
          } else {
            const msg = err instanceof Error ? err.message : "上传失败";
            updateItem(tempId, {
              uploadState: "error",
              uploadError: msg,
              extractionStatus: "failed",
            });
          }
        } finally {
          if (mountedRef.current) report(succeeded);
        }
      }
    },
    [beginUpload, bearer, changeRows, effectiveThreadId, pollExtraction, updateItem],
  );

  const removeItem = React.useCallback(
    (id: string) => changeRows((rows) => rows.filter((row) => row.id !== id)),
    [changeRows],
  );

  const items = snapshot.owner === effectiveThreadId ? snapshot.rows : [];
  return { items, uploadFiles, removeItem };
}

export function RightPanelDirectUploadButton({
  onUploadFiles,
  disabled,
}: {
  onUploadFiles: (files: FileList | null) => void;
  disabled?: boolean;
}) {
  const { locale } = useI18n();
  const isZh = locale === "zh-CN";
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const label = isZh
    ? "直接上传文件到右侧资料区并自动 OCR / 文本转录"
    : "Upload files directly to this panel with automatic OCR & text extraction";

  return (
    <span className="inline-flex items-center">
      <Button
        type="button"
        size="icon"
        variant="ghost"
        className="h-7 w-7 rounded-md"
        data-testid="chat-materials-upload-trigger"
        aria-label={label}
        title={label}
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
      >
        <Plus aria-hidden className="h-4 w-4" />
      </Button>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.md,.csv,.json,.png,.jpg,.jpeg,.webp,.gif"
        className="hidden"
        data-testid="chat-materials-upload-input"
        disabled={disabled}
        onChange={(e) => {
          onUploadFiles(e.target.files);
          e.target.value = "";
        }}
      />
    </span>
  );
}

export function RightPanelMaterialCard({
  item,
  onPreview,
  onLocate,
  onRemove,
  compact = false,
}: {
  item: RightPanelMaterialItem;
  onPreview?: (() => void) | undefined;
  onLocate?: (() => void) | undefined;
  onRemove?: () => void;
  compact?: boolean;
}) {
  const { locale, t } = useI18n();
  const isZh = locale === "zh-CN";
  const [expanded, setExpanded] = React.useState(false);
  const [copied, setCopied] = React.useState(false);
  const Icon = TYPE_ICON[iconKindForMime(item.mime)];
  const textStatus = attachmentTextStatus(item.mime, item.extractionStatus);
  const isImage = item.mime.startsWith("image/");
  const isRecording = /^(audio|video)\//i.test(item.mime);
  const excerptLabel = isImage ? "chatInspector.overview.recognition"
    : isRecording ? "chatInspector.overview.transcript" : "chatInspector.overview.original";

  const statusBadge = (() => {
    if (item.uploadState === "uploading") {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-info/15 px-2 py-0.5 text-10 font-medium text-info">
          <Loader2 aria-hidden className="h-2.5 w-2.5 animate-spin" />
          {isZh ? "上传中…" : "Uploading…"}
        </span>
      );
    }
    if (item.uploadState === "error") {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-destructive/15 px-2 py-0.5 text-10 font-medium text-destructive">
          {isZh ? "上传失败" : "Upload failed"}
        </span>
      );
    }
    if (item.uploadState === "local-preview") {
      return (
        <span className="text-11 font-medium text-warning" data-testid="chat-material-local-preview">
          {t("chatAttachments.localPreviewOnly")}
        </span>
      );
    }
    if (item.extractionStatus === "processing" || item.extractionStatus === "pending") {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-warning/15 px-2 py-0.5 text-10 font-medium text-warning">
          <Loader2 aria-hidden className="h-2.5 w-2.5 animate-spin" />
          {textStatus && t(textStatus)}
        </span>
      );
    }
    if (item.extractionStatus === "extracted") {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 text-10 font-medium text-success">
          <ScanText aria-hidden className="h-2.5 w-2.5" />
          {textStatus && t(textStatus)}
        </span>
      );
    }
    if (item.extractionStatus === "failed") {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-destructive/15 px-2 py-0.5 text-10 font-medium text-destructive">
          {textStatus && t(textStatus)}
        </span>
      );
    }
    return null;
  })();

  const handleCopy = () => {
    if (!item.extractedExcerpt) return;
    void navigator.clipboard?.writeText(item.extractedExcerpt);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const metadata = (
    <>
      {item.uploadState === "ready" && <span>{t("chatAttachments.scopeChat")}</span>}
      <span>{formatBytes(item.bytes)}</span>
      {statusBadge}
      {item.kgClaimsIngested && item.kgClaimsIngested > 0 ? (
        <span className="inline-flex items-center rounded-full bg-primary/15 px-2 py-0.5 text-10 font-medium text-primary">
          {isZh ? `已入图谱 ${item.kgClaimsIngested} 条` : `${item.kgClaimsIngested} in KG`}
        </span>
      ) : null}
    </>
  );
  const removeHint = t(item.uploadState === "ready" ? "chatAttachments.removeChat"
    : item.uploadState === "local-preview" ? "chatAttachments.removeLocalPreview" : "chatAttachments.remove");
  const remove = onRemove && (compact ? <SourceMenu name={item.filename} onRemove={onRemove} /> :
    <button
      type="button"
      onClick={onRemove}
      title={removeHint}
      aria-label={isZh ? "移除" : "Remove"}
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors duration-fast hover:bg-muted hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Trash2 aria-hidden className="h-3.5 w-3.5" />
    </button>
  );
  return (
    <div
      className={compact ? "min-w-0" : "flex flex-col gap-2 rounded-card border border-border-subtle bg-card p-2.5 text-left transition-colors duration-fast hover:border-primary/40"}
      data-testid={`right-panel-material-${item.id}`}
    >
      {compact ? <div className="flex items-center gap-1">
        <OverviewFileRow wrapName name={item.filename} kind={iconKindForMime(item.mime)} detail={metadata}
          onPreview={item.uploadState === "ready" ? onPreview : undefined} />
        {onLocate && <button type="button" onClick={onLocate} title={t("chatInspector.jumpSource")}
          aria-label={t("chatInspector.jumpSource")}
          className="grid h-7 w-7 shrink-0 place-items-center rounded-control text-muted-foreground transition-colors duration-fast hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <CornerUpLeft aria-hidden className="h-4 w-4" />
        </button>}
        {remove}
      </div> : <div className="flex items-start gap-2">
        <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground" aria-hidden>
          <Icon className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-12 font-medium text-foreground" title={item.filename}>
            {item.filename}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-10 text-muted-foreground">{metadata}</div>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {onPreview && item.uploadState === "ready" ? (
            <button
              type="button"
              onClick={onPreview}
              title={isZh ? "预览文件" : "Preview file"}
              aria-label={isZh ? "预览文件" : "Preview file"}
              className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground transition-colors duration-fast hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Eye aria-hidden className="h-3.5 w-3.5" />
            </button>
          ) : null}
          {remove}
        </div>
      </div>}

      {item.uploadError ? (
        <p className="text-11 text-destructive">{item.uploadError}</p>
      ) : null}

      {item.extractedExcerpt ? (
        <div className={compact ? "mb-2 ml-12" : "rounded-md border border-border-subtle bg-muted/40 p-2"}>
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              className="inline-flex items-center gap-1 text-11 font-medium text-foreground transition-colors duration-fast hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ScanText aria-hidden className="h-3 w-3 text-primary" />
              <span>{t(excerptLabel)}</span>
              {expanded ? <ChevronUp aria-hidden className="h-3 w-3" /> : <ChevronDown aria-hidden className="h-3 w-3" />}
            </button>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-10 text-muted-foreground transition-colors duration-fast hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {copied ? <Check aria-hidden className="h-3 w-3 text-success" /> : <Copy aria-hidden className="h-3 w-3" />}
              <span>{copied ? (isZh ? "已复制" : "Copied") : (isZh ? "复制" : "Copy")}</span>
            </button>
          </div>
          <p
            hidden={compact && !expanded}
            className={`mt-1.5 whitespace-pre-wrap break-words text-11 leading-relaxed text-muted-foreground ${
              expanded ? "max-h-64 overflow-y-auto" : compact ? "hidden" : "line-clamp-3"
            }`}
          >
            {item.extractedExcerpt}
          </p>
        </div>
      ) : null}
    </div>
  );
}
