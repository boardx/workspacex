import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Canvas } from "fabric";
import { ChatCanvasModal } from "@/components/chat/chat-canvas-modal";
import { DisablePageZoom } from "@/components/system/disable-page-zoom";
import { ZOOM_MAX, ZOOM_MIN } from "@/components/canvas/canvas-toolbar";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function openCanvas() {
  const observe = vi.spyOn(Canvas.prototype, "setZoom");
  const view = render(<>
    <DisablePageZoom />
    <ChatCanvasModal code={"模板: persona\n## 用户描述\n- 示例"} lang="canvas" onClose={vi.fn()} />
  </>);
  const canvas = observe.mock.instances[0] as unknown as Canvas;
  await waitFor(() => expect(canvas.getObjects().length).toBeGreaterThan(0));
  const surface = canvas.upperCanvasEl;
  vi.spyOn(surface, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 50, 600, 400));
  function wheel(init: WheelEventInit) {
    const event = new WheelEvent("wheel", { bubbles: true, cancelable: true, clientX: 300, clientY: 150, ...init });
    fireEvent(surface, event);
    expect(event.defaultPrevented).toBe(true);
  }
  function gesture(type: string, scale?: number) {
    const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), { scale, clientX: 300, clientY: 150 });
    fireEvent(surface, event);
    return event.defaultPrevented;
  }
  return { canvas, gesture, wheel, unmount: view.unmount };
}

it("responds to small trackpad pinches around the cursor and keeps ordinary wheel input for pan", async () => {
  const { canvas, wheel } = await openCanvas();
  const [, , , , panX, panY] = canvas.viewportTransform;
  wheel({ ctrlKey: true, deltaY: -5 });
  const zoom = canvas.getZoom();
  expect(zoom).toBeGreaterThan(1.04);
  expect(zoom).toBeLessThan(1.06);
  expect(screen.getByText("105%")).toBeVisible();
  expect((200 - canvas.viewportTransform[4]) / zoom).toBeCloseTo(200 - panX);
  expect((100 - canvas.viewportTransform[5]) / zoom).toBeCloseTo(100 - panY);
  wheel({ ctrlKey: true, deltaY: 5 });
  expect(canvas.getZoom()).toBeCloseTo(1);
  wheel({ deltaMode: 1, deltaX: 1, deltaY: 2 });
  expect(canvas.viewportTransform[4]).toBeCloseTo(panX - 16);
  expect(canvas.viewportTransform[5]).toBeCloseTo(panY - 32);
  expect(canvas.getZoom()).toBeCloseTo(1);
  wheel({ ctrlKey: true, deltaY: -5000 });
  expect(canvas.getZoom()).toBe(ZOOM_MAX);
  wheel({ metaKey: true, deltaY: 5000 });
  expect(canvas.getZoom()).toBe(ZOOM_MIN);
});

it("uses WebKit's cumulative scale once per pinch and resets after end, blur, and unmount", async () => {
  const { canvas, gesture, unmount } = await openCanvas();
  const [, , , , panX, panY] = canvas.viewportTransform;
  const original = canvas.getObjects().map(item => [item.left, item.top]);
  gesture("gesturestart", 1);
  gesture("gesturechange", 1.1);
  gesture("gesturechange", 1.25);
  expect(canvas.getZoom()).toBeCloseTo(1.25);
  expect((200 - canvas.viewportTransform[4]) / 1.25).toBeCloseTo(200 - panX);
  expect((100 - canvas.viewportTransform[5]) / 1.25).toBeCloseTo(100 - panY);
  gesture("gestureend", 1.25);
  gesture("gesturestart", 1);
  gesture("gesturechange", 0.8);
  expect(canvas.getZoom()).toBeCloseTo(1);
  gesture("gesturechange", NaN);
  expect(canvas.getZoom()).toBeCloseTo(1);
  fireEvent.blur(window);
  gesture("gesturechange", 1.2);
  expect(canvas.getZoom()).toBeCloseTo(1.2);
  expect(canvas.getObjects().map(item => [item.left, item.top])).toEqual(original);
  unmount();
  expect(gesture("gesturechange", 1.1)).toBe(false);
});

it("keeps the WebView2 pinch setting from zooming the whole desktop with Ctrl +/-/0", () => {
  const view = render(<DisablePageZoom />);
  const key = (key: string) => fireEvent.keyDown(window, { key, ctrlKey: true });
  expect(key("+")).toBe(true);
  vi.stubGlobal("__TAURI__", {});
  expect(key("+")).toBe(false);
  expect(key("-")).toBe(false);
  expect(key("0")).toBe(false);
  expect(key("c")).toBe(true);
  view.unmount();
  expect(key("+")).toBe(true);
});

it("blocks WebView2 page zoom even when the canvas editor stops bubbling", async () => {
  vi.stubGlobal("__TAURI__", {});
  const { unmount } = await openCanvas();
  const editor = screen.getByTestId("canvas-inline-editor");
  for (const key of ["+", "=", "-", "0"]) {
    expect(fireEvent.keyDown(editor, { key, ctrlKey: true })).toBe(false);
  }
  expect(fireEvent.keyDown(editor, { key: "c", ctrlKey: true })).toBe(true);
  expect(fireEvent.keyDown(editor, { key: "=", ctrlKey: true, altKey: true })).toBe(true);
  unmount();
  expect(fireEvent.keyDown(window, { key: "-", ctrlKey: true })).toBe(true);
});
