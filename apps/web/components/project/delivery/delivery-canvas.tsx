"use client";

import { consultingDeliveryPaper } from "./delivery-paper";
import { Canvas } from "fabric";
import { fitToContent, renderToCanvas } from "@repo/fabric-markdown/canvas-io";
import { getTemplate, templateToModel, type TemplateSpec } from "@repo/fabric-markdown/templates";
import { WhiteboardObject } from "@repo/contracts/whiteboard-document";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { buildPdfFromPng } from "@/lib/canvas/export-image";

type Note = { title: string; items: readonly string[] };

function buildModel(title: string, notes: readonly Note[], maau: boolean) {
  const maauTemplate = maau ? getTemplate("maau") : undefined;
  const template = maauTemplate ? {
    ...maauTemplate,
    title,
    sections: maauTemplate.sections.map(section => ({ ...section, y: section.y < 500 ? 345 : 710, h: 335 })),
  } : {
    key: "consulting-delivery",
    title,
    sections: notes.map(({ title: name }, index) => ({
      name, x: 313 + index % 3 * 506, y: index < 3 ? 215 : 570, w: 480, h: 335,
    })),
    sectionColors: [0, 4, 4, 4, 3, 0],
  };
  const spec: TemplateSpec = {
    ...template,
    sections: template.sections.map(section => ({ ...section, stickyColor: "#ffe071" })),
    sticky: { w: 132, h: 132, perRow: 3 },
  };
  const source = [`模板: ${spec.key}`, "", ...notes.flatMap(note => [
    `## ${note.title}`,
    ...note.items.map(text => `- ${text.replace(/\s+/g, " ")}`),
    "",
  ])].join("\n");
  return templateToModel(source, spec.key, spec);
}

function downloadBoard(model: ReturnType<typeof buildModel>, code: string) {
  const objects = WhiteboardObject.array().parse(model.nodes.map((node, index) => {
    const isText = node.shape === "text";
    const isSticky = node.shape === "sticky";
    const fill = typeof node.data?.color === "string" ? node.data.color : isSticky ? "#fff4cd" : "#ffffff";
    return {
      id: `delivery-${node.id}`,
      schemaVersion: 1,
      kind: isText ? "text" : isSticky ? "sticky" : "rectangle",
      geometry: {
        x: node.x - node.width / 2, y: node.y - node.height / 2,
        width: node.width, height: node.height, rotation: 0,
      },
      text: node.label,
      style: {
        ...(isText ? {} : { fill, stroke: "#b5c5c0" }),
        color: isText ? fill : "#173831",
        fontSize: typeof node.data?.fontSize === "number" ? node.data.fontSize : 16,
      },
      parentId: null,
      orderKey: String(index).padStart(3, "0"),
      locked: Boolean(node.data?.locked),
    };
  }));
  const url = URL.createObjectURL(new Blob(
    [JSON.stringify({ format: "workspacex.board.v1", objects }, null, 2)],
    { type: "application/json" },
  ));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${code}.board.json`;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const landscapePaper = {
  A1: { widthMm: 841, heightMm: 594 },
  A3: { widthMm: 420, heightMm: 297 },
};

export default function DeliveryCanvas({ title, notes, code, zh }: {
  title: string; notes: readonly Note[]; code: string; zh: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const renderer = useRef<Canvas | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  const [printing, setPrinting] = useState(false);
  const paper = consultingDeliveryPaper(code);
  const isMaau = paper === "A1";
  const { widthMm, heightMm } = landscapePaper[paper];
  const model = useMemo(() => buildModel(title, notes, isMaau), [title, notes, isMaau]);

  useEffect(() => {
    if (!host.current) return;
    const root = host.current;
    const element = document.createElement("canvas");
    root.appendChild(element);
    let instance: Canvas | undefined;
    let observer: ResizeObserver | undefined;
    setReady(false);
    setError(false);
    try {
      const canvas = new Canvas(element, { selection: false, skipTargetFind: true, backgroundColor: "#ffffff" });
      instance = canvas;
      renderer.current = canvas;
      const fit = () => {
        const width = Math.max(1, root.clientWidth);
        canvas.setDimensions({ width, height: Math.round(width * heightMm / widthMm) });
        fitToContent(canvas, { padding: 12 });
        canvas.requestRenderAll();
      };
      renderToCanvas(model, canvas);
      fit();
      observer = new ResizeObserver(fit);
      observer.observe(root);
      setReady(true);
    } catch {
      setError(true);
    }
    return () => {
      observer?.disconnect();
      renderer.current = null;
      root.replaceChildren();
      void instance?.dispose();
    };
  }, [heightMm, model, widthMm]);

  async function exportPdf() {
    const canvas = renderer.current;
    if (!canvas) return;
    setPrinting(true);
    setError(false);
    try {
      const previous = { width: canvas.getWidth(), height: canvas.getHeight() };
      const viewport = [...canvas.viewportTransform] as typeof canvas.viewportTransform;
      let png: string;
      const dimensions = { width: widthMm * 96 / 25.4, height: heightMm * 96 / 25.4 };
      canvas.setDimensions(dimensions);
      try {
        fitToContent(canvas, { padding: isMaau ? 76 : 38, maxZoom: isMaau ? 2 : 1 });
        canvas.renderAll();
        png = canvas.toDataURL({ format: "png", multiplier: 2 });
      } finally {
        canvas.setDimensions(previous);
        canvas.setViewportTransform(viewport);
        canvas.requestRenderAll();
      }
      const pdf = await buildPdfFromPng(png, dimensions.width, dimensions.height);
      pdf.save(`${code}-${paper}.pdf`);
    } catch {
      setError(true);
    } finally {
      setPrinting(false);
    }
  }

  return (
    <div className="space-y-3" data-testid="consulting-delivery-canvas">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={!ready || printing} onClick={() => void exportPdf()}>
          {zh ? `下载 ${paper} PDF` : `Download ${paper} PDF`}
        </Button>
        <Button size="sm" variant="outline" disabled={!ready} onClick={() => {
          try { downloadBoard(model, code); } catch { setError(true); }
        }}>
          {zh ? "下载可编辑白板包" : "Download editable board"}
        </Button>
      </div>
      {error && <p role="alert" className="text-13 text-muted-foreground">{zh ? "无法渲染或下载画布，请重试。" : "The canvas could not render or download. Try again."}</p>}
      <div ref={host} role="img" aria-label={title} className="min-w-0 overflow-hidden rounded-control border border-border bg-card" />
      <dl className="grid gap-2 sm:grid-cols-2">
        {notes.map(note => (
          <div key={note.title} className="rounded-control border border-border p-3">
            <dt className="text-13 font-semibold">{note.title}</dt>
            {note.items.length > 0 && <dd><ul className="list-disc space-y-1 break-words ps-4 text-13 text-muted-foreground">
              {note.items.map((text, index) => <li key={index}>{text}</li>)}
            </ul></dd>}
          </div>
        ))}
      </dl>
    </div>
  );
}
