"use client";
import { automaticConnectorRoute } from "../automatic-connector-route";
import { fitStickyText, STICKY_TEXT_OPTIONS } from "@repo/fabric-markdown/fabric-objects";

import { createBoardEdgePan } from "./board-edge-pan";
import { applyBoardParentClip } from "./board-projection-parent";
import { boardObjectControlsVisible } from "../screen-control-visibility";
import { databaseShapePath } from "./database-shape-path";
import {beginBoardPinch,updateBoardPinch,type BoardPinchSession} from "./board-pinch-viewport";
import { boardWheelDelta, finishCancelledFabricTouch, panFabricViewport, readFabricInput, type FabricInput } from "./fabric-input";
import {fitBoardContent,type BoardFitInsets} from "../board-chrome-fit";

import * as React from "react";
import { ActiveSelection, Canvas, Circle, FixedLayout, Group, Line, Path, Point, Rect, Textbox, Triangle, cache, util, type FabricObject, type TPointerEventInfo } from "fabric";
import { fabricStickyTextMeasure, layoutStickyText, stickyMinimumFontSize, watchStickyFontLayouts } from "./sticky-text-layout";
import { orderWhiteboardStack, calculateRotationSnap, prepareSnapGuides, drawingEraserLayers, rotatedAnchorPoint, localPointFromScene, resolveConnectorPath, sampleConnectorPath, connectorLabelPlacement, connectorPathToSvg, type SnapResult } from "@repo/whiteboard-core";
import { WHITEBOARD_CONNECTOR_LIMITS } from "@repo/contracts/whiteboard-document";

import { boardFileMetadata } from "../board-file-upload";
import { createBoardFileCard } from "./board-file-card";
import { BoardA11yMirror } from "./board-a11y-mirror";
import {
  clampBoardZoom,
  type BoardFabricGeometry,
  type BoardFabricObject,
  type BoardFabricStickyAppearance,
  type BoardFabricTool,
  type BoardSelectionSource,
  type BoardViewport,
  type BoardViewportSource,
} from "./board-fabric-object";
import { BOARD_FABRIC_VISUAL, boardDotGridStyle } from "./board-fabric-visual";
import { connectorInteraction } from "./connector-interaction";
import { snapTargetsForFabricSelection, representableWorldGeometry } from "./fabric-transform";
import { drawingToolStyle, type BoardDrawingToolStyle } from "../drawing-tool-style";
import { drawingStrokePath } from "./drawing-stroke-path";
import { preserveDrawingInkCache } from "./drawing-cache-bounds";
import { ShapeProjectionGroup } from "./shape-projection-group";
import { BoardImageProjection, hasBoardImageSource } from "./board-image-projection";
import { drawingEraserTargets } from "./drawing-hit-test";
import { drawingPointBounds, worldStrokeToDrawingSpace, geometryForAppendedDrawingStroke } from "../drawing-coordinate-space";
import { fitDrawingStrokeToExtensionBudget } from "../board-drawing-budget";
import { eraserTargetStrokeIds } from "../board-drawing-eraser";
import { boardSpacingMeasurementPosition } from "../board-spacing-measurement";

type TaggedFabricObject = FabricObject & {
  data?: { boardObjectId?: string; adapterKind?: BoardFabricObject["kind"]; renderedRevision?: number; connectorRenderIdentity?: string; projectionFailure?: boolean; stickyVariant?: BoardFabricStickyAppearance["variant"]; sizingMode?: BoardFabricStickyAppearance["sizingMode"]; drawingPreview?: boolean };
};

function fabricObjectScene(id: string, projected: FabricObject) {
  return {
    id,
    ...projected.getBoundingRect(),
    transformMatrix: [...projected.calcTransformMatrix()],
    worldCorners: projected.getCoords().map(({ x, y }) => ({ x, y })),
  };
}

export function serializeFabricObjectScenes(registry: ReadonlyMap<string, FabricObject>) {
  return [...registry].map(([id, projected]) => fabricObjectScene(id, projected));
}

type DrawingTool = "pen" | "marker" | "highlighter" | "eraser";

export function connectorTipAngles(type: "straight" | "elbow" | "curve" | "free", x1: number, y1: number, x2: number, y2: number): { start: number; end: number } {
  const tangent = type === "straight"
    ? { start: { x: x2 - x1, y: y2 - y1 }, end: { x: x2 - x1, y: y2 - y1 } }
    : type === "elbow"
      ? { start: { x: x2 - x1, y: 0 }, end: { x: 0, y: y2 - y1 } }
      : { start: { x: -x1, y: 0 }, end: { x: x2, y: 0 } };
  const fallback = { x: x2 - x1 || 1, y: y2 - y1 };
  const angleOf = (vector: { x: number; y: number }) => {
    const resolved = vector.x === 0 && vector.y === 0 ? fallback : vector;
    return Math.atan2(resolved.y, resolved.x) * 180 / Math.PI + 90;
  };
  return { start: angleOf(tangent.start) + 180, end: angleOf(tangent.end) };
}

export interface BoardFabricSurfaceProps {
  /** Canonical projection input. The surface never owns or persists these records. */
  objects: readonly BoardFabricObject[];
  selectedObjectIds: readonly string[];
  readOnly: boolean;
  tool: BoardFabricTool;
  /** Single-shot placement takes priority over existing object hit targets. */
  creationMode?: boolean;
  viewport: BoardViewport;
  fitInsets?: BoardFitInsets;
  onSelectionChange: (objectIds: readonly string[], source: BoardSelectionSource) => void;
  /** Fired once at Fabric's gesture completion boundary, never for projection patches. */
  /** Returns whether the canonical command accepted the gesture. Rejection restores the projection. */
  onObjectTransform: (objectId: string, geometry: BoardFabricGeometry) => boolean | Promise<boolean>;
  /** Ephemeral scene geometry only; never a canonical command or collaboration update. */
  onTransformPreview?: (items: readonly { id: string; geometry: BoardFabricGeometry }[]) => void;
  onObjectsTransform?: (items: readonly { id: string; geometry: BoardFabricGeometry; parentId?: string | null }[], options?: { duplicate: boolean }) => boolean | Promise<boolean>;
  onViewportChange: (viewport: BoardViewport, source: BoardViewportSource) => void;
  onCanvasClick?: (point: { x: number; y: number }) => void;
  onCanvasContextCommand?: (objectId: string | null, client: { x: number; y: number }, source: HTMLElement) => void;
  onCanvasDoubleClick?: (point: { x: number; y: number }) => void;
  onObjectDoubleClick?: (objectId: string) => void;
  onToolDrop?: (point: { x: number; y: number }, payload: string) => void;
  drawingAppearance?: BoardDrawingToolStyle;
  /** Keeps the selected object chrome visible while the DOM editor owns its glyphs. */
  editingObjectId?: string | null;
  onDrawingComplete?: (input: { tool: "pen" | "marker" | "highlighter" | "eraser"; appearance: BoardDrawingToolStyle; points: Array<{ x: number; y: number; pressure: number }>; targetObjectIds?: readonly string[] }) => void;
  onPanelHoverChange?: (panelId: string | null) => void;
  onObjectReparent?: (objectId: string, panelId: string | null) => void;
  onObjectHoverChange?: (objectId: string | null) => void;
  className?: string;
}

function textOptionsFor(object: BoardFabricObject, defaults: { fontSize: number; alignment: "left" | "center" | "right" }) {
  const linked = Boolean(object.style.link);
  return {
    fontFamily: object.style.fontFamily ?? BOARD_FABRIC_VISUAL.fontFamily,
    fontSize: object.style.fontSize ?? defaults.fontSize,
    fontWeight: object.style.bold ? 700 : 400,
    fontStyle: object.style.italic ? "italic" as const : "normal" as const,
    underline: Boolean(object.style.underline || linked),
    textAlign: object.style.alignment ?? defaults.alignment,
    lineHeight: object.style.lineHeight ?? 1.3,
    fill: object.style.textColor,
    hoverCursor: linked ? "pointer" : "text",
  };
}

function applyRotationControl(projected: FabricObject): void {
  const rotation = projected.controls?.mtr;
  if (rotation && typeof rotation === "object") {
    if (Object.entries(BOARD_FABRIC_VISUAL.rotationControl).every(([key, value]) => Reflect.get(rotation, key) === value)) return;
    projected.controls = { ...projected.controls, mtr: Object.assign(Object.create(Object.getPrototypeOf(rotation)), rotation, BOARD_FABRIC_VISUAL.rotationControl) };
  }
}

function applyActiveSelectionChrome(selection: ActiveSelection): void {
  selection.set(BOARD_FABRIC_VISUAL.selection);
  applyRotationControl(selection);
  selection.setControlsVisibility({ ml: false, mr: false, mt: false, mb: false });
}

export function snapFabricRotation(
  target: FabricObject,
  targets: Parameters<typeof calculateRotationSnap>[1],
  pivotOrigin?: Pick<FabricObject, "originX" | "originY">,
): void {
  const origin = pivotOrigin ?? (target.centeredRotation
    ? { originX: "center" as const, originY: "center" as const }
    : { originX: target.originX, originY: target.originY });
  const pivot = target.getPositionByOrigin(origin.originX, origin.originY);
  const bounds = target.getBoundingRect();
  const rotation = calculateRotationSnap({ x: bounds.left, y: bounds.top, width: bounds.width, height: bounds.height, rotation: target.angle }, targets, 4);
  target.set({ angle: rotation.geometry.rotation });
  target.setPositionByOrigin(pivot, origin.originX, origin.originY);
  target.setCoords();
}

function stickyTextOptions(object: BoardFabricObject, options: ReturnType<typeof textOptionsFor>, label: Textbox) {
  if (object.sticky?.artifactTextFit) {
    label.set({ ...options, ...(object.style.textPreset ? {} : STICKY_TEXT_OPTIONS), text: object.content.text, clipPath: undefined });
    fitStickyText(label, object.geometry.width, object.geometry.height);
    return { width: label.width, fontSize: label.fontSize, top: 0, scaleX: label.scaleX, scaleY: label.scaleY,
      clipPath: undefined, data: { stickyTextOverflow: false } };
  }
  const layout = layoutStickyText({ text: object.content.text, width: object.geometry.width, height: object.geometry.height,
    variant: object.sticky?.variant ?? "square", padding: object.sticky?.textPadding ?? BOARD_FABRIC_VISUAL.sticky.padding,
    fontSize: options.fontSize, minimumFontSize: stickyMinimumFontSize(), verticalAlignment: object.style.verticalAlignment }, fabricStickyTextMeasure(options, label));
  const clipPath = label.clipPath instanceof Rect ? label.clipPath : new Rect();
  clipPath.set({ width: layout.width, height: layout.height, left: 0, top: -layout.top, originX: "center", originY: "center" });
  return { width: layout.width, fontSize: layout.fontSize, top: layout.top,
    clipPath,
    data: { stickyTextOverflow: layout.overflow } };
}

function applyFixedContainerLayout(projected: Group, width: number, height: number): void {
  if (projected.layoutManager && !(projected.layoutManager.strategy instanceof FixedLayout)) {
    projected.layoutManager.strategy = new FixedLayout();
    projected.layoutManager.performLayout({ type: "imperative", target: projected, overrides: { size: new Point(width, height), center: projected.getRelativeCenterPoint() } });
  }
}

function shapeStrokeWidth(style: BoardFabricObject["style"]): number {
  return style.strokeWidth ?? 1;
}

function applyResizePolicy(projected: TaggedFabricObject, object: BoardFabricObject): void {
  applyRotationControl(projected);
  const sticky = object.kind === "sticky" ? object.sticky : undefined;
  const autoSize = sticky?.sizingMode === "auto-size";
  const autoHeight = sticky?.sizingMode === "auto-height";
  const proportional = sticky?.variant === "square" || sticky?.variant === "circle";
  projected.set({ lockScalingX: Boolean(object.locked) || autoSize, lockScalingY: Boolean(object.locked) || autoSize, lockMovementX: Boolean(object.locked), lockMovementY: Boolean(object.locked), lockRotation: Boolean(object.locked), hoverCursor: object.locked ? "not-allowed" : object.style.link ? "pointer" : "move", ...connectorInteraction(object.kind) });
  projected.setControlsVisibility({
    mtr: true,
    ml: !autoSize && !proportional,
    mr: !autoSize && !proportional,
    mt: !autoSize && !autoHeight && !proportional,
    mb: !autoSize && !autoHeight && !proportional,
    tl: !autoSize && (!autoHeight || proportional),
    tr: !autoSize && (!autoHeight || proportional),
    bl: !autoSize && (!autoHeight || proportional),
    br: !autoSize && (!autoHeight || proportional),
  });
}

function panelGuides(object: BoardFabricObject): FabricObject[] {
  const template = object.panel?.template ?? "blank";
  if (template === "blank") return [];
  const width = object.geometry.width, height = object.geometry.height;
  const top = -height / 2 + Math.min(56, Math.max(36, height * .14));
  const line = (points: [number, number, number, number]) => new Line(points, {
    stroke: BOARD_FABRIC_VISUAL.panel.guideColor,
    strokeWidth: BOARD_FABRIC_VISUAL.panel.guideWidth,
    strokeUniform: true,
    selectable: false,
    evented: false,
  });
  if (template === "section") return [line([0, top, 0, height / 2])];
  if (template === "grid") return [
    line([-width / 6, top, -width / 6, height / 2]),
    line([width / 6, top, width / 6, height / 2]),
    line([-width / 2, top + (height / 2 - top) / 3, width / 2, top + (height / 2 - top) / 3]),
    line([-width / 2, top + (height / 2 - top) * 2 / 3, width / 2, top + (height / 2 - top) * 2 / 3]),
  ];
  const timelineY = top + (height / 2 - top) / 2;
  return [
    line([-width * .35, timelineY, width * .35, timelineY]),
    ...[-.35, 0, .35].map((position) => new Circle({
      left: width * position,
      top: timelineY,
      radius: 4,
      fill: "#FFFFFF",
      stroke: BOARD_FABRIC_VISUAL.panel.guideColor,
      strokeWidth: BOARD_FABRIC_VISUAL.panel.guideWidth,
      strokeUniform: true,
      originX: "center",
      originY: "center",
      selectable: false,
      evented: false,
    })),
  ];
}

