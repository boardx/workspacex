import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FeedbackProvider } from "@/components/feedback/feedback-provider";
import { FeedbackButton } from "@/components/feedback/feedback-button";
import { FEEDBACK_ATTACHMENT_LIMIT } from "@/lib/live-feedback";
import { captureFeedback, drawSelection, freezeFeedback, type SnipFrame } from "@/components/feedback/capture-feedback";
import { createTargetPicker } from "@/components/feedback/snip-targets";

const ports = vi.hoisted(() => ({ api: vi.fn(), upload: vi.fn(), auth: vi.fn() }));
vi.mock("@/lib/api-client", async load => ({ ...(await load<typeof import("@/lib/api-client")>()), apiRequest: ports.api }));
vi.mock("@/lib/live-feedback", async load => ({ ...(await load<typeof import("@/lib/live-feedback")>()), uploadFeedbackAttachment: ports.upload }));
vi.mock("@/components/session/session-provider", () => ({ useOptionalSession: ports.auth }));
vi.mock("@/components/feedback/capture-feedback", async load => ({
  ...(await load<typeof import("@/components/feedback/capture-feedback")>()),
  captureFeedback: vi.fn(), drawSelection: vi.fn(), freezeFeedback: vi.fn(),
}));
vi.mock("@/components/feedback/snip-targets", () => ({ createTargetPicker: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => "/share/chat/private-token", useRouter: () => ({ push: vi.fn() }) }));

const image = new File(["sample"], "paste.png", { type: "image/png" });
const screenshot = new File(["png"], "screenshot.png", { type: "image/png" });
const revoke = vi.fn();
const app = () => (
  <FeedbackProvider floating>
    <FeedbackProvider>
      <FeedbackButton target={{ kind: "agent", agentId: "a" }} targetLabel="Agent" testid="agent-entry" />
    </FeedbackProvider>
  </FeedbackProvider>
);
const byId = screen.getByTestId;
let frame: SnipFrame;

async function openScreenshot() {
  await act(async () => { fireEvent.click(byId("feedback-screenshot")); });
}

function drag(target: string, x: number, y: number, endX: number, endY: number) {
  const surface = byId("feedback-screenshot-area");
  const pointer = { pointerId: 1, button: 0 };
  fireEvent.pointerDown(byId(target), { ...pointer, clientX: x, clientY: y });
  fireEvent.pointerMove(surface, { ...pointer, clientX: endX, clientY: endY });
  fireEvent.pointerUp(surface, { ...pointer, clientX: endX, clientY: endY });
}

beforeEach(() => {
  frame = { source: document.createElement("canvas"), scale: 1 };
  frame.source.width = window.innerWidth;
  frame.source.height = window.innerHeight;
  vi.mocked(freezeFeedback).mockResolvedValue(frame);
  vi.mocked(captureFeedback).mockResolvedValue(screenshot);
  vi.mocked(createTargetPicker).mockReturnValue(() => null);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    clearRect: vi.fn(), drawImage: vi.fn(), fillRect: vi.fn(), strokeRect: vi.fn(),
    getImageData: () => ({ data: new Uint8ClampedArray([18, 52, 86, 255]) }),
  } as unknown as CanvasRenderingContext2D);
  ports.auth.mockReturnValue({ status: "authenticated", session: { userId: "one", currentOrgId: "org" } });
  ports.upload.mockImplementation(async () => ({ attachmentId: "id-" + ports.upload.mock.calls.length }));
  ports.api.mockImplementation(async (path, opts) => {
    if (path === "/feedback/structure-draft") return { kind: "缺陷", title: "Title", detail: "Detail" };
    if (opts?.method === "POST") return { feedbackId: "fb-new", status: "待处理" };
    return { items: [] };
  });
  let id = 0;
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = () => "blob:" + ++id;
    static revokeObjectURL = revoke;
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetAllMocks();
  sessionStorage.clear();
});

it.each(["anonymous", "loading", "dependency-failed"])("keeps the entry visible without accepting uploads during %s", (status) => {
  ports.auth.mockReturnValue({ status, session: null });
  render(app());
  fireEvent.click(byId("floating-feedback-button"));
  expect(screen.getByRole("link")).toHaveAttribute("href", "/login");
  expect(screen.queryByTestId("feedback-attachment-input")).toBeNull();
  expect(ports.api).not.toHaveBeenCalled();
});

it("shares a single dialog with scoped entries and closes it on account change", () => {
  const view = render(app());
  fireEvent.click(byId("agent-entry"));
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
  expect(byId("feedback-dialog-title")).toHaveTextContent("Agent");
  expect(screen.queryByTestId("floating-feedback-button")).toBeNull();
  ports.auth.mockReturnValue({ status: "authenticated", session: { userId: "two", currentOrgId: "org" } });
  view.rerender(app());
  expect(screen.queryByTestId("feedback-dialog")).toBeNull();
});

