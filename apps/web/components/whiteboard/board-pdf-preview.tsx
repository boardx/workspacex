"use client";

import { useEffect, useRef, useState } from "react";
import { getDocument, PDFWorker, type PDFDocumentProxy, type RenderTask } from "pdfjs-dist";
import { boardFileFrame } from "./board-file-thumbnail";
import { Button } from "@/components/ui/button";

export function BoardPdfPreview({ bytes, onThumbnail }: { bytes: Uint8Array<ArrayBuffer>; onThumbnail?: (thumbnail: HTMLCanvasElement) => void }) {
  const [document, setDocument] = useState<PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(1);
  const [rendered, setRendered] = useState(0);
  const [failed, setFailed] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let active = true;
    const fail = () => { if (active) setFailed(true); };
    let port: Worker | undefined;
    try {
      port = new Worker(new URL("pdfjs-dist/build/pdf.worker.mjs", import.meta.url), { type: "module" });
      port.addEventListener("error", fail);
      const worker = PDFWorker.create({ port });
      // PDF.js transfers the buffer. Keep the verified copy for effect restarts.
      const task = getDocument({
        data: bytes.slice(),
        worker,
        enableXfa: false,
        useWasm: false,
        maxImageSize: 16 * 1024 * 1024,
        useSystemFonts: true,
      });
      void task.promise.then(pdf => {
        if (active) setDocument(pdf);
      }).catch(fail);
      return () => {
        active = false;
        port?.removeEventListener("error", fail);
        void task.destroy().catch(() => {}).finally(() => {
          worker.destroy();
          port?.terminate();
        });
      };
    } catch {
      port?.terminate();
      fail();
    }
  }, [bytes]);

  useEffect(() => {
    const target = canvas.current;
    if (!document || !target) return;
    let active = true;
    let renderTask: RenderTask | undefined;
    const renderPage = async () => {
      try {
        const pdfPage = await document.getPage(page);
        if (!active) return;
        const original = pdfPage.getViewport({ scale: 1 });
        const scale = Math.min(1.8, 960 / original.width, 1440 / original.height);
        const viewport = pdfPage.getViewport({ scale });
        target.width = Math.ceil(viewport.width);
        target.height = Math.ceil(viewport.height);
        renderTask = pdfPage.render({ canvas: target, viewport, annotationMode: 0 });
        await renderTask.promise;
        if (!active) return;
        setRendered(page);
        if (page === 1 && onThumbnail) {
          const thumbnail = boardFileFrame(target, target.width, target.height);
          if (thumbnail) onThumbnail(thumbnail);
        }
      } catch {
        if (active) setFailed(true);
      }
    };
    void renderPage();
    return () => { active = false; renderTask?.cancel(); };
  }, [document, page, onThumbnail]);

  if (failed) return <p role="status">此 PDF 暂时无法预览，可以下载后打开。</p>;

  return (
    <div className="flex min-h-0 flex-col gap-2">
      {document && document.numPages > 1 ? <div role="group" aria-label="PDF 翻页" className="flex flex-wrap items-center justify-center gap-3">
        <Button size="sm" variant="ghost" disabled={page === 1} onClick={() => setPage(value => value - 1)}>上一页</Button>
        <span aria-live="polite">第 {page} / {document.numPages} 页</span>
        <Button size="sm" variant="ghost" disabled={page === document.numPages} onClick={() => setPage(value => value + 1)}>下一页</Button>
      </div> : null}
      {rendered !== page ? <p role="status">正在渲染 PDF 页面…</p> : null}
      <div className="max-h-[60dvh] min-h-0 overflow-auto rounded border border-border bg-muted p-2">
        <canvas ref={canvas} hidden={rendered !== page} role="img" aria-label={`PDF 第 ${page} 页`} className="mx-auto h-auto max-w-full bg-white" />
      </div>
    </div>
  );
}
