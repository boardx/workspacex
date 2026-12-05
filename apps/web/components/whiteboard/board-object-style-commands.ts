import {
  parseContentObject, readContentObject, resolveStickyColor, STICKY_COLOR_PRESETS,
  type StickyVariant, type TextAttributes, type TextStylePreset, type WhiteboardCommand, type WhiteboardObject,
} from "@repo/whiteboard-core";
import { boardTextAttributes } from "./board-text-attributes";

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

export type StickyStylePatch = { color?: string; variant?: StickyVariant; sizing?: "auto-height" | "fixed" | "auto-size" };

export function stickyStyleCommands(object: WhiteboardObject, patch: StickyStylePatch): WhiteboardCommand[] {
  const id = object.id;
  const thinking = record(object.extensionData?.thinkingInput);
  const sticky = record(thinking.sticky);
  const nextSticky: Record<string, unknown> = { ...sticky, ...patch };
  const commands: WhiteboardCommand[] = [];
  if (patch.color) {
    const color = resolveStickyColor({ custom: patch.color });
    nextSticky.color = color;
    commands.push({ type: "style", id, style: { fill: color } });
  }
  if (patch.variant) {
    // Earlier documents can have a bare sticky without thinkingInput metadata.
    nextSticky.color ??= object.style.fill && /^#[0-9a-f]{6}$/i.test(object.style.fill) ? object.style.fill : STICKY_COLOR_PRESETS.yellow;
    nextSticky.sizing ??= sticky.sizingMode ?? "auto-height";
    const geometry = { ...object.geometry };
    if (patch.variant === "rectangle") {
      geometry.width = 240;
      geometry.height = 150;
    } else {
      const side = Math.max(180, Math.min(geometry.width, geometry.height));
      geometry.width = side;
      geometry.height = side;
    }
    commands.push({ type: "geometry", id, geometry });
  }
  commands.push({ type: "extension", id, key: "thinkingInput", value: { ...thinking, sticky: nextSticky } });
  return commands;
}

export function textStyleCommands(object: WhiteboardObject, patch: Partial<TextAttributes>, resetPreset = false): WhiteboardCommand[] {
  const id = object.id;
  const thinking = record(object.extensionData?.thinkingInput);
  const existing = record(thinking.text);
  const known: TextAttributes = {
    preset: (["title", "heading", "subheading", "body", "caption"].includes(String(existing.preset)) ? existing.preset : "body") as TextStylePreset,
    ...(typeof existing.fontFamily === "string" ? { fontFamily: existing.fontFamily } : {}),
    fontSize: typeof existing.fontSize === "number" ? existing.fontSize : object.style.fontSize !== undefined && object.style.fontSize >= 8 && object.style.fontSize <= 200 ? object.style.fontSize : undefined,
    ...(typeof existing.bold === "boolean" ? { bold: existing.bold } : {}),
    ...(typeof existing.italic === "boolean" ? { italic: existing.italic } : {}),
    ...(typeof existing.underline === "boolean" ? { underline: existing.underline } : {}),
    color: typeof existing.color === "string" ? existing.color : /^#[0-9a-f]{6}$/i.test(object.style.color ?? "") ? object.style.color : undefined,
    ...(["left", "center", "right"].includes(String(existing.alignment)) ? { alignment: existing.alignment as "left" | "center" | "right" } : {}),
    ...(["top", "middle", "bottom"].includes(String(existing.verticalAlignment)) ? { verticalAlignment: existing.verticalAlignment as "top" | "middle" | "bottom" } : {}),
    ...(typeof existing.lineHeight === "number" ? { lineHeight: existing.lineHeight } : {}),
    ...(["none", "bullet", "number"].includes(String(existing.list)) ? { list: existing.list as "none" | "bullet" | "number" } : {}),
    ...(typeof existing.link === "string" || existing.link === null ? { link: existing.link as string | null } : {}),
  };
  const input = { ...known, ...patch };
  if (resetPreset) {
    delete input.fontSize;
    delete input.bold;
    delete input.lineHeight;
  }
  const validated = boardTextAttributes(object.kind === "sticky" ? "sticky" : "text", input);
  return [
    { type: "style", id, style: { color: validated.color, fontSize: validated.fontSize } },
    { type: "extension", id, key: "thinkingInput", value: { ...thinking, text: { ...existing, ...validated } } },
  ];
}

export type SharedColorProperty = "fill" | "stroke";
export function supportsSharedColor(object: WhiteboardObject, property: SharedColorProperty): boolean {
  const content = readContentObject(object);
  if (content?.type === "shape") return true;
  if (property === "fill") return object.kind === "sticky" || (!content && ["rectangle", "ellipse", "frame"].includes(object.kind));
  return object.kind === "connector" || (!content && ["rectangle", "ellipse", "frame"].includes(object.kind));
}

export function sharedColorCommands(object: WhiteboardObject, property: SharedColorProperty, value: string): WhiteboardCommand[] {
  if (property === "fill" && object.kind === "sticky") return stickyStyleCommands(object, { color: value });
  const content = readContentObject(object);
  const style: WhiteboardCommand = { type: "style", id: object.id, style: { [property]: value } };
  if (content?.type !== "shape") return [style];
  const next = parseContentObject(property === "fill" ? { ...content, fill: value } : { ...content, borderColor: value });
  return [style, { type: "extension", id: object.id, key: "contentObject", value: next }];
}
