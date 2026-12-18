import Image from "next/image";
import { useState } from "react";
import { ZoomIn } from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import type { Graphic } from "./types";

// Render escaped SVG as inert image data in the reader, enlarged view and print frame.
export function GraphicView({
  graphic,
  en,
  hideTitle = false,
}: {
  graphic: Graphic;
  en: boolean;
  hideTitle?: boolean;
}) {
  const [open, setOpen] = useState(false);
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
      {!hideTitle && graphic.title && <h3 className="text-14 font-semibold">{graphic.title}</h3>}
      <div className="relative">
        {img}
        <button
          type="button"
          aria-label={label + " " + (graphic.title || graphic.alt.slice(0, 18))}
          onClick={() => setOpen(true)}
          className="absolute inset-0 flex items-start justify-end rounded-lg focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="rounded-md border border-border bg-card p-1 text-muted-foreground">
            <ZoomIn aria-hidden className="size-3.5" />
          </span>
        </button>
      </div>
      {graphic.source && (
        <figcaption className="text-12 leading-relaxed text-muted-foreground">{graphic.source}</figcaption>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-5xl overflow-auto">
          <DialogTitle className="pr-6">{graphic.title || label}</DialogTitle>
          <div className="overflow-auto">
            <div className="min-w-[640px]">{img}</div>
          </div>
          <DialogDescription className="break-words">{graphic.source || graphic.alt}</DialogDescription>
        </DialogContent>
      </Dialog>
    </figure>
  );
}