it("keeps text paste intact, uploads one copy per pasted image, and submits all three sources without a private URL token", async () => {
  render(app());
  fireEvent.click(byId("floating-feedback-button"));
  const input = byId("feedback-detail-input");
  expect(fireEvent.paste(input, { clipboardData: { files: [], items: [{ kind: "string", type: "text/plain" }] } })).toBe(true);
  fireEvent.change(input, { target: { value: "Issue" } });
  const items = [{ kind: "file", type: image.type, getAsFile: () => image }];
  expect(fireEvent.paste(input, { clipboardData: { files: [image], items } })).toBe(false);
  fireEvent.change(byId("feedback-attachment-input"), { target: { files: [image] } });
  expect(ports.upload).toHaveBeenCalledTimes(2);
  await openScreenshot();
  fireEvent.click(byId("feedback-screenshot-full"));
  expect(captureFeedback).not.toHaveBeenCalled();
  expect(ports.upload).toHaveBeenCalledTimes(2);
  fireEvent.click(byId("feedback-screenshot-confirm"));
  await waitFor(() => expect(ports.upload).toHaveBeenCalledTimes(3));
  expect(captureFeedback).toHaveBeenCalledWith({
    x: 0, y: 0, width: window.innerWidth, height: window.innerHeight,
  }, expect.any(AbortSignal), frame, [], null);
  expect(ports.upload).toHaveBeenLastCalledWith(screenshot, screenshot.type);
  expect(revoke).not.toHaveBeenCalled();
  fireEvent.click(byId("feedback-proceed-review"));
  fireEvent.click(await screen.findByTestId("feedback-submit"));
  await waitFor(() => expect(ports.api).toHaveBeenCalledWith("/feedback", expect.objectContaining({
    body: expect.objectContaining({ occurredRoute: "/share/chat/[token]", attachmentIds: ["id-1", "id-2", "id-3"] }),
  })));
  await waitFor(() => expect(revoke).toHaveBeenCalledTimes(3));
});

it("draws, moves and resizes on a single frozen frame and encodes only the confirmed selection", async () => {
  render(app());
  fireEvent.click(byId("floating-feedback-button"));
  await openScreenshot();
  expect(byId("feedback-screenshot-overlay")).toHaveAttribute("data-html2canvas-ignore");
  expect(screen.queryByTestId("feedback-screenshot-confirm")).toBeNull();
  drag("feedback-screenshot-area", 300, 250, 100, 50);
  expect(byId("feedback-screenshot-selection")).toHaveStyle({ left: "100px", top: "50px", width: "200px", height: "200px" });
  drag("feedback-screenshot-selection", 160, 120, 180, 150);
  drag("feedback-screenshot-handle-se", 320, 280, 400, 310);
  expect(byId("feedback-screenshot-selection")).toHaveStyle({ left: "120px", top: "80px", width: "280px", height: "230px" });
  expect(captureFeedback).not.toHaveBeenCalled();
  expect(ports.upload).not.toHaveBeenCalled();
  fireEvent.click(byId("feedback-screenshot-confirm"));
  await waitFor(() => expect(ports.upload).toHaveBeenCalledTimes(1));
  expect(captureFeedback).toHaveBeenCalledTimes(1);
  expect(freezeFeedback).toHaveBeenCalledTimes(1);
  expect(captureFeedback).toHaveBeenCalledWith({ x: 120, y: 80, width: 280, height: 230 }, expect.any(AbortSignal), frame, [], null);
  expect(screen.queryByTestId("feedback-screenshot-overlay")).toBeNull();
  expect(byId("feedback-dialog-backdrop")).toBeVisible();
});

