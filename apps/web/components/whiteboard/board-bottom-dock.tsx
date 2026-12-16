"use client";

import { useBoardMenuRef } from "./use-board-menu-avoidance";
import { useI18n } from "@/lib/i18n/provider";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { navigateCreationGroup } from "./board-creation-group-navigation";
import { BOARD_CHROME_SPACING } from "./board-chrome-spacing";
import { BoardSubmenuChevron } from "./board-submenu-chevron";
import { BoardShapePicker } from "./board-shape-picker";
import { Brush, Hand, ImagePlus, MousePointer2, Type, MoreHorizontal, PanelsTopLeft, Globe2, Table2, Shapes, LayoutTemplate } from "lucide-react";
import { boardMenuPosition, scheduleBoardMenuPosition } from "./board-menu-position";
import {BoardStickyPicker} from "./board-sticky-picker";
import {STICKY_COLOR_PRESETS} from "@repo/whiteboard-core";
import { StickyToolPreview, ShapeToolPreview } from "./board-tool-preview";
import { BoardConnectorPicker } from "./board-connector-picker";
import { ConnectorToolPreview } from "./board-connector-preview";
import { validateTextAttributes } from "@repo/whiteboard-core";
import { BOARD_TEXT_STYLE_PRESETS } from "./board-text-format-controls";
import { cn } from "@/lib/utils";
import { BOARD_MENU_SELECTED, BOARD_MENU_SURFACE } from "./board-menu-appearance";
import type { ConnectorType, PanelMode, StickyVariant, TextStylePreset } from "@repo/whiteboard-core";
import type { BoardShapeVariant, BoardStructuredKind } from "./board-content-adapter";
import type { BoardFabricTool } from "./fabric/board-fabric-object";

export const BOARD_TOOL_DRAG_MIME = "application/x-workspacex-board-tool";

export type BoardCreationTool =
  | { kind: "sticky"; variant: StickyVariant }
  | { kind: "text"; preset: TextStylePreset }
  | { kind: "shape"; variant: BoardShapeVariant }
  | { kind: "content"; contentType: BoardStructuredKind }
  | { kind: "panel"; mode: PanelMode }
  | { kind: "connector"; connectorType: ConnectorType }
  | null;

interface BoardBottomDockProps {
  editing?: boolean;
  connectorEnabled?: boolean;
  extension?: React.ReactNode;
  stickyColor?:string;
  onStickyColorChange?:(color:string)=>void;
  activeTool: BoardFabricTool;
  creationTool: BoardCreationTool;
  readOnly: boolean;
  onToolChange: (tool: BoardFabricTool) => void;
  onCreationToolChange: (tool: BoardCreationTool) => void;
  onQuickCreate: (tool: Exclude<BoardCreationTool, null>) => void;
  onBulkSticky: () => void;
  onImageRequest: () => void;
}

const MORE = [
  { contentType: "tile", labelKey: "wb.dock.tile", icon: PanelsTopLeft },
  { contentType: "web-tile", labelKey: "wb.dock.webTile", icon: Globe2 },
  { contentType: "table", labelKey: "wb.dock.table", icon: Table2 },
  { contentType: "icon", labelKey: "wb.dock.icon", icon: Shapes },
  { contentType: "template", labelKey: "wb.dock.template", icon: LayoutTemplate },
] as const;

const TEXT_PRESET_KEY: Record<TextStylePreset, "wb.textPreset.title" | "wb.textPreset.heading" | "wb.textPreset.subheading" | "wb.textPreset.body" | "wb.textPreset.caption"> = {
  title: "wb.textPreset.title",
  heading: "wb.textPreset.heading",
  subheading: "wb.textPreset.subheading",
  body: "wb.textPreset.body",
  caption: "wb.textPreset.caption",
};

