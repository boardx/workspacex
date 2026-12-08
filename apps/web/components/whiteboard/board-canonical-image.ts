"use client";

import { WhiteboardMindmapMetadata } from "@repo/contracts/whiteboard-document";
import type { WhiteboardAssetMetadata } from "@repo/contracts/whiteboard-asset";
import { FabricImage, Group, StaticCanvas, type FabricObject } from "fabric";
import { orderWhiteboardStack, visibleWhiteboardObjects, type WhiteboardObject } from "@repo/whiteboard-core";
import { readBoardContent } from "./board-content-adapter";
import { BoardDurableImageSession, durableBoardImageMetadata } from "./board-session-image-assets";
import { toBoardFabricObjects } from "./whiteboard-fabric-projection";
import { applyBoardParentClip } from "./fabric/board-projection-parent";
import { applyCanonicalObject, createFabricObject } from "./fabric/board-fabric-surface";
import { resolveBoardThumbnailBounds } from "./board-thumbnail-framing";

export interface BoardImageBounds { x: number; y: number; width: number; height: number }
export interface CanonicalBoardImageOptions {
  boardId: string;
  objects: readonly WhiteboardObject[];
  maxWidth?: number;
  maxHeight?: number;
  padding?: number;
  signal?: AbortSignal;
  readImage?: (metadata: WhiteboardAssetMetadata) => Blob | undefined;
  thumbnail?: { cover: BoardImageBounds | null; overview?: boolean };
}

/** Full canonical content, independent of interactive viewport, selections and chrome. */
export async function renderCanonicalBoardImage({ boardId, objects, maxWidth = 8192, maxHeight = 8192, padding = 24, signal, thumbnail, readImage }: CanonicalBoardImageOptions): Promise<{ blob: Blob; width: number; height: number; bounds: BoardImageBounds }> {
  if (![maxWidth, maxHeight, padding].every(Number.isFinite) || maxWidth < 1 || maxHeight < 1 || padding < 0) throw new Error("BOARD_EXPORT_INVALID_SIZE");
  signal?.throwIfAborted();
  const assets = readImage ? null : new BoardDurableImageSession(boardId, () => {});
  const suppliedUrls = new Map<string, string>();
  const canvas = new StaticCanvas(document.createElement("canvas"), { enableRetinaScaling: false, renderOnAddRemove: false, backgroundColor: "#FFFFFF" });
  try {
    await document.fonts?.ready;
    const byId = new Map(objects.map(object => [object.id, object]));
    const visible = visibleWhiteboardObjects(objects);
    await Promise.all(visible.map(async object => {
      const content = readBoardContent(object);
      if (content?.type !== "image") return;
      const metadata = durableBoardImageMetadata(content);
      if (!metadata) throw new Error("BOARD_EXPORT_IMAGE_UNAVAILABLE");
      if (assets) { await assets.ensure(metadata, signal); return; }
      if (suppliedUrls.has(metadata.assetId)) return;
      const blob = readImage?.(metadata);
      if (!blob || blob.size !== metadata.byteSize || blob.type !== metadata.mimeType) throw new Error("BOARD_EXPORT_IMAGE_UNAVAILABLE");
      suppliedUrls.set(metadata.assetId, URL.createObjectURL(blob));
    }));
    signal?.throwIfAborted();
    const projected = orderWhiteboardStack(toBoardFabricObjects(visible, assetId => assetId ? assets?.get(assetId)?.objectUrl ?? suppliedUrls.get(assetId) : undefined));
    const subjects: Array<{ id: string; member: FabricObject }> = [];
    const projectedById = new Map(projected.map(object => [object.id, object]));
    for (const object of projected) {
      const member = createFabricObject(object);
      applyCanonicalObject(member, object, true);
      applyBoardParentClip(member, object.parentId ? projectedById.get(object.parentId) : undefined);
      canvas.add(member);
      if (thumbnail && !thumbnail.overview && object.kind !== "connector" && object.kind !== "group" && object.kind !== "panel") subjects.push({ id: object.id, member });
    }
    const decodeImages = async (object: FabricObject): Promise<void> => {
      if (object instanceof FabricImage) {
        const element = object.getElement();
        if (element instanceof HTMLImageElement) await element.decode();
      }
      if (object instanceof Group) await Promise.all(object.getObjects().map(decodeImages));
    };
    await Promise.all(canvas.getObjects().map(decodeImages));
    signal?.throwIfAborted();
    const envelope = (object: FabricObject) => {
      const rect = object.getBoundingRect();
      const shadows: FabricObject[] = [object];
      if (object instanceof Group) shadows.push(...object.getObjects());
      // Fabric bounding boxes include strokes, but exclude the shadow raster.
      const extent = shadows.reduce((result, child) => {
        const shadow = child.shadow;
        return shadow ? Math.max(result, shadow.blur * 2 + Math.abs(shadow.offsetX) + Math.abs(shadow.offsetY)) : result;
      }, 0);
      return { left: rect.left - extent, top: rect.top - extent, width: rect.width + extent * 2, height: rect.height + extent * 2 };
    };
    const rectangles = canvas.getObjects().filter(object => object.visible).map(envelope);
    const left = rectangles.length ? Math.min(...rectangles.map(rect => rect.left)) : 0;
    const top = rectangles.length ? Math.min(...rectangles.map(rect => rect.top)) : 0;
    const right = rectangles.length ? Math.max(...rectangles.map(rect => rect.left + rect.width)) : 320;
    const bottom = rectangles.length ? Math.max(...rectangles.map(rect => rect.top + rect.height)) : 180;
    const fullBounds = { x: left - padding, y: top - padding, width: Math.max(1, right - left + padding * 2), height: Math.max(1, bottom - top + padding * 2) };
    const subjectBounds = subjects.filter(({ member }) => member.visible).map(({ id, member }) => {
      const { left, top, width, height } = envelope(member);
      const metadata = byId.get(id)?.extensionData?.mindmap;
      const mindmap = metadata === undefined ? undefined : WhiteboardMindmapMetadata.safeParse(metadata);
      return { x: left, y: top, width, height, mindmapTreeId: mindmap?.success ? mindmap.data.treeId : undefined };
    });
    const bounds = thumbnail ? resolveBoardThumbnailBounds(subjectBounds, fullBounds, thumbnail.cover) : fullBounds;
    const scale = Math.min(thumbnail ? Infinity : 1, maxWidth / bounds.width, maxHeight / bounds.height);
    const width = thumbnail ? maxWidth : Math.max(1, Math.ceil(bounds.width * scale));
    const height = thumbnail ? maxHeight : Math.max(1, Math.ceil(bounds.height * scale));
    canvas.setDimensions({ width, height });
    canvas.setViewportTransform([scale, 0, 0, scale, (thumbnail ? (width - bounds.width * scale) / 2 : 0) - bounds.x * scale, (thumbnail ? (height - bounds.height * scale) / 2 : 0) - bounds.y * scale]);
    canvas.renderAll();
    const blob = await new Promise<Blob>((resolve, reject) => canvas.getElement().toBlob(value => value ? resolve(value) : reject(new Error("BOARD_EXPORT_ENCODING_FAILED")), "image/png"));
    signal?.throwIfAborted();
    return { blob, width, height, bounds };
  } finally {
    assets?.dispose();
    for (const url of suppliedUrls.values()) URL.revokeObjectURL(url);
    await Promise.allSettled([canvas.dispose()]);
  }
}