it("selects a detected control on click and exports the same marks shown after undo and redo", async () => {
  const target = { x: 40, y: 50, width: 400, height: 300 };
  const pick = vi.fn(() => target);
  vi.mocked(createTargetPicker).mockReturnValue(pick);
  render(app());
  fireEvent.click(byId("floating-feedback-button"));
  await openScreenshot();
  fireEvent.pointerMove(byId("feedback-screenshot-area"), { pointerId: 1, clientX: 100, clientY: 80 });
  expect(byId("feedback-screenshot-lens")).toHaveTextContent("#123456");
  drag("feedback-screenshot-area", 100, 80, 100, 80);
  expect(pick).toHaveBeenCalledWith(100, 80);
  expect(byId("feedback-screenshot-selection")).toHaveStyle({ left: "40px", top: "50px", width: "400px", height: "300px" });
  expect(byId("feedback-screenshot-undo")).toBeDisabled();
  fireEvent.click(byId("feedback-screenshot-rect"));
  fireEvent.click(byId("feedback-screenshot-size-6"));
  fireEvent.click(byId("feedback-screenshot-ink-1677e8"));
  drag("feedback-screenshot-selection", 80, 100, 160, 180);
  fireEvent.click(byId("feedback-screenshot-arrow"));
  drag("feedback-screenshot-selection", 300, 260, 180, 200);
  const box = expect.objectContaining({ tool: "rect", size: 6, color: "#1677e8" });
  const arrow = expect.objectContaining({ tool: "arrow" });
  fireEvent.click(byId("feedback-screenshot-undo"));
  expect(drawSelection).toHaveBeenLastCalledWith(expect.any(HTMLCanvasElement), target, frame, [box]);
  fireEvent.click(byId("feedback-screenshot-redo"));
  expect(drawSelection).toHaveBeenLastCalledWith(expect.any(HTMLCanvasElement), target, frame, [box, arrow]);
  expect(byId("feedback-screenshot-redo")).toBeDisabled();
  expect(captureFeedback).not.toHaveBeenCalled();
  expect(ports.upload).not.toHaveBeenCalled();
  fireEvent.click(byId("feedback-screenshot-confirm"));
  await waitFor(() => expect(ports.upload).toHaveBeenCalledTimes(1));
  expect(captureFeedback).toHaveBeenCalledWith(target, expect.any(AbortSignal), frame, [box, arrow], expect.any(HTMLCanvasElement));
  expect(freezeFeedback).toHaveBeenCalledTimes(1);
});

it("discards undone edits on a new brush stroke and clears all edits on cancel", async () => {
  render(app());
  fireEvent.click(byId("floating-feedback-button"));
  await openScreenshot();
  drag("feedback-screenshot-area", 40, 50, 440, 350);
  fireEvent.click(byId("feedback-screenshot-rect"));
  drag("feedback-screenshot-selection", 80, 100, 160, 180);
  fireEvent.click(byId("feedback-screenshot-undo"));
  expect(byId("feedback-screenshot-redo")).toBeEnabled();
  fireEvent.click(byId("feedback-screenshot-mosaic"));
  drag("feedback-screenshot-selection", 140, 110, 230, 146);
  expect(byId("feedback-screenshot-redo")).toBeDisabled();
  expect(vi.mocked(drawSelection).mock.lastCall?.[3]).toEqual([expect.objectContaining({ tool: "mosaic" })]);
  fireEvent.click(byId("feedback-screenshot-cancel"));
  expect(captureFeedback).not.toHaveBeenCalled();
  expect(ports.upload).not.toHaveBeenCalled();
  await openScreenshot();
  fireEvent.click(byId("feedback-screenshot-full"));
  expect(byId("feedback-screenshot-undo")).toBeDisabled();
  expect(byId("feedback-screenshot-redo")).toBeDisabled();
  expect(byId("feedback-screenshot-selection").querySelector("canvas")).toBeNull();
});

it("cancels an in-progress highlight without committing it on pointer release", async () => {
  render(app());
  fireEvent.click(byId("floating-feedback-button"));
  await openScreenshot();
  fireEvent.click(byId("feedback-screenshot-full"));
  fireEvent.click(byId("feedback-screenshot-highlight"));
  const surface = byId("feedback-screenshot-area");
  const pointer = { pointerId: 1, button: 0, clientX: 180, clientY: 120 };
  fireEvent.pointerDown(byId("feedback-screenshot-selection"), pointer);
  fireEvent.pointerMove(surface, { ...pointer, clientX: 260 });
  fireEvent.keyDown(surface, { key: "Escape" });
  fireEvent.pointerUp(surface, { ...pointer, clientX: 280 });
  expect(byId("feedback-screenshot-undo")).toBeDisabled();
  drag("feedback-screenshot-selection", 40, 150, 100, 150);
  expect(drawSelection).toHaveBeenLastCalledWith(expect.any(HTMLCanvasElement), expect.anything(), frame,
    [expect.objectContaining({ tool: "highlight", color: "#fadc29" })]);
});

