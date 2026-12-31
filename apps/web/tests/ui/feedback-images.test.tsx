import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FeedbackProvider } from "@/components/feedback/feedback-provider";
import { FeedbackButton } from "@/components/feedback/feedback-button";
import { FEEDBACK_ATTACHMENT_LIMIT } from "@/lib/live-feedback";
import { captureFeedback } from "@/components/feedback/capture-feedback";

const ports = vi.hoisted(() => ({ api: vi.fn(), upload: vi.fn(), auth: vi.fn() }));
vi.mock("@/lib/api-client", async load => ({ ...(await load<typeof import("@/lib/api-client")>()), apiRequest: ports.api }));
vi.mock("@/lib/live-feedback", async load => ({ ...(await load<typeof import("@/lib/live-feedback")>()), uploadFeedbackAttachment: ports.upload }));
vi.mock("@/components/session/session-provider", () => ({ useOptionalSession: ports.auth }));
vi.mock("@/components/feedback/capture-feedback", () => ({ captureFeedback: vi.fn() }));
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

function drag(target: string, x: number, y: number, endX: number, endY: number) {
  const surface = byId("feedback-screenshot-area");
  const pointer = { pointerId: 1, button: 0 };
  fireEvent.pointerDown(byId(target), { ...pointer, clientX: x, clientY: y });
  fireEvent.pointerMove(surface, { ...pointer, clientX: endX, clientY: endY });
  fireEvent.pointerUp(surface, { ...pointer, clientX: endX, clientY: endY });
}

beforeEach(() => {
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
  vi.mocked(captureFeedback).mockResolvedValue(screenshot);
  fireEvent.click(byId("feedback-screenshot"));
  fireEvent.click(byId("feedback-screenshot-full"));
  expect(captureFeedback).not.toHaveBeenCalled();
  expect(ports.upload).toHaveBeenCalledTimes(2);
  fireEvent.click(byId("feedback-screenshot-confirm"));
  await waitFor(() => expect(ports.upload).toHaveBeenCalledTimes(3));
  expect(captureFeedback).toHaveBeenCalledWith({
    x: 0, y: 0, width: window.innerWidth, height: window.innerHeight,
  }, expect.any(AbortSignal));
  expect(ports.upload).toHaveBeenLastCalledWith(screenshot, screenshot.type);
  expect(revoke).not.toHaveBeenCalled();
  fireEvent.click(byId("feedback-proceed-review"));
  fireEvent.click(await screen.findByTestId("feedback-submit"));
  await waitFor(() => expect(ports.api).toHaveBeenCalledWith("/feedback", expect.objectContaining({
    body: expect.objectContaining({ occurredRoute: "/share/chat/[token]", attachmentIds: ["id-1", "id-2", "id-3"] }),
  })));
  await waitFor(() => expect(revoke).toHaveBeenCalledTimes(3));
});

it("draws, moves and resizes on the page and renders only the final selection after confirmation", async () => {
  vi.mocked(captureFeedback).mockResolvedValue(screenshot);
  render(app());
  fireEvent.click(byId("floating-feedback-button"));
  fireEvent.click(byId("feedback-screenshot"));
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
  expect(captureFeedback).toHaveBeenCalledWith({ x: 120, y: 80, width: 280, height: 230 }, expect.any(AbortSignal));
  expect(screen.queryByTestId("feedback-screenshot-overlay")).toBeNull();
  expect(byId("feedback-dialog-backdrop")).toBeVisible();
});

it("hides the whole backdrop by default and restores the draft on cancel in either mode", () => {
  render(app());
  fireEvent.click(byId("floating-feedback-button"));
  const input = byId("feedback-detail-input");
  fireEvent.change(input, { target: { value: "Unsaved" } });
  for (const hidden of [true, false]) {
    if (!hidden) fireEvent.click(byId("feedback-screenshot-hide"));
    fireEvent.click(byId("feedback-screenshot"));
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
  expect(captureFeedback).not.toHaveBeenCalled();
  expect(ports.upload).not.toHaveBeenCalled();
});

it("keeps canvas shortcuts inside the overlay and returns focus after Escape", async () => {
  render(app());
  fireEvent.click(byId("floating-feedback-button"));
  const trigger = byId("feedback-screenshot");
  fireEvent.click(trigger);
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
  fireEvent.click(byId("feedback-screenshot"));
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

it("restores the draft and offers retry after a failed capture without uploading anything", async () => {
  vi.mocked(captureFeedback).mockRejectedValue(new Error("Could not encode screenshot"));
  render(app());
  fireEvent.click(byId("floating-feedback-button"));
  fireEvent.change(byId("feedback-detail-input"), { target: { value: "Unsaved" } });
  fireEvent.click(byId("feedback-screenshot"));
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
