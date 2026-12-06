"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { WhiteboardFileMetadata } from "@repo/contracts/whiteboard-file";
import { readVerifiedBoardFile } from "./board-file-upload";
import { boardFilePreviewFormat } from "./board-file-preview-format";

type Preview =
  | { state: "loading" | "unavailable" }
  | { state: "error"; message: string }
  | { state: "pdf" | "audio" | "video"; url: string }
  | { state: "text"; sections: { title: string | null; text: string }[] };

const MAX_TEXT = 24_000;

export function BoardFilePreviewDialog({ boardId, metadata, onClose, onCloseAutoFocus, onDownload }: {
  boardId: string;
  metadata: WhiteboardFileMetadata;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
  onDownload: (signal: AbortSignal) => Promise<void>;
}) {
  const format = boardFilePreviewFormat(metadata);
  const [preview, setPreview] = useState<Preview>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [download, setDownload] = useState<AbortController | null>(null);
  const [downloadError, setDownloadError] = useState(false);
  useEffect(() => () => download?.abort(), [download]);
  useEffect(() => {
    if (format.kind === "download") { setPreview({ state: "unavailable" }); return; }
    const controller = new AbortController();
    let url: string | undefined;
    const { signal } = controller;
    setPreview({ state: "loading" });
    const timer = setTimeout(() => {
      controller.abort();
      setPreview({ state: "error", message: "预览读取超时，请重试。" });
    }, 60_000);
    const read = async () => {
      try {
        const bytes = await readVerifiedBoardFile(boardId, metadata, signal);
        if (signal.aborted) return;
        if (format.kind === "word" || format.kind === "slides") {
          const { boardOfficeTextPreview } = await import("./board-office-text-preview");
          if (signal.aborted) return;
          let sections: ReturnType<typeof boardOfficeTextPreview> = [];
          try { sections = boardOfficeTextPreview(bytes, format.kind); } catch { /* Invalid Office payload falls back to download. */ }
          setPreview(sections.length ? { state: "text", sections } : { state: "unavailable" });
          return;
        }
        if (format.kind === "text") {
          const text = new TextDecoder().decode(bytes.subarray(0, MAX_TEXT * 4)).slice(0, MAX_TEXT);
          setPreview({ state: "text", sections: [{ title: null, text }] });
          return;
        }
        if (format.kind === "pdf" && new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") {
          setPreview({ state: "unavailable" });
          return;
        }
        url = URL.createObjectURL(new Blob([bytes], { type: format.mime }));
        setPreview({ state: format.kind, url });
      } catch {
        if (!signal.aborted) setPreview({ state: "error", message: "暂时无法读取文件，请检查网络与访问权限。" });
      } finally {
        clearTimeout(timer);
      }
    };
    void read();
    return () => {
      clearTimeout(timer);
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [attempt, boardId, format, metadata]);

  const startDownload = () => {
    const controller = new AbortController();
    setDownload(controller);
    setDownloadError(false);
    void onDownload(controller.signal)
      .catch(() => { if (!controller.signal.aborted) setDownloadError(true); })
      .finally(() => { if (!controller.signal.aborted) setDownload(null); });
  };
  const mediaError = () => setPreview({ state: "unavailable" });
  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent onCloseAutoFocus={onCloseAutoFocus} className="flex max-h-[90dvh] w-[min(56rem,calc(100vw-2rem))] max-w-none flex-col overflow-hidden">
        <DialogTitle className="break-all pr-8">{metadata.fileName}</DialogTitle>
        <DialogDescription>
          {format.kind === "slides" ? "前 12 页文字摘录。下载原文件查看完整排版和内容。" : format.kind === "word" ? "正文文字摘录。下载原文件查看完整排版和内容。" : format.label}
        </DialogDescription>
        {preview.state === "loading" ? <p role="status">正在读取并验证文件…</p> : null}
        {preview.state === "unavailable" ? <p role="status">当前无法预览此文件，可以下载后打开。</p> : null}
        {preview.state === "error" ? <p role="alert">{preview.message}</p> : null}
        {preview.state === "pdf" ? <iframe title="PDF 预览" src={preview.url} className="h-[60dvh] w-full rounded border border-border bg-background" /> : null}
        {preview.state === "audio" ? <audio controls preload="metadata" aria-label="音频预览" src={preview.url} onError={mediaError} className="w-full" /> : null}
        {preview.state === "video" ? <video controls playsInline preload="metadata" aria-label="视频预览" src={preview.url} onError={mediaError} className="max-h-[60dvh] w-full rounded bg-background" /> : null}
        {preview.state === "text" ? <div className="min-h-0 overflow-auto rounded border border-border p-4">
          {preview.sections.map(({ title, text }, index) => <section key={title ?? index} className="mb-4 last:mb-0">
            {title ? <h3 className="mb-2 font-semibold">{title}</h3> : null}
            <p className="whitespace-pre-wrap break-words">{text}</p>
          </section>)}
        </div> : null}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {downloadError ? <span role="alert">下载失败，请重试。</span> : null}
          {preview.state === "error" ? <Button variant="ghost" onClick={() => setAttempt(value => value + 1)}>重试预览</Button> : null}
          <Button variant="secondary" disabled={download !== null} onClick={startDownload}>{download ? "正在下载…" : "下载原文件"}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
