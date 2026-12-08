import { FabricImage, Group, Path, Rect, Textbox } from "fabric";
import type { WhiteboardFileMetadata } from "@repo/contracts/whiteboard-file";
import { boardFilePreviewFormat } from "../board-file-preview-format";
import type { BoardFabricObject } from "./board-fabric-object";
import { BOARD_FABRIC_VISUAL } from "./board-fabric-visual";

const glyphs = {
  pdf: { color: "#9F2828", fill: "#FCE9E7", path: "M 6 3 L 15 3 L 20 8 L 20 21 L 6 21 Z M 15 3 L 15 8 L 20 8 M 9 16 L 17 16 M 9 12 L 17 12" },
  word: { color: "#2353A2", fill: "#E9F0FF", path: "M 5 3 L 19 3 L 19 21 L 5 21 Z M 8 9 L 10 16 L 12 12 L 14 16 L 16 9" },
  slides: { color: "#A34A19", fill: "#FFF0E3", path: "M 3 5 L 21 5 L 21 16 L 3 16 Z M 12 16 L 12 21 M 8 21 L 16 21 M 7 12 L 10 9 L 13 12 L 17 8" },
  video: { color: "#6243A1", fill: "#F0E9FC", path: "M 3 5 L 21 5 L 21 19 L 3 19 Z M 10 9 L 15 12 L 10 15 Z" },
  audio: { color: "#126757", fill: "#E5F5EF", path: "M 4 10 L 4 14 M 8 7 L 8 17 M 12 4 L 12 20 M 16 7 L 16 17 M 20 10 L 20 14" },
  text: { color: "#435468", fill: "#EDF1F6", path: "M 6 3 L 18 3 L 18 21 L 6 21 Z M 9 8 L 15 8 M 9 12 L 15 12 M 9 16 L 13 16" },
  download: { color: "#435468", fill: "#EDF1F6", path: "M 5 3 L 14 3 L 19 8 L 19 21 L 5 21 Z M 14 3 L 14 8 L 19 8 M 12 10 L 12 17 M 9 14 L 12 17 L 15 14" },
} as const;

export function createBoardFileCard(object: BoardFabricObject, file: WhiteboardFileMetadata, size: string) {
  const { width, height } = object.geometry;
  const { label, kind } = boardFilePreviewFormat(file);
  const glyph = glyphs[kind];
  const left = -width / 2 + 16;
  const thumb = object.fileThumbnail;
  const thumbWidth = thumb && width >= 225 && height >= 115 ? Math.min(86, width * .31) : 0;
  const badgeTop = Math.min(-13, -height / 2 + 30);
  const textWidth = Math.max(24, width - 32 - (thumbWidth ? thumbWidth + 12 : 0));
  const text = { left, width: textWidth, originX: "left" as const, originY: "center" as const, splitByGrapheme: true,
    fontFamily: object.style.fontFamily ?? BOARD_FABRIC_VISUAL.fontFamily };
  const artwork = [
    new Rect({ width, height, rx: 12, ry: 12, fill: object.style.fill, stroke: object.style.stroke ?? "#D4D4D8", strokeWidth: 1, strokeUniform: true, originX: "center", originY: "center" }),
    new Rect({ left, top: badgeTop, width: 31, height: 31, rx: 7, ry: 7, fill: glyph.fill, strokeWidth: 0, originX: "left", originY: "center" }),
    new Path(glyph.path, { left: left + 15.5, top: badgeTop, originX: "center", originY: "center", fill: "transparent", stroke: glyph.color, strokeWidth: 1.65, strokeLineCap: "round", strokeLineJoin: "round" }),
    new Textbox(label, { ...text, left: left + 40, width: Math.max(20, textWidth - 40), top: badgeTop, fontSize: 12, fill: glyph.color }),
    new Textbox(object.content.text || file.fileName, { ...text, top: 4, fontSize: 17, fontWeight: 650, fill: object.style.textColor ?? "#18181B" }),
    new Textbox(size, { ...text, top: height / 2 - 23, fontSize: 12, fill: "#52525B" }),
  ];
  if (thumb && thumbWidth) {
    const scale = Math.min(thumbWidth / thumb.width, (height - 32) / thumb.height);
    return new Group([...artwork, new FabricImage(thumb, {
      left: width / 2 - 16 - thumbWidth / 2, top: 0, originX: "center", originY: "center",
      scaleX: scale, scaleY: scale, selectable: false, evented: false,
    })]);
  }
  return new Group(artwork);
}