const connectorRenderOrigins = new WeakMap<FabricObject, { x: number; y: number }>();
const connectorRenderIdentityFor = (object: BoardFabricObject) => object.kind === "connector"
  ? JSON.stringify([object.connector, object.geometry, object.style]) : undefined;

function panelOutlineStyle(style: BoardFabricObject["style"]) {
  return { stroke: style.stroke ?? BOARD_FABRIC_VISUAL.panel.outlineColor, strokeWidth: style.strokeWidth ?? BOARD_FABRIC_VISUAL.panel.outlineWidth };
}

const fileThumbnailByProjection = new WeakMap<FabricObject, HTMLCanvasElement>();

export function createFabricObject(object: BoardFabricObject): TaggedFabricObject {
  const richText = textOptionsFor(object, { fontSize: 20, alignment: "center" });
  const horizontalTextInset = object.kind === "sticky" ? BOARD_FABRIC_VISUAL.sticky.padding * 2 : 32;
  const textOptions = {
    width: Math.max(24, object.geometry.width - horizontalTextInset),
    splitByGrapheme: true,
    ...richText,
    originX: "center" as const,
    originY: "center" as const,
  };
  let projected: FabricObject;
  if (object.kind === "connector" && object.connector) {
    const { lineStyle, label, startStyle, endStyle } = object.connector;
    const path = resolveConnectorPath(object.connector.automaticPath ?? object.connector);
    const { start, end } = path;
    const stroke = object.style.stroke ?? "#29261E";
    const strokeWidth = object.connector.strokeWidth ?? WHITEBOARD_CONNECTOR_LIMITS.defaultStrokeWidth;
    const tipScale = Math.max(1, strokeWidth / WHITEBOARD_CONNECTOR_LIMITS.defaultStrokeWidth);
    const dash =
      lineStyle === "dashed"
        ? [10 * tipScale, 7 * tipScale]
        : lineStyle === "dotted"
          ? [Math.max(2, strokeWidth), Math.max(6, strokeWidth * 2.5)]
          : undefined;
    const line = new Path(connectorPathToSvg(path), { fill: "", stroke, strokeWidth, strokeDashArray: dash, selectable: false, evented: false });
    const tips: FabricObject[] = [];
    const tip = (style: typeof startStyle, x: number, y: number, angle: number) => {
      if (style === "circle") return new Circle({ left: x, top: y, radius: 5 * tipScale, fill: stroke, originX: "center", originY: "center" });
      if (style === "diamond") return new Rect({ left: x, top: y, width: 9 * tipScale, height: 9 * tipScale, angle: 45, fill: stroke, originX: "center", originY: "center" });
      if (style === "arrow") return new Triangle({ left: x, top: y, width: 10 * tipScale, height: 12 * tipScale, angle, fill: stroke, originX: "center", originY: "center" });
      return null;
    };
    const startDirection = sampleConnectorPath(path, 0).tangent, endDirection = sampleConnectorPath(path, 1).tangent;
    const startAngle = Math.atan2(startDirection.y, startDirection.x) * 180 / Math.PI - 90;
    const endAngle = Math.atan2(endDirection.y, endDirection.x) * 180 / Math.PI + 90;
    const startTip = tip(startStyle, start.x, start.y, startAngle), endTip = tip(endStyle, end.x, end.y, endAngle);
    if (startTip) tips.push(startTip); if (endTip) tips.push(endTip);
    const labelPoint = connectorLabelPlacement(path, object.connector.labelPosition).point;
    const labels: Textbox[] = [];
    if (label.trim()) {
      const text = new Textbox(label, { ...textOptions, left: labelPoint.x, top: labelPoint.y, width: 240, splitByGrapheme: true, fontSize: 13, backgroundColor: "#FFFFFF" });
      text.set({ width: Math.max(24, Math.min(240, text.calcTextWidth() + 4)) });
      text.initDimensions();
      labels.push(text);
    }
    projected = new Group([line, ...tips, ...labels], connectorInteraction(object.kind));
    const renderedBounds = projected.getBoundingRect();
    connectorRenderOrigins.set(projected, { x: renderedBounds.left - object.geometry.x, y: renderedBounds.top - object.geometry.y });
  } else if (object.kind === "drawing" && object.boardContent?.type === "drawing") {
    const eraserTargets = new Map(drawingEraserLayers(object.boardContent).map((layer) => [layer.stroke.id, new Set(layer.targetStrokeIds)]));
    const intrinsic = drawingPointBounds(object.boardContent.strokes.flatMap((stroke) => stroke.points));
    projected = new Group(object.boardContent.strokes.flatMap((stroke) => {
      const path = drawingStrokePath(stroke.points, stroke.width, intrinsic);
      return path ? [new Path(path, { fill: stroke.color, stroke: undefined, strokeWidth: 0, fillRule: "nonzero", opacity: stroke.opacity, globalCompositeOperation: stroke.tool === "eraser" && eraserTargets.get(stroke.id)?.size ? "destination-out" : "source-over" })] : [];
    }), { objectCaching: true });
    // Fabric includes stroke thickness in a Group's natural bounds. Pin the
    // transform frame to vector coordinates so adding a thicker or extending
    // stroke cannot rescale and shift historical centrelines.
    projected.set({ width: intrinsic.width, height: intrinsic.height });
    applyFixedContainerLayout(projected as Group, intrinsic.width, intrinsic.height);
    for (const child of (projected as Group).getObjects()) {
      if (child instanceof Path && child.pathOffset) {
        // Ink thickness must never choose the centre of the vector frame.
        child.set({ left: child.pathOffset.x - intrinsic.width / 2, top: child.pathOffset.y - intrinsic.height / 2, originX: "center", originY: "center" });
        child.setCoords();
      }
    }
    preserveDrawingInkCache(projected as Group);
  } else if (object.kind === "image" && object.boardContent?.type === "image") {
    if (hasBoardImageSource(object)) {
      projected = new BoardImageProjection(object);
    } else {
      const state = object.boardContent.status === "failed" ? "图片上传失败" : object.boardContent.status === "ready" ? "图片需在当前会话重新验证" : "图片上传中";
      projected = new Group([new Rect({ width: object.geometry.width, height: object.geometry.height, rx: 10, ry: 10, fill: "#FFFFFF", stroke: "#A1A1AA", strokeWidth: 1, strokeUniform: true, strokeDashArray: [6, 5], originX: "center", originY: "center" }), new Textbox(`${state}\n${object.boardContent.fileName}`, textOptions)]);
    }
  } else if (object.kind === "card" && object.boardContent && object.boardContent.type !== "shape" && object.boardContent.type !== "drawing" && object.boardContent.type !== "image") {
    const content = object.boardContent;
    const file = boardFileMetadata(content);
    const kicker = content.type === "web-tile" ? "链接" : content.type === "table" ? "表格" : content.type === "icon" ? "图标" : content.type === "template" ? "模板" : "卡片";
    const description = file && content.type === "tile" && content.description?.startsWith(file.mimeType + " · ")
      ? content.description.slice(file.mimeType.length + 3) : content.type === "tile" || content.type === "web-tile" ? content.description : content.type === "table" ? `${content.columns.length} 列 · ${content.rows.length} 行` : content.type === "icon" ? `${content.set} / ${content.name}` : `版本 ${content.versionId}`;
    projected = file ? createBoardFileCard(object, file, description ?? "") : new Group([
      new Rect({ width: object.geometry.width, height: object.geometry.height, rx: 12, ry: 12, fill: object.style.fill, stroke: object.style.stroke ?? "#D4D4D8", strokeWidth: 1, strokeUniform: true, originX: "center", originY: "center" }),
      new Textbox(kicker, { ...textOptions, top: -object.geometry.height / 2 + 30, fontSize: 12, fill: "#71717A", textAlign: "left" }),
      new Textbox(object.content.text, { ...textOptions, top: -8, fontSize: 20, fontWeight: 650, textAlign: "left" }),
      new Textbox(description, { ...textOptions, top: object.geometry.height / 2 - 42, fontSize: 13, fill: "#52525B", textAlign: "left" }),
    ]);
  } else if (object.kind === "shape" && object.boardContent?.type === "shape") {
    const variant = object.boardContent.variant;
    const w = object.geometry.width, h = object.geometry.height;
    const shape = variant === "circle" || variant === "ellipse"
      ? new Circle({ radius: 50, scaleX: w / 100, scaleY: h / 100, fill: object.style.fill, stroke: object.style.stroke, strokeWidth: shapeStrokeWidth(object.style), strokeUniform: true, strokeDashArray: dashFor(object.style.borderStyle), opacity: object.style.opacity, originX: "center", originY: "center" })
      : ["diamond", "decision", "triangle", "hexagon", "cloud", "database", "document", "data", "predefined-process"].includes(variant)
        ? new Path(shapePath(variant, w, h), { fill: object.style.fill, stroke: object.style.stroke, strokeWidth: shapeStrokeWidth(object.style), strokeUniform: true, strokeDashArray: dashFor(object.style.borderStyle), opacity: object.style.opacity, originX: "center", originY: "center" })
        : new Rect({ width: w, height: h, rx: variant === "terminator" ? h / 2 : object.style.radius ?? (variant === "rounded-rectangle" ? 16 : 0), ry: variant === "terminator" ? h / 2 : object.style.radius ?? (variant === "rounded-rectangle" ? 16 : 0), fill: object.style.fill, stroke: object.style.stroke, strokeWidth: shapeStrokeWidth(object.style), strokeUniform: true, strokeDashArray: dashFor(object.style.borderStyle), opacity: object.style.opacity, originX: "center", originY: "center" });
    const labelTop = object.style.verticalAlignment === "top" ? -h / 2 + 24 : object.style.verticalAlignment === "bottom" ? h / 2 - 24 : 0;
    projected = new ShapeProjectionGroup([shape, new Textbox(object.content.text, { ...textOptions, top: labelTop })]);
  } else if (object.kind === "placeholder") {
    projected = new Group([
      new Rect({ width: object.geometry.width, height: object.geometry.height, rx: 8, ry: 8, fill: object.style.fill, stroke: object.style.stroke, strokeWidth: 2, strokeDashArray: [8, 6], originX: "center", originY: "center" }),
      new Textbox(object.content.text, textOptions),
    ]);
  } else if (object.kind === "text") {
    projected = new Textbox(object.content.text, {
      width: object.geometry.width,
      splitByGrapheme: true,
      ...textOptionsFor(object, { fontSize: 24, alignment: "left" }),
    });
  } else if (object.kind === "ellipse") {
    projected = new Group([
      new Circle({ radius: 50, scaleX: object.geometry.width / 100, scaleY: object.geometry.height / 100, fill: object.style.fill, stroke: object.style.stroke, strokeWidth: object.style.strokeWidth ?? 0, strokeUniform: true, originX: "center", originY: "center" }),
      new Textbox(object.content.text, textOptions),
    ]);
  } else if (object.kind === "panel") {
    const panelShape = object.panel?.shape ?? "rectangle";
    const frame = panelShape === "circle"
      ? new Circle({ radius: 50, scaleX: object.geometry.width / 100, scaleY: object.geometry.height / 100, fill: object.style.fill, ...panelOutlineStyle(object.style), strokeUniform: true, strokeDashArray: object.panel?.clipContent ? undefined : [6, 5], originX: "center", originY: "center" })
      : new Rect({ width: object.geometry.width, height: object.geometry.height, rx: panelShape === "rounded" ? 16 : 0, ry: panelShape === "rounded" ? 16 : 0, fill: object.style.fill, ...panelOutlineStyle(object.style), strokeUniform: true, strokeDashArray: object.panel?.clipContent ? undefined : [6, 5], originX: "center", originY: "center" });
    projected = new Group([
      frame,
      new Textbox(object.panel?.title ?? object.content.text, { ...textOptions, top: -object.geometry.height / 2 + 24, fontSize: 16, fontWeight: 700 }),
      ...panelGuides(object),
    ]);
  } else if (object.kind === "group") {
    projected = new Rect({ width: object.geometry.width, height: object.geometry.height, fill: "transparent", stroke: "#6366F1", strokeWidth: 1, strokeDashArray: [5, 5] });
  } else if (object.kind === "sticky" && object.sticky?.variant === "circle") {
    const label = new Textbox(object.content.text, textOptions);
    label.set(stickyTextOptions(object, richText, label));
    projected = new Group([
      new Circle({ radius: Math.min(object.geometry.width, object.geometry.height) / 2, fill: object.style.fill, stroke: object.style.stroke, strokeWidth: object.style.strokeWidth ?? 0, strokeUniform: true, originX: "center", originY: "center" }),
      label,
    ]);
  } else {
    const label = new Textbox(object.content.text, textOptions);
    if (object.kind === "sticky") label.set(stickyTextOptions(object, richText, label));
    const cornerRadius = object.style.radius ?? (object.kind === "sticky" ? BOARD_FABRIC_VISUAL.sticky.radius : 12);
    projected = new Group([
      new Rect({ width: object.geometry.width, height: object.geometry.height, rx: cornerRadius, ry: cornerRadius, fill: object.style.fill, stroke: object.style.stroke, strokeWidth: object.style.strokeWidth ?? 0, strokeUniform: true, originX: "center", originY: "center" }),
      label,
    ]);
  }
  if (["sticky", "shape"].includes(object.kind) && projected instanceof Group) {
    applyFixedContainerLayout(projected, object.geometry.width, object.geometry.height);
    projected.set({ width: object.geometry.width, height: object.geometry.height });
  }
  projected.set({
    ...BOARD_FABRIC_VISUAL.selection,
    hasBorders: object.kind !== "connector",
    left: object.geometry.x + (connectorRenderOrigins.get(projected)?.x ?? 0),
    top: object.geometry.y + (connectorRenderOrigins.get(projected)?.y ?? 0),
    originX: "left",
    originY: "top",
    angle: object.geometry.rotation,
    data: { boardObjectId: object.id, adapterKind: object.kind, renderedRevision: object.revision, stickyVariant: object.sticky?.variant, sizingMode: object.sticky?.sizingMode },
    visible: !object.hidden,
    selectable: !object.hidden && object.kind !== "placeholder",
    evented: !object.hidden && object.kind !== "placeholder",
    lockMovementX: Boolean(object.locked), lockMovementY: Boolean(object.locked),
    lockScalingX: Boolean(object.locked), lockScalingY: Boolean(object.locked), lockRotation: Boolean(object.locked),
  });
  if (object.kind === "sticky" && "getObjects" in projected && typeof projected.getObjects === "function") {
    projected.getObjects()[0]?.set({ shadow: object.style.radius === undefined ? BOARD_FABRIC_VISUAL.sticky.shadow : null });
  }
  applyResizePolicy(projected, object);
  projected.setCoords();
  if (object.fileThumbnail) fileThumbnailByProjection.set(projected, object.fileThumbnail);
  return projected;
}

