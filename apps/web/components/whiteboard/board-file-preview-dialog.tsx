"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { WhiteboardFileMetadata } from "@repo/contracts/whiteboard-file";
import { readVerifiedBoardFile } from "./board-file-upload";
import { File, FileText, Film, Headphones, Presentation } from "lucide-react";
import { boardFileExcerptFrame, boardFileFrame } from "./board-file-thumbnail";
import { boardFilePreviewFormat } from "./board-file-preview-format";

type Preview =
  | { state: "loading" | "unavailable" }
  | { state: "error"; message: string }
  | { state: "pdf"; bytes: Uint8Array<ArrayBuffer> }
  | { state: "audio" | "video"; url: string }
  | { state: "text"; sections: { title: string | null; text: string }[] };

const MAX_TEXT = 24_000;
const BoardPdfPreview = dynamic(() => import("./board-pdf-preview").then(module => module.BoardPdfPreview), {
  ssr: false,
  loading: () => <p role="status">正在加载 PDF 预览…</p>,
});

export function BoardFilePreviewDialog({ boardId, metadata, onClose, onCloseAutoFocus, onDownload, onThumbnail }: {
  boardId: string;
  metadata: WhiteboardFileMetadata;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
  onDownload: (signal: AbortSignal) => Promise<void>;
  onThumbnail?: (thumbnail: HTMLCanvasElement) => void;
}) {
  const format = boardFilePreviewFormat(metadata);
  const Icon = format.label === "PPT" ? Presentation : format.kind === "audio" ? Headphones
    : format.kind === "video" ? Film : format.kind === "download" ? File : FileText;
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
          if (sections[0] && onThumbnail) {
            const thumbnail = boardFileExcerptFrame(sections[0].text, format.kind === "slides");
            if (thumbnail) onThumbnail(thumbnail);
          }
          return;
        }
        if (format.kind === "text") {
          const text = new TextDecoder().decode(bytes.subarray(0, MAX_TEXT * 4)).slice(0, MAX_TEXT);
          setPreview({ state: "text", sections: [{ title: null, text }] });
          return;
        }
        if (format.kind === "pdf") {
          const header = new TextDecoder().decode(bytes.subarray(0, 5));
          setPreview(header === "%PDF-" ? { state: "pdf", bytes } : { state: "unavailable" });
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
  }, [attempt, boardId, format, metadata, onThumbnail]);

  const startDownload = () => {
    const controller = new AbortController();
    setDownload(controller);
    setDownloadError(false);
    void onDownload(controller.signal)
      .catch(() => { if (!controller.signal.aborted) setDownloadError(true); })
      .finally(() => { if (!controller.signal.aborted) setDownload(null); });
  };
  const capturedVideo = useRef<HTMLVideoElement | null>(null);
  const captureVideo = (video: HTMLVideoElement) => {
    if (!onThumbnail || capturedVideo.current === video) return false;
    const thumbnail = boardFileFrame(video, video.videoWidth, video.videoHeight);
    const context = thumbnail?.getContext("2d");
    if (!thumbnail || !context) return false;
    const pixel = context.getImageData(Math.floor(thumbnail.width / 2), Math.floor(thumbnail.height / 2), 1, 1).data;
    if (!pixel[3]) return false;
    capturedVideo.current = video;
    onThumbnail(thumbnail);
    return true;
  };
  const capturePresentedVideo = (video: HTMLVideoElement) => {
    if (!onThumbnail || capturedVideo.current === video || !video.requestVideoFrameCallback) return;
    video.requestVideoFrameCallback(() => {
      if (video.isConnected && !captureVideo(video)) capturePresentedVideo(video);
    });
  };
  const mediaError = () => setPreview({ state: "unavailable" });
  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent onCloseAutoFocus={onCloseAutoFocus} className="flex max-h-[90dvh] w-[min(56rem,calc(100vw-2rem))] max-w-none flex-col overflow-hidden">
        <DialogTitle className="flex items-center gap-2 break-all pr-8"><Icon aria-hidden="true" className="h-5 w-5 shrink-0 text-muted-foreground" />{metadata.fileName}</DialogTitle>
        <DialogDescription>
          {format.kind === "slides" ? "前 12 页文字摘录。下载原文件查看完整排版和内容。" : format.kind === "word" ? "正文文字摘录。下载原文件查看完整排版和内容。" : format.label}
        </DialogDescription>
        {preview.state === "loading" ? <p role="status">正在读取并验证文件…</p> : null}
        {preview.state === "unavailable" ? <p role="status">当前无法预览此文件，可以下载后打开。</p> : null}
        {preview.state === "error" ? <p role="alert">{preview.message}</p> : null}
        {preview.state === "pdf" ? <BoardPdfPreview bytes={preview.bytes} onThumbnail={onThumbnail} /> : null}
        {preview.state === "audio" ? <audio controls preload="metadata" aria-label="音频预览" src={preview.url} onError={mediaError} className="w-full" /> : null}
        {preview.state === "video" ? <video controls playsInline preload="metadata" aria-label="视频预览" src={preview.url} onError={mediaError} onLoadedData={event => {
          if (!captureVideo(event.currentTarget)) capturePresentedVideo(event.currentTarget);
        }} onTimeUpdate={event => captureVideo(event.currentTarget)} className="max-h-[60dvh] w-full rounded bg-background" /> : null}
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
