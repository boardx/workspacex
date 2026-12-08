// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { FabricImage, Group, Rect, Textbox } from "fabric";
import { applyCanonicalObject, createFabricObject } from "@/components/whiteboard/fabric/board-fabric-surface";
import type { BoardFabricObject } from "@/components/whiteboard/fabric/board-fabric-object";

function fixture() {
  const content = {
    version: 1, type: "image", status: "ready", assetId: "asset", sourceUrl: null, mimeType: "image/png",
    intrinsicWidth: 640, intrinsicHeight: 480, crop: { x: 0, y: 0, width: 1, height: 1 },
    opacity: 1, borderColor: "#000000", borderWidth: 0, cornerRadius: 0, fileName: "image.png",
    replacementOf: null, failureCode: null,
  } as const;
  const object = {
    id: "image", kind: "image", revision: 1, orderKey: "a", content: { text: "" },
    style: { fill: "#FFFFFF", textColor: "#000000" }, imageAssetUrl: "blob:verified",
    geometry: { x: 10, y: 20, width: 200, height: 150, rotation: 0 }, boardContent: content,
  } satisfies BoardFabricObject;
  const projected = createFabricObject(object);
  const group = projected as Group;
  const bitmap = group.getObjects().find(item => item instanceof FabricImage)!;
  const patch = (newContent: Partial<Extract<NonNullable<BoardFabricObject["boardContent"]>, { type: "image" }>>, geometry = object.geometry) =>
    applyCanonicalObject(projected, { ...object, revision: 2, geometry, boardContent: { ...content, ...newContent } }, false);
  return { group, bitmap, patch };
}

describe("Board image projection", () => {
  it("lets underlying objects show through transparent image pixels", () => {
    const { group } = fixture();
    expect(group.getObjects().filter(item => item instanceof Rect).every(item => item.fill === "transparent")).toBe(true);
    group.dispose();
  });

  it("draws the border over the bitmap so its inner half stays visible", () => {
    const { group, bitmap, patch } = fixture();
    patch({ borderWidth: 6 });
    expect(group.getObjects().at(-1)).toBeInstanceOf(Rect);
    expect(group.getObjects().indexOf(bitmap)).toBeLessThan(group.getObjects().length - 1);
    group.dispose();
  });

  it("updates opacity on the same already decoded bitmap", () => {
    const { group, bitmap, patch } = fixture();
    patch({ opacity: .45 });
    expect(bitmap.opacity).toBe(.45);
    group.dispose();
  });

  it("updates the source crop region without reconstructing the bitmap", () => {
    const { group, bitmap, patch } = fixture();
    patch({ crop: { x: .25, y: .25, width: .5, height: .5 } });
    expect(bitmap).toMatchObject({ cropX: 160, cropY: 120, width: 320, height: 240 });
    group.dispose();
  });

  it("keeps crop offsets when changing just the frame size", () => {
    const { group, bitmap, patch } = fixture();
    patch({ crop: { x: .75, y: 0, width: .25, height: 1 } }, { x: 0, y: 0, width: 80, height: 240, rotation: 0 });
    expect(bitmap).toMatchObject({ cropX: 480, width: 160, scaleX: .5, scaleY: .5 });
    group.dispose();
  });

  it("updates border color and width without changing the logical frame", () => {
    const { group, patch } = fixture();
    patch({ borderColor: "#3355CC", borderWidth: 8 });
    const outline = group.getObjects().at(-1);
    expect(outline).toMatchObject({ stroke: "#3355CC", strokeWidth: 8 });
    expect(group).toMatchObject({ width: 200, height: 150 });
    group.dispose();
  });

  it("updates non-uniform clip radii in intrinsic coordinates", () => {
    const { group, bitmap, patch } = fixture();
    patch({ cornerRadius: 10 }, { x: 0, y: 0, width: 320, height: 120, rotation: 0 });
    expect(bitmap.clipPath).toMatchObject({ rx: 20, ry: 40 });
    group.dispose();
  });

  it("does not extend a valid subpixel source crop past the bitmap edge", () => {
    const { group, bitmap, patch } = fixture();
    patch({ crop: { x: .9999, y: .9999, width: .0001, height: .0001 } });
    expect(bitmap.width).toBeCloseTo(.064);
    expect(bitmap.height).toBeCloseTo(.048);
    group.dispose();
  });

  it("shows a readable placeholder when browser decoding fails after a URL is assigned", () => {
    const { group, bitmap } = fixture();
    const element = bitmap.getElement() as HTMLImageElement;
    element.onerror?.call(element, new Event("error"));
    expect(bitmap.visible).toBe(false);
    expect(group.getObjects().find(item => item instanceof Textbox)?.text).toContain("图片无法显示");
    group.dispose();
  });

  it("releases pending native load callbacks when the projection is discarded", () => {
    const { group, bitmap } = fixture();
    const element = bitmap.getElement() as HTMLImageElement;
    group.dispose();
    expect(element.onload).toBeNull();
    expect(element.onerror).toBeNull();
  });
});