it("copies just the selected PNG without sending it to feedback, even after a clipboard denial", async () => {
  const previous = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  const write = vi.fn().mockRejectedValueOnce(new Error("denied")).mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { write } });
  vi.stubGlobal("ClipboardItem", class {
    constructor(readonly data: Record<string, Promise<File>>) {}
  });
  try {
    render(app());
    fireEvent.click(byId("floating-feedback-button"));
    await openScreenshot();
    drag("feedback-screenshot-area", 40, 50, 440, 350);
    fireEvent.click(byId("feedback-screenshot-copy"));
    expect(await screen.findByText(/无法写入剪贴板/)).toBeVisible();
    fireEvent.click(byId("feedback-screenshot-copy"));
    expect(await screen.findByText("已复制")).toBeVisible();
    expect(captureFeedback).toHaveBeenLastCalledWith({ x: 40, y: 50, width: 400, height: 300 }, expect.any(AbortSignal), frame, [], null);
    expect(await write.mock.calls[1]?.[0][0].data["image/png"]).toBe(screenshot);
    expect(byId("feedback-screenshot-selection")).toBeVisible();
    expect(ports.upload).not.toHaveBeenCalled();
  } finally {
    if (previous) Object.defineProperty(navigator, "clipboard", previous);
    else Reflect.deleteProperty(navigator, "clipboard");
  }
});

it("hides the whole backdrop by default and restores the draft on cancel in either mode", async () => {
  render(app());
  fireEvent.click(byId("floating-feedback-button"));
  const input = byId("feedback-detail-input");
  fireEvent.change(input, { target: { value: "Unsaved" } });
  for (const hidden of [true, false]) {
    if (!hidden) fireEvent.click(byId("feedback-screenshot-hide"));
    await openScreenshot();
    const backdrop = byId("feedback-dialog-backdrop");
    expect(backdrop.classList.contains("opacity-0")).toBe(hidden);
    expect(backdrop.hasAttribute("data-html2canvas-ignore")).toBe(hidden);
    drag("feedback-screenshot-area", 20, 10, 200, 120);
    if (hidden) fireEvent.click(byId("feedback-screenshot-cancel"));
    else fireEvent.keyDown(byId("feedback-screenshot-overlay"), { key: "Escape" });
    expect(screen.queryByTestId("feedback-screenshot-overlay")).toBeNull();
    expect(byId("feedback-dialog-backdrop")).toBeVisible();
    expect(byId("feedback-dialog-backdrop")).not.toHaveAttribute("data-html2canvas-ignore");
    expect(input).toHaveValue("Unsaved");
  }
  expect(freezeFeedback).toHaveBeenCalledTimes(2);
  expect(captureFeedback).not.toHaveBeenCalled();
  expect(ports.upload).not.toHaveBeenCalled();
});

it("keeps canvas shortcuts inside the overlay and returns focus after Escape", async () => {
  render(app());
  fireEvent.click(byId("floating-feedback-button"));
  const trigger = byId("feedback-screenshot");
  await openScreenshot();
  const overlay = byId("feedback-screenshot-overlay");
  const shortcut = vi.fn();
  document.addEventListener("keydown", shortcut);
  try {
    for (const key of ["Delete", "Enter", "Tab", "Escape"]) fireEvent.keyDown(overlay, { key });
    expect(shortcut).not.toHaveBeenCalled();
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(byId("feedback-dialog")).toBeVisible();
  } finally {
    document.removeEventListener("keydown", shortcut);
  }
});

it("does not capture an empty or reset selection and ignores late results after cancellation", async () => {
  let finish!: (file: File) => void;
  vi.mocked(captureFeedback).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  render(app());
  fireEvent.click(byId("floating-feedback-button"));
  await openScreenshot();
  drag("feedback-screenshot-area", 12, 12, 12, 100);
  expect(screen.queryByTestId("feedback-screenshot-confirm")).toBeNull();
  fireEvent.click(byId("feedback-screenshot-full"));
  fireEvent.click(byId("feedback-screenshot-reset"));
  expect(screen.queryByTestId("feedback-screenshot-confirm")).toBeNull();
  expect(captureFeedback).not.toHaveBeenCalled();
  drag("feedback-screenshot-area", 100, 80, 220, 180);
  fireEvent.click(byId("feedback-screenshot-confirm"));
  expect(byId("feedback-screenshot-confirm")).toBeDisabled();
  fireEvent.click(byId("feedback-screenshot-cancel"));
  expect(vi.mocked(captureFeedback).mock.calls[0]?.[1].aborted).toBe(true);
  await act(async () => finish(screenshot));
  expect(ports.upload).not.toHaveBeenCalled();
  expect(byId("feedback-dialog-backdrop")).toBeVisible();
});

