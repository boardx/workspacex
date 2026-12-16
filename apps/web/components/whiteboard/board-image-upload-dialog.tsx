"use client";

import { useI18n } from "@/lib/i18n/provider";
import { useRef, useState } from "react";
import { ImagePlus, Loader2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import type { BoardImageUploadItem } from "./use-board-image-upload";

export function BoardImageUploadDialog({ open, replacing, busy, error, onClose, onCloseAutoFocus, onFile, onFiles, onUrl, onRetry, items = [] }: {
  open: boolean; replacing: boolean; busy: boolean; error: string | null;
  items?: readonly BoardImageUploadItem[]; onFiles?: (files: File[]) => void;
  onClose: () => void; onCloseAutoFocus?: (event: Event) => void; onFile: (file: File) => void; onUrl: (url: string) => void; onRetry: () => void;
}) {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null), [url, setUrl] = useState(""), [dragging, setDragging] = useState(false);
  const lastUrl = useRef<string | null>(null);
  const changedUrl = lastUrl.current !== null && url.trim() !== lastUrl.current;
  const submitUrl = () => {
    if (busy || !url.trim()) return;
    lastUrl.current = url.trim();
    onUrl(lastUrl.current);
  };
  const submitFiles = (files: File[]) => { if (busy || !files.length) return; lastUrl.current = null; if (!replacing && onFiles) onFiles(files); else onFile(files[0]!); };
  return <Dialog open={open} onOpenChange={(value) => { if (!value) { setUrl(""); lastUrl.current = null; setDragging(false); onClose(); } }}><DialogContent className="w-[min(30rem,calc(100vw-2rem))] overflow-y-auto" closeTestId="board-image-close" data-testid="board-image-upload-dialog" onCloseAutoFocus={onCloseAutoFocus} onDragEnter={(event) => { event.preventDefault(); if (!busy) setDragging(true); }} onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }} onDragOver={(event) => { event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = busy ? "none" : "copy"; }} onDrop={(event) => { event.preventDefault(); event.stopPropagation(); setDragging(false); submitFiles(Array.from(event.dataTransfer.files)); }}>
    <DialogTitle>{replacing ? t("wb.imageUpload.replaceTitle") : t("wb.imageUpload.addTitle")}</DialogTitle><DialogDescription>{replacing ? t("wb.imageUpload.descSingle") : t("wb.imageUpload.descMultiple")}</DialogDescription>
    <input ref={input} data-testid="board-image-input" className="sr-only" tabIndex={-1} type="file" aria-label={t("wb.imageUpload.inputAria")} disabled={busy} multiple={!replacing} accept="image/jpeg,image/png,image/webp,image/gif,image/svg+xml" onChange={(event) => { const files = Array.from(event.target.files ?? []); event.target.value = ""; submitFiles(files); }} />
    <button type="button" data-testid="board-image-dropzone" disabled={busy} className={cn("flex min-h-32 flex-col items-center justify-center gap-3 rounded-md border border-dashed border-border p-6 disabled:bg-disabled disabled:text-disabled-foreground", dragging && "border-primary bg-primary/5")} onClick={() => input.current?.click()}>{busy ? <Loader2 className="h-6 w-6 animate-spin" /> : <Upload className="h-6 w-6" />}<span aria-live="polite">{busy ? t("wb.imageUpload.uploading") : dragging ? t("wb.imageUpload.dropNow") : t("wb.imageUpload.chooseOrDrop")}</span></button>
    <label className="grid gap-2 text-sm">{t("wb.imageUpload.urlLabel")}<Input data-testid="board-image-url" aria-label={t("wb.imageUpload.urlAria")} disabled={busy} value={url} onChange={(event) => setUrl(event.target.value)} inputMode="url" autoCapitalize="none" autoCorrect="off" placeholder="https://"
      onKeyDown={event => {
        if (event.key !== "Enter" || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
        event.preventDefault();
        event.stopPropagation();
        submitUrl();
      }} /></label>
    {items.length ? <ul aria-label={t("wb.imageUpload.progressAria")} aria-live="polite" className="grid gap-2 text-sm">{items.map(item => <li key={item.id} className="grid gap-1"><div className="flex justify-between gap-3"><span className="min-w-0 break-all">{item.name}</span><span className="shrink-0">{t(({ queued: "wb.imageUpload.statusQueued", uploading: "wb.imageUpload.uploading", succeeded: "wb.imageUpload.statusSucceeded", failed: "wb.imageUpload.statusFailed", cancelled: "wb.imageUpload.statusCancelled" } as const)[item.status])}</span></div>{item.error && item.status === "failed" ? <span className="text-destructive">{item.error}</span> : null}</li>)}</ul> : null}
    {error ? <div role="alert" data-testid="board-image-error" className="flex items-center justify-between gap-3 text-sm text-destructive"><span>{error}</span><Button disabled={busy || (changedUrl && !url.trim())} onClick={changedUrl ? submitUrl : onRetry}>{changedUrl ? t("englishCleanup.boardMenuRetryImageUrl") : items.length > 1 ? t("wb.imageUpload.retryFailedOnly") : t("wb.cover.retry")}</Button></div> : null}
    <div className="flex justify-end"><Button variant="primary" disabled={busy || !url.trim()} data-testid="board-image-url-apply" onClick={submitUrl}><ImagePlus className="mr-2 h-4 w-4" />{replacing ? t("wb.imageUpload.replaceTitle") : t("wb.imageUpload.addTitle")}</Button></div>
  </DialogContent></Dialog>;
}
