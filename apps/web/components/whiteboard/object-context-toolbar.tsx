"use client";

import { useEffect, useState, type CSSProperties, type Ref, type ReactNode } from "react";
import { Check, Bold, Italic, AlignLeft, ChevronDown, Copy, Trash2, Link2, MessageCircle, MoreHorizontal, Plus, Tag, X, Eye, Type, Palette, PaintBucket, SlidersHorizontal, Square, StickyNote, Shapes, Image, Frame, Group, Pencil, Box } from "lucide-react";
import { STICKY_COLOR_PRESETS, type StickyVariant, type TextAttributes, type TextStylePreset, type WhiteboardObject } from "@repo/whiteboard-core";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { readableTextOn } from "@/lib/home-config-catalog";
import { useI18n } from "@/lib/i18n/provider";
import { BOARD_FILL_COLORS } from "./board-color-palette";
import { BoardColorSwatches } from "./board-appearance-controls";
import { BoardToolPopover } from "./board-tool-popover";
import { BOARD_TEXT_STYLE_PRESETS, BoardTextFormatControls } from "./board-text-format-controls";
import { BOARD_MENU_SELECTED } from "./board-menu-appearance";
import { BoardSelectedObjectPanel } from "./board-selected-object-panel";
import { toBoardFabricObjects } from "./whiteboard-fabric-projection";

export interface ObjectExperience {
  tags: string[];
  reactions: Record<string, string[]>;
  linkPreview: null | { url: string; title: string; description: string };
}

const record = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
export function readObjectExperience(object: WhiteboardObject): ObjectExperience {
  const experience = record(object.extensionData?.objectExperience);
  const tags = Array.isArray(experience.tags) ? experience.tags.filter((item): item is string => typeof item === "string").slice(0, 20) : [];
  const sourceReactions = record(experience.reactions), reactions: Record<string, string[]> = {};
  for (const [emoji, actors] of Object.entries(sourceReactions)) if (Array.isArray(actors)) reactions[emoji] = actors.filter((actor): actor is string => typeof actor === "string");
  const preview = record(experience.linkPreview);
  const linkPreview = typeof preview.url === "string" && /^https?:\/\//.test(preview.url) ? { url: preview.url, title: typeof preview.title === "string" ? preview.title : preview.url, description: typeof preview.description === "string" ? preview.description : "" } : null;
  return { tags: [...new Set(tags)], reactions, linkPreview };
}

interface ObjectContextToolbarProps {
  editing?: boolean;
  actions?: ReactNode;
  panelRef?: Ref<HTMLElement>;
  floatingStyle?: CSSProperties;
  onDuplicate?:()=>void; onDelete?:()=>void;
  object: WhiteboardObject;
  readOnly: boolean;
  objectActionsDisabled?: boolean;
  actorId: string;
  onStickyChange: (patch: { color?: string; variant?: StickyVariant; sizing?: "auto-height" | "fixed" | "auto-size" }) => void;
  onTextChange: (patch: Partial<TextAttributes>, resetPreset?: boolean) => void;
  onStyleChange?: (style: WhiteboardObject["style"]) => void;
  onExperienceChange: (experience: ObjectExperience) => void;
  onGeometryChange: (geometry: WhiteboardObject["geometry"]) => void;
  onClose: () => void;
  onViewText?: () => void;
  onFutureAction: (kind: "comment" | "ai") => void;
}

const REACTIONS = ["👍", "❤️", "🎉", "❓"];
const STICKY_SIZE_PRESETS = [{ id: "s", label: "S", width: 144, height: 144 }, { id: "m", label: "M", width: 180, height: 180 }, { id: "l", label: "L", width: 240, height: 200 }] as const;

const OBJECT_ICONS = { sticky: StickyNote, text: Type, rectangle: Shapes, ellipse: Shapes, frame: Frame, group: Group, connector: Link2, image: Image, drawing: Pencil, extension: Box };

