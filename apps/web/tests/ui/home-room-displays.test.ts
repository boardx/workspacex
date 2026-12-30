// @vitest-environment jsdom
import { Group, Vector2 } from "three";
import { expect, it, onTestFinished, vi } from "vitest";
import { mountDisplays } from "@/components/home/spatial/room-displays";
import type { RoomSignal } from "@/components/home/spatial/room-signals";

it.each([0, 1, 2])("updates and picks the physical surfaces in preset %i without rebuilding them", (preset) => {
  const gradient = () => ({ addColorStop: vi.fn() });
  const ctx = {
    createLinearGradient: gradient,
    createRadialGradient: gradient,
    measureText: () => ({ width: 12 }),
    fillText: vi.fn(),
    fillRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    beginPath: vi.fn(),
    roundRect: vi.fn(),
    arc: vi.fn(),
  };
  vi.stubGlobal("Path2D", class {});
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
  onTestFinished(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  const scene = new Group();
  const displays = mountDisplays(scene, preset);
  const signals: RoomSignal[] = [
    { lane: "team", light: "live", headline: "3 人在会", caption: "评审会", badge: "3 未读" },
    { lane: "ai", light: "live", headline: "AI 处理中", caption: "分析访谈", badge: "" },
    { lane: "mine", light: "permission", headline: "等你授权", caption: "邀请试用", badge: "通知 2" },
  ];
  expect(displays.update(signals, false)).toBe(true);
  expect(ctx.fillText.mock.calls.map(([label]) => label)).toContain("等你授权");
  const board = scene.getObjectByName("room-board-2")!;
  const badge = new Vector2(0.8, 0.66);
  expect(displays.hit(board, new Vector2(0.5, 0.5))).toEqual({ index: 2, direct: true });
  expect(displays.hit(board, badge)).toEqual({ index: 2, direct: false });
  expect(displays.hit(scene.getObjectByName("room-lamp-1")!)).toEqual({ index: 1, direct: false });
  expect(displays.hit(scene)).toBeUndefined();
  ctx.fillText.mockClear();
  expect(displays.update(structuredClone(signals), false)).toBe(false);
  expect(ctx.fillText).not.toHaveBeenCalled();
  signals[2] = { lane: "mine", light: "pending", headline: "通知待处理", caption: "1 条未读通知", badge: "" };
  expect(displays.update(signals, false)).toBe(true);
  expect(ctx.fillText.mock.calls.map(([label]) => label)).toEqual(["通知待处理", "1 条未读通知"]);
  expect(displays.hit(board, badge)).toEqual({ index: 2, direct: true });
  ctx.fillText.mockClear();
  expect(displays.update(signals, true)).toBe(true);
  expect(ctx.fillText).not.toHaveBeenCalled();
  expect(displays.hit(scene.getObjectByName("room-board-0")!, badge)?.direct).toBe(true);
});
