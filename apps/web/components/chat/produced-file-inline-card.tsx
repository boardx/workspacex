"use client";
import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import { FileText, Download, Eye } from "lucide-react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { formatBytes } from "@/lib/chat-attachment-format";
import { useProducedFileDownload } from "@/lib/use-produced-file-download";
import { requestOpenFileInRightPanel } from "@/lib/chat-workbench/panel-document";
import { useChatEntryLayout } from "./chat-entry-layout";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/files/overlay";
import { ProducedFilePdfPreview } from "@/components/chat/produced-file-pdf-preview";
import { TextAttachmentPreview } from "@/components/chat/chat-attachment-preview-modal";
import { Badge } from "@/components/ui/badge";
import { isSkillDraftFile } from "@/lib/chat-skill-draft";
import type { ActiveFile } from "@/lib/agui-file-events";

/**
 * 2026-08-30 人类裁决 —— 见 `copilotkit-v2-panel.tsx` `ProducedFilesCtx` 挂载处的
 * 头注：agent 沙箱产出的可下载文件（PDF/DOCX/XLSX/PPTX……）此前用
 * `ActiveFilePanel` 单独占一个中间列展示，人类实测反馈"不要在中间加这个 column
 * 来可视化"、"下载链接要在 message 上"。这个组件就是那条裁决落地的位置：一张
 * 紧凑的横向卡片，挂在产出它的那条助手消息气泡正下方，不再需要用户去看另一栏。
 *
 * 复用 `active-file-panel.tsx` 同一套下载 URL 解析（`useProducedFileDownload`），
 * 不重写鉴权/URL 拼接逻辑——两处渲染的是同一件事的下载链接。
 */
export function ProducedFileInlineCard({ file, threadId }: { file: ActiveFile; threadId: string | null }): JSX.Element {
  const { t } = useI18n();
  const mainChat = useChatEntryLayout() !== null;
  const { attachmentId, src, failed, iconKind } = useProducedFileDownload(file, threadId);
  const [previewOpen, setPreviewOpen] = React.useState(false);
  const canPreviewImage = iconKind === "image" && src !== null && !failed;
  const isSkillDraft = isSkillDraftFile(file.name, file.mime);
  // The overview and message share a tab for the same attachment. Keep the
  // dedicated draft viewer and embedded hosts' local previews intact.
  const openInPanel = mainChat && threadId && attachmentId && !isSkillDraft && !failed
    ? () => requestOpenFileInRightPanel({
      id: `material:${attachmentId}`, title: file.name, threadId, attachmentId,
      mime: file.mime ?? "application/octet-stream",
    })
    : undefined;
  const previewLabel = `${t("chatInspector.file.preview")} ${file.name}`;

  return (
    <>
      <div
        data-testid="chat-produced-file-inline-card"
        className={cn(
          "flex w-fit max-w-full gap-3 rounded-container border bg-card p-3",
          mainChat ? "border-border" : "border-border-subtle shadow-md",
          canPreviewImage ? "flex-col" : "items-center px-4",
        )}
      >
        {canPreviewImage ? (
          <button
            type="button"
            className="group relative overflow-hidden rounded-md bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            data-testid="chat-produced-file-inline-preview-trigger"
            aria-label={openInPanel ? previewLabel : t("chatInspector.file.previewNamed", { name: file.name })}
            onClick={openInPanel ?? (() => setPreviewOpen(true))}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- authenticated blob URL cannot use next/image */}
            <img
              src={src}
              alt={file.name}
              className="max-h-72 max-w-full object-contain transition-transform duration-fast group-hover:scale-[1.01]"
              data-testid="chat-produced-file-inline-image"
            />
          </button>
        ) : (
          <FileText
            aria-hidden
            className={cn("h-5 w-5 shrink-0", iconKind === "file" ? "text-muted-foreground" : "text-primary")}
          />
        )}
        <div className="flex min-w-0 items-center gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-1.5">
              {openInPanel && !canPreviewImage ? (
                <button type="button" title={file.name} aria-label={previewLabel}
                  data-testid="chat-produced-file-open-panel" onClick={openInPanel}
                  className="truncate rounded-sm text-left text-13 font-semibold text-card-foreground transition-colors duration-fast hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  {file.name}
                </button>
              ) : <p className="truncate text-13 font-semibold text-card-foreground">{file.name}</p>}
              {isSkillDraft ? (
                <Badge className="shrink-0" tone="outline" data-testid="chat-produced-file-skill-draft-badge">{t("chatInspector.file.skill")}</Badge>
              ) : null}
            </div>
            {file.bytes !== null ? (
              <p className="text-11 text-muted-foreground">{formatBytes(file.bytes)}</p>
            ) : null}
          </div>
          {failed ? (
            <span className="shrink-0 text-11 text-destructive" data-testid="chat-produced-file-inline-failed">{t("chatInspector.file.failed")}</span>
          ) : (
            <div className="flex shrink-0 items-center gap-1.5">
              {iconKind === "pdf" && src !== null && !openInPanel ? <ProducedFilePdfPreview file={file} src={src} /> : null}
              {isSkillDraft && src !== null ? (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="shrink-0"
                  data-testid="chat-produced-file-skill-draft-open"
                  onClick={() => setPreviewOpen(true)}
                >
                  <Eye aria-hidden className="h-3.5 w-3.5" />{t("chatInspector.file.open")}</Button>
              ) : null}
              <Button asChild size="xs" variant={mainChat ? "ghost" : "outline"} disabled={src === null} className={mainChat ? "h-8 w-8 shrink-0 p-0" : "shrink-0"}>
                <a
                  href={src ?? undefined}
                  download={file.name}
                  data-testid="chat-produced-file-inline-download"
                  title={t("chatInspector.download")}
                  aria-disabled={src === null}
                >
                  <Download aria-hidden className={mainChat ? "h-4 w-4" : "h-3.5 w-3.5"} />
                  <span className={mainChat ? "sr-only" : undefined}>{t("chatInspector.download")}</span>
                </a>
              </Button>
            </div>
          )}
        </div>
      </div>
      {previewOpen && canPreviewImage ? (
        <ProducedImagePreview file={file} src={src} onClose={() => setPreviewOpen(false)} />
      ) : null}
      {previewOpen && isSkillDraft && src !== null ? (
        <ProducedSkillDraftPreview file={file} src={src} onClose={() => setPreviewOpen(false)} />
      ) : null}
    </>
  );
}