const OBJECT_LABELS: Record<WhiteboardObject["kind"], string> = { sticky: "便利贴", text: "文字", rectangle: "形状", ellipse: "形状", frame: "Frame", group: "组合", connector: "连接线", image: "图片", drawing: "绘图", extension: "对象" };

function StickyColorSwatches({ value, disabled, compact = false, onChange }: {
  value: unknown;
  disabled: boolean;
  compact?: boolean;
  onChange: (color: string) => void;
}) {
  const selectedColor = typeof value === "string" ? value.toUpperCase() : undefined;
  return Object.entries(STICKY_COLOR_PRESETS).map(([name, color]) => {
    const selected = selectedColor === color;
    return <button key={name} type="button" data-testid={`sticky-quick-color-${name}`}
      aria-label={`便利贴颜色 ${name}`} aria-pressed={selected} disabled={disabled} onClick={() => onChange(color)}
      className={cn("grid shrink-0 place-items-center border border-border shadow-sm transition-transform focus-visible:ring-2 focus-visible:ring-ring disabled:bg-disabled",
        compact ? "size-8 rounded-full hover:scale-110" : "size-11 rounded-xl hover:scale-105")}
      style={{ backgroundColor: color }}>
      {selected && <Check aria-hidden className="size-4" strokeWidth={2.5} style={{ color: readableTextOn(color) === "light" ? "#fff" : "#000" }} />}
    </button>;
  });
}

