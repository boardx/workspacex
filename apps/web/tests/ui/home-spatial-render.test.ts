// @vitest-environment jsdom
import { BoxGeometry, Mesh } from "three";
import { expect, it, onTestFinished, vi } from "vitest";
import { renderCampus } from "@/components/home/spatial/render";

// Exercise the real camera projection, ray picking and event listeners without WebGL.
vi.mock("three", async (load) => ({
  ...(await load<typeof import("three")>()),
  WebGLRenderer: class {
    shadowMap = {};
    render() {}
    dispose() {}
  },
}));
vi.mock("@/components/home/spatial/campus", () => ({
  makeCampus: () => new Mesh(new BoxGeometry(22, 5, 6)),
}));

function setup(width = 900, height = 255, sizes = [174, 182, 180]) {
  const frame = vi.fn((_paint: FrameRequestCallback) => 1);
  vi.stubGlobal("requestAnimationFrame", frame);
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    disconnect() {}
  });
  const canvas = document.createElement("canvas");
  Object.defineProperties(canvas, {
    clientWidth: { value: width },
    clientHeight: { value: height },
    getBoundingClientRect: { value: () => new DOMRect(0, 0, width, height) },
    getContext: { value: () => ({}) },
    setPointerCapture: { value: vi.fn() },
  });
  const tags = sizes.map((size) => Object.defineProperty(document.createElement("button"), "offsetWidth", { value: size }));
  const select = vi.fn();
  const scene = renderCampus(canvas, tags, select, { preset: 0, lowPower: true, personal: false, stage: 0 });
  onTestFinished(() => {
    scene.dispose();
    vi.unstubAllGlobals();
  });
  function paint() {
    frame.mock.calls[0]![0](16);
    frame.mockClear();
  }
  function send(type: string, dx = 0, dy = 0, id = 1) {
    return canvas.dispatchEvent(new PointerEvent(type, {
      clientX: width / 2 + dx, clientY: height / 2 + dy, pointerId: id,
      isPrimary: true, pointerType: "touch", cancelable: true,
    }));
  }
  scene.focus(-1);
  paint();
  return { send, select, frame, tags, paint, scene };
}

it("keeps a shaky tap still and selects the room under the tap", () => {
  const { send, select, frame } = setup();
  send("pointerdown");
  send("pointermove", 3, 2);
  send("pointerup", 3, 2);
  expect(frame).not.toHaveBeenCalled();
  expect(select).toHaveBeenCalledWith(1);
});

it("never selects after a drag returns to the starting point", () => {
  const { send, select, frame } = setup();
  send("pointerdown");
  send("pointermove", 50);
  send("pointermove");
  send("pointerup");
  expect(frame).toHaveBeenCalled();
  expect(select).not.toHaveBeenCalled();
});

it("leaves vertical touch scrolling to the page", () => {
  const { send, select, frame } = setup();
  send("pointerdown");
  expect(send("pointermove", 1, 12)).toBe(true);
  send("pointerup");
  expect(frame).not.toHaveBeenCalled();
  expect(select).not.toHaveBeenCalled();
});

it.each(["lostpointercapture", "pointercancel"])("cancels only the matching pointer on %s", (event) => {
  const { send, select, frame } = setup();
  send("pointerdown");
  send(event);
  send("pointermove", 30);
  send("pointerup");
  expect(frame).not.toHaveBeenCalled();
  expect(select).not.toHaveBeenCalled();
  send("pointerdown");
  send(event, 0, 0, 2);
  send("pointerup");
  expect(select).toHaveBeenCalledOnce();
});

it("keeps all three labels separated at rest and after rotation in either direction", () => {
  const { send, tags, paint } = setup();
  for (const dx of [0, 250, -320]) {
    if (dx) {
      send("pointerdown");
      send("pointermove", dx);
      send("pointerup", dx);
      paint();
    }
    let edge = -3;
    for (const tag of tags) {
      const center = parseFloat(tag.style.left);
      expect(center - tag.offsetWidth / 2).toBeGreaterThanOrEqual(edge + 6);
      edge = center + tag.offsetWidth / 2;
    }
    expect(edge).toBeLessThanOrEqual(897);
  }
});

it("keeps narrow-screen anchors and hides other rooms only during focus", () => {
  const { tags, scene, paint } = setup(318, 255, [100, 100, 100]);
  expect(tags.map((tag) => tag.style.left)).toEqual(["53px", "159px", "265px"]);
  scene.focus(2);
  paint();
  expect(tags.map((tag) => tag.hidden)).toEqual([true, true, false]);
  scene.focus(-1);
  paint();
  expect(tags.every((tag) => !tag.hidden)).toBe(true);
});