function ProducedSkillDraftPreview({ file, src, onClose }: { file: ActiveFile; src: string; onClose: () => void }): JSX.Element {
  const { t } = useI18n();
  return createPortal(
    <div className="fixed inset-0 z-40" data-testid="chat-produced-file-skill-draft-preview-portal">
      <Modal
        testid="chat-produced-file-skill-draft-preview"
        title={file.name}
        subtitle={`${t("chatInspector.file.skill")}${file.bytes !== null ? ` · ${formatBytes(file.bytes)}` : ""}`}
        onClose={onClose}
        width="lg"
        footer={
          <>
            <Button type="button" size="sm" variant="ghost" onClick={onClose}>{t("chatInspector.file.close")}</Button>
            <Button type="button" size="sm" variant="primary" asChild>
              <a href={src} download={file.name} data-testid="chat-produced-file-skill-draft-download">
                <Download aria-hidden className="h-3.5 w-3.5" />{t("chatInspector.download")}</a>
            </Button>
          </>
        }
      >
        <TextAttachmentPreview src={src} />
      </Modal>
    </div>,
    document.body,
  );
}

/** Generated images use the already-authorized blob URL for both inline and enlarged views. */
function ProducedImagePreview({ file, src, onClose }: { file: ActiveFile; src: string; onClose: () => void }): JSX.Element {
  const { t } = useI18n();
  return createPortal(
    <div className="fixed inset-0 z-40" data-testid="chat-produced-file-preview-portal">
      <Modal
        testid="chat-produced-file-preview"
        title={file.name}
        subtitle={`${file.mime ?? "image"}${file.bytes !== null ? ` · ${formatBytes(file.bytes)}` : ""}`}
        onClose={onClose}
        width="lg"
        footer={
          <>
            <Button type="button" size="sm" variant="ghost" data-testid="chat-produced-file-preview-dismiss" onClick={onClose}>{t("chatInspector.file.close")}</Button>
            <Button type="button" size="sm" variant="primary" asChild>
              <a href={src} download={file.name} data-testid="chat-produced-file-preview-download">
                <Download aria-hidden className="h-3.5 w-3.5" />{t("chatInspector.download")}</a>
            </Button>
          </>
        }
      >
        <div className="grid min-h-[240px] place-items-center">
          {/* eslint-disable-next-line @next/next/no-img-element -- authenticated blob URL cannot use next/image */}
          <img
            src={src}
            alt={file.name}
            className="max-h-[65vh] max-w-full rounded-md object-contain"
            data-testid="chat-produced-file-preview-image"
          />
        </div>
      </Modal>
    </div>,
    document.body,
  );
}