function dashFor(style: BoardFabricObject["style"]["borderStyle"]): number[] | undefined { return style === "dashed" ? [10, 7] : style === "dotted" ? [2, 5] : undefined; }

function shapePath(variant: string, width: number, height: number): string {
  const x = width / 2, y = height / 2;
  if (variant === "diamond" || variant === "decision") return `M 0 ${-y} L ${x} 0 L 0 ${y} L ${-x} 0 Z`;
  if (variant === "triangle") return `M 0 ${-y} L ${x} ${y} L ${-x} ${y} Z`;
  if (variant === "hexagon") return `M ${-x * .55} ${-y} L ${x * .55} ${-y} L ${x} 0 L ${x * .55} ${y} L ${-x * .55} ${y} L ${-x} 0 Z`;
  if (variant === "cloud") return `M ${-x} ${y * .25} C ${-x} ${-y * .35} ${-x * .45} ${-y * .6} ${-x * .15} ${-y * .35} C 0 ${-y} ${x * .65} ${-y * .7} ${x * .55} ${-y * .25} C ${x} ${-y * .2} ${x} ${y * .5} ${x * .55} ${y * .55} L ${-x * .55} ${y * .55} C ${-x * .9} ${y * .55} ${-x} ${y * .25} ${-x} ${y * .25} Z`;
  if (variant === "database") return databaseShapePath(width, height);
  if (variant === "data") return `M ${-x * .7} ${-y} L ${x} ${-y} L ${x * .7} ${y} L ${-x} ${y} Z`;
  if (variant === "predefined-process") return `M ${-x} ${-y} L ${x} ${-y} L ${x} ${y} L ${-x} ${y} Z M ${-x * .72} ${-y} L ${-x * .72} ${y} M ${x * .72} ${-y} L ${x * .72} ${y}`;
  return `M ${-x} ${-y} L ${x * .55} ${-y} L ${x} ${-y * .55} L ${x} ${y} L ${-x} ${y} Z`;
}

/** Detach each selection once for an entire projection transaction. */
export function withCanonicalProjectionBatch(
  objects: Iterable<TaggedFabricObject>,
  patch: () => void,
  resolveMember: (member: TaggedFabricObject) => TaggedFabricObject | undefined = (member) => member,
): void {
  const selections = new Map<ActiveSelection, TaggedFabricObject[]>();
  for (const object of objects) {
    if (object.group instanceof ActiveSelection && !selections.has(object.group)) {
      selections.set(object.group, object.group.getObjects());
    }
  }
  for (const selection of selections.keys()) selection.removeAll();
  try {
    patch();
  } finally {
    for (const [selection, previousMembers] of selections) {
      const members = previousMembers.flatMap((member) => { const current = resolveMember(member); return current ? [current] : []; });
      selection.set({ angle: 0, scaleX: 1, scaleY: 1, skewX: 0, skewY: 0, flipX: false, flipY: false });
      selection.add(...members);
      selection.setCoords();
    }
  }
}

export function applyCanonicalObject(projected: TaggedFabricObject, object: BoardFabricObject, readOnly: boolean): void {
  withCanonicalProjectionBatch([projected], () => applyCanonicalObjectInScene(projected, object, readOnly));
}

export function setProjectedTextEditingVisibility(projected: TaggedFabricObject, object: BoardFabricObject, editing: boolean): void {
  const label = object.kind === "text"
    ? projected
    : ["sticky", "shape", "ellipse", "rectangle"].includes(object.kind) && projected instanceof Group
      ? projected.getObjects()[1]
      : undefined;
  const opacity = editing ? 0 : 1;
  if (label && label.opacity !== opacity) label.set({ opacity });
}

function applyCanonicalObjectInScene(projected: TaggedFabricObject, object: BoardFabricObject, readOnly: boolean): void {
  const richText = textOptionsFor(object, { fontSize: object.kind === "text" ? 24 : 20, alignment: object.kind === "text" ? "left" : "center" });
  if (object.kind === "text") {
    projected.set({ text: object.content.text, ...richText, width: object.geometry.width, splitByGrapheme: true });
    // Textbox recalculates its natural line height when text/width changes.
    // The canonical height is a hit area, never a request to stretch glyphs.
    projected.set({ height: object.geometry.height, strokeWidth: 0 });
  } else if (["sticky", "shape", "ellipse", "rectangle", "panel", "placeholder"].includes(object.kind) && "getObjects" in projected && typeof projected.getObjects === "function") {
    const [shape, label] = projected.getObjects();
    shape?.set({ fill: object.style.fill, stroke: object.style.stroke, strokeWidth: object.kind === "shape" ? shapeStrokeWidth(object.style) : object.style.strokeWidth ?? 0, ...(object.kind === "panel" ? { ...panelOutlineStyle(object.style), strokeDashArray: object.panel?.clipContent ? undefined : [8, 5] } : {}) });
    label?.set({ text: object.kind === "panel" ? object.panel?.title ?? object.content.text : object.content.text, ...richText });
  }
  if (projected instanceof BoardImageProjection && hasBoardImageSource(object)) projected.update(object);
  const textContainer = ["sticky", "shape", "ellipse", "rectangle"].includes(object.kind);
  if (textContainer && projected instanceof Group) {
    const [shape, label] = projected.getObjects();
    if (shape) {
      shape.set({ left: 0, top: 0, originX: "center", originY: "center", skewX: 0, skewY: 0, angle: 0, flipX: false, flipY: false });
      if (shape instanceof Rect) shape.set({ width: object.geometry.width, height: object.geometry.height, scaleX: 1, scaleY: 1 });
      else shape.set({ scaleX: object.geometry.width / (shape.width || 1), scaleY: object.geometry.height / (shape.height || 1) });
      shape.setCoords();
    }
    if (label) {
      const inset = object.kind === "sticky" ? BOARD_FABRIC_VISUAL.sticky.padding * 2 : 32;
      label.set({ width: Math.max(24, object.geometry.width - inset), splitByGrapheme: true, scaleX: 1, scaleY: 1, skewX: 0, skewY: 0, angle: 0, flipX: false, flipY: false, left: 0, originX: "center", originY: "center" });
      const top = object.style.verticalAlignment === "top" ? -object.geometry.height / 2 + 16 + label.height / 2
        : object.style.verticalAlignment === "bottom" ? object.geometry.height / 2 - 16 - label.height / 2 : 0;
      if (object.kind === "sticky" && label instanceof Textbox) label.set(stickyTextOptions(object, richText, label));
      else label.set({ top });
      label.setCoords();
    }
    // Keep text overflow from changing the container's selection/transform box.
    if (["sticky", "shape"].includes(object.kind)) applyFixedContainerLayout(projected, object.geometry.width, object.geometry.height);
    projected.set({ width: object.geometry.width, height: object.geometry.height });
  }
  const naturalWidth = projected.width || object.geometry.width;
  const naturalHeight = projected.height || object.geometry.height;
  projected.set({
    ...BOARD_FABRIC_VISUAL.selection,
    left: object.geometry.x + (connectorRenderOrigins.get(projected)?.x ?? 0),
    top: object.geometry.y + (connectorRenderOrigins.get(projected)?.y ?? 0),
    originX: "left",
    originY: "top",
    angle: object.geometry.rotation,
    scaleX: object.kind === "text" || object.kind === "connector" ? 1 : object.geometry.width / naturalWidth,
    scaleY: object.kind === "text" || object.kind === "connector" ? 1 : object.geometry.height / naturalHeight,
    skewX: 0,
    skewY: 0,
    flipX: false,
    flipY: false,
    // Locked objects remain selectable for inspection and mixed selections;
    // the lock flags below prevent every Fabric transform.
    visible: !object.hidden,
    selectable: !readOnly && !object.hidden && object.kind !== "placeholder",
    evented: !readOnly && !object.hidden && object.kind !== "placeholder",
    hasControls: object.kind !== "connector",
    hasBorders: object.kind !== "connector",
    lockMovementX: object.kind === "connector",
    lockMovementY: object.kind === "connector",
    data: { boardObjectId: object.id, adapterKind: object.kind, renderedRevision: object.revision, stickyVariant: object.sticky?.variant, sizingMode: object.sticky?.sizingMode },
  });
  if (object.kind === "sticky" && "getObjects" in projected && typeof projected.getObjects === "function") {
    projected.getObjects()[0]?.set({ shadow: object.style.radius === undefined ? BOARD_FABRIC_VISUAL.sticky.shadow : null });
  }
  applyResizePolicy(projected, object);
  projected.setCoords();
}

function projectionFailureObject(object: BoardFabricObject): BoardFabricObject {
  const message = "对象渲染失败，内容已安全保留。";
  return {
    ...object,
    kind: "placeholder",
    locked: true,
    style: { fill: "#FEF2F2", textColor: "#991B1B", stroke: "#DC2626", fontSize: 14 },
    content: { text: message },
    projectionIssue: { code: "BOARD_PROJECTION_FAILED", sourceKind: object.projectionIssue?.sourceKind ?? object.kind, message },
  };
}

function createProjectionEntry(object: BoardFabricObject, readOnly: boolean): { projected: TaggedFabricObject; rendered: BoardFabricObject } {
  try {
    const projected = createFabricObject(object);
    applyCanonicalObject(projected, object, readOnly);
    return { projected, rendered: object };
  } catch {
    const rendered = projectionFailureObject(object);
    const projected = createFabricObject(rendered);
    applyCanonicalObject(projected, rendered, true);
    projected.data = { ...projected.data, boardObjectId: object.id, renderedRevision: object.revision, projectionFailure: true };
    return { projected, rendered };
  }
}

// Canonical geometry accepts subpixel coordinates. Integer rounding changes a
// pure translation whenever a frame center, resize or imported object is fractional.
// Keep micro-unit precision while removing matrix decomposition floating-point noise.
const canonicalTransformNumber = (value: number) => Math.round(value * 1_000_000) / 1_000_000;

export function geometryFromFabric(projected: TaggedFabricObject, canonical?: BoardFabricObject, useSceneBounds = false): BoardFabricGeometry {
  const scene = useSceneBounds ? projected.getBoundingRect() : null;
  const geometry = {
    x: canonicalTransformNumber(scene?.left ?? projected.left),
    y: canonicalTransformNumber(scene?.top ?? projected.top),
    width: Math.max(1, canonicalTransformNumber(scene?.width ?? (projected.width || 1) * projected.scaleX)),
    height: Math.max(1, canonicalTransformNumber(scene?.height ?? (projected.height || 1) * projected.scaleY)),
    rotation: canonicalTransformNumber(projected.angle ?? 0),
  };
  if (canonical?.kind === "sticky") {
    // Translating or rotating a legacy/imported Sticky is not a resize command.
    // Its stored variant must not silently change the currently rendered frame.
    const dimensionsUnchanged = Math.abs(geometry.width - canonical.geometry.width) <= .000001
      && Math.abs(geometry.height - canonical.geometry.height) <= .000001;
    if (dimensionsUnchanged) {
      geometry.width = canonical.geometry.width;
      geometry.height = canonical.geometry.height;
      return geometry;
    }
    if (canonical.sticky?.sizingMode === "auto-size") {
      geometry.width = canonical.geometry.width;
      geometry.height = canonical.geometry.height;
    // Proportional corner gestures own both dimensions. Restoring the old height
    // before normalizing the square would prevent every shrinking gesture.
    } else if (canonical.sticky?.sizingMode === "auto-height" && canonical.sticky.variant !== "square" && canonical.sticky.variant !== "circle") {
      geometry.height = canonical.geometry.height;
    }
    if (canonical.sticky?.variant === "square" || canonical.sticky?.variant === "circle") {
      const side = Math.max(geometry.width, geometry.height);
      geometry.width = side;
      geometry.height = side;
    }
  }
  return geometry;
}

/** ActiveSelection keeps child coordinates in its local plane. The total scene
 * matrix is the only authoritative result after group move/scale/rotation. */
export function geometryFromFabricSceneTransform(projected: TaggedFabricObject): BoardFabricGeometry {
  const decomposition = util.qrDecompose(projected.calcTransformMatrix());
  const rotation = typeof projected.getTotalAngle === "function" ? projected.getTotalAngle() : decomposition.angle;
  const width = Math.max(1, (projected.width || 1) * Math.abs(decomposition.scaleX));
  const height = Math.max(1, (projected.height || 1) * Math.abs(decomposition.scaleY));
  const radians = rotation * Math.PI / 180;
  const x = decomposition.translateX - Math.cos(radians) * width / 2 + Math.sin(radians) * height / 2;
  const y = decomposition.translateY - Math.sin(radians) * width / 2 - Math.cos(radians) * height / 2;
  return { x: canonicalTransformNumber(x), y: canonicalTransformNumber(y), width: canonicalTransformNumber(width), height: canonicalTransformNumber(height), rotation: canonicalTransformNumber(rotation) };
}