export function BoardBottomDock({ editing=false,connectorEnabled=false,stickyColor=STICKY_COLOR_PRESETS.yellow,onStickyColorChange,extension, activeTool, creationTool, readOnly, onToolChange, onCreationToolChange, onQuickCreate, onBulkSticky, onImageRequest }: BoardBottomDockProps) {
  const { t } = useI18n();
  const dockRef = useRef<HTMLElement>(null);
  const heldToolPointer = useRef<number | null>(null);
  useEffect(() => { if (readOnly) heldToolPointer.current = null; }, [readOnly]);
  const startToolPointer = (event: React.PointerEvent<HTMLElement>) => {
    capturePortalEvent(event);
    const source = event.target instanceof Element ? event.target.closest('[data-board-create-tool]') : null;
    heldToolPointer.current = !readOnly && source && dockRef.current?.contains(source)
      && ['sticky', 'text', 'shape'].includes(source.getAttribute('data-board-create-tool') ?? '')
      ? event.pointerId : null;
  };
  const finishToolPointer = (event: React.PointerEvent<HTMLElement>) => {
    if (heldToolPointer.current === event.pointerId) heldToolPointer.current = null;
  };
  const cancelToolPointer = (event: React.PointerEvent<HTMLElement>) => {
    if (readOnly || heldToolPointer.current !== event.pointerId || !dockRef.current?.contains(event.target as Node)) return;
    if (event.type === 'lostpointercapture' && event.buttons === 0) return;
    heldToolPointer.current = null;
    setOpenPicker(null);
    onCreationToolChange(null);
    onToolChange('select');
  };
  const transferToolPointerToDrag = (event: React.DragEvent<HTMLElement>) => {
    const source = event.target instanceof Element ? event.target.closest('[data-board-create-tool]') : null;
    if (source && dockRef.current?.contains(source) && Array.from(event.dataTransfer.types ?? []).includes('application/x-workspacex-board-tool')) {
      // Native HTML drag owns this gesture and may emit pointercancel on takeover.
      heldToolPointer.current = null;
    }
  };
  const toolDragActive = useRef(false);
  // React portals retain this component ancestry even though their DOM lives
  // outside nav. Do not unmount an extension before its portal receives a click
  // or before Dialog restores focus after Escape.
  const portalEvents = useRef(new WeakSet<Event>());
  const capturePortalEvent = (event: React.SyntheticEvent<HTMLElement>) => {
    if (!dockRef.current?.contains(event.target as Node)) portalEvents.current.add(event.nativeEvent);
  };
  useEffect(() => { const closeOutside = (event: PointerEvent) => { if (!portalEvents.current.has(event) && !dockRef.current?.contains(event.target as Node)) setOpenPicker(null); }; window.addEventListener("pointerdown", closeOutside); return () => window.removeEventListener("pointerdown", closeOutside); }, []);
  const [openPicker, setOpenPicker] = useState<NonNullable<BoardCreationTool>["kind"] | null>(null);
  const pickerRef = useRef<HTMLDivElement>(null);
  const menuRef = useBoardMenuRef(pickerRef);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const focusPicker = useRef(false);
  const togglePicker = (event: React.MouseEvent<HTMLButtonElement>, kind: NonNullable<BoardCreationTool>["kind"]) => {
    triggerRef.current = event.currentTarget;
    focusPicker.current = event.detail === 0;
    setOpenPicker(previous => previous === kind ? null : kind);
  };
  // A cleared one-shot mode ends its explicit dock menu. Shortcut arming must
  // not revive the previous menu merely because the same tool is selected.
  useEffect(() => {
    setOpenPicker(previous => {
      if (readOnly) return null;
      if (previous === "content" && activeTool === "select" && (!creationTool || creationTool.kind === "content")) return previous;
      return previous === creationTool?.kind ? previous : null;
    });
  }, [activeTool, creationTool, readOnly]);
  const recent = useRef({sticky:{kind:"sticky",variant:"square"} as Exclude<BoardCreationTool,null>,text:{kind:"text",preset:"body"} as Exclude<BoardCreationTool,null>,shape:{kind:"shape",variant:"rounded-rectangle"} as Exclude<BoardCreationTool,null>});
  useEffect(()=>{if(creationTool?.kind==="sticky"||creationTool?.kind==="text"||creationTool?.kind==="shape")recent.current[creationTool.kind]=creationTool;},[creationTool]);
  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || portalEvents.current.has(event)) return;
      if (pickerRef.current?.contains(document.activeElement)) triggerRef.current?.focus();
      setOpenPicker(null);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, []);
  const stickyOpen = creationTool?.kind === "sticky";
  const stickyPreviewVariant = stickyOpen ? creationTool.variant : recent.current.sticky.kind === "sticky" ? recent.current.sticky.variant : "square";
  const textOpen = creationTool?.kind === "text";
  const shapeOpen = creationTool?.kind === "shape";
  const contentOpen = openPicker === "content" && (!creationTool || creationTool.kind === "content") && activeTool === "select";
  const drawOpen = activeTool.startsWith("draw-") || activeTool === "erase";
  const connectorOpen = creationTool?.kind === "connector";
  const [pickerPosition, setPickerPosition] = useState({ left: 16, bottom: 0, width: 420, maxHeight: 320 });
  const pickerKind = contentOpen ? "content" : creationTool?.kind;
  const pickerOpen = !readOnly && Boolean(pickerKind && openPicker === pickerKind);
  useLayoutEffect(() => {
    if (!pickerOpen || !focusPicker.current) return;
    focusPicker.current = false;
    pickerRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled):not([tabindex="-1"])')?.focus({ preventScroll: true });
  }, [pickerOpen, pickerKind]);
  useLayoutEffect(() => {
    if (!pickerOpen || !pickerKind) return;
    const dock = dockRef.current;
    const trigger = triggerRef.current;
    if (!dock || !trigger || !dock.contains(trigger)) return;
    const update = () => {
      const anchor = trigger.getBoundingClientRect();
      const preferredWidth = { connector: 208, text: 280, shape: 272, sticky: 376, content: 288, panel: 320 }[pickerKind];
      const next = boardMenuPosition(anchor, preferredWidth, { width: window.innerWidth, height: window.innerHeight }, 8, dock.getBoundingClientRect().top);
      setPickerPosition(previous => previous.left === next.left && previous.bottom === next.bottom &&
        previous.width === next.width && previous.maxHeight === next.maxHeight ? previous : next);
    };
    update();
    const scheduler = scheduleBoardMenuPosition(update);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(scheduler.request);
    observer?.observe(trigger);
    observer?.observe(dock);
    window.addEventListener("resize", scheduler.request);
    // Capture covers the horizontal dock scroller too.
    window.addEventListener("scroll", scheduler.request, true);
    return () => {
      observer?.disconnect();
      scheduler.cancel();
      window.removeEventListener("resize", scheduler.request);
      window.removeEventListener("scroll", scheduler.request, true);
    };
  }, [pickerOpen, pickerKind]);
  return (
    <nav data-testid="board-creation-dock" data-board-chrome="dock" ref={dockRef} onPointerDownCapture={startToolPointer} onPointerUpCapture={finishToolPointer} onPointerCancel={cancelToolPointer} onLostPointerCapture={cancelToolPointer} onKeyDownCapture={capturePortalEvent}
      onKeyDown={event => {
        // Keep the native Space activation on dock buttons ahead of canvas panning.
        if (event.code === "Space" && event.target instanceof HTMLButtonElement && dockRef.current?.contains(event.target)) event.stopPropagation();
      }}
      onDragStart={(event) => { transferToolPointerToDrag(event); toolDragActive.current = Boolean(dockRef.current?.contains(event.target as Node) && Array.from(event.dataTransfer.types ?? []).includes("application/x-workspacex-board-tool")); }}
      onDragEnd={() => {
        if (!toolDragActive.current) return;
        toolDragActive.current = false;
        setOpenPicker(null);
        onCreationToolChange(null);
        onToolChange("select");
      }}
      aria-label={t("wb.dock.toolsAria")} style={{left:BOARD_CHROME_SPACING.edge,right:BOARD_CHROME_SPACING.edge,bottom:BOARD_CHROME_SPACING.dockBottom,maxWidth:`calc(100vw - ${BOARD_CHROME_SPACING.edge*2}px)`}} className={cn("absolute bottom-5 inset-x-4 z-30 mx-auto w-max max-w-[calc(100vw-2rem)]",editing&&"max-sm:hidden")}>
      {pickerOpen && (stickyOpen || textOpen || shapeOpen || contentOpen || connectorOpen) && (
        <div ref={menuRef} data-testid="board-tool-picker" data-board-chrome="tool-picker" data-picker-anchor={pickerKind} style={{ position: "fixed", bottom: pickerPosition.bottom, left: pickerPosition.left, width: pickerPosition.width, maxHeight: Math.min(320, pickerPosition.maxHeight) }} className={cn(BOARD_MENU_SURFACE, "flex min-w-0 flex-wrap items-center justify-center gap-1 overflow-auto p-2 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-fast")}>
          {stickyOpen ? <BoardStickyPicker color={stickyColor} variant={creationTool.variant} readOnly={readOnly} onColorChange={value=>onStickyColorChange?.(value)} onVariantChange={variant=>onCreationToolChange({kind:"sticky",variant})} onBulk={onBulkSticky}/> : textOpen ? BOARD_TEXT_STYLE_PRESETS.map(({ value: preset }) => {
            const presetLabel = t(TEXT_PRESET_KEY[preset]);
            return (
            <button
              key={preset}
              type="button"
              data-testid={`board-text-${preset}`}
              data-board-create-tool="text"
              aria-label={presetLabel} title={`${presetLabel} · ${validateTextAttributes({ preset }).fontSize} px`}
              aria-pressed={creationTool.preset === preset}
              disabled={readOnly}
              onClick={() => onCreationToolChange({ kind: "text", preset })} draggable={!readOnly} onDragStart={event=>event.dataTransfer.setData(BOARD_TOOL_DRAG_MIME,JSON.stringify({kind:"text",preset}))}
              className={cn("grid size-11 place-items-center rounded-lg border border-transparent transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:bg-disabled disabled:text-disabled-foreground", creationTool.preset === preset && BOARD_MENU_SELECTED)}
            ><TextPresetPreview preset={preset} /></button>
            );
          }) : shapeOpen ? <BoardShapePicker variant={creationTool.variant} readOnly={readOnly} onVariantChange={variant=>onCreationToolChange({kind:"shape",variant})}/>
            : contentOpen ? <>{MORE.map(({ contentType, labelKey, icon: Icon }) => { const itemLabel = t(labelKey); return <button
                key={contentType} type="button" data-testid={`board-content-${contentType}`} aria-label={itemLabel} title={itemLabel} disabled={readOnly}
                onClick={() => {
                  setOpenPicker(null);
                  triggerRef.current?.focus();
                  onQuickCreate({ kind: "content", contentType });
                }}
                className="grid size-11 place-items-center rounded-lg transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
              ><Icon aria-hidden className="size-5" /></button>; })}{extension}</>
              : connectorOpen ? <BoardConnectorPicker value={creationTool.connectorType} disabled={readOnly} onChange={connectorType=>onCreationToolChange({kind:"connector",connectorType})}/> : null}

        </div>
      )}
      <div role="group" aria-label={t("englishCleanup.boardMenuCreateTools")} onKeyDown={event => navigateCreationGroup(event)} style={{padding:BOARD_CHROME_SPACING.padding,gap:BOARD_CHROME_SPACING.gap,borderRadius:16}} className="flex w-max max-w-full items-center overflow-x-auto overscroll-x-contain rounded-xl border border-border bg-card text-card-foreground shadow-lg">
        <DockButton testId="board-tool-select" name={t("englishCleanup.boardMenuDockSelect")} shortcut="V" pressed={activeTool === "select" && !creationTool} onClick={() => { setOpenPicker(null); onCreationToolChange(null); onToolChange("select"); }}><MousePointer2 className="h-5 w-5" /></DockButton>
        <DockButton testId="board-tool-hand" name={t("wb.dock.panFull")} shortcut="H" pressed={activeTool === "hand"} onClick={() => { setOpenPicker(null); onCreationToolChange(null); onToolChange("hand"); }}><Hand className="h-5 w-5" /></DockButton>
        <span aria-hidden="true" className="h-6 w-px shrink-0 bg-border sm:mx-0.5" />
        <DockButton testId="board-add-sticky" dragTool={{...(creationTool?.kind==="sticky"?creationTool:recent.current.sticky),color:stickyColor}} submenu submenuOpen={pickerOpen && stickyOpen} name={t("englishCleanup.boardMenuDockSticky")} shortcut="N" pressed={stickyOpen} disabled={readOnly} onClick={event => { togglePicker(event, "sticky"); const next = stickyOpen ? creationTool : recent.current.sticky; onToolChange("select"); onCreationToolChange(next); }}><StickyToolPreview variant={stickyPreviewVariant} color={stickyColor}/></DockButton>
        <DockButton testId="board-add-text" dragTool={creationTool?.kind==="text"?creationTool:recent.current.text} submenu submenuOpen={pickerOpen && textOpen} name={t("englishCleanup.boardMenuDockText")} shortcut="T" pressed={textOpen} disabled={readOnly} onClick={event => { togglePicker(event, "text"); const next = textOpen ? creationTool : recent.current.text; onToolChange("select"); onCreationToolChange(next); }}><Type className="h-5 w-5" /></DockButton>
        <DockButton testId="board-add-shape" dragTool={creationTool?.kind==="shape"?creationTool:recent.current.shape} submenu submenuOpen={pickerOpen && shapeOpen} name={t("englishCleanup.boardMenuDockShapes")} shortcut="S" pressed={shapeOpen} disabled={readOnly} onClick={event => { togglePicker(event, "shape"); const next = shapeOpen ? creationTool : recent.current.shape; onToolChange("select"); onCreationToolChange(next); }}><ShapeToolPreview variant={shapeOpen?creationTool.variant:recent.current.shape.kind==="shape"?recent.current.shape.variant:"rounded-rectangle"}/></DockButton>
        <DockButton testId="board-add-draw" submenu submenuOpen={drawOpen && !creationTool} name={t("englishCleanup.boardMenuDockDraw")} shortcut="P" pressed={drawOpen} disabled={readOnly} onClick={() => { setOpenPicker(null); onCreationToolChange(null); onToolChange(drawOpen && !creationTool ? "select" : "draw-pen"); }}><Brush className="h-5 w-5" /></DockButton>
        <DockButton testId="board-add-image" name={t("englishCleanup.boardMenuDockImage")} shortcut="I" pressed={false} disabled={readOnly} onClick={() => { setOpenPicker(null); onImageRequest(); }}><ImagePlus className="h-5 w-5" /></DockButton>
        {connectorEnabled&&<DockButton testId="board-add-connector" submenu submenuOpen={pickerOpen && connectorOpen} name={t("englishCleanup.boardMenuDockConnector")} shortcut="L" pressed={connectorOpen} disabled={readOnly} onClick={event=>{togglePicker(event, "connector");onToolChange("select");onCreationToolChange({kind:"connector",connectorType:connectorOpen?creationTool.connectorType:"straight"});}}><ConnectorToolPreview type={connectorOpen?creationTool.connectorType:"straight"}/></DockButton>}
        <span aria-hidden="true" className="h-6 w-px shrink-0 bg-border sm:mx-0.5" />
        <DockButton testId="board-add-more" submenu submenuOpen={pickerOpen && contentOpen} name={t("wb.dock.moreFull")} shortcut="" pressed={contentOpen} disabled={readOnly} onClick={event => { togglePicker(event, "content"); onToolChange("select"); onCreationToolChange(null); }}><span className="relative" style={{width:24,height:24}}><MoreHorizontal style={{width:24,height:24}} /></span></DockButton>

      </div>
    </nav>
  );
}

