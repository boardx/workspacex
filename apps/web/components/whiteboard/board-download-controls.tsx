"use client";

import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import type { WhiteboardObject } from "@repo/whiteboard-core";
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
    setStatus(`正在准备 ${format.toUpperCase()}…`);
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
        setStatus(`已发起下载：${link.download}`);
      } finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
    } catch {
      if (!controller.signal.aborted) {
        setStatus("");
        setError(`${format.toUpperCase()} 下载失败。请确认白板中的图片均可打开，然后再次选择该格式。`);
      }
    } finally {
      if (active.current === controller) { active.current = null; if (!controller.signal.aborted) setBusy(false); }
    }
  };
  return <section className="space-y-2" aria-label="导出整张白板">
    <h3 className="text-13 font-medium">导出整张白板</h3>
    <p className="text-12 text-muted-foreground">包含画布上全部未隐藏的内容，包括当前视野之外的对象。</p>
    <Button data-testid="board-download-png" variant="ghost" className="w-full justify-start" disabled={busy} onClick={() => void download("png")}><Download className="mr-2 h-4 w-4"/>下载 PNG 图片</Button>
    <Button data-testid="board-download-pdf" variant="ghost" className="w-full justify-start" disabled={busy} onClick={() => void download("pdf")}><Download className="mr-2 h-4 w-4"/>下载单页 PDF</Button>
    <p role="status" className="break-words text-12 empty:hidden">{status}</p>
    {error ? <p role="alert">{error}</p> : null}
  </section>;
}
