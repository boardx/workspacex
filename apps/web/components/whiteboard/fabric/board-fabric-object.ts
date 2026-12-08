import type { BoardContentData } from "../board-content-adapter";
import type { ConnectorAnchor, ConnectorLineStyle, ConnectorTip, ConnectorType, PanelMode } from "@repo/whiteboard-core";
import type { WhiteboardConnectorRoute, WhiteboardConnectorLabelPosition } from "@repo/contracts/whiteboard-document";

export type BoardFabricKind = "sticky" | "text" | "rectangle" | "ellipse" | "shape" | "drawing" | "image" | "card" | "panel" | "group" | "connector" | "placeholder";
export type BoardFabricTool = "select" | "hand" | "draw-pen" | "draw-marker" | "draw-highlighter" | "erase";

export interface BoardProjectionIssue {
  code: "BOARD_OBJECT_UNSUPPORTED" | "BOARD_PROJECTION_FAILED";
  sourceKind: string;
  message: string;
}

export interface BoardFabricGeometry {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
}

export interface BoardFabricStyle {
  fill: string;
  textColor: string;
  stroke?: string;
  strokeWidth?: number;
  borderStyle?: "solid" | "dashed" | "dotted";
  opacity?: number;
  radius?: number;
  verticalAlignment?: "top" | "middle" | "bottom";
  fontSize?: number;
  /** Validated thinking-input typography. Optional for legacy canonical objects. */
  textPreset?: "title" | "heading" | "subheading" | "body" | "caption";
  fontFamily?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  alignment?: "left" | "center" | "right";
  lineHeight?: number;
  list?: "none" | "bullet" | "number";
  link?: string | null;
}

export interface BoardFabricStickyAppearance {
  variant: "square" | "rectangle" | "circle";
  sizingMode: "auto-height" | "fixed" | "auto-size";
  /** Imported diagram notes retain the source renderer text fit. */
  artifactTextFit?: boolean;
  textPadding?: number;
}

export interface BoardFabricPanelAppearance {
  title: string;
  mode: PanelMode;
  autoExpand: boolean;
  clipContent: boolean;
  shape?: "rectangle" | "rounded" | "circle";
  template?: "blank" | "section" | "grid" | "timeline";
}

export interface BoardFabricConnectorAppearance {
  automaticPath?: import("@repo/whiteboard-core").ConnectorPathInput;
  strokeWidth?: number;
  route?: WhiteboardConnectorRoute;
  labelPosition?: WhiteboardConnectorLabelPosition;
  from?: string;
  to?: string;
  fromOffset?: { x: number; y: number };
  toOffset?: { x: number; y: number };
  fromAnchor: ConnectorAnchor;
  toAnchor: ConnectorAnchor;
  type: ConnectorType;
  startStyle: ConnectorTip;
  endStyle: ConnectorTip;
  lineStyle: ConnectorLineStyle;
  label: string;
  semanticRelation: string;
  start: { x: number; y: number };
  end: { x: number; y: number };
}

export interface BoardFabricObject {
  id: string;
  kind: BoardFabricKind;
  revision: number;
  orderKey: string;
  geometry: BoardFabricGeometry;
  style: BoardFabricStyle;
  content: { text: string };
  /** Renderer-only sticky shape and resize behavior derived from canonical extension data. */
  sticky?: BoardFabricStickyAppearance;
  /** Validated content-object payload. Never contains unvalidated extension data. */
  boardContent?: BoardContentData;
  fileThumbnail?: HTMLCanvasElement;
  /** Verified browser-local bytes. Fabric must never fall back to boardContent.sourceUrl. */
  imageAssetUrl?: string;
  panel?: BoardFabricPanelAppearance;
  connector?: BoardFabricConnectorAppearance;
  parentId?: string;
  locked?: boolean;
  hidden?: boolean;
  zIndex?: number;
  /** Renderer-only diagnostic. It is derived from canonical content and is never persisted. */
  projectionIssue?: BoardProjectionIssue;
}

export interface BoardViewport {
  zoom: number;
  panX: number;
  panY: number;
  /** Increment to request a fit-to-board calculation. This is local UI state. */
  fitRequest: number;
  /** Selection requires an active selection. Returning to a prior view suspends fitting on resize. */
  fitMode?: "board" | "selection" | "none";
}

export type BoardSelectionSource = "canvas" | "outline";
export type BoardViewportSource = "controlled" | "wheel" | "pan" | "fit";

export const BOARD_ZOOM_MIN = 0.05;
export const BOARD_ZOOM_MAX = 8;

export function clampBoardZoom(value: number): number {
  return Math.min(BOARD_ZOOM_MAX, Math.max(BOARD_ZOOM_MIN, value));
}
