import Image from "next/image";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ZoomIn } from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { FigureActions } from "./figure-actions";
import type { Graphic } from "./types";

// Render escaped SVG as inert image data in the reader, enlarged view and print frame.
export function GraphicView({
  graphic,
  en,
  hideTitle = false,
  canShare = false,
}: {
  graphic: Graphic;
  en: boolean;
  hideTitle?: boolean;
  canShare?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [zoom, setZoom] = useState(100);
  const trigger = useRef<HTMLButtonElement>(null);
  const label = en ? "Enlarge chart" : "放大图表";
  const uri = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(graphic.svg);
  const img = (
    <Image
      unoptimized
      alt={graphic.alt}
      src={uri}
      width={900}
      height={graphic.height}
      className="h-auto w-full rounded-md"
    />
  );
  return (
    <figure className="min-w-0 space-y-2">
      {!hideTitle && graphic.title && <h3 className="pr-8 text-14 font-semibold">{graphic.title}</h3>}
      <div className="relative">
        {img}
        <button
          ref={trigger}
          type="button"
          aria-label={label + " " + (graphic.title || graphic.alt.slice(0, 18))}
          onClick={() => {
            // A 900px chart plus the dialog gutters needs a desktop viewport.
            setZoom(window.innerWidth < 1024 ? 0 : 100);
            setOpen(true);
          }}
          className="absolute inset-0 flex items-start justify-end rounded-lg focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span
            className={
              "rounded-md border border-border bg-card p-1 text-muted-foreground" +
              (!hideTitle && graphic.title ? " -translate-y-7" : "")
            }
          >
            <ZoomIn aria-hidden className="size-3.5" />
          </span>
        </button>
      </div>
      {graphic.source && (
        <figcaption className="text-12 leading-relaxed text-muted-foreground">{graphic.source}</figcaption>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className="max-w-5xl overflow-auto"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            trigger.current?.focus();
          }}
        >
          <DialogTitle className="pr-6">{graphic.title || label}</DialogTitle>
          <div className="flex flex-wrap items-center gap-2 text-13">
            <Button
              variant="outline"
              size="sm"
              disabled={zoom <= 50}
              aria-label={en ? "Zoom out" : "缩小"}
              onClick={() => setZoom(zoom - 25)}
            >
              −
            </Button>
            <Button
              variant="ghost"
              size="sm"
              aria-label={en ? "Reset zoom" : "重置缩放"}
              onClick={() => setZoom(100)}
            >
              {zoom ? zoom + "%" : en ? "Fit" : "适应"}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={zoom >= 250}
              aria-label={en ? "Zoom in" : "放大"}
              onClick={() => setZoom(zoom ? zoom + 25 : 100)}
            >
              +
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setZoom(0)}>
              {en ? "Fit" : "适应宽度"}
            </Button>
            {open && canShare && <FigureActions graphic={graphic} en={en} />}
          </div>
          <div className="max-h-[60vh] overflow-auto" tabIndex={0}>
            <div style={{ width: zoom ? zoom * 9 : "100%" }}>{img}</div>
          </div>
          <DialogDescription className="break-words">{graphic.source || graphic.alt}</DialogDescription>
          {graphic.source && (
            <details className="break-words text-13">
              <summary className="cursor-pointer">{en ? "Chart text" : "图表文字版"}</summary>
              {graphic.alt}
            </details>
          )}
        </DialogContent>
      </Dialog>
    </figure>
  );
}