function DockButton({ testId, name, shortcut, pressed, disabled, onClick, children, dragTool, submenu, submenuOpen = false }: { dragTool?: Exclude<BoardCreationTool,null> & {color?:string}; submenu?: boolean; submenuOpen?: boolean; testId?: string; name: string; shortcut: string; pressed: boolean; disabled?: boolean; onClick: (event: React.MouseEvent<HTMLButtonElement>) => void; children: React.ReactNode }) {
  const { t } = useI18n();
  const accessibleName = shortcut ? t("wb.dock.shortcutAria", { name, shortcut }) : name;
  return <button type="button" draggable={Boolean(dragTool)&&!disabled} onDragStart={event=>{if(!dragTool||disabled)return;event.dataTransfer.setData(BOARD_TOOL_DRAG_MIME,JSON.stringify(dragTool));event.dataTransfer.effectAllowed="copy";const preview=event.currentTarget.querySelector<HTMLElement>("[data-board-drag-preview]");if(preview)event.dataTransfer.setDragImage?.(preview,preview.offsetWidth/2,preview.offsetHeight/2);}} data-testid={testId} data-board-create-tool={dragTool?.kind} title={shortcut ? `${name} (${shortcut})` : name} aria-label={accessibleName} aria-keyshortcuts={shortcut || undefined} aria-pressed={pressed} aria-expanded={submenu ? submenuOpen : undefined} disabled={disabled} onClick={onClick} className={cn("group relative grid h-11 w-9 shrink-0 place-items-center rounded-lg border border-transparent transition-colors enabled:hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:bg-disabled disabled:text-disabled-foreground sm:w-11", pressed && "bg-primary text-primary-foreground enabled:hover:bg-primary", submenuOpen && "border-b-border") }>
    <span style={{width:24,height:24}} className="relative grid shrink-0 place-items-center"><span data-board-drag-preview className="grid h-full w-full place-items-center transition-transform motion-safe:group-hover:scale-110 [&>svg]:!h-full [&>svg]:!w-full">{children}</span>{submenu && <BoardSubmenuChevron open={submenuOpen} direction="above" testId={`${testId}-submenu`} className="absolute top-1/2 -right-2 -translate-y-1/2"/>}</span>
  </button>;
}

function TextPresetPreview({ preset }: { preset: TextStylePreset }) {
  const { fontSize, bold } = validateTextAttributes({ preset });
  const width = Math.min(24, Math.max(10, Math.round(fontSize * .6)));
  return <svg aria-hidden viewBox="0 0 28 24" className="size-7">
    <path d={`M2 6h${width}`} fill="none" stroke="currentColor" strokeWidth={bold ? 4 : 2} strokeLinecap="round" />
    <path d={`M2 12h${width * .8} M2 18h${width * .66}`} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" />
  </svg>;
}
