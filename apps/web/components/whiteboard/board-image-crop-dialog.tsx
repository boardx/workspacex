"use client";

import { useRef, useState, type PointerEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { CanonicalContentObject } from "@repo/whiteboard-core";

type ImageContent = Extract<CanonicalContentObject, { type: "image" }>;
export type BoardImageCrop = ImageContent["crop"];

const presets = [
  { label: "正方形 1:1", ratio: 1 },
  { label: "横向 16:9", ratio: 16 / 9 },
  { label: "竖向 4:5", ratio: 4 / 5 },
];
const minCropSize = .0001;

const fullCrop: BoardImageCrop = { x: 0, y: 0, width: 1, height: 1 };
const fields = { x: "左侧 (%)", y: "顶部 (%)", width: "宽度 (%)", height: "高度 (%)" } as const;
const fieldKeys = Object.keys(fields) as Array<keyof BoardImageCrop>;
const snap = (value: number) => Math.round(value * 10_000) / 10_000;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function sameBoardImageCrop(left: BoardImageCrop, right: BoardImageCrop) {
  return fieldKeys.every(field => left[field] === right[field]);
}

type DragMode = "move" | "nw" | "ne" | "sw" | "se";
const handles = [
  { mode: "nw", position: "left-0 top-0 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize" },
  { mode: "ne", position: "right-0 top-0 translate-x-1/2 -translate-y-1/2 cursor-nesw-resize" },
  { mode: "sw", position: "bottom-0 left-0 -translate-x-1/2 translate-y-1/2 cursor-nesw-resize" },
  { mode: "se", position: "bottom-0 right-0 translate-x-1/2 translate-y-1/2 cursor-nwse-resize" },
] as const;

function moveCrop(crop: BoardImageCrop, mode: DragMode, dx: number, dy: number): BoardImageCrop {
  if (mode === "move") return { ...crop, x: clamp(snap(crop.x + dx), 0, 1 - crop.width), y: clamp(snap(crop.y + dy), 0, 1 - crop.height) };
  let { x, y } = crop;
  let right = x + crop.width;
  let bottom = y + crop.height;
  if (mode.endsWith("w")) x = clamp(snap(x + dx), 0, right - minCropSize);
  else right = clamp(snap(right + dx), x + minCropSize, 1);
  if (mode.startsWith("n")) y = clamp(snap(y + dy), 0, bottom - minCropSize);
  else bottom = clamp(snap(bottom + dy), y + minCropSize, 1);
  return { x, y, width: right - x, height: bottom - y };
}

export function BoardImageCropDialog({ image, source, onApply, onClose, onCloseAutoFocus }: {
  image: ImageContent;
  source: string;
  onApply: (crop: BoardImageCrop, expected: ImageContent) => boolean;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const [initial] = useState(image);
  const [originalSource] = useState(source);
  const [crop, setCrop] = useState(initial.crop);
  const [error, setError] = useState<string | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [input, setInput] = useState<{ field: keyof BoardImageCrop; value: string } | null>(null);
  const stale = image.assetId !== initial.assetId || !sameBoardImageCrop(image.crop, initial.crop);
  const applyDisabled = previewFailed || stale || input?.value === "" || sameBoardImageCrop(crop, initial.crop);
  const apply = () => {
    if (applyDisabled) return;
    if (onApply(crop, initial)) onClose();
    else setError("裁剪未应用，请关闭窗口后重试。");
  };
  const changeCrop = (next: BoardImageCrop) => {
    setInput(null);
    setCrop(next);
  };
  const fitRatio = (ratio: number) => {
    const normalizedRatio = ratio * initial.intrinsicHeight / initial.intrinsicWidth;
    const width = Math.min(crop.width, crop.height * normalizedRatio);
    const height = Math.min(crop.height, crop.width / normalizedRatio);
    if (width < minCropSize || height < minCropSize) return;
    changeCrop({ x: crop.x + (crop.width - width) / 2, y: crop.y + (crop.height - height) / 2, width, height });
  };
  const preview = useRef<HTMLDivElement>(null);
  const drag = useRef<{ mode: DragMode; id: number; x: number; y: number; width: number; height: number; crop: BoardImageCrop } | null>(null);
  const startDrag = (event: PointerEvent<HTMLElement>, mode: DragMode) => {
    const bounds = preview.current?.getBoundingClientRect();
    if (!bounds?.width || !bounds.height || event.button !== 0 || drag.current) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    setInput(null);
    drag.current = { mode, id: event.pointerId, x: event.clientX, y: event.clientY, width: bounds.width, height: bounds.height, crop };
  };
  const dragMove = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    setCrop(moveCrop(current.crop, current.mode, (event.clientX - current.x) / current.width, (event.clientY - current.y) / current.height));
  };
  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.id === event.pointerId) drag.current = null;
  };
  const cancelDrag = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    drag.current = null;
    setCrop(current.crop);
  };
  const max = { x: snap(1 - crop.width), y: snap(1 - crop.height), width: snap(1 - crop.x), height: snap(1 - crop.y) };
  const frameStyle = { left: `${crop.x * 100}%`, top: `${crop.y * 100}%`, width: `${crop.width * 100}%`, height: `${crop.height * 100}%` };

  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="max-w-xl overflow-y-auto" closeTestId="board-image-crop-close" onCloseAutoFocus={onCloseAutoFocus}>
      <DialogHeader>
        <DialogTitle>裁剪图片</DialogTitle>
        <DialogDescription>拖动裁剪框或四角，也可以输入精确范围。</DialogDescription>
      </DialogHeader>
      <div className="grid place-items-center rounded-md bg-muted p-3">
        <div ref={preview} className="relative select-none" data-testid="board-image-crop-preview"
          onPointerMove={dragMove} onPointerUp={endDrag} onPointerCancel={cancelDrag} onLostPointerCapture={cancelDrag}>
          {/* eslint-disable-next-line @next/next/no-img-element -- This is an already verified, local object URL. */}
          <img src={originalSource} alt={initial.fileName || "原图"} draggable={false} onError={() => setPreviewFailed(true)} className="block h-auto max-h-[40vh] w-auto max-w-full object-contain" />
          <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
            <div style={frameStyle} className="absolute shadow-[0_0_0_200vmax_hsl(var(--inverse)/0.45)]" />
          </div>
          <div role="group" aria-label="裁剪框" tabIndex={0} data-testid="board-image-crop-frame"
            className="absolute cursor-move touch-none border-2 border-primary focus-visible:ring-2 focus-visible:ring-ring"
            style={frameStyle}
            onPointerDown={event => startDrag(event, "move")}
            onKeyDown={event => {
              const horizontal = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
              const vertical = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
              if (!(horizontal || vertical)) return;
              event.preventDefault();
              const step = event.shiftKey ? 10 : 1;
              changeCrop({
                ...crop,
                x: clamp(crop.x + horizontal * step / initial.intrinsicWidth, 0, 1 - crop.width),
                y: clamp(crop.y + vertical * step / initial.intrinsicHeight, 0, 1 - crop.height),
              });
            }}>
            {handles.map(({ mode, position }) => <span aria-hidden key={mode} data-crop-handle={mode}
              className={`absolute grid h-8 w-8 touch-none place-items-center after:h-3 after:w-3 after:rounded-sm after:border-2 after:border-primary after:bg-background ${position}`}
              onPointerDown={event => startDrag(event, mode)} />)}
          </div>
        </div>
      </div>
      <div role="group" aria-label="裁剪比例" className="flex flex-wrap gap-2">
        {presets.map(({ label, ratio }) => <Button key={label} variant="secondary" size="sm" onClick={() => fitRatio(ratio)}>{label}</Button>)}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {fieldKeys.map(field => {
          const min = field === "width" || field === "height" ? minCropSize : 0;
          return <label key={field} className="grid gap-1 text-12 text-muted-foreground">{fields[field]}
            <Input type="number" inputMode="decimal" min={min * 100} max={max[field] * 100} step={.01}
              value={input?.field === field ? input.value : Number((crop[field] * 100).toFixed(2))}
              onBlur={() => setInput(null)}
              onKeyDown={event => {
                if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
                event.preventDefault();
                apply();
              }}
              onChange={event => {
                setInput({ field, value: event.target.value });
                if (!Number.isFinite(event.target.valueAsNumber)) return;
                setCrop({ ...crop, [field]: clamp(snap(event.target.valueAsNumber / 100), min, max[field]) });
              }} />
          </label>;
        })}
      </div>
      {previewFailed ? <p role="alert" className="text-12 text-destructive">原图无法显示，请关闭窗口并重新加载图片。</p> : null}
      {stale || error ? <p role="alert" className="text-12 text-destructive">{stale ? "图片或裁剪范围已变化，请关闭窗口后重新打开。" : error}</p> : null}
      <DialogFooter>
        <Button variant="ghost" className="mr-auto" disabled={sameBoardImageCrop(crop, fullCrop)} onClick={() => changeCrop(fullCrop)}>重置裁剪</Button>
        <Button variant="secondary" onClick={onClose}>取消</Button>
        <Button variant="primary" disabled={applyDisabled} onClick={apply}>应用裁剪</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
