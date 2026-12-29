import * as React from "react";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PanelResizeHandle } from "@/components/shell/panel-resize-handle";
import { RightPanelMaterialCard, useRightPanelDirectMaterials } from "@/components/chat/right-panel-direct-materials";
import { CHAT_OVERVIEW_WIDTH } from "@/lib/chat-workbench/panel-width";

const { upload, request } = vi.hoisted(() => ({ upload: vi.fn(), request: vi.fn() }));
vi.mock("@/lib/live-chat", async (original) => ({
  ...await original<typeof import("@/lib/live-chat")>(),
  uploadAttachment: upload,
}));
vi.mock("@/lib/api-client", async (original) => ({
  ...await original<typeof import("@/lib/api-client")>(),
  apiRequest: request,
}));
vi.mock("@/lib/model-routing-policy", () => ({ isCloudWebRuntime: () => true }));

afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
  window.localStorage.clear();
});

it("does not commit cancelled pixel drags, and commits the last preview once on pointerup", () => {
  const commit = vi.fn();
  const preview = vi.fn();
  render(<PanelResizeHandle label="Adjust" edge="left" width={520}
    pixels={CHAT_OVERVIEW_WIDTH} onWidthChange={commit} onWidthPreview={preview} />);
  const handle = screen.getByRole("separator");
  Object.assign(handle, { setPointerCapture: vi.fn(), hasPointerCapture: () => false });
  const pointer = (type: string, clientX: number) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX });
    Object.defineProperty(event, "pointerId", { value: 1 });
    fireEvent(handle, event);
  };
  for (const end of ["pointercancel", "lostpointercapture", "escape"]) {
    pointer("pointerdown", 100);
    pointer("pointermove", 162);
    expect(preview).toHaveBeenLastCalledWith(458);
    if (end === "escape") fireEvent.keyDown(handle, { key: "Escape" });
    else pointer(end, 162);
    pointer("pointerup", 162);
    expect(preview).toHaveBeenLastCalledWith(null);
    expect(commit).not.toHaveBeenCalled();
  }
  pointer("pointerdown", 100);
  pointer("pointermove", 148);
  pointer("pointermove", 150);
  expect(commit).not.toHaveBeenCalled();
  pointer("pointerup", 150);
  pointer("lostpointercapture", 150);
  expect(commit).toHaveBeenCalledTimes(1);
  expect(commit).toHaveBeenCalledWith(470);
});

function attachment(id: string, pending = false) {
  return {
    id, filename: id + ".txt", bytes: 1, mime: "text/plain", createdAt: "2026-12-28T12:00:00Z",
    extractionStatus: pending ? "pending" : "extracted", extractedExcerpt: "excerpt " + id,
  };
}

function files(...names: string[]): FileList {
  const rows = names.map((name) => new File([name], name + ".txt", { type: "text/plain" }));
  return Object.assign(rows, { item: (index: number) => rows[index] ?? null });
}

it("attributes late extraction results to the original chat and never resurrects removed files", async () => {
  vi.useFakeTimers();
  upload.mockResolvedValueOnce(attachment("left", true))
    .mockResolvedValueOnce(attachment("removed", true))
    .mockResolvedValueOnce(attachment("right"));
  request.mockResolvedValue({ extractionStatus: "extracted", extractedExcerpt: "late excerpt" });
  const { result, rerender } = renderHook((threadId: string) => useRightPanelDirectMaterials(threadId),
    { initialProps: "thread-A" });
  await act(async () => { await result.current.uploadFiles(files("left", "removed")); });
  act(() => { result.current.removeItem("removed"); });
  rerender("thread-B");
  await act(async () => { await result.current.uploadFiles(files("right")); });
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
  expect(request).toHaveBeenCalled();
  expect(result.current.items.map((item) => item.id)).toEqual(["right"]);
  expect(result.current.items[0]?.extractedExcerpt).toBe("excerpt right");
  rerender("thread-A");
  expect(result.current.items.map((item) => item.id)).toEqual(["left"]);
  expect(result.current.items[0]?.extractedExcerpt).toBe("late excerpt");
  rerender("thread-B");
  expect(result.current.items.map((item) => item.id)).toEqual(["right"]);
});

it("retains a pending upload across navigation and discards its response after removal", async () => {
  let release!: (value: ReturnType<typeof attachment>) => void;
  upload.mockReturnValueOnce(new Promise((resolve) => { release = resolve; }));
  const { result, rerender } = renderHook((threadId: string) => useRightPanelDirectMaterials(threadId),
    { initialProps: "thread-A" });
  let done!: Promise<void>;
  act(() => { done = result.current.uploadFiles(files("pending")); });
  rerender("thread-B");
  expect(result.current.items).toHaveLength(0);
  rerender("thread-A");
  expect(result.current.items[0]?.uploadState).toBe("uploading");
  act(() => { result.current.removeItem(result.current.items[0]!.id); });
  rerender("thread-B");
  await act(async () => { release(attachment("pending")); await done; });
  rerender("thread-A");
  expect(result.current.items).toHaveLength(0);
});


it.each([
  ["text/plain", "查看原文"],
  ["image/png", "查看识别文字"],
  ["audio/wav", "查看转录稿"],
  ["video/mp4", "查看转录稿"],
])("labels the available excerpt for %s", (mime, label) => {
  const item = {
    ...attachment("source"), mime, uploadState: "ready", extractionStatus: "extracted",
  } as const;
  const view = render(<RightPanelMaterialCard compact item={item} />);
  const toggle = screen.getByRole("button", { name: label });
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(toggle);
  expect(screen.getByText("excerpt source")).toBeVisible();
  view.unmount();
});
