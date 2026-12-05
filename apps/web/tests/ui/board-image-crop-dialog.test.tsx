import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { BoardImageCropDialog } from "@/components/whiteboard/board-image-crop-dialog";
import type { CanonicalContentObject } from "@repo/whiteboard-core";

type CropImage = Extract<CanonicalContentObject, { type: "image" }>;
const image: CropImage = {
  version: 1, type: "image", status: "ready", assetId: "image", sourceUrl: null, mimeType: "image/png",
  intrinsicWidth: 400, intrinsicHeight: 200, crop: { x: 0, y: 0, width: 1, height: 1 },
  opacity: 1, borderColor: "#FFFFFF", borderWidth: 0, cornerRadius: 0, fileName: "Landscape.png",
  replacementOf: null, failureCode: null, persistence: "durable", byteSize: 4,
  contentDigest: "sha256:" + "a".repeat(64), magicMimeType: "image/png", retryCount: 0,
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup(initial = image) {
  const onApply = vi.fn<Parameters<typeof BoardImageCropDialog>[0]["onApply"]>(() => true);
  const onClose = vi.fn();
  const element = (value: CropImage) => <BoardImageCropDialog image={value} source="blob:original" onApply={onApply} onClose={onClose} onCloseAutoFocus={() => {}} />;
  const view = render(element(initial));
  return {
    ...view, onApply, onClose,
    update: (value: CropImage) => view.rerender(element(value)),
    field: (name: string) => screen.getByRole("spinbutton", { name }) as HTMLInputElement,
    preset: (name: string) => fireEvent.click(screen.getByRole("button", { name })),
  };
}

it("fits a square in the original image rather than its on-screen bounds", () => {
  const { field, preset } = setup();
  preset("正方形 1:1");
  expect(field("左侧 (%)")).toHaveValue(25);
  expect(field("宽度 (%)")).toHaveValue(50);
  expect(field("高度 (%)")).toHaveValue(100);
});

it("fits a widescreen crop giving priority to maximum usable image area", () => {
  const { field, preset } = setup();
  preset("横向 16:9");
  expect(field("宽度 (%)").valueAsNumber).toBeCloseTo(88.89);
  expect(field("高度 (%)")).toHaveValue(100);
});

it("fits a portrait preset while preserving portrait pixel proportions", () => {
  const { field, preset } = setup();
  preset("竖向 4:5");
  expect(field("宽度 (%)")).toHaveValue(40);
  expect(field("高度 (%)")).toHaveValue(100);
});

it("keeps the selected subject centered when applying a ratio to an existing crop", () => {
  const { field, preset } = setup({ ...image, crop: { x: .1, y: .25, width: .4, height: .5 } });
  preset("正方形 1:1");
  expect(field("左侧 (%)")).toHaveValue(17.5);
  expect(field("宽度 (%)")).toHaveValue(25);
  expect(field("顶部 (%)")).toHaveValue(25);
});

it("lets a keyboard user clear the numeric field before entering a new quantity", () => {
  const { field } = setup();
  const width = field("宽度 (%)");
  fireEvent.change(width, { target: { value: "" } });
  expect(width).toHaveValue(null);
});

it("blocks cropping when the original image cannot be displayed", () => {
  const { field } = setup();
  fireEvent.change(field("宽度 (%)"), { target: { value: "75" } });
  fireEvent.error(screen.getByRole("img", { name: "Landscape.png" }));
  expect(screen.getByRole("alert")).toHaveTextContent("原图无法显示");
  expect(screen.getByRole("button", { name: "应用裁剪" })).toBeDisabled();
});

it("can apply changed crop dimensions with Enter from the numeric input", () => {
  const { field, onApply, onClose } = setup();
  const width = field("宽度 (%)");
  fireEvent.change(width, { target: { value: "75" } });
  fireEvent.keyDown(width, { key: "Enter" });
  expect(onApply).toHaveBeenCalledTimes(1);
  expect(onApply.mock.calls[0]?.[0]).toMatchObject({ width: .75 });
  expect(onClose).toHaveBeenCalledOnce();
});

it("reverts a pointer-cancelled crop gesture to its starting draft", () => {
  vi.stubGlobal("PointerEvent", MouseEvent);
  const { field } = setup();
  const preview = screen.getByTestId("board-image-crop-preview");
  const corner = screen.getByTestId("board-image-crop-frame").querySelector<HTMLElement>('[data-crop-handle="nw"]')!;
  corner.setPointerCapture = vi.fn();
  vi.spyOn(preview, "getBoundingClientRect").mockReturnValue({ width: 400, height: 200 } as DOMRect);
  fireEvent.pointerDown(corner, { button: 0, clientX: 0, clientY: 0 });
  fireEvent.pointerMove(corner, { clientX: 100, clientY: 50 });
  expect(field("宽度 (%)")).toHaveValue(75);
  fireEvent.pointerCancel(corner);
  expect(field("宽度 (%)")).toHaveValue(100);
});

it("supports pixel nudging using only the keyboard on the selection frame", () => {
  const { field } = setup({ ...image, crop: { x: .1, y: .25, width: .4, height: .5 } });
  const frame = screen.getByRole("group", { name: "裁剪框" });
  act(() => frame.focus());
  fireEvent.keyDown(frame, { key: "ArrowRight" });
  expect(field("左侧 (%)")).toHaveValue(10.25);
});

it("warns immediately and blocks apply when the underlying asset changes", () => {
  const { field, update } = setup();
  fireEvent.change(field("宽度 (%)"), { target: { value: "75" } });
  update({ ...image, assetId: "new-image" });
  expect(screen.getByRole("alert")).toHaveTextContent("图片或裁剪范围已变化");
  expect(screen.getByRole("button", { name: "应用裁剪" })).toBeDisabled();
});