it("ignores a late frame when the user cancels while preparing the screenshot", async () => {
  let finish!: (frame: SnipFrame) => void;
  vi.mocked(freezeFeedback).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  render(app());
  fireEvent.click(byId("floating-feedback-button"));
  await openScreenshot();
  fireEvent.click(byId("feedback-screenshot-full"));
  expect(byId("feedback-screenshot-confirm")).toBeDisabled();
  fireEvent.keyDown(byId("feedback-screenshot-overlay"), { key: "Escape" });
  expect(vi.mocked(freezeFeedback).mock.calls[0]?.[0].aborted).toBe(true);
  await act(async () => finish(frame));
  expect(screen.queryByTestId("feedback-screenshot-overlay")).toBeNull();
  expect(byId("feedback-dialog-backdrop")).toBeVisible();
  expect(captureFeedback).not.toHaveBeenCalled();
  expect(ports.upload).not.toHaveBeenCalled();
});

it("restores the feedback window on preparation failure and allows a retry", async () => {
  vi.mocked(freezeFeedback).mockRejectedValueOnce(new Error("Page rendering failed"));
  render(app());
  fireEvent.click(byId("floating-feedback-button"));
  fireEvent.change(byId("feedback-detail-input"), { target: { value: "Unsaved" } });
  await openScreenshot();
  expect(await screen.findByText(/未能截图/)).toBeVisible();
  expect(byId("feedback-dialog-backdrop")).not.toHaveAttribute("data-html2canvas-ignore");
  expect(byId("feedback-detail-input")).toHaveValue("Unsaved");
  expect(captureFeedback).not.toHaveBeenCalled();
  expect(ports.upload).not.toHaveBeenCalled();
  await openScreenshot();
  expect(screen.queryByText(/未能截图/)).toBeNull();
  expect(byId("feedback-screenshot-overlay")).toBeVisible();
  expect(freezeFeedback).toHaveBeenCalledTimes(2);
});

it("restores the draft and offers retry after a failed capture without uploading anything", async () => {
  vi.mocked(captureFeedback).mockRejectedValue(new Error("Could not encode screenshot"));
  render(app());
  fireEvent.click(byId("floating-feedback-button"));
  fireEvent.change(byId("feedback-detail-input"), { target: { value: "Unsaved" } });
  await openScreenshot();
  fireEvent.click(byId("feedback-screenshot-full"));
  fireEvent.click(byId("feedback-screenshot-confirm"));
  expect(await screen.findByText(/未能截图/)).toBeVisible();
  expect(byId("feedback-detail-input")).toHaveValue("Unsaved");
  expect(byId("feedback-screenshot")).toBeEnabled();
  expect(ports.upload).not.toHaveBeenCalled();
});

it("supports item-only clipboards and applies the same quota to pasted images and screenshots", async () => {
  render(app());
  fireEvent.click(byId("floating-feedback-button"));
  const items = Array.from({ length: FEEDBACK_ATTACHMENT_LIMIT + 1 }, () => ({ kind: "file", type: image.type, getAsFile: () => image }));
  await act(async () => { fireEvent.paste(byId("feedback-dialog"), { clipboardData: { items } }); });
  expect(ports.upload).toHaveBeenCalledTimes(FEEDBACK_ATTACHMENT_LIMIT);
  expect(byId("feedback-attachment-quota")).toBeVisible();
  expect(screen.queryByTestId("feedback-screenshot")).toBeNull();
  fireEvent.click(screen.getAllByTestId(/^feedback-attachment-remove-/)[0]!);
  expect(revoke).toHaveBeenCalledTimes(1);
  expect(byId("feedback-screenshot")).toBeVisible();
});

it("intercepts image paste outside the text field and never silently submits a failed upload", async () => {
  const backgroundPaste = vi.fn();
  window.addEventListener("paste", backgroundPaste);
  try {
    ports.upload.mockRejectedValueOnce(new Error("offline"));
    render(app());
    fireEvent.click(byId("floating-feedback-button"));
    fireEvent.change(byId("feedback-detail-input"), { target: { value: "Issue" } });
    fireEvent.paste(document.body, { clipboardData: { files: [image] } });
    await screen.findByTestId(/^feedback-attachment-error-/);
    expect(backgroundPaste).not.toHaveBeenCalled();
    fireEvent.click(byId("feedback-proceed-review"));
    expect(await screen.findByTestId("feedback-submit")).toBeDisabled();
    expect(byId("feedback-save-draft")).toBeDisabled();
    fireEvent.click(screen.getByTestId(/^feedback-attachment-remove-/));
    expect(byId("feedback-submit")).toBeEnabled();
    fireEvent.click(byId("feedback-dialog-close"));
    fireEvent.paste(document.body, { clipboardData: { files: [image] } });
    expect(backgroundPaste).toHaveBeenCalledTimes(1);
  } finally {
    window.removeEventListener("paste", backgroundPaste);
  }
});
