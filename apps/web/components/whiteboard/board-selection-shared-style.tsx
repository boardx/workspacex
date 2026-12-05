"use client";

import { PaintBucket, Palette, Type } from "lucide-react";
import { type StickyVariant, type TextAttributes, type WhiteboardCommand, type WhiteboardObject } from "@repo/whiteboard-core";
import { Button } from "@/components/ui/button";
import { BoardToolPopover } from "./board-tool-popover";
import { BoardColorSwatches } from "./board-appearance-controls";
import { BOARD_FILL_COLORS, BOARD_INK_COLORS } from "./board-color-palette";
import { BOARD_MENU_SELECTED } from "./board-menu-appearance";
import { sharedColorCommands, stickyStyleCommands, supportsSharedColor, textStyleCommands, type SharedColorProperty } from "./board-object-style-commands";
import { BOARD_TEXT_STYLE_PRESETS, BoardTextFormatControls } from "./board-text-format-controls";
import { StickyToolPreview } from "./board-tool-preview";
import { toBoardFabricObjects } from "./whiteboard-fabric-projection";

function common<T>(values: readonly T[]): T | undefined {
  return values.every(value => value === values[0]) ? values[0] : undefined;
}

const variants = [
  ["square", "方形便利贴"],
  ["rectangle", "长方形便利贴"],
  ["circle", "圆形便利贴"],
] as const;

export function BoardSelectionSharedStyle({ objects, disabled, onApply }: {
  objects: readonly WhiteboardObject[];
  disabled: boolean;
  onApply: (change: (current: readonly WhiteboardObject[]) => WhiteboardCommand[]) => void;
}) {
  if (objects.length < 2) return null;
  const fill = objects.every(object => supportsSharedColor(object, "fill"));
  const stroke = objects.every(object => supportsSharedColor(object, "stroke"));
  const allSticky = objects.every(object => object.kind === "sticky");
  const allText = objects.every(object => object.kind === "text");
  if (!(fill || stroke || allText || allSticky)) return null;

  const projection = toBoardFabricObjects(objects);
  const fillColor = common(projection.map(object => object.style.fill));
  const strokeColor = common(projection.map(object => object.style.stroke));
  const stickyVariant = common(projection.map(object => object.sticky?.variant));
  const text: Partial<TextAttributes> = {
    preset: common(objects.map(object => {
      const thinking = object.extensionData?.thinkingInput as { text?: { preset?: string } } | undefined;
      return BOARD_TEXT_STYLE_PRESETS.find(option => option.value === thinking?.text?.preset)?.value ?? "body";
    })),
    fontFamily: common(projection.map(object => object.style.fontFamily ?? "Noto Sans SC")),
    bold: common(projection.map(object => object.style.bold ?? false)),
    italic: common(projection.map(object => object.style.italic ?? false)),
    alignment: common(projection.map(object => object.style.alignment ?? (allSticky ? "center" : "left"))),
    verticalAlignment: common(projection.map(object => object.style.verticalAlignment ?? (allSticky ? "middle" : "top"))),
    fontSize: common(projection.map(object => object.style.fontSize ?? (allSticky ? 20 : 24))),
  };
  const applyColor = (property: SharedColorProperty, color: string) =>
    onApply(current => current.every(object => supportsSharedColor(object, property))
      ? current.flatMap(object => sharedColorCommands(object, property, color)) : []);
  const applyVariant = (variant: StickyVariant) =>
    onApply(current => current.every(object => object.kind === "sticky")
      ? current.flatMap(object => stickyStyleCommands(object, { variant })) : []);

  return <div role="group" aria-label="共有样式" className="flex items-center gap-0.5 border-r border-border pr-1">
    {(fill || stroke) && <BoardToolPopover label="共有样式" icon={Palette} hideTitle placement="above"
      trigger={<Button type="button" variant="ghost" size="icon" disabled={disabled} className="size-11 text-card-foreground"
        data-testid="board-selection-shared-style" aria-label="共有样式" title="共有样式"><PaintBucket aria-hidden className="size-5" /></Button>}>
      <div className="space-y-2">
        {fill && <BoardColorSwatches value={fillColor} label="共有填充颜色" testId="board-selection-shared-fill" colors={BOARD_FILL_COLORS}
          disabled={disabled} onChange={color => applyColor("fill", color)} />}
        {stroke && <BoardColorSwatches value={strokeColor} label="共有线条颜色" testId="board-selection-shared-stroke" colors={BOARD_INK_COLORS}
          disabled={disabled} onChange={color => applyColor("stroke", color)} />}
        {allSticky && <div role="group" aria-label="共有便利贴形状" data-testid="board-selection-shared-shape" className="flex gap-1 border-t border-border pt-2">
          {variants.map(([variant, label]) => <Button key={variant} type="button" variant="ghost" size="icon" className={stickyVariant === variant ? BOARD_MENU_SELECTED : undefined}
            aria-pressed={stickyVariant === variant} aria-label={label} title={label} disabled={disabled} onClick={() => applyVariant(variant)}>
            <StickyToolPreview variant={variant} color={fillColor ?? "hsl(var(--muted))"} />
          </Button>)}
        </div>}
      </div>
    </BoardToolPopover>}
    {(allSticky || allText) && <BoardToolPopover label="共有文字格式" icon={Type} hideTitle placement="above"
      trigger={<Button type="button" variant="ghost" size="icon" className="size-11 text-card-foreground" disabled={disabled}
        data-testid="board-selection-shared-text" aria-label="共有文字格式" title="共有文字格式"><Type aria-hidden className="size-5" /></Button>}>
      <BoardTextFormatControls sticky={allSticky} shared text={text} disabled={disabled} onChange={(patch, reset) =>
        onApply(current => current.every(object => object.kind === (allSticky ? "sticky" : "text"))
          ? current.flatMap(object => textStyleCommands(object, patch, reset)) : [])} />
    </BoardToolPopover>}
  </div>;
}
