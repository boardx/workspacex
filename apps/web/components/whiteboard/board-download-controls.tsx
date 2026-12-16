"use client";

import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import type { WhiteboardObject } from "@repo/whiteboard-core";
import { useI18n } from "@/lib/i18n/provider";
import { Button } from "@/components/ui/button";
import { buildPdfFromPng } from "@/lib/canvas/export-image";
import { renderCanonicalBoardImage } from "./board-canonical-image";

function readDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("BOARD_EXPORT_ENCODING_FAILED"));
    reader.onerror = () => reject(new Error("BOARD_EXPORT_ENCODING_FAILED"));
    reader.readAsDataURL(blob);
  });
}

export function BoardDownloadControls({ boardId, title, objects }: { boardId: string; title: string; objects: readonly WhiteboardObject[] }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState<string | null>(null);
  const active = useRef<AbortController | null>(null);
  useEffect(() => {
    setBusy(false);
    setStatus("");
    setError(null);
    return () => {
      active.current?.abort();
      // Release the old board immediately: its rendering can remain pending
      // on fonts/decoding, and must not block a new board's download.
      active.current = null;
    };
  }, [boardId]);
  const download = async (format: "png" | "pdf") => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setStatus(t("wb.download.preparing", { format: format.toUpperCase() }));
    setError(null);
    try {
      const image = await renderCanonicalBoardImage({ boardId, objects, signal: controller.signal });
      const blob = format === "png" ? image.blob : (await buildPdfFromPng(await readDataUrl(image.blob), image.width, image.height)).output("blob");
      controller.signal.throwIfAborted();
      const url = URL.createObjectURL(blob), link = document.createElement("a");
      link.href = url;
      link.download = `${title.trim().replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_") || "Board"}.${format}`;
      document.body.appendChild(link);
      try {
        link.click();
        setStatus(t("wb.download.started", { file: link.download }));
      } finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
    } catch {
      if (!controller.signal.aborted) {
        setStatus("");
        setError(t("wb.download.failed", { format: format.toUpperCase() }));
      }
    } finally {
      if (active.current === controller) { active.current = null; if (!controller.signal.aborted) setBusy(false); }
    }
  };
  return <section className="space-y-2" aria-label={t("wb.download.title")}>
    <h3 className="text-13 font-medium">{t("wb.download.title")}</h3>
    <p className="text-12 text-muted-foreground">{t("wb.download.desc")}</p>
    <Button data-testid="board-download-png" variant="ghost" className="w-full justify-start" disabled={busy} onClick={() => void download("png")}><Download className="mr-2 h-4 w-4"/>{t("wb.download.png")}</Button>
    <Button data-testid="board-download-pdf" variant="ghost" className="w-full justify-start" disabled={busy} onClick={() => void download("pdf")}><Download className="mr-2 h-4 w-4"/>{t("wb.download.pdf")}</Button>
    <p role="status" className="break-words text-12 empty:hidden">{status}</p>
    {error ? <p role="alert">{error}</p> : null}
  </section>;
}
