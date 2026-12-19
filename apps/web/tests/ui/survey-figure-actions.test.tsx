import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { GraphicView } from "@/components/survey/insight/graphic-view";
import type { Graphic } from "@/components/survey/insight/types";

const png = vi.hoisted(() => vi.fn());
vi.mock("@/components/survey/insight/graphics", () => ({ pngForGraphic: png }));

const chart: Graphic = {
  kind: "graphic", title: "渠道/分布", alt: "门店占 42%", source: "本期有效样本 100 人", height: 240, svg: "<svg/>",
};
const button = (name: string) => screen.getByRole("button", { name });
function enlarge(en = false) {
  const ui = render(<GraphicView graphic={chart} canShare en={en} />);
  fireEvent.click(button((en ? "Enlarge chart " : "放大图表 ") + chart.title));
  return ui;
}
function downloads() {
  const create = vi.fn((_blob: Blob) => "blob:figure");
  const revoke = vi.fn();
  vi.stubGlobal("URL", Object.assign(class extends URL {}, { createObjectURL: create, revokeObjectURL: revoke }));
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  return { create, revoke, click };
}
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  png.mockReset();
});

it("keeps the zoom controls but offers no export or clipboard action without explicit permission", () => {
  render(<GraphicView en={false} graphic={chart} />);
  fireEvent.click(button("放大图表 " + chart.title));
  expect(button("放大")).toBeEnabled();
  expect(screen.queryByRole("button", { name: /下载|复制/ })).toBeNull();
});

it("selects the title, accessible explanation and source for manual copying after clipboard denial", async () => {
  const writeText = vi.fn().mockRejectedValueOnce(new Error("denied")).mockResolvedValueOnce(undefined);
  vi.stubGlobal("navigator", Object.create(navigator, { clipboard: { value: { writeText } } }));
  enlarge(true);
  const copy = button("Copy chart text");
  fireEvent.click(copy);
  const field = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Chart text to copy" });
  expect(writeText).toHaveBeenCalledWith([chart.title, chart.alt, chart.source].join("\n"));
  expect(field).toHaveValue(writeText.mock.calls[0]![0]);
  expect(field).toHaveFocus();
  expect([field.selectionStart, field.selectionEnd]).toEqual([0, field.value.length]);
  fireEvent.click(copy);
  expect(await screen.findByText("Chart text copied.")).toBeVisible();
  expect(screen.queryByRole("textbox")).toBeNull();
});

it("retries a failed PNG render and downloads only the finished image with a safe name", async () => {
  png.mockRejectedValueOnce(new Error("decode")).mockResolvedValueOnce(new Uint8Array([1, 2, 3]));
  const { create, click, revoke } = downloads();
  enlarge();
  const save = button("下载高清 PNG");
  fireEvent.click(save);
  expect(await screen.findByRole("alert")).toHaveTextContent("生成失败");
  expect(click).not.toHaveBeenCalled();
  vi.useFakeTimers();
  await act(async () => { fireEvent.click(save); });
  expect(png).toHaveBeenCalledWith(chart);
  expect(create.mock.calls[0]![0]).toMatchObject({ type: "image/png", size: 3 });
  expect(click).toHaveBeenCalledTimes(1);
  expect(click.mock.contexts[0]).toMatchObject({ download: "渠道-分布.png" });
  expect(screen.queryByRole("alert")).toBeNull();
  act(() => { vi.advanceTimersByTime(30000); });
  expect(revoke).toHaveBeenCalledWith("blob:figure");
});

it.each(["restricted", "replaced", "closed", "unmounted"])("drops a pending PNG when the figure is %s", async reason => {
  let finish!: (bytes: Uint8Array) => void;
  png.mockReturnValueOnce(new Promise<Uint8Array>(resolve => { finish = resolve; }));
  const { create, click } = downloads();
  const ui = enlarge();
  fireEvent.click(button("下载高清 PNG"));
  expect(button("下载高清 PNG")).toBeDisabled();
  if (reason === "restricted") {
    ui.rerender(<GraphicView en={false} graphic={chart} canShare={false} />);
    ui.rerender(<GraphicView en={false} graphic={chart} canShare />);
  } else if (reason === "replaced") {
    ui.rerender(<GraphicView en={false} graphic={{ ...chart, title: "新图表" }} canShare />);
  } else if (reason === "closed") {
    fireEvent.click(button("关闭"));
  } else ui.unmount();
  await act(async () => { finish(new Uint8Array([1])); });
  expect(create).not.toHaveBeenCalled();
  expect(click).not.toHaveBeenCalled();
});