export function BoardFabricSurface({ objects, selectedObjectIds, readOnly, tool, creationMode = false, viewport, drawingAppearance, editingObjectId, onSelectionChange, onObjectTransform, onObjectsTransform, onTransformPreview, onViewportChange, onCanvasClick, onCanvasContextCommand, onCanvasDoubleClick, onObjectDoubleClick, onToolDrop, onDrawingComplete, onPanelHoverChange, onObjectReparent, onObjectHoverChange, fitInsets, className }: BoardFabricSurfaceProps) {
  const hostRef = React.useRef<HTMLDivElement>(null);
  const canvasElementRef = React.useRef<HTMLCanvasElement>(null);
  const canvasRef = React.useRef<Canvas | null>(null);
  const appliedFitRef = React.useRef<{ request: number; width: number; height: number } | null>(null);
  const [surfaceSize, setSurfaceSize] = React.useState({ width: 0, height: 0 });
  const registryRef = React.useRef(new Map<string, TaggedFabricObject>());
  const stackingOrderRef = React.useRef<string[]>([]);
  const canonicalRef = React.useRef(new Map<string, BoardFabricObject>());
  const renderedRef = React.useRef(new Map<string, BoardFabricObject>());
  const [renderedObjects, setRenderedObjects] = React.useState<readonly BoardFabricObject[]>(objects);
  const [eraserPointer, setEraserPointer] = React.useState<{ x: number; y: number } | null>(null);
  const [snapPreview, setSnapPreview] = React.useState<SnapResult | null>(null);
  const [selectionScene, setSelectionScene] = React.useState<{ bounds: { left: number; top: number; width: number; height: number }; hitPoints: Array<{ x: number; y: number }> } | null>(null);
  const objectSceneJsonRef = React.useRef(new Map<string, string>());
  const selectedObjectIdsRef = React.useRef(selectedObjectIds);
  const reconcilingSelectionRef = React.useRef(false);
  const renderFrameRef = React.useRef<number | null>(null);
  const cancelDrawingRef = React.useRef<() => void>(() => undefined);
  const refreshEraserPreviewRef = React.useRef<() => void>(() => undefined);
  const cancelTransformRef = React.useRef<() => void>(() => undefined);
  const callbacksRef = React.useRef({ onSelectionChange, onObjectTransform, onObjectsTransform, onTransformPreview, onViewportChange, onCanvasClick, onCanvasContextCommand, onCanvasDoubleClick, onObjectDoubleClick, onToolDrop, onDrawingComplete, onPanelHoverChange, onObjectReparent, onObjectHoverChange });
  const stateRef = React.useRef({ readOnly, tool, creationMode, viewport, drawingAppearance });
  callbacksRef.current = { onSelectionChange, onObjectTransform, onObjectsTransform, onTransformPreview, onViewportChange, onCanvasClick, onCanvasContextCommand, onCanvasDoubleClick, onObjectDoubleClick, onToolDrop, onDrawingComplete, onPanelHoverChange, onObjectReparent, onObjectHoverChange };
  const clearTransformPreviewRef = React.useRef<() => void>(() => undefined);
  stateRef.current = { readOnly, tool, creationMode, viewport, drawingAppearance };
  selectedObjectIdsRef.current = selectedObjectIds;
  const scheduleRender = React.useCallback(() => {
    if (renderFrameRef.current !== null) return;
    renderFrameRef.current = requestAnimationFrame(() => {
      renderFrameRef.current = null;
      canvasRef.current?.requestRenderAll();
    });
  }, []);
  const writeObjectScenes = React.useCallback((changedIds?: Iterable<string>) => {
    const host = hostRef.current;
    if (!host) return;
    const scenes = objectSceneJsonRef.current;
    const registry = registryRef.current;
    if (!changedIds) scenes.clear();
    let changed = !changedIds || host.dataset.objectScenes === undefined;
    for (const id of changedIds ?? registry.keys()) {
      const projected = registry.get(id);
      if (!projected) {
        if (scenes.delete(id)) changed = true;
        continue;
      }
      const scene = JSON.stringify(fabricObjectScene(id, projected));
      if (scenes.get(id) === scene) continue;
      scenes.set(id, scene);
      changed = true;
    }
    // Fixed-size text edits can update the canvas without changing coordinate diagnostics.
    if (changed) host.dataset.objectScenes = `[${Array.from(scenes.values()).join(",")}]`;
  }, []);

  React.useEffect(() => {
    const host = hostRef.current;
    const element = canvasElementRef.current;
    if (!host || !element) return;
    const registry = registryRef.current;
    const rendered = renderedRef.current;
    const scenes = objectSceneJsonRef.current;
    let disposed = false;
    const canvas = new Canvas(element, { ...BOARD_FABRIC_VISUAL.marquee, selection: !stateRef.current.readOnly, preserveObjectStacking: true, uniformScaling: true, fireMiddleClick: true, fireRightClick: true, stopContextMenu: true });
    canvasRef.current = canvas;
    const resize = () => {
      const dimensions = { width: host.clientWidth || 1200, height: host.clientHeight || 720 };
      canvas.setDimensions(dimensions);
      setSurfaceSize(previous => previous.width === dimensions.width && previous.height === dimensions.height ? previous : dimensions);
      canvas.requestRenderAll();
    };
    resize();
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(host);

    const selectionChanged = () => {
      if (reconcilingSelectionRef.current) return;
      const active = canvas.getActiveObject() as TaggedFabricObject | undefined;
      if (active instanceof ActiveSelection) applyActiveSelectionChrome(active);
      const id = active?.data?.boardObjectId;
      if (id) { callbacksRef.current.onSelectionChange([id], "canvas"); return; }
      const nested = active && "getObjects" in active && typeof active.getObjects === "function" ? active.getObjects() as TaggedFabricObject[] : [];
      const activeIds = new Set(nested.flatMap((object) => object.data?.boardObjectId ? [object.data.boardObjectId] : []));
      const stable = selectedObjectIdsRef.current.filter((objectId) => activeIds.delete(objectId));
      for (const object of canvas.getObjects() as TaggedFabricObject[]) if (object.data?.boardObjectId && activeIds.delete(object.data.boardObjectId)) stable.push(object.data.boardObjectId);
      callbacksRef.current.onSelectionChange(stable, "canvas");
    };
    let duplicateGesture: { ids: string[]; start: { x: number; y: number }; current: { x: number; y: number }; handled: boolean } | null = null;
    const topmostPanelAt = (point: { x: number; y: number }, excludedId: string) => {
      for (const projected of [...canvas.getObjects()].reverse() as TaggedFabricObject[]) {
        const panelId = projected.data?.boardObjectId;
        const candidate = panelId ? canonicalRef.current.get(panelId) : undefined;
        if (!panelId || panelId === excludedId || candidate?.kind !== "panel") continue;
        const { x, y, width, height, rotation } = candidate.geometry;
        const radians = -rotation * Math.PI / 180, dx = point.x - x, dy = point.y - y;
        const localX = dx * Math.cos(radians) - dy * Math.sin(radians);
        const localY = dx * Math.sin(radians) + dy * Math.cos(radians);
        if (localX >= 0 && localX <= width && localY >= 0 && localY <= height) return candidate;
      }
      return undefined;
    };
    let preparedSnap: { scene: typeof canonicalRef.current; selected: string; snap: ReturnType<typeof prepareSnapGuides> } | undefined;
    const previewSnap = (event: { target?: FabricObject; e?: Event; transform?: Pick<NonNullable<Canvas["_currentTransform"]>, "target" | "originX" | "originY"> }, mode: "move" | "scale" | "rotate" = "move") => {
      const target = event.target as TaggedFabricObject | undefined;
      if ((event.e as MouseEvent | undefined)?.altKey) { setSnapPreview(null); return; }
      const id = target?.data?.boardObjectId;
      const canonical = id ? canonicalRef.current.get(id) : undefined;
      const nested = target && !id && "getObjects" in target && typeof target.getObjects === "function" ? target.getObjects() as TaggedFabricObject[] : [];
      const nestedIds = new Set(nested.flatMap(object => object.data?.boardObjectId ? [object.data.boardObjectId] : []));
      if (!target || (!canonical && nested.length === 0) || canonical?.locked || stateRef.current.readOnly) { setSnapPreview(null); return; }
      if (mode === "rotate") {
        const targets = snapTargetsForFabricSelection([...canonicalRef.current.values()], id ? [id] : [...nestedIds]);
        const transform = event.transform ?? canvas._currentTransform;
        snapFabricRotation(target, targets, transform?.target === target ? { originX: transform.originX, originY: transform.originY } : undefined);
        setSnapPreview(null);
        canvas.requestRenderAll();
        return;
      }
      if (mode === "scale" && nested.length) {
        const uniformScale = Math.abs(target.scaleX - 1) >= Math.abs(target.scaleY - 1) ? target.scaleX : target.scaleY;
        target.set({ scaleX: uniformScale, scaleY: uniformScale });
        target.setCoords();
      }
      const moving = id ? geometryFromFabric(target) : (() => {
        const { left, top, width, height } = target.getBoundingRect();
        return { x: left, y: top, width, height, rotation: 0 };
      })();
      const scene = canonicalRef.current;
      const selectedIds = id ? [id] : [...nestedIds];
      const selected = JSON.stringify(selectedIds);
      if (preparedSnap?.scene !== scene || preparedSnap.selected !== selected) {
        preparedSnap = { scene, selected, snap: prepareSnapGuides(snapTargetsForFabricSelection([...scene.values()], selectedIds)) };
      }
      const result = preparedSnap.snap(moving, 5 / Math.max(0.05, canvas.getZoom()));
      if (mode === "scale") {
        const xAnchor = result.guides.find(guide => guide.axis === "x")?.movingAnchor;
        const yAnchor = result.guides.find(guide => guide.axis === "y")?.movingAnchor;
        const width = Math.max(1, moving.width + (xAnchor === "start" ? -result.delta.x : xAnchor === "end" ? result.delta.x : 0));
        const height = Math.max(1, moving.height + (yAnchor === "start" ? -result.delta.y : yAnchor === "end" ? result.delta.y : 0));
        if (nested.length) {
          const uniformFactor = xAnchor ? width / moving.width : yAnchor ? height / moving.height : 1;
          target.set({
            left: target.left + (xAnchor === "start" ? result.delta.x : xAnchor === "center" ? result.delta.x : 0),
            top: target.top + (yAnchor === "start" ? result.delta.y : yAnchor === "center" ? result.delta.y : 0),
            scaleX: target.scaleX * uniformFactor,
            scaleY: target.scaleY * uniformFactor,
          });
        } else target.set({
          left: target.left + (xAnchor === "start" ? result.delta.x : xAnchor === "center" ? result.delta.x : 0),
          top: target.top + (yAnchor === "start" ? result.delta.y : yAnchor === "center" ? result.delta.y : 0),
          scaleX: target.scaleX * width / moving.width,
          scaleY: target.scaleY * height / moving.height,
        });
      } else target.set({ left: target.left + result.delta.x, top: target.top + result.delta.y });
      target.setCoords();
      setSnapPreview(result.guides.length || result.measurements.length ? result : null);
      canvas.requestRenderAll();
    };
    const previewedConnectors = new Set<string>();
    const previewedMembers = new Set<TaggedFabricObject>();
    const cancelledTargets = new WeakSet<FabricObject>();
    const restoreConnectorPreviews = () => {
      for (const id of previewedConnectors) {
        const original = canonicalRef.current.get(id), existing = registryRef.current.get(id);
        if (!original || !existing) continue;
        const replacement = createFabricObject(original);
        applyCanonicalObject(replacement, original, stateRef.current.readOnly);
        replacement.data = { ...replacement.data, connectorRenderIdentity: connectorRenderIdentityFor(original) };
        const index = canvas.getObjects().indexOf(existing);
        canvas.remove(existing); canvas.add(replacement); canvas.moveObjectTo(replacement, index);
        registryRef.current.set(id, replacement);
      }
      previewedConnectors.clear();
    };
    const publishTransformPreview = (event: { target?: FabricObject }) => {
      const target = event.target as TaggedFabricObject | undefined;
      if (!target || stateRef.current.readOnly || cancelledTargets.has(target)) return;
      const members = target.data?.boardObjectId ? [target] : ("getObjects" in target && typeof target.getObjects === "function" ? target.getObjects() as TaggedFabricObject[] : []);
      target.setCoords();
      const items = members.flatMap(member => {
        const id = member.data?.boardObjectId, canonical = id ? canonicalRef.current.get(id) : undefined;
        if (!id || !canonical || canonical.locked) return [];
        previewedMembers.add(member);
        member.setCoords();
        return [{ id, geometry: members.length > 1 ? geometryFromFabricSceneTransform(member) : geometryFromFabric(member, canonical) }];
      });
      const geometries = new Map(items.map(item => [item.id, item.geometry]));
      const buildPreviewObstacles = () => [...canonicalRef.current.values()].map(item => ({
        ...item,
        kind: item.kind === "panel" ? "frame" as const : item.kind,
        geometry: geometries.get(item.id) ?? item.geometry,
      }));
      let previewObstacles: ReturnType<typeof buildPreviewObstacles> | undefined;
      for (const object of canonicalRef.current.values()) {
        const edge = object.connector;
        if (object.kind !== "connector" || !edge || !(edge.automaticPath || edge.from && geometries.has(edge.from) || edge.to && geometries.has(edge.to))) continue;
        const endpoint = (id: string | undefined, anchor: typeof edge.fromAnchor, point: { x: number; y: number }) => {
          const original = id ? canonicalRef.current.get(id) : undefined, geometry = id ? geometries.get(id) : undefined;
          if (!original || !geometry) return point;
          // Derive the canonical local offset from its already-resolved scene
          // endpoint. It must rotate with the object, rather than remain a world
          // delta when the gesture changes rotation.
          const base = localPointFromScene(original.geometry, rotatedAnchorPoint(original, anchor));
          const attached = localPointFromScene(original.geometry, point);
          return rotatedAnchorPoint({ geometry }, anchor, { x: attached.x - base.x, y: attached.y - base.y });
        };
        const start = endpoint(edge.from, edge.fromAnchor, edge.start), end = endpoint(edge.to, edge.toAnchor, edge.end);
        previewObstacles ??= buildPreviewObstacles();
        const preview = { ...object, geometry: { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), width: Math.max(1, Math.abs(end.x-start.x)), height: Math.max(1, Math.abs(end.y-start.y)), rotation: 0 }, connector: { ...edge, start, end, automaticPath: automaticConnectorRoute({ start, end, type: edge.type, route: edge.route, fromAnchor: edge.fromAnchor, toAnchor: edge.toAnchor }, previewObstacles, edge.from, edge.to, Boolean(edge.fromOffset), Boolean(edge.toOffset)) } };
        const existing = registryRef.current.get(object.id);
        if (!existing || JSON.stringify(preview.connector) === JSON.stringify(edge) && !previewedConnectors.has(object.id)) continue;
        const replacement = createFabricObject(preview);
        applyCanonicalObject(replacement, preview, stateRef.current.readOnly);
        replacement.data = { ...replacement.data, connectorRenderIdentity: connectorRenderIdentityFor(object) };
        const index = canvas.getObjects().indexOf(existing);
        canvas.remove(existing); canvas.add(replacement); canvas.moveObjectTo(replacement, index);
        registryRef.current.set(object.id, replacement); previewedConnectors.add(object.id);
      }
      callbacksRef.current.onTransformPreview?.(items);
      updatePreviewScenes(members, [...geometries.keys(), ...previewedConnectors]);
      canvas.requestRenderAll();
    };
    const changedPreviewSceneIds = new Set<string>();
    let previewSceneFrame: number | null = null;
    const clearPreviewSceneFrame = () => {
      if (previewSceneFrame !== null) cancelAnimationFrame(previewSceneFrame);
      previewSceneFrame = null;
      changedPreviewSceneIds.clear();
    };
    const updatePreviewScenes = (members: TaggedFabricObject[] = [], changedIds?: Iterable<string>) => {
      if (changedIds) {
        for (const id of changedIds) changedPreviewSceneIds.add(id);
        if (previewSceneFrame === null) previewSceneFrame = requestAnimationFrame(() => {
          previewSceneFrame = null;
          writeObjectScenes(changedPreviewSceneIds);
          changedPreviewSceneIds.clear();
        });
      } else {
        clearPreviewSceneFrame();
        writeObjectScenes();
      }
      const active = canvas.getActiveObject();
      if (active && members.length > 1) setSelectionScene({ bounds: active.getBoundingRect(), hitPoints: members.map(member => { const box = member.getBoundingRect(); return { x: box.left + box.width / 2, y: box.top + box.height / 2 }; }) });
    };
    const clearTransformPreview = () => {
      restoreConnectorPreviews();
      callbacksRef.current.onTransformPreview?.([]);
      updatePreviewScenes();
      canvas.requestRenderAll();
    };
    clearTransformPreviewRef.current = clearTransformPreview;
    const transformCompleted = (event: { target?: FabricObject; action?: string; transform?: {action?: string} }) => {
      clearTransformPreview();
      setSnapPreview(null);
      const target = event.target as TaggedFabricObject | undefined;
      if (!target) return;
      if (cancelledTargets.has(target)) return;
      previewedMembers.clear();
      const capturedDuplicate = duplicateGesture && !duplicateGesture.handled ? duplicateGesture : null;
      const capturedMembers = capturedDuplicate?.ids.flatMap((id) => { const member = registryRef.current.get(id); return member ? [member] : []; });
      const members = capturedMembers?.length ? capturedMembers : target.data?.boardObjectId ? [target] : ("getObjects" in target && typeof target.getObjects === "function" ? target.getObjects() as TaggedFabricObject[] : []);
      const canonicals = members.flatMap((member) => { const id = member.data?.boardObjectId; const canonical = id ? canonicalRef.current.get(id) : undefined; return id && canonical ? [{ id, member, canonical }] : []; });
      if (!canonicals.length) return;
      const movableCanonicals = canonicals.filter(({ canonical }) => !canonical.locked && canonical.kind !== "placeholder");
      if (stateRef.current.readOnly || !movableCanonicals.length) {
        withCanonicalProjectionBatch(members, () => {
          for (const { member, canonical } of canonicals) applyCanonicalObject(member, canonical, true);
        });
        writeObjectScenes(canonicals.map(({id}) => id));
        canvas.requestRenderAll();
        return;
      }
      const fixedCanonicals = canonicals.filter(({ canonical }) => canonical.locked || canonical.kind === "placeholder");
      if (fixedCanonicals.length) {
        withCanonicalProjectionBatch(fixedCanonicals.map(({ member }) => member), () => {
          for (const { member, canonical } of fixedCanonicals) applyCanonicalObject(member, canonical, true);
        });
        writeObjectScenes(fixedCanonicals.map(({id}) => id));
      }
      const duplicateOffset = capturedDuplicate ? { x: capturedDuplicate.current.x - capturedDuplicate.start.x, y: capturedDuplicate.current.y - capturedDuplicate.start.y } : null;
      const transforms = movableCanonicals.map(({ id, member, canonical }) => {
        if (duplicateOffset) return { id, geometry: { ...canonical.geometry, x: canonical.geometry.x + duplicateOffset.x, y: canonical.geometry.y + duplicateOffset.y }, parentId: canonical.parentId ?? null };
        const bounds = members.length > 1 ? geometryFromFabricSceneTransform(member) : geometryFromFabric(member, canonical);
        const center = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
        const parent = topmostPanelAt(center, id);
        const currentPanel = canonical.parentId ? canonicalRef.current.get(canonical.parentId) : undefined;
        const retainedParent = currentPanel?.kind === "panel" && (currentPanel.panel?.autoExpand || currentPanel.panel?.clipContent) ? currentPanel.id : null;
        return { id, geometry: bounds, parentId: canonical.kind === "group" || canonical.kind === "connector" ? canonical.parentId ?? null : parent?.id ?? retainedParent };
      });
      const restoreCanonicalGeometry = () => {
        if (disposed) return;
        const connectors = [...previewedConnectors];
        restoreConnectorPreviews();
        // A delayed result must never mutate a replacement projection. When the
        // object still exists, restore the latest canonical revision so remote
        // updates that arrived while the command was pending are preserved.
        withCanonicalProjectionBatch(canonicals.map(({ member }) => member), () => {
          for (const { id, member } of canonicals) {
            if (registryRef.current.get(id) !== member) continue;
            const latestCanonical = canonicalRef.current.get(id);
            if (latestCanonical) applyCanonicalObject(member, latestCanonical, stateRef.current.readOnly);
          }
        });
        writeObjectScenes([...canonicals.map(({id}) => id), ...connectors]);
        canvas.requestRenderAll();
      };
      try {
        const action = event.action ?? event.transform?.action ?? canvas._currentTransform?.action ?? "drag";
        const duplicate = action === "drag" && (Boolean((event as { e?: MouseEvent }).e?.altKey) || Boolean(capturedDuplicate));
        if (capturedDuplicate) capturedDuplicate.handled = true;
        const accepted = callbacksRef.current.onObjectsTransform
          ? callbacksRef.current.onObjectsTransform(transforms, { duplicate })
          : callbacksRef.current.onObjectTransform(transforms[0]!.id, transforms[0]!.geometry);
        const commitLegacyParent = () => {
          if (callbacksRef.current.onObjectsTransform) return;
          for (const item of transforms) {
            const canonical = canonicalRef.current.get(item.id);
            if (canonical && item.parentId !== (canonical.parentId ?? null)) callbacksRef.current.onObjectReparent?.(item.id, item.parentId ?? null);
          }
        };
        if (typeof accepted === "boolean") {
          if (!accepted || duplicate) restoreCanonicalGeometry();
          if (accepted && !duplicate) commitLegacyParent();
          callbacksRef.current.onPanelHoverChange?.(null);
          return;
        }
        void accepted.then((resolved) => {
          if (!resolved || duplicate) restoreCanonicalGeometry();
          if (resolved && !duplicate) commitLegacyParent();
          callbacksRef.current.onPanelHoverChange?.(null);
        }, () => { restoreCanonicalGeometry(); callbacksRef.current.onPanelHoverChange?.(null); });
      } catch {
        restoreCanonicalGeometry();
        callbacksRef.current.onPanelHoverChange?.(null);
      }
    };
    const moving = (event: { target?: FabricObject }) => {
      const target = event.target as TaggedFabricObject | undefined;
      const id = target?.data?.boardObjectId;
      if (!target || !id) return;
      const canonical = canonicalRef.current.get(id);
      if (!canonical || canonical.kind === "group" || canonical.kind === "connector") return;
      const bounds = geometryFromFabric(target), center = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
      const parent = topmostPanelAt(center, id);
      callbacksRef.current.onPanelHoverChange?.(parent?.id ?? null);
    };
    let panning = false;
    let last: FabricInput | null = null;
    let activeInput: string | null = null;
    let panStart: typeof canvas.viewportTransform | null = null;
    let edgeEvent: TPointerEventInfo["e"] | null = null;
    const edgePan = createBoardEdgePan({
      request: callback => requestAnimationFrame(callback), cancel: id => cancelAnimationFrame(id),
      bounds: () => canvas.upperCanvasEl.getBoundingClientRect(),
      active: () => Boolean(activeInput && edgeEvent && !stateRef.current.readOnly && stateRef.current.tool === "select" && !stateRef.current.creationMode && canvas._currentTransform?.action === "drag" && !canvas._currentTransform.target.lockMovementX && !canvas._currentTransform.target.lockMovementY),
      pan: delta => {
        const transform = canvas._currentTransform, input = edgeEvent && readFabricInput(edgeEvent, activeInput);
        if (!transform || !input || !edgeEvent) return;
        const viewport = [...canvas.viewportTransform]; viewport[4]! += delta.x; viewport[5]! += delta.y;
        canvas.setViewportTransform(viewport as typeof canvas.viewportTransform);
        const bounds = canvas.upperCanvasEl.getBoundingClientRect();
        const cssPointer = new Point((input.x-bounds.left)*canvas.getWidth()/bounds.width,(input.y-bounds.top)*canvas.getHeight()/bounds.height);
        const scenePointer = util.transformPoint(cssPointer, util.invertTransform(canvas.viewportTransform));
        const localPointer = transform.target.group ? util.sendPointToPlane(scenePointer, undefined, transform.target.group.calcTransformMatrix()) : scenePointer;
        canvas._performTransformAction(edgeEvent, transform, localPointer);
        canvas.requestRenderAll();
        callbacksRef.current.onViewportChange({ ...stateRef.current.viewport, zoom: canvas.getZoom(), panX: viewport[4]!, panY: viewport[5]! }, "pan");
      },
    });
    let penSample: FabricInput | null = null;
    let drawing: { tool: DrawingTool; appearance: BoardDrawingToolStyle; points: Array<{ x: number; y: number; pressure: number }> } | null = null;
    let drawingPreview: TaggedFabricObject[] = [];
    let drawingPreviewSegments = 0;
    let drawingPreviewFrame: number | null = null;
    const erasedPreviewIds = new Set<string>();
    const exposeDrawingPreviewCount = () => { host.dataset.drawingPreviewSegments = String(drawingPreviewSegments); };
    const clearDrawingPreview = () => {
      if (!drawingPreview.length && !erasedPreviewIds.size) return;
      for (const id of erasedPreviewIds) {
        const canonical = canonicalRef.current.get(id);
        registryRef.current.get(id)?.set({ visible: Boolean(canonical && !canonical.hidden) });
      }
      erasedPreviewIds.clear();
      for (const segment of drawingPreview) canvas.remove(segment);
      drawingPreview = [];
      drawingPreviewSegments = 0;
      exposeDrawingPreviewCount();
      canvas.requestRenderAll();
    };
    const refreshEraserPreview = () => {
      if (!drawing || drawing.tool !== "eraser") return;
      clearDrawingPreview();
      const stroke = { id: "local-eraser-preview", tool: "eraser" as const, ...drawing.appearance, points: drawing.points };
      const ids = drawingEraserTargets(canonicalRef.current.values(), stroke.points, stroke.width);
      for (const id of ids) {
        const canonical = canonicalRef.current.get(id), original = registryRef.current.get(id);
        if (!canonical || !original || canonical.locked || canonical.boardContent?.type !== "drawing") continue;
        const existing = canonical.boardContent.strokes;
        const draft = worldStrokeToDrawingSpace(canonical.geometry, existing, { ...stroke, erases: eraserTargetStrokeIds(canonical.geometry, existing, stroke) });
        let local;
        try { local = fitDrawingStrokeToExtensionBudget(existing, draft); }
        catch { continue; } // Full drawings reject the same append at commit; retain canonical ink.
        let preview: TaggedFabricObject;
        try { preview = createFabricObject({ ...canonical, geometry: geometryForAppendedDrawingStroke(canonical.geometry, existing, local), boardContent: { ...canonical.boardContent, strokes: [...existing, local] } }); }
        catch { continue; } // A concurrent canonical limit must not strand hidden ink.
        preview.data = { drawingPreview: true };
        preview.set({ selectable: false, evented: false, clipPath: original.clipPath });
        const index = canvas.getObjects().indexOf(original);
        original.set({ visible: false });
        erasedPreviewIds.add(id);
        drawingPreview.push(preview);
        canvas.add(preview);
        canvas.moveObjectTo(preview, index + 1);
      }
      drawingPreviewSegments = Math.max(0, drawing.points.length - 1);
      exposeDrawingPreviewCount();
      canvas.requestRenderAll();
    };
    refreshEraserPreviewRef.current = refreshEraserPreview;
    const paintDrawingPreview = () => {
      drawingPreviewFrame = null;
      if (!drawing || drawing.tool === "eraser") return;
      const style = drawing.appearance;
      const preview = new Path(drawingStrokePath(drawing.points, style.width), {
        fill: style.color, stroke: undefined, strokeWidth: 0, opacity: style.opacity, fillRule: "nonzero", selectable: false, evented: false,
      }) as TaggedFabricObject;
      preview.data = { drawingPreview: true };
      for (const previous of drawingPreview) canvas.remove(previous);
      drawingPreview = [preview];
      drawingPreviewSegments = drawing.points.length - 1;
      canvas.add(preview);
      exposeDrawingPreviewCount();
      // Already inside the display frame. Render now so the deferred rebuild
      // does not delay visible ink by a second requestAnimationFrame.
      canvas.renderAll();
    };
    const cancelDrawing = () => {
      if (drawingPreviewFrame !== null) cancelAnimationFrame(drawingPreviewFrame);
      drawingPreviewFrame = null;
      drawing = null;
      clearDrawingPreview();
    };
    cancelDrawingRef.current = cancelDrawing;
    const activeDrawingTool = (): DrawingTool => stateRef.current.tool === "erase" ? "eraser" : stateRef.current.tool.replace("draw-", "") as DrawingTool;
    const activeDrawingAppearance = (drawingTool: DrawingTool): BoardDrawingToolStyle => {
      const fallback = drawingToolStyle(drawingTool);
      const selected = drawingTool === "eraser" ? fallback : stateRef.current.drawingAppearance ?? fallback;
      return {
        color: typeof selected.color === "string" && selected.color.trim() ? selected.color : fallback.color,
        width: Number.isFinite(selected.width) ? Math.min(64, Math.max(.5, selected.width)) : fallback.width,
        opacity: Number.isFinite(selected.opacity) ? Math.min(1, Math.max(.05, selected.opacity)) : fallback.opacity,
      };
    };
    // Fabric may emit compatibility MouseEvents for a native pen. Capture the
    // matching native sample without registering a second drawing gesture.
    const observePen = (event: PointerEvent) => {
      if (event.pointerType === "pen" && event.isPrimary && (activeInput || host.contains(event.target as Node))) penSample = readFabricInput(event);
      else if (event.type === "pointerdown") penSample = null;
    };
    const pressureOf = (input: FabricInput) => input.id === "mouse" && penSample && penSample.x === input.x && penSample.y === input.y ? penSample.pressure : input.pressure;
    const cancelInput = (restorePan = true) => {
      edgePan.stop(); edgeEvent = null;
      setSnapPreview(null);
      if (restorePan && panning && panStart) {
        canvas.setViewportTransform(panStart);
        callbacksRef.current.onViewportChange({ ...stateRef.current.viewport, zoom: canvas.getZoom(), panX: panStart[4], panY: panStart[5] }, "pan");
        canvas.requestRenderAll();
      }
      panning = false;
      const activeTarget = canvas._currentTransform?.target ?? canvas.getActiveObject();
      if (activeTarget && previewedMembers.size) cancelledTargets.add(activeTarget);
      withCanonicalProjectionBatch(previewedMembers, () => {
        for (const member of previewedMembers) {
          cancelledTargets.add(member);
          const id = member.data?.boardObjectId;
          const canonical = id ? canonicalRef.current.get(id) : undefined;
          if (canonical && registryRef.current.get(id!) === member) applyCanonicalObject(member, canonical, stateRef.current.readOnly);
        }
      });
      previewedMembers.clear();
      canvas._currentTransform = null;
      restoreConnectorPreviews();
      callbacksRef.current.onTransformPreview?.([]);
      updatePreviewScenes();
      cancelDrawing();
      duplicateGesture = null;
      activeInput = null;
      last = null;
      panStart = null;
      penSample = null;
    };
    // A cancelled transform must discard both its command and its local projection.
    const abortNativeInput = (event: Event, restorePan = true) => {
      const target = canvas._currentTransform?.target as TaggedFabricObject | undefined;
      const ids = new Set([...selectedObjectIdsRef.current, ...(target?.data?.boardObjectId ? [target.data.boardObjectId] : [])]);
      clearTransformPreview();
      cancelInput(restorePan);
      canvas._currentTransform = null;
      if (event.type.startsWith("touch")) finishCancelledFabricTouch(canvas,event as TouchEvent);
      if (target) {
        canvas.discardActiveObject();
        withCanonicalProjectionBatch([...ids].flatMap(id => {const member=registry.get(id);return member?[member]:[];}),()=>{
          for (const id of ids) {const canonical=canonicalRef.current.get(id),member=registry.get(id);if(canonical&&member)applyCanonicalObject(member,canonical,stateRef.current.readOnly);}
        });
        writeObjectScenes(ids);
        canvas.requestRenderAll();
      }
    };
    const nativeCancel = (event: Event) => {
      if (activeInput && (readFabricInput(event as TouchEvent | PointerEvent, activeInput) || (event.type === "pointercancel" && activeInput === "mouse" && (event as PointerEvent).isPrimary !== false && ((event as PointerEvent).pointerType === "mouse" || penSample?.id === `pointer:${(event as PointerEvent).pointerId}`)))) {
        abortNativeInput(event);
      }
    };
    let pinch: BoardPinchSession | null = null;
    let suppressTouch = false;
    const nativePinch = (event: TouchEvent) => {
      const inside = host.contains(event.target as Node);
      if (!suppressTouch && !(event.type === "touchstart" && event.touches.length === 2 && inside && Array.from(event.touches).every(t => !t.target || host.contains(t.target as Node)))) return;
      if (event.cancelable) event.preventDefault();
      event.stopImmediatePropagation();
      const rect = (canvas.upperCanvasEl ?? element).getBoundingClientRect();
      const points = Array.from(event.touches).map(t => ({pointerId:t.identifier,x:t.clientX-rect.left,y:t.clientY-rect.top}));
      if (!suppressTouch) {
        const transform = canvas.viewportTransform;
        const viewport = {zoom:canvas.getZoom(),panX:transform[4],panY:transform[5]};
        // Two fingers own viewport navigation; stop pending single-pointer edits.
        // Discard any local Fabric projection before its native end event can commit.
        abortNativeInput(event,false);
        pinch = beginBoardPinch(points,viewport);
        suppressTouch = true;
      } else if (event.type === "touchmove") {
        const update = updateBoardPinch(pinch,points);
        pinch = update?.session ?? null;
        if (update) {
          const {zoom,panX,panY} = update.viewport;
          canvas.setViewportTransform([zoom,0,0,zoom,panX,panY]);
          callbacksRef.current.onViewportChange({...stateRef.current.viewport,zoom,panX,panY},"pan");
        }
      } else if (event.type === "touchend" || event.type === "touchcancel" || points.length !== 2) pinch = null;
      // Remaining fingers cannot resume a stale single-finger gesture.
      if (event.touches.length === 0) {pinch = null;suppressTouch = false;}
    };
    const inputDocument = element.ownerDocument;
    const inputWindow = inputDocument.defaultView;
    const cancelOnBlur = () => abortNativeInput(new Event("blur"));
    const cancelOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") abortNativeInput(event); };
    cancelTransformRef.current = cancelOnBlur;
    inputWindow?.addEventListener("blur", cancelOnBlur);
    inputDocument.addEventListener("keydown", cancelOnEscape, true);
    // Capture auxiliary mouse navigation before Fabric can start a selection or
    // transform. Document listeners finish the drag even outside the canvas.
    let auxiliaryPan: { origin: FabricInput; start: typeof canvas.viewportTransform; button: number; dragged: boolean } | null = null;
    const auxiliaryMouse = (event: MouseEvent) => {
      if (event.type === "mousedown") {
        if (auxiliaryPan || !host.contains(event.target as Node) || !(event.target instanceof HTMLCanvasElement) || ![1, 2].includes(event.button)) return;
        const input = readFabricInput({ clientX: event.clientX, clientY: event.clientY });
        if (!input) return;
        abortNativeInput(event);
        auxiliaryPan = { origin: input, start: [...canvas.viewportTransform], button: event.button, dragged: false };
      } else if (!auxiliaryPan) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const input = readFabricInput({ clientX: event.clientX, clientY: event.clientY });
      if (!input || !auxiliaryPan) return;
      if (auxiliaryPan.button === 2 && callbacksRef.current.onCanvasContextCommand) {
        auxiliaryPan.dragged ||= Math.hypot(input.x - auxiliaryPan.origin.x, input.y - auxiliaryPan.origin.y) >= 4;
        if (!auxiliaryPan.dragged) {
          if (event.type !== "mouseup" || event.button !== 2) return;
          auxiliaryPan = null;
          if (!(event.target instanceof HTMLCanvasElement) || !host.contains(event.target)) return;
          const point = canvas.getScenePoint(event);
          const projected = canvas.getObjects() as TaggedFabricObject[];
          // Read-only and placement modes disable Fabric pointer events for transforms.
          // They still expose visible objects for inspecting the context commands.
          const target = stateRef.current.readOnly || stateRef.current.creationMode || stateRef.current.tool !== "select"
            ? projected.slice().reverse().find(object => object.visible && object.data?.boardObjectId && object.containsPoint(point))
            : canvas.searchPossibleTargets(projected, point).target as TaggedFabricObject | undefined;
          callbacksRef.current.onCanvasContextCommand(target?.data?.boardObjectId ?? null, { x: input.x, y: input.y }, host);
          return;
        }
      }
      const transform = panFabricViewport(auxiliaryPan.start, auxiliaryPan.origin, input);
      if (transform) canvas.setViewportTransform(transform as typeof canvas.viewportTransform);
      if (event.type === "mouseup" && event.button === auxiliaryPan.button) {
        auxiliaryPan = null;
        const transform = canvas.viewportTransform;
        callbacksRef.current.onViewportChange({ ...stateRef.current.viewport, zoom: canvas.getZoom(), panX: transform[4], panY: transform[5] }, "pan");
      }
      canvas.requestRenderAll();
    };
    const cancelAuxiliaryPan = () => {
      if (!auxiliaryPan) return;
      const initial=auxiliaryPan.start;
      canvas.setViewportTransform(initial);
      auxiliaryPan = null;
      canvas.requestRenderAll();
    };
    const cancelAuxiliaryPointer = (event: PointerEvent) => { if (event.isPrimary !== false && event.pointerType === "mouse") cancelAuxiliaryPan(); };
    const cancelAuxiliaryKey = (event: KeyboardEvent) => { if (event.key === "Escape") cancelAuxiliaryPan(); };
    const preventAuxiliaryMenu = (event: MouseEvent) => { if (event.target instanceof HTMLCanvasElement && host.contains(event.target)) event.preventDefault(); };
    for (const type of ["mousedown", "mousemove", "mouseup"] as const) inputDocument.addEventListener(type, auxiliaryMouse, true);
    inputDocument.addEventListener("contextmenu", preventAuxiliaryMenu);
    inputDocument.addEventListener("keydown", cancelAuxiliaryKey, true);
    inputDocument.addEventListener("pointercancel", cancelAuxiliaryPointer, true);
    inputDocument.defaultView?.addEventListener("blur", cancelAuxiliaryPan);
    for (const type of ["touchstart","touchmove","touchend","touchcancel"] as const) inputDocument.addEventListener(type,nativePinch,{capture:true,passive:false});
    inputDocument.addEventListener("pointerdown", observePen, true);
    inputDocument.addEventListener("pointermove", observePen, true);
    inputDocument.addEventListener("touchcancel", nativeCancel, true);
    inputDocument.addEventListener("pointercancel", nativeCancel, true);
    const pointerDown = (event: TPointerEventInfo) => {
      if (activeInput || suppressTouch) return;
      const navigationButton = "button" in event.e && (event.e.button === 1 || event.e.button === 2);
      const input = readFabricInput(event.e, null, navigationButton);
      if (!input) return;
      const downTarget = event.target;
      if (downTarget) cancelledTargets.delete(downTarget);
      if (navigationButton) {
        event.e.preventDefault();
        panning = true; panStart = [...canvas.viewportTransform]; last = input; activeInput = input.id;
        canvas._currentTransform = null;
        return;
      }
      const point = canvas.getScenePoint(event.e);
      if (![point.x, point.y].every(Number.isFinite)) return;
      if (stateRef.current.creationMode && stateRef.current.tool === "select" && !stateRef.current.readOnly) {
        canvas._currentTransform = null;
        callbacksRef.current.onCanvasClick?.({ x: point.x, y: point.y });
        return;
      }
      activeInput = input.id;
      edgeEvent = event.e; edgePan.update(input);
      const ids = selectedObjectIdsRef.current.filter((id) => { const canonical = canonicalRef.current.get(id); return canonical && !canonical.locked && canonical.kind !== "placeholder"; });
      duplicateGesture = (canvas._currentTransform?.action ?? "drag") === "drag" && (event.e as MouseEvent).altKey && ids.length ? { ids, start: { x: point.x, y: point.y }, current: { x: point.x, y: point.y }, handled: false } : null;
      if ((stateRef.current.tool.startsWith("draw-") || stateRef.current.tool === "erase") && !stateRef.current.readOnly) {
        const pointer = canvas.getScenePoint(event.e);
        cancelDrawing();
        const drawingTool = activeDrawingTool();
        drawing = { tool: drawingTool, appearance: activeDrawingAppearance(drawingTool), points: [{ x: pointer.x, y: pointer.y, pressure: pressureOf(input) }] };
        return;
      }
      if (stateRef.current.tool === "select" && !stateRef.current.readOnly && !event.target) {
        const pointer = canvas.getScenePoint(event.e);
        callbacksRef.current.onCanvasClick?.({ x: pointer.x, y: pointer.y });
      }
      if (stateRef.current.tool !== "hand") return;
      canvas._currentTransform = null;
      panning = true;
      panStart = [...canvas.viewportTransform];
      last = input;
    };
    const doubleClick = (event: TPointerEventInfo) => {
      const target = event.target as TaggedFabricObject | undefined;
      const id = target?.data?.boardObjectId;
      if (id) callbacksRef.current.onObjectDoubleClick?.(id);
      else {
        const pointer = canvas.getScenePoint(event.e);
        callbacksRef.current.onCanvasDoubleClick?.({ x: pointer.x, y: pointer.y });
      }
    };
    const pointerMove = (event: TPointerEventInfo) => {
      if (!activeInput) return;
      const input = readFabricInput(event.e, activeInput);
      if (!input) return;
      edgeEvent = event.e; edgePan.update(input);
      const scene = canvas.getScenePoint(event.e);
      if (![scene.x, scene.y].every(Number.isFinite)) return;
      if (duplicateGesture && !duplicateGesture.handled) { const point = canvas.getScenePoint(event.e); duplicateGesture.current = { x: point.x, y: point.y }; }
      if (drawing) {
        const pointer = canvas.getScenePoint(event.e);
        const next = { x: pointer.x, y: pointer.y, pressure: pressureOf(input) };
        drawing.points.push(next);
        if (drawing.tool === "eraser") { refreshEraserPreview(); return; }
        // Keep every canonical sample and rebuild the disposable preview once
        // at the display cadence, rather than parsing a path for every input.
        if (drawingPreviewFrame === null) drawingPreviewFrame = requestAnimationFrame(paintDrawingPreview);
        return;
      }
      if (!panning) return;
      if (!last) return;
      const transform = panFabricViewport(canvas.viewportTransform, last, input);
      if (!transform) { cancelInput(); return; }
      last = input;
      canvas.setViewportTransform(transform as typeof canvas.viewportTransform);
      callbacksRef.current.onViewportChange({ ...stateRef.current.viewport, zoom: canvas.getZoom(), panX: transform[4]!, panY: transform[5]! }, "pan");
    };
    const pointerUp = (event: TPointerEventInfo) => {
      edgePan.stop(); edgeEvent = null;
      if (!activeInput || !readFabricInput(event.e, activeInput)) return;
      if (event.e.type === "touchcancel" || event.e.type === "pointercancel") { cancelInput(); return; }
      const scene = canvas.getScenePoint(event.e);
      if (![scene.x, scene.y].every(Number.isFinite)) { cancelInput(); return; }
      setSnapPreview(null);
      activeInput = null;
      last = null;
      panStart = null;
      if (duplicateGesture && !duplicateGesture.handled) {
        const gesture = duplicateGesture;
        const point = canvas.getScenePoint(event.e);
        gesture.current = { x: point.x, y: point.y };
        const offset = { x: gesture.current.x - gesture.start.x, y: gesture.current.y - gesture.start.y };
        if (Math.abs(offset.x) > .5 || Math.abs(offset.y) > .5) {
          const transforms = gesture.ids.flatMap((id) => {
            const canonical = canonicalRef.current.get(id);
            return canonical ? [{ id, geometry: { ...canonical.geometry, x: canonical.geometry.x + offset.x, y: canonical.geometry.y + offset.y }, parentId: canonical.parentId ?? null }] : [];
          });
          gesture.handled = true;
          try { callbacksRef.current.onObjectsTransform?.(transforms, { duplicate: true }); }
          catch { /* The canonical editor reports the rejected operation; the projection is restored below. */ }
          finally {
            withCanonicalProjectionBatch(gesture.ids.flatMap((id) => { const member = registryRef.current.get(id); return member ? [member] : []; }), () => {
              for (const id of gesture.ids) { const canonical = canonicalRef.current.get(id), member = registryRef.current.get(id); if (canonical && member) applyCanonicalObject(member, canonical, stateRef.current.readOnly); }
            });
            writeObjectScenes(gesture.ids);
            canvas.requestRenderAll();
          }
        }
      }
      duplicateGesture = null;
      if (drawing) {
        const completed = drawing;
        cancelDrawing();
        if (completed.points.length > 1) callbacksRef.current.onDrawingComplete?.({ tool: completed.tool, appearance: completed.appearance, points: completed.points, ...(completed.tool === "eraser" ? { targetObjectIds: drawingEraserTargets(canonicalRef.current.values(), completed.points, completed.appearance.width) } : {}) });
        return;
      }
      if (!panning) return;
      panning = false;
      const transform = canvas.viewportTransform;
      if (![...transform, canvas.getZoom()].every(Number.isFinite)) return;
      callbacksRef.current.onViewportChange({ ...stateRef.current.viewport, zoom: canvas.getZoom(), panX: transform[4], panY: transform[5] }, "pan");
    };
    const wheel = (event: TPointerEventInfo<WheelEvent>) => {
      event.e.preventDefault();
      event.e.stopPropagation();
      const delta = boardWheelDelta(event.e, canvas.getHeight());
      if (!delta) return;
      const nextZoom = delta.zoom ? clampBoardZoom(canvas.getZoom() * Math.pow(event.e.ctrlKey ? 0.99 : 0.998, delta.y)) : canvas.getZoom();
      if (delta.zoom) {
        const bounds = canvas.upperCanvasEl.getBoundingClientRect();
        canvas.zoomToPoint(new Point(event.e.clientX - bounds.left, event.e.clientY - bounds.top), nextZoom);
      } else {
        const transform = [...canvas.viewportTransform];
        transform[4]! -= delta.x; transform[5]! -= delta.y;
        canvas.setViewportTransform(transform as typeof canvas.viewportTransform);
      }
      const transform = canvas.viewportTransform;
      callbacksRef.current.onViewportChange({ ...stateRef.current.viewport, zoom: nextZoom, panX: transform[4], panY: transform[5] }, delta.zoom ? "wheel" : "pan");
    };
    canvas.on("selection:created", selectionChanged);
    canvas.on("selection:updated", selectionChanged);
    canvas.on("selection:cleared", selectionChanged);
    canvas.on("object:modified", transformCompleted);
    canvas.on("object:moving", event => { moving(event); previewSnap(event, "move"); publishTransformPreview(event); });
    canvas.on("object:scaling", event => { previewSnap(event, "scale"); publishTransformPreview(event); });
    canvas.on("object:rotating", event => { previewSnap(event, "rotate"); publishTransformPreview(event); });
    canvas.on("mouse:down", pointerDown);
    canvas.on("mouse:move", pointerMove);
    canvas.on("mouse:up", pointerUp);
    let gestureBaseZoom: number | null = null;
    const onGestureStart = (event: Event) => {
      event.preventDefault();
      gestureBaseZoom = canvas.getZoom();
    };
    const onGestureChange = (event: Event) => {
      event.preventDefault();
      if (gestureBaseZoom === null) gestureBaseZoom = canvas.getZoom();
      const ge = event as Event & { scale?: number; clientX?: number; clientY?: number };
      const scale = typeof ge.scale === "number" && Number.isFinite(ge.scale) && ge.scale > 0 ? ge.scale : 1;
      const nextZoom = clampBoardZoom(gestureBaseZoom * scale);
      const bounds = canvas.upperCanvasEl.getBoundingClientRect();
      const px = typeof ge.clientX === "number" ? ge.clientX - bounds.left : bounds.width / 2;
      const py = typeof ge.clientY === "number" ? ge.clientY - bounds.top : bounds.height / 2;
      canvas.zoomToPoint(new Point(px, py), nextZoom);
      const transform = canvas.viewportTransform;
      callbacksRef.current.onViewportChange({ ...stateRef.current.viewport, zoom: nextZoom, panX: transform[4], panY: transform[5] }, "wheel");
    };
    const onGestureEnd = () => {
      gestureBaseZoom = null;
    };
    host.addEventListener("gesturestart", onGestureStart, { passive: false });
    host.addEventListener("gesturechange", onGestureChange, { passive: false });
    host.addEventListener("gestureend", onGestureEnd);
    canvas.on("mouse:wheel", wheel);
    canvas.on("mouse:dblclick", doubleClick);
    canvas.on("mouse:over", (event) => callbacksRef.current.onObjectHoverChange?.((event.target as TaggedFabricObject | undefined)?.data?.boardObjectId ?? null));
    canvas.on("mouse:out", () => callbacksRef.current.onObjectHoverChange?.(null));
    return () => {
      disposed = true;
      clearPreviewSceneFrame();
      if (drawingPreviewFrame !== null) cancelAnimationFrame(drawingPreviewFrame);
      edgePan.dispose(); edgeEvent = null;
      for (const type of ["mousedown", "mousemove", "mouseup"] as const) inputDocument.removeEventListener(type, auxiliaryMouse, true);
      inputDocument.removeEventListener("contextmenu", preventAuxiliaryMenu);
      inputDocument.removeEventListener("keydown", cancelAuxiliaryKey, true);
      inputDocument.removeEventListener("pointercancel", cancelAuxiliaryPointer, true);
      inputDocument.defaultView?.removeEventListener("blur", cancelAuxiliaryPan);
      clearTransformPreviewRef.current = () => undefined;
      cancelDrawingRef.current = () => undefined;
      cancelTransformRef.current = () => undefined;
      inputWindow?.removeEventListener("blur", cancelOnBlur);
      inputDocument.removeEventListener("keydown", cancelOnEscape, true);
      for (const type of ["touchstart","touchmove","touchend","touchcancel"] as const) inputDocument.removeEventListener(type,nativePinch,true);
      inputDocument.removeEventListener("pointerdown", observePen, true);
      inputDocument.removeEventListener("pointermove", observePen, true);
      inputDocument.removeEventListener("touchcancel", nativeCancel, true);
      inputDocument.removeEventListener("pointercancel", nativeCancel, true);
      host.removeEventListener("gesturestart", onGestureStart);
      host.removeEventListener("gesturechange", onGestureChange);
      host.removeEventListener("gestureend", onGestureEnd);
      resizeObserver.disconnect();
      canvas.dispose();
      canvasRef.current = null;
      registry.clear();
      rendered.clear();
      scenes.clear();
      delete host.dataset.objectScenes;
      stackingOrderRef.current = [];
      if (renderFrameRef.current !== null) cancelAnimationFrame(renderFrameRef.current);
      renderFrameRef.current = null;
    };
  }, [writeObjectScenes]);

  React.useEffect(() => {
    const canvas = canvasRef.current, fonts = document.fonts;
    if (!canvas || !fonts) return;
    const refresh = () => {
      cache.clearFontCache();
      for (const [id, projected] of registryRef.current) {
        const canonical = canonicalRef.current.get(id);
        if (canonical?.kind === "sticky") applyCanonicalObject(projected, canonical, stateRef.current.readOnly);
      }
      writeObjectScenes();
      canvas.requestRenderAll();
    };
    return watchStickyFontLayouts(fonts, canvas, refresh);
  }, [writeObjectScenes]);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const wasReconcilingSelection = reconcilingSelectionRef.current;
    const changedScenes = new Set<string>();
    reconcilingSelectionRef.current = true;
    try {
      const incoming = new Map(objects.map((object) => [object.id, object]));
      const plans = new Map(objects.map((object) => {
        const current = registryRef.current.get(object.id);
        const connectorRenderIdentity = connectorRenderIdentityFor(object);
        const connectorAppearanceChanged = object.kind === "connector" && current?.data?.connectorRenderIdentity !== connectorRenderIdentity;
        const failedAtThisRevision = current?.data?.projectionFailure === true && current.data.renderedRevision === object.revision && !connectorAppearanceChanged;
        const stickyShapeChanged = current?.data?.stickyVariant !== object.sticky?.variant;
        const revisionChanged = current?.data?.renderedRevision !== object.revision;
        const thumbnailChanged = object.kind === "card" && Boolean(current && fileThumbnailByProjection.get(current) !== object.fileThumbnail);
        const richProjectionChanged = Boolean(current && (revisionChanged || thumbnailChanged) && ["shape", "drawing", "card", "panel"].includes(object.kind));
        const imageProjectionChanged = object.kind === "image" && (current instanceof BoardImageProjection
          ? !current.matches(object)
          : revisionChanged);
        const connectorProjectionChanged = Boolean(current && object.kind === "connector" && (revisionChanged || connectorAppearanceChanged));
        const replace = !current || (!failedAtThisRevision && (current.data?.adapterKind !== object.kind || stickyShapeChanged || richProjectionChanged || imageProjectionChanged || connectorProjectionChanged));
        const interactive = !readOnly && !stateRef.current.creationMode && stateRef.current.tool === "select" && !object.hidden && object.kind !== "placeholder";
        const patch = !replace && !failedAtThisRevision && (revisionChanged || current?.selectable !== interactive || current?.evented !== interactive);
        return [object.id, { connectorRenderIdentity, failedAtThisRevision, replace, patch }] as const;
      }));
      // Preview echoes may replace the array without changing selected objects.
      // Detach only projections being patched, preserving a held group transform.
      const touchedSelections = new Set<ActiveSelection>();
      const patchedMembers = [...registryRef.current].flatMap(([id, projected]) => {
        const plan = plans.get(id);
        const changed = !plan || plan.replace || plan.patch;
        if (!changed) return [];
        // Detaching a projected member can also recompute its selection's coordinates.
        if (projected.group instanceof ActiveSelection && !touchedSelections.has(projected.group)) {
          touchedSelections.add(projected.group);
          for (const member of projected.group.getObjects() as TaggedFabricObject[]) {
            if (member.data?.boardObjectId) changedScenes.add(member.data.boardObjectId);
          }
        }
        return [projected];
      });
      withCanonicalProjectionBatch(patchedMembers, () => {
      for (const [id, projected] of registryRef.current) {
        if (!incoming.has(id)) {
          canvas.remove(projected);
          if (projected instanceof BoardImageProjection) projected.dispose();
          registryRef.current.delete(id);
          renderedRef.current.delete(id);
          changedScenes.add(id);
        }
      }
      const orderedObjects = orderWhiteboardStack(objects);
      const orderedIds = orderedObjects.map((object) => object.id);
      let stackingOrderDirty = orderedIds.length !== stackingOrderRef.current.length
        || orderedIds.some((id, index) => stackingOrderRef.current[index] !== id);
      const nextRendered: BoardFabricObject[] = [];
      for (const object of orderedObjects) {
        const current = registryRef.current.get(object.id);
        // Render identity stays local; canonical and preview revision numbers can collide.
        const { connectorRenderIdentity, failedAtThisRevision, replace, patch } = plans.get(object.id)!;
        let rendered = failedAtThisRevision ? renderedRef.current.get(object.id) ?? projectionFailureObject(object) : object;
        if (replace || patch) changedScenes.add(object.id);
        if (replace) {
          if (current) {
            canvas.remove(current);
            if (current instanceof BoardImageProjection) current.dispose();
          }
          const entry = createProjectionEntry(object, readOnly);
          rendered = entry.rendered;
          registryRef.current.set(object.id, entry.projected);
          canvas.add(entry.projected);
          stackingOrderDirty = true;
        } else if (patch && current) {
          try {
            applyCanonicalObject(current, object, readOnly);
          } catch {
            canvas.remove(current);
            if (current instanceof BoardImageProjection) current.dispose();
            const entry = createProjectionEntry(projectionFailureObject(object), true);
            entry.projected.data = { ...entry.projected.data, boardObjectId: object.id, renderedRevision: object.revision, projectionFailure: true };
            rendered = entry.rendered;
            registryRef.current.set(object.id, entry.projected);
            canvas.add(entry.projected);
            stackingOrderDirty = true;
          }
        }
        const projected = registryRef.current.get(object.id);
        if (projected) {
          // Canonical refreshes must not reactivate object dragging under navigation or drawing tools.
          const interactive = !readOnly && !stateRef.current.creationMode && stateRef.current.tool === "select" && !rendered.hidden && rendered.kind !== "placeholder";
          if (projected.selectable !== interactive || projected.evented !== interactive) {
            projected.set({ selectable: interactive, evented: interactive });
          }
        }
        if (projected?.data) projected.data.connectorRenderIdentity = connectorRenderIdentity;
        renderedRef.current.set(object.id, rendered);
        nextRendered.push(rendered);
      }
      canonicalRef.current = new Map(nextRendered.map((object) => [object.id, object]));
      setRenderedObjects(nextRendered);
      orderedObjects.forEach((object, index) => {
        const projected = registryRef.current.get(object.id);
        if (projected) {
          setProjectedTextEditingVisibility(projected, object, object.id === editingObjectId);
          // Fabric's moveObjectTo removes and reinserts in its backing array.
          // Repeating it for every object turns a geometry-only patch into an
          // O(n²) projection and stalls real 1k+ boards. Canonical stacking can
          // only change when the sorted ids change or a projection is replaced.
          if (stackingOrderDirty) canvas.moveObjectTo(projected, index);
          const parent = object.parentId ? incoming.get(object.parentId) : undefined;
          applyBoardParentClip(projected, parent);
        }
      });
      stackingOrderRef.current = orderedIds;
      }, (member) => {
        const id = member.data?.boardObjectId;
        return id ? registryRef.current.get(id) : undefined;
      });
    } finally {
      // Fabric synchronously clears its active selection when a rich projection
      // is replaced. The controlled-selection effect below binds the replacement;
      // do not publish that transient empty state to the canonical editor.
      reconcilingSelectionRef.current = wasReconcilingSelection;
    }
    refreshEraserPreviewRef.current();
    writeObjectScenes(changedScenes);
    scheduleRender();
  }, [editingObjectId, objects, readOnly, scheduleRender, writeObjectScenes]);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    clearTransformPreviewRef.current();
    cancelDrawingRef.current();
    setEraserPointer(null);
    cancelTransformRef.current();
    canvas.selection = tool === "select" && !readOnly && !creationMode;
    canvas.skipTargetFind = creationMode && tool === "select";
    canvas.defaultCursor = tool === "hand" ? "grab" : tool.startsWith("draw-") ? "crosshair" : tool === "erase" ? "none" : "default";
    for (const [id, projected] of registryRef.current) {
      const canonical = canonicalRef.current.get(id);
      const selectable = !readOnly && !creationMode && tool === "select" && !canonical?.hidden && canonical?.kind !== "placeholder";
      const evented = !readOnly && !creationMode && tool === "select" && !canonical?.hidden && canonical?.kind !== "placeholder";
      const autoSize = canonical?.kind === "sticky" && canonical.sticky?.sizingMode === "auto-size";
      projected.set({ selectable, evented, lockMovementX: Boolean(canonical?.locked), lockMovementY: Boolean(canonical?.locked), lockScalingX: Boolean(canonical?.locked) || autoSize, lockScalingY: Boolean(canonical?.locked) || autoSize, lockRotation: Boolean(canonical?.locked), ...connectorInteraction(canonical?.kind ?? "") });
    }
    canvas.requestRenderAll();
  }, [readOnly, tool, creationMode]);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Keep canonical selection intact while hiding Fabric's active controls for placement.
    const projected = creationMode ? [] : selectedObjectIds.flatMap((id) => { const object = registryRef.current.get(id); return object && !canonicalRef.current.get(id)?.hidden ? [object] : []; });
    const transformable = projected.filter((object) => {
      const canonical = canonicalRef.current.get(object.data?.boardObjectId ?? "");
      return canonical && !canonical.locked && canonical.kind !== "placeholder" && canonical.kind !== "connector";
    });
    // Keep locked objects in the canonical selection for inspection, while the
    // Fabric transform boundary previews and moves only the unlocked subset.
    reconcilingSelectionRef.current = true;
    try {
      const current = canvas.getActiveObject() as TaggedFabricObject | undefined;
      if (current instanceof ActiveSelection) applyActiveSelectionChrome(current);
      const currentMembers = current instanceof ActiveSelection ? current.getObjects() as TaggedFabricObject[] : current ? [current] : [];
      const desired = projected.length > 1 && transformable.length ? transformable : projected.slice(0, 1);
      const alreadyBound = currentMembers.length === desired.length && currentMembers.every((member, index) => member === desired[index]);
      // React selection/presence updates must not replace Fabric's in-flight
      // ActiveSelection: its transform still refers to that precise instance.
      if (alreadyBound) { /* Keep the gesture-owned projection instance. */ }
      else if (projected.length > 1 && transformable.length > 1) {
        const activeSelection = new ActiveSelection(transformable, { canvas, ...BOARD_FABRIC_VISUAL.selection });
        applyActiveSelectionChrome(activeSelection);
        canvas.setActiveObject(activeSelection);
      }
      else if (projected.length > 1 && transformable[0]) canvas.setActiveObject(transformable[0]);
      else if (projected[0]) canvas.setActiveObject(projected[0]);
      else canvas.discardActiveObject();
    } finally {
      reconcilingSelectionRef.current = false;
    }
    const active = canvas.getActiveObject();
    if (active && transformable.length > 1) {
      const bounds = active.getBoundingRect();
      setSelectionScene({ bounds, hitPoints: transformable.map((object) => { const item = object.getBoundingRect(); return { x: item.left + item.width / 2, y: item.top + item.height / 2 }; }) });
    } else setSelectionScene(null);
    scheduleRender();
  }, [creationMode, objects, scheduleRender, selectedObjectIds]);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const zoom = clampBoardZoom(viewport.zoom);
    canvas.setViewportTransform([zoom, 0, 0, zoom, viewport.panX, viewport.panY]);
    canvas.requestRenderAll();
  }, [viewport.panX, viewport.panY, viewport.zoom]);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const zoom = clampBoardZoom(viewport.zoom);
    // Fabric only paints handles for the active selection. A different object
    // is refreshed as soon as it enters the controlled selection.
    for (const id of selectedObjectIds) {
      const projected = registryRef.current.get(id);
      const object = canonicalRef.current.get(id);
      if (projected && object) projected.set({ hasControls: object.kind !== "connector" && boardObjectControlsVisible({ width: projected.width * Math.abs(projected.scaleX), height: projected.height * Math.abs(projected.scaleY) }, zoom) });
    }
    const active = canvas.getActiveObject();
    if (active instanceof ActiveSelection) {
      const bounds = active.getBoundingRect();
      const dense = !boardObjectControlsVisible({ width: bounds.width, height: bounds.height }, zoom);
      // A multi-selection still needs one resize corner and its offset rotation
      // handle. Hide redundant overlapping handles rather than disabling the gesture.
      active.set({ hasControls: true });
      active.setControlsVisibility({tl:!dense,tr:!dense,bl:!dense,ml:!dense,mt:!dense,mr:!dense,mb:!dense,br:true,mtr:true});
    }
    // Every dependency here already queues rendering through projection, selection,
    // or viewport effects. Update chrome before that frame instead of issuing a
    // second requestRenderAll for each canonical patch.
  }, [objects, selectedObjectIds, viewport.zoom]);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || viewport.fitRequest === 0 || viewport.fitMode === "none") return;
    const width = canvas.getWidth(), height = canvas.getHeight();
    const applied = appliedFitRef.current;
    // Changing selection chrome cannot replay a completed Fit gesture. A real
    // surface resize can still recompute its fit with the existing request.
    if (applied?.request === viewport.fitRequest && applied.width === width && applied.height === height) return;
    const currentViewport = stateRef.current.viewport;
    const fitMode = currentViewport.fitMode ?? "board";
    const projected = fitMode === "selection"
      ? selectedObjectIdsRef.current.flatMap((id) => {
          const object = registryRef.current.get(id);
          return object ? [object] : [];
        })
      : canvas.getObjects();
    if (fitMode === "selection" && projected.length === 0) return;
    appliedFitRef.current = { request: viewport.fitRequest, width, height };
    if (projected.length === 0) {
      callbacksRef.current.onViewportChange({ ...currentViewport, zoom: 1, panX: 0, panY: 0 }, "fit");
      return;
    }
    const bounds = projected.map((object) => object.getBoundingRect());
    const left = Math.min(...bounds.map((bound) => bound.left));
    const top = Math.min(...bounds.map((bound) => bound.top));
    const right = Math.max(...bounds.map((bound) => bound.left + bound.width));
    const bottom = Math.max(...bounds.map((bound) => bound.top + bound.height));
    const {zoom,panX,panY}=fitBoardContent(canvas.getWidth(),canvas.getHeight(),{left,right,top,bottom},fitInsets??{left:48,right:48,top:48,bottom:48});
    canvas.setViewportTransform([zoom, 0, 0, zoom, panX, panY]);
    callbacksRef.current.onViewportChange({ ...currentViewport, zoom, panX, panY }, "fit");
    canvas.requestRenderAll();
  }, [viewport.fitRequest,viewport.fitMode,fitInsets,surfaceSize.width,surfaceSize.height]);

  const selectFromOutline = React.useCallback((objectId: string) => callbacksRef.current.onSelectionChange([objectId], "outline"), []);
  const selectedIds = new Set(selectedObjectIds);
  const selectedControlsVisible = objects.some(object => selectedIds.has(object.id) && object.kind !== "connector" && boardObjectControlsVisible(object.geometry, clampBoardZoom(viewport.zoom)));
  return (
    <div ref={hostRef} tabIndex={0} onPointerDownCapture={(event) => {
      // Fabric's upper canvas is generated imperatively and is not focusable.
      // Keep keyboard shortcuts within this board after a real canvas gesture.
      if (event.target instanceof HTMLCanvasElement) event.currentTarget.focus({ preventScroll: true });
    }} className={className ?? "relative h-full w-full overflow-hidden bg-background"} style={boardDotGridStyle(viewport)} data-testid="board-fabric-surface"
      data-object-controls-visible={selectedControlsVisible ? "true" : "false"}
      data-viewport-zoom={clampBoardZoom(viewport.zoom)} data-viewport-pan-x={viewport.panX} data-viewport-pan-y={viewport.panY}
      data-selection-scene={selectionScene ? JSON.stringify(selectionScene) : undefined}
      data-drawing-preview-segments="0"
      onPointerMove={event => { if (tool === "erase") { const bounds = event.currentTarget.getBoundingClientRect(); setEraserPointer({ x: event.clientX - bounds.left, y: event.clientY - bounds.top }); } }}
      onMouseMove={event => { if (tool === "erase") { const bounds = event.currentTarget.getBoundingClientRect(); setEraserPointer({ x: event.clientX - bounds.left, y: event.clientY - bounds.top }); } }}
      onPointerLeave={() => setEraserPointer(null)}
      onPointerCancel={() => cancelDrawingRef.current()}
      onLostPointerCapture={() => cancelDrawingRef.current()}
      onDragOver={(event) => { if (event.dataTransfer.types.includes("application/x-workspacex-board-tool")) { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; } }}
      onDrop={(event) => {
        const payload = event.dataTransfer.getData("application/x-workspacex-board-tool");
        if (!payload || readOnly) return;
        event.preventDefault();
        const bounds = event.currentTarget.getBoundingClientRect();
        callbacksRef.current.onToolDrop?.({ x: (event.clientX - bounds.left - viewport.panX) / viewport.zoom, y: (event.clientY - bounds.top - viewport.panY) / viewport.zoom }, payload);
      }}>
      <canvas ref={canvasElementRef} data-testid="board-fabric-canvas" aria-label="Fabric.js 白板画布" />
      {snapPreview ? <div className="pointer-events-none absolute inset-0 z-10" data-testid="board-smart-guides" aria-hidden="true">
        {snapPreview.guides.map((guide, index) => guide.axis === "x"
          ? <span key={`guide-${index}`} className="absolute inset-y-0 w-px bg-primary" style={{ left: guide.position * viewport.zoom + viewport.panX }} />
          : <span key={`guide-${index}`} className="absolute inset-x-0 h-px bg-primary" style={{ top: guide.position * viewport.zoom + viewport.panY }} />)}
        {snapPreview.measurements.map((measurement, index) => <span key={`measurement-${index}`} data-testid="board-spacing-measurement" className="absolute rounded-control bg-primary px-1 text-11 font-semibold text-primary-foreground" style={boardSpacingMeasurementPosition(measurement, snapPreview.geometry, viewport)}>{Math.round(measurement.size)} px</span>)}
      </div> : null}
      {tool === "erase" && eraserPointer ? <div data-testid="board-eraser-cursor" aria-hidden="true" className="pointer-events-none absolute z-20 flex flex-col justify-between rounded-lg border border-muted-foreground bg-card/70 shadow-sm" style={{ left: eraserPointer.x, top: eraserPointer.y, width: drawingToolStyle("eraser").width * viewport.zoom, height: drawingToolStyle("eraser").width * viewport.zoom, padding: drawingToolStyle("eraser").width * viewport.zoom * .08, transform: "translate(-50%, -50%)" }}><span className="h-1/4 rounded-full bg-muted-foreground/40"/><span className="h-px bg-muted-foreground/40"/></div> : null}
      <BoardA11yMirror objects={renderedObjects} selectedObjectIds={selectedObjectIds} onSelect={selectFromOutline} readOnly={readOnly} />
    </div>
  );
}