export function ObjectContextToolbar({ editing=false,object, readOnly, objectActionsDisabled=readOnly, actorId, onStickyChange, onTextChange, onStyleChange, onExperienceChange, onGeometryChange, onClose, onViewText, onFutureAction, actions, onDuplicate, onDelete, panelRef, floatingStyle }: ObjectContextToolbarProps) {
  const { t } = useI18n();
  const thinking = record(object.extensionData?.thinkingInput), text = record(thinking.text);
  const paper = toBoardFabricObjects([object])[0];
  const formatText: Partial<TextAttributes> = { ...text,
    fontSize: paper?.style.fontSize ?? (object.kind === "text" ? 24 : 20),
    fontFamily: paper?.style.fontFamily,
    bold: paper?.style.bold, italic: paper?.style.italic,
    alignment: paper?.style.alignment ?? (object.kind === "text" ? "left" : "center"),
    verticalAlignment: paper?.style.verticalAlignment ?? (object.kind === "text" ? "top" : "middle"),
  };
  const sticky = { ...record(thinking.sticky), color: paper?.style.fill, variant: paper?.sticky?.variant, sizing: paper?.sticky?.sizingMode };
  const experience = readObjectExperience(object);
  const [tagDraft, setTagDraft] = useState(""), [linkUrl, setLinkUrl] = useState(experience.linkPreview?.url ?? ""), [linkTitle, setLinkTitle] = useState(experience.linkPreview?.title ?? ""), [linkDescription, setLinkDescription] = useState(experience.linkPreview?.description ?? "");
  const [expandRequest, setExpandRequest] = useState(0);
  const restoreMetadataDraft = () => {
    setTagDraft("");
    setLinkUrl(experience.linkPreview?.url ?? "");
    setLinkTitle(experience.linkPreview?.title ?? "");
    setLinkDescription(experience.linkPreview?.description ?? "");
  };
  useEffect(() => { setTagDraft(""); setLinkUrl(experience.linkPreview?.url ?? ""); setLinkTitle(experience.linkPreview?.title ?? ""); setLinkDescription(experience.linkPreview?.description ?? ""); }, [object.id, experience.linkPreview?.url, experience.linkPreview?.title, experience.linkPreview?.description]);
  const addTag = () => { const tag = tagDraft.trim().slice(0, 32); if (!tag || experience.tags.includes(tag) || experience.tags.length >= 20) return; onExperienceChange({ ...experience, tags: [...experience.tags, tag] }); setTagDraft(""); };
  const toggleReaction = (emoji: string) => { const actors = experience.reactions[emoji] ?? [], active = actors.includes(actorId); onExperienceChange({ ...experience, reactions: { ...experience.reactions, [emoji]: active ? actors.filter((id) => id !== actorId) : [...actors, actorId] } }); };
  const savePreview = () => { try { const parsed = new URL(linkUrl); if (!["http:", "https:"].includes(parsed.protocol)) return; onExperienceChange({ ...experience, linkPreview: { url: parsed.toString(), title: linkTitle.trim() || parsed.hostname, description: linkDescription.trim().slice(0, 240) } }); } catch { /* Invalid URL remains editable without mutating canonical data. */ } };
  const locked = readOnly || object.locked === true;
  const objectActionsLocked = objectActionsDisabled || object.locked === true;
  const typeLabel = OBJECT_LABELS[object.kind];
  const ObjectIcon = OBJECT_ICONS[object.kind];
  const title = object.text.trim() || (object.kind === "image" ? "图片" : object.kind === "frame" ? "未命名 Frame" : object.kind === "drawing" ? "绘图" : "未命名对象");
  const overflowActions = actions ?? <BoardToolPopover label="更多操作" icon={MoreHorizontal} trigger={<Button variant="ghost" data-testid="board-inspector-actions" aria-label="更多操作" title="更多操作" className="min-h-11 min-w-11"><MoreHorizontal className="h-4 w-4" /></Button>}><Button data-testid="board-properties-open" aria-label="精确属性" title="精确属性" size="icon" variant="ghost" onClick={() => setExpandRequest((value) => value + 1)}><SlidersHorizontal aria-hidden className="size-5" /></Button></BoardToolPopover>;
  const compactActions = <div role="toolbar" aria-label="对象快捷操作" data-testid="board-object-quick-actions" className="flex min-w-max items-center gap-1 px-0.5 [&_button]:!min-h-[44px] [&_button]:!min-w-[44px] max-sm:[&_button]:!h-[44px] max-sm:[&_button]:!w-[44px]">
    {object.kind === "sticky" ? <div data-testid="board-widget-quick-format" className="flex items-center gap-1">
      {onViewText&&<Button data-testid="board-sticky-text-view" size="icon" variant="ghost" className="h-11 w-11" aria-label="查看便利贴全文" title="查看便利贴全文" onClick={onViewText}><Eye className="h-4 w-4"/></Button>}
      <BoardToolPopover label="便利贴样式" icon={Palette} trigger={<Button data-testid="board-sticky-style-open" size="icon" variant="ghost" className="h-11 w-11" aria-label="便利贴样式" title="便利贴样式"><span aria-hidden="true" className="grid size-6 place-items-center rounded-md border border-border text-primary" style={{backgroundColor:typeof sticky.color === "string" ? sticky.color : STICKY_COLOR_PRESETS.yellow}}><PaintBucket className="size-4" /></span></Button>}>
        <section data-testid="board-sticky-inspector-style" aria-label="便利贴快捷样式" className="space-y-3">
          <div role="group" aria-label="便利贴颜色" className="flex flex-wrap items-center gap-1"><StickyColorSwatches value={sticky.color} disabled={locked} onChange={(color) => onStickyChange({ color })} /></div>
          <div role="group" aria-label="便利贴形状" className="flex items-center gap-1">{(["square", "rectangle", "circle"] as const).map((variant) => <Button key={variant} size="icon" className={sticky.variant === variant ? BOARD_MENU_SELECTED : "size-11"} variant="ghost" aria-pressed={sticky.variant === variant} disabled={locked} data-testid={`context-sticky-${variant}`} aria-label={({ square: "方形便利贴", rectangle: "长方形便利贴", circle: "圆形便利贴" })[variant]} title={({ square: "方形", rectangle: "长方形", circle: "圆形" })[variant]} onClick={() => onStickyChange({ variant })}>{variant === "circle" ? <span className="inline-block h-4 w-4 rounded-full border-2 border-current" /> : variant === "rectangle" ? <span className="inline-block h-3 w-5 rounded-sm border-2 border-current" /> : <span className="inline-block h-4 w-4 rounded-sm border-2 border-current" />}</Button>)}</div>
        </section>
      </BoardToolPopover>
      <BoardToolPopover hideTitle icon={Type} label="便利贴文字" trigger={<Button data-testid="board-sticky-text-open" size="icon" variant="ghost" className="h-11 w-11" aria-label="便利贴文字" title="便利贴文字"><Type aria-hidden className="size-5" /></Button>}>
        <BoardTextFormatControls sticky text={formatText} disabled={locked} onChange={onTextChange} />
      </BoardToolPopover>
    </div> : object.kind === "text" ? <div data-testid="board-widget-quick-format" className="flex items-center gap-0.5"><BoardToolPopover hideTitle icon={Type} label="文字样式" trigger={<Button data-testid="board-inspector-text" size="icon" variant="ghost" className="h-11 w-11" aria-label="文字样式" title="文字样式"><Type aria-hidden className="size-5" /></Button>}><BoardTextFormatControls text={formatText} disabled={locked} onChange={onTextChange} /></BoardToolPopover></div> : <div data-testid="board-widget-quick-format" className="flex items-center gap-1">{(["rectangle", "ellipse", "frame"] as const).includes(object.kind as "rectangle" | "ellipse" | "frame") ? <BoardToolPopover label="形状填充色" icon={Palette} trigger={<Button size="icon" variant="ghost" className="h-11 w-11" aria-label="对象填充颜色" title="填充颜色"><span className="h-5 w-5 rounded-full border border-border" style={{ backgroundColor: object.style.fill ?? STICKY_COLOR_PRESETS.white }} /></Button>}><BoardColorSwatches colors={BOARD_FILL_COLORS} label="对象填充颜色" testId="board-object-fill-color" value={object.style.fill ?? STICKY_COLOR_PRESETS.white} disabled={locked} onChange={(fill) => onStyleChange?.({ ...object.style, fill })} /></BoardToolPopover> : <ObjectIcon role="img" aria-label={typeLabel} className="mx-2 size-4 text-card-foreground" />}</div>}
    <Button size="icon" variant="ghost" className="h-11 w-11 shrink-0" aria-label="评论" title="评论" onClick={() => onFutureAction("comment")}><MessageCircle className="h-4 w-4" /></Button>
    {onDuplicate ? <Button variant="ghost" size="icon" className="ml-auto size-11 shrink-0" aria-label={t("englishCleanup.boardMenuDuplicateObject")} title={t("englishCleanup.boardMenuDuplicateObject")} disabled={objectActionsLocked} onClick={onDuplicate}><Copy className="h-4 w-4 shrink-0" /></Button> : null}
    {onDelete ? <Button size="icon" variant="ghost" className="h-11 w-11 shrink-0 text-destructive" aria-label="删除对象" title="删除对象" disabled={objectActionsLocked} onClick={onDelete}><Trash2 className="h-4 w-4" /></Button> : null}{overflowActions}
  </div>;
  return <BoardSelectedObjectPanel object={object} title={title} typeLabel={typeLabel} readOnly={locked} onClose={onClose} onGeometryChange={onGeometryChange} panelRef={panelRef} floatingStyle={floatingStyle} compactActions={compactActions} expandRequest={expandRequest} className={editing?"max-[1280px]:hidden":undefined}>
    <div className="space-y-3">
    <div role="toolbar" aria-label="对象快捷操作" data-testid="board-object-quick-actions" className="border-b border-border/70 pb-2.5">
      <div data-testid="board-widget-quick-format" className="flex flex-wrap items-center gap-1.5">
      {object.kind === "sticky" ? <section data-testid="board-sticky-inspector-style" aria-label="便利贴快捷样式" className="grid w-full gap-3">
        <div role="group" aria-label="便利贴颜色" className="flex flex-wrap items-center gap-1"><StickyColorSwatches value={sticky.color} disabled={locked} compact onChange={(color) => onStickyChange({ color })} />
          <input data-testid="sticky-custom-color" aria-label="便利贴自定义颜色" type="color" disabled={locked} value={typeof sticky.color === "string" ? sticky.color : STICKY_COLOR_PRESETS.yellow} onChange={(event) => onStickyChange({ color: event.target.value.toUpperCase() })} className="h-8 w-9 cursor-pointer rounded-lg border border-border bg-card p-0.5" />
        </div>

        <div className="flex items-center gap-1"><div role="group" aria-label="便利贴形状" className="flex items-center gap-1">{(["square", "rectangle", "circle"] as const).map((variant) => <Button key={variant} size="sm" variant={sticky.variant === variant ? "primary" : "ghost"} disabled={locked} data-testid={`context-sticky-${variant}`} aria-label={({ square: "方形便利贴", rectangle: "长方形便利贴", circle: "圆形便利贴" })[variant]} title={({ square: "方形", rectangle: "长方形", circle: "圆形" })[variant]} onClick={() => onStickyChange({ variant })}>{variant === "circle" ? <span className="inline-block h-4 w-4 rounded-full border-2 border-current" /> : variant === "rectangle" ? <span className="inline-block h-3 w-5 rounded-sm border-2 border-current" /> : <span className="inline-block h-4 w-4 rounded-sm border-2 border-current" />}</Button>)}</div>
        {onDuplicate ? <Button size="icon" variant="ghost" className="ml-auto h-9 w-9" aria-label="复制对象" title="复制对象" disabled={objectActionsLocked} onClick={onDuplicate}><Copy className="h-4 w-4" /></Button> : null}
        {onDelete ? <Button size="icon" variant="ghost" className="h-9 w-9 text-destructive" aria-label="删除对象" title="删除对象" disabled={objectActionsLocked} onClick={onDelete}><Trash2 className="h-4 w-4" /></Button> : null}
      </div></section> : object.kind === "text" ? <section aria-label="文字快捷样式" className="flex w-full flex-wrap items-center gap-1">
        <Button variant={text.bold === true ? "primary" : "ghost"} className="h-9 min-w-9" aria-label="切换粗体" title="粗体" data-testid="board-text-quick-bold" aria-pressed={text.bold === true} disabled={locked} onClick={() => onTextChange({ preset: (text.preset as TextStylePreset) || "body", bold: text.bold !== true })}><Bold className="h-4 w-4" /></Button>
        <Button variant={text.italic === true ? "primary" : "ghost"} className="h-9 min-w-9" aria-label="切换斜体" title="斜体" aria-pressed={text.italic === true} disabled={locked} onClick={() => onTextChange({ preset: (text.preset as TextStylePreset) || "body", italic: text.italic !== true })}><Italic className="h-4 w-4" /></Button>
        <Button variant="ghost" className="h-9 min-w-9" aria-label="切换文字对齐" title="文字对齐" data-testid="board-text-quick-align" disabled={locked} onClick={() => onTextChange({ preset: (text.preset as TextStylePreset) || "body", alignment: text.alignment === "left" ? "center" : text.alignment === "center" ? "right" : "left" })}><AlignLeft className="h-4 w-4" /></Button>
        <label className="flex h-9 items-center gap-2 rounded-lg border border-border bg-card px-2 text-11 text-muted-foreground">文字色<input aria-label="快捷文字颜色" type="color" disabled={locked} value={typeof text.color === "string" ? text.color : "#242424"} onChange={(event) => onTextChange({ preset: (text.preset as TextStylePreset) || "body", color: event.target.value.toUpperCase() })} className="h-6 w-7 cursor-pointer border-0 bg-transparent p-0" /></label>
        {onDuplicate ? <Button size="icon" variant="ghost" className="ml-auto h-9 w-9" aria-label="复制对象" title="复制对象" disabled={objectActionsLocked} onClick={onDuplicate}><Copy className="h-4 w-4" /></Button> : null}
        {onDelete ? <Button size="icon" variant="ghost" className="h-9 w-9 text-destructive" aria-label="删除对象" title="删除对象" disabled={objectActionsLocked} onClick={onDelete}><Trash2 className="h-4 w-4" /></Button> : null}
      </section> : <section aria-label={`${typeLabel}快捷操作`} data-testid="board-generic-quick-format" className="flex w-full flex-wrap items-center gap-1.5">
        {(["rectangle", "ellipse", "frame"] as const).includes(object.kind as "rectangle" | "ellipse" | "frame") ? <>
          <label className="flex h-9 items-center gap-2 rounded-lg border border-border bg-card px-2 text-11 text-muted-foreground">填充色<input data-testid="board-object-fill-color" aria-label="对象填充颜色" type="color" disabled={locked} value={object.style.fill ?? STICKY_COLOR_PRESETS.white} onChange={(event) => onStyleChange?.({ ...object.style, fill: event.target.value.toUpperCase() })} className="h-6 w-7 cursor-pointer border-0 bg-transparent p-0" /></label>
          <label className="flex h-9 items-center gap-2 rounded-lg border border-border bg-card px-2 text-11 text-muted-foreground">边框色<input data-testid="board-object-stroke-color" aria-label="对象边框颜色" type="color" disabled={locked} value={object.style.stroke ?? "#242424"} onChange={(event) => onStyleChange?.({ ...object.style, stroke: event.target.value.toUpperCase() })} className="h-6 w-7 cursor-pointer border-0 bg-transparent p-0" /></label>
        </> : <ObjectIcon role="img" aria-label={`${typeLabel}操作`} className="mx-2 size-4 text-card-foreground" />}
        {onDuplicate ? <Button size="icon" variant="ghost" className="ml-auto h-9 w-9" aria-label="复制对象" title="复制对象" disabled={objectActionsLocked} onClick={onDuplicate}><Copy className="h-4 w-4" /></Button> : null}
        {onDelete ? <Button size="icon" variant="ghost" className="h-9 w-9 text-destructive" aria-label="删除对象" title="删除对象" disabled={objectActionsLocked} onClick={onDelete}><Trash2 className="h-4 w-4" /></Button> : null}
      </section>}
      </div>
    </div>
    {object.kind === "sticky" ? <section data-testid="board-sticky-size-presets" className="space-y-2 rounded-lg border border-border/70 p-3"><h3 className="sr-only">大小</h3><div role="group" aria-label="便利贴大小" className="grid grid-cols-3 gap-2">{STICKY_SIZE_PRESETS.map((preset) => <Button key={preset.id} type="button" size="sm" variant={object.geometry.width === preset.width && object.geometry.height === preset.height ? "primary" : "ghost"} disabled={locked} data-testid={`sticky-size-${preset.id}`} aria-pressed={object.geometry.width === preset.width && object.geometry.height === preset.height} aria-label={`便利贴大小 ${preset.label}`} title={`便利贴大小 ${preset.label}`} onClick={() => onGeometryChange({ ...object.geometry, width: preset.width, height: preset.height })}><Square aria-hidden className={preset.id === "s" ? "size-3" : preset.id === "m" ? "size-4" : "size-5"} /></Button>)}</div></section> : null}
    <details data-testid="board-widget-advanced-format" className="group rounded-lg border border-border/70 bg-muted/25">
      <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-3 py-2 text-12 font-semibold transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden"><span className="sr-only">更多选项</span><MoreHorizontal aria-hidden className="size-5 text-card-foreground" /><ChevronDown aria-hidden="true" className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" /></summary>
      <div className="space-y-4 border-t border-border p-3">
    {object.kind === "sticky" ? <section className="space-y-3"><h3 className="text-13 font-semibold">内容调整</h3><label className="grid gap-1 text-12">自动调整<select data-testid="sticky-sizing" aria-label="便利贴尺寸模式" disabled={locked} value={typeof sticky.sizing === "string" ? sticky.sizing : "auto-height"} onChange={(event) => onStickyChange({ sizing: event.target.value as "auto-height" | "fixed" | "auto-size" })} className="h-10 rounded-control border border-input bg-card px-2"><option value="auto-height">自动高度</option><option value="fixed">固定尺寸</option><option value="auto-size">随内容调整</option></select></label></section> : null}
    {object.kind === "text" ? <BoardToolPopover label="文字样式" icon={Type} trigger={<Button variant="ghost" className="min-h-11 min-w-11" data-testid="board-inspector-text" aria-label="文字样式" title="文字样式"><Type aria-hidden className="size-5" /></Button>}><div className="grid gap-3">
      <label className="text-12">样式<select aria-label="文字样式" disabled={readOnly} value={typeof text.preset === "string" ? text.preset : "body"} onChange={(event) => onTextChange({ preset: event.target.value as TextStylePreset }, true)} className="ml-1 h-8 rounded-control border border-input bg-card px-2">{BOARD_TEXT_STYLE_PRESETS.map((preset) => <option key={preset.value} value={preset.value}>{preset.label}</option>)}</select></label>
      <label className="text-12">字体<select aria-label="字体" disabled={readOnly} value={typeof text.fontFamily === "string" ? text.fontFamily : "Noto Sans SC"} onChange={(event) => onTextChange({ preset: (text.preset as TextStylePreset) || "body", fontFamily: event.target.value })} className="ml-1 h-8 rounded-control border border-input bg-card px-2"><option>Noto Sans SC</option><option>Noto Serif SC</option><option>JetBrains Mono</option></select></label>
      <label className="text-12">字号<input aria-label="字号" type="number" min={8} max={200} disabled={readOnly} value={typeof text.fontSize === "number" ? text.fontSize : 18} onChange={(event) => onTextChange({ preset: (text.preset as TextStylePreset) || "body", fontSize: Number(event.target.value) })} className="ml-1 h-8 w-16 rounded-control border border-input bg-card px-2" /></label>
      <div className="flex gap-1"><Button size="sm" aria-label="粗体" aria-pressed={text.bold === true} disabled={readOnly} onClick={() => onTextChange({ preset: (text.preset as TextStylePreset) || "body", bold: text.bold !== true })}>B</Button><Button size="sm" aria-label="斜体" aria-pressed={text.italic === true} disabled={readOnly} onClick={() => onTextChange({ preset: (text.preset as TextStylePreset) || "body", italic: text.italic !== true })}>I</Button><Button size="sm" aria-label="下划线" aria-pressed={text.underline === true} disabled={readOnly} onClick={() => onTextChange({ preset: (text.preset as TextStylePreset) || "body", underline: text.underline !== true })}>U</Button></div>
      <BoardColorSwatches label="文字颜色" value={typeof text.color === "string" ? text.color : "#242424"} disabled={readOnly} onChange={(color) => onTextChange({ preset: (text.preset as TextStylePreset) || "body", color })} />
      <label className="text-12">对齐<select aria-label="文字对齐" disabled={readOnly} value={typeof text.alignment === "string" ? text.alignment : "left"} onChange={(event) => onTextChange({ preset: (text.preset as TextStylePreset) || "body", alignment: event.target.value as "left" | "center" | "right" })} className="ml-1 h-8 rounded-control border border-input bg-card px-2"><option value="left">左</option><option value="center">中</option><option value="right">右</option></select></label>
      <label className="text-12">行高<input aria-label="行高" type="number" min={0.8} max={3} step={0.05} disabled={readOnly} value={typeof text.lineHeight === "number" ? text.lineHeight : 1.4} onChange={(event) => onTextChange({ preset: (text.preset as TextStylePreset) || "body", lineHeight: Number(event.target.value) })} className="ml-1 h-8 w-16 rounded-control border border-input bg-card px-2" /></label>
      <label className="text-12">列表<select aria-label="列表" disabled={readOnly} value={typeof text.list === "string" ? text.list : "none"} onChange={(event) => onTextChange({ preset: (text.preset as TextStylePreset) || "body", list: event.target.value as "none" | "bullet" | "number" })} className="ml-1 h-8 rounded-control border border-input bg-card px-2"><option value="none">无</option><option value="bullet">项目符号</option><option value="number">编号</option></select></label>
      <label className="col-span-full text-12">文字链接<Input aria-label="文字链接" disabled={readOnly} defaultValue={typeof text.link === "string" ? text.link : ""} placeholder="https://" onBlur={(event) => onTextChange({ preset: (text.preset as TextStylePreset) || "body", link: event.target.value || null })} /></label>
    </div></BoardToolPopover> : null}
    <BoardToolPopover label="标签与链接" icon={Link2} onOpenChange={open => { if (!open) restoreMetadataDraft(); }} trigger={<Button variant="ghost" className="min-h-11 min-w-11" data-testid="board-inspector-metadata" aria-label="标签与链接" title="标签与链接"><Link2 className="h-4 w-4"/></Button>}>
    <div className="grid gap-4">
      <div><div className="flex items-center gap-1 text-12 text-muted-foreground"><Tag className="h-3.5 w-3.5" />标签</div><div className="mt-1 flex flex-wrap gap-1">{experience.tags.map((tag) => <span key={tag} className="inline-flex items-center rounded-full bg-muted px-2 py-1 text-11">{tag}<button aria-label={`移除标签 ${tag}`} disabled={readOnly} onClick={() => onExperienceChange({ ...experience, tags: experience.tags.filter((item) => item !== tag) })}><X className="ml-1 h-3 w-3" /></button></span>)}</div><div className="mt-1 flex gap-1"><Input aria-label="新标签" disabled={readOnly} value={tagDraft} maxLength={32} onChange={(event) => setTagDraft(event.target.value)} onKeyDown={event => {
        if (event.key !== "Enter" || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 || event.repeat) return;
        event.preventDefault();
        addTag();
      }} /><Button size="icon" aria-label="添加标签" disabled={readOnly || !tagDraft.trim()} onClick={addTag}><Plus className="h-4 w-4" /></Button></div></div>
      <div><div className="text-12 text-muted-foreground">回应</div><div className="mt-1 flex gap-1">{REACTIONS.map((emoji) => { const actors = experience.reactions[emoji] ?? []; return <Button key={emoji} size="sm" disabled={readOnly} aria-pressed={actors.includes(actorId)} aria-label={`${emoji} 回应 ${actors.length}`} onClick={() => toggleReaction(emoji)}>{emoji} {actors.length || ""}</Button>; })}</div></div>
      <div><div className="flex items-center gap-1 text-12 text-muted-foreground"><Link2 className="h-3.5 w-3.5" />链接预览</div><Input aria-label="预览链接" disabled={readOnly} value={linkUrl} placeholder="https://" onChange={(event) => setLinkUrl(event.target.value)} /><Input aria-label="预览标题" disabled={readOnly} value={linkTitle} placeholder="标题" onChange={(event) => setLinkTitle(event.target.value)} /><Input aria-label="预览描述" disabled={readOnly} value={linkDescription} placeholder="描述" onChange={(event) => setLinkDescription(event.target.value)} /><Button variant="primary" size="sm" disabled={readOnly || !/^https?:\/\//.test(linkUrl)} onClick={savePreview}>保存预览</Button>{experience.linkPreview ? <a href={experience.linkPreview.url} target="_blank" rel="noreferrer" className="mt-1 block rounded-control border border-border p-2 text-12 underline"><strong>{experience.linkPreview.title}</strong><span className="block text-muted-foreground">{experience.linkPreview.description || experience.linkPreview.url}</span></a> : null}</div>
    </div>
    </BoardToolPopover>
    <div className="flex items-center gap-1"><Button size="icon" className="min-h-11 min-w-11" variant="ghost" aria-label="评论" onClick={() => onFutureAction("comment")}><MessageCircle className="h-4 w-4" /></Button></div>
    {actions}
      </div>
    </details>
    {object.kind === "sticky" ? <p className="sr-only">双击便利贴即可编辑文字；样式更改会实时同步给协作者。</p> : null}
    </div>
  </BoardSelectedObjectPanel>;
}
