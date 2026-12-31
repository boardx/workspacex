import { expect, it, vi } from "vitest";
import { brushWidth, eraseAt, paintMarks, textLineHeight, type Mark } from "@/components/feedback/snip-marks";

const start = { x: 100, y: 70 };
const end = { x: 40, y: 30 };
const mark = (tool: Mark["tool"], points = [start, end]): Mark => ({ tool, points, color: "red", size: 4 });

function drawing() {
  const texture = { setTransform: vi.fn() };
  const sampler = { drawImage: vi.fn() };
  const tile = { width: 0, height: 0, getContext: vi.fn<() => typeof sampler | null>(() => sampler) };
  const source = {
    width: 800, height: 400,
    ownerDocument: { createElement: vi.fn(() => tile) },
  } as unknown as HTMLCanvasElement;
  const ctx = {
    save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), stroke: vi.fn(), fill: vi.fn(),
    rect: vi.fn(), ellipse: vi.fn(), translate: vi.fn(), rotate: vi.fn(), fillText: vi.fn(), closePath: vi.fn(),
    moveTo: vi.fn(), lineTo: vi.fn(), quadraticCurveTo: vi.fn(), arc: vi.fn(),
    createPattern: vi.fn(() => texture),
  };
  return {
    ctx, tile, texture, sampler, source,
    paint: (...marks: Mark[]) => paintMarks(ctx as unknown as CanvasRenderingContext2D, marks, source, 2),
  };
}

it("keeps reverse-drag shapes and the arrow tip in CSS coordinates under a 2x crop transform", () => {
  const { ctx, paint } = drawing();
  paint(mark("rect"), mark("ellipse"), mark("arrow"), mark("arrow", [start]), mark("pen", []));
  expect(ctx.rect).toHaveBeenCalledWith(100, 70, -60, -40);
  expect(ctx.ellipse).toHaveBeenCalledWith(70, 50, 30, 20, 0, 0, Math.PI * 2);
  expect(ctx.translate).toHaveBeenCalledWith(100, 70);
  expect(ctx.rotate).toHaveBeenCalledTimes(1);
  expect(ctx.rotate).toHaveBeenCalledWith(Math.atan2(-40, -60));
  expect(ctx.lineTo).toHaveBeenCalledWith(Math.hypot(-60, -40), 0);
  expect(ctx.restore).toHaveBeenCalledTimes(ctx.save.mock.calls.length);
});

it("renders one continuous highlighter stroke, a tap dot and multiline text in creation order", () => {
  const { ctx, paint } = drawing();
  paint(
    mark("highlight", [start, { x: 50, y: 50 }, end]),
    mark("pen", [end]),
    { ...mark("text", [start]), text: "反馈\r\n\n问题" },
  );
  expect(ctx.stroke).toHaveBeenCalledTimes(1);
  expect(ctx.lineTo).toHaveBeenCalledWith(end.x, end.y);
  expect(ctx.arc).toHaveBeenCalledWith(end.x, end.y, brushWidth("pen", 4) / 2, 0, Math.PI * 2);
  expect(ctx.stroke.mock.invocationCallOrder[0]).toBeLessThan(ctx.fill.mock.invocationCallOrder[0]!);
  expect(ctx.fill.mock.invocationCallOrder[0]).toBeLessThan(ctx.fillText.mock.invocationCallOrder[0]!);
  const line = textLineHeight(4);
  expect(ctx.fillText).toHaveBeenNthCalledWith(1, "反馈", start.x, start.y + line / 2);
  expect(ctx.fillText).toHaveBeenNthCalledWith(3, "问题", start.x, start.y + line * 2.5);
});

it("shares one low-resolution mosaic texture across strokes and repeated redraws of the same frame", () => {
  const { ctx, paint, sampler, source, tile, texture } = drawing();
  const stroke = mark("mosaic");
  paint(stroke, mark("mosaic", [start]));
  paint(stroke);
  expect(sampler.drawImage).toHaveBeenCalledTimes(1);
  expect(sampler.drawImage).toHaveBeenCalledWith(source, 0, 0, 50, 25);
  expect(ctx.createPattern).toHaveBeenCalledWith(tile, "repeat");
  expect(texture.setTransform).toHaveBeenCalledWith({ a: 8, d: 8 });
  expect(ctx).toMatchObject({ fillStyle: texture, strokeStyle: texture, imageSmoothingEnabled: false });
  paint({ ...stroke, size: 6 });
  expect(sampler.drawImage).toHaveBeenCalledTimes(2);
});

it("uses an opaque mark if the browser cannot allocate the mosaic texture", () => {
  const { ctx, paint, tile } = drawing();
  tile.getContext.mockReturnValueOnce(null);
  paint(mark("mosaic"));
  expect(ctx).toMatchObject({ strokeStyle: "black" });
  expect(ctx.stroke).toHaveBeenCalledTimes(1);
});

it("erases only the top visible stroke, skips hollow interiors and preserves undo history", () => {
  const ctx = {
    ...drawing().ctx,
    isPointInPath: vi.fn(() => true),
    isPointInStroke: vi.fn(() => false),
    measureText: vi.fn(() => ({ width: 40 })),
    lineWidth: 0,
  };
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => ctx }) });
  try {
    const below = mark("pen");
    const box = mark("rect");
    const ring = mark("ellipse");
    const marks = Object.freeze([below, box, ring]);
    ctx.isPointInStroke.mockReturnValueOnce(false).mockReturnValueOnce(true);
    expect(eraseAt(marks, start)).toEqual([below, ring]);
    expect(ctx.isPointInStroke).toHaveBeenCalledTimes(2);
    expect(ctx.lineWidth).toBe(box.size + 12);
    expect(eraseAt(marks, { x: 70, y: 50 })).toEqual(marks);
    expect(ctx.isPointInPath).not.toHaveBeenCalled();
    expect(eraseAt([...marks, mark("arrow")], end)).toEqual(marks);
    const label = { ...mark("text", [start]), text: "A\nB" };
    expect(eraseAt([label], { x: 130, y: 110 })).toEqual([]);
    expect(eraseAt([label], { x: 150, y: 110 })).toEqual([label]);
  } finally {
    vi.unstubAllGlobals();
  }
});
