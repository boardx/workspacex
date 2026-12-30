import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FeedbackProvider } from "@/components/feedback/feedback-provider";
import { FeedbackButton } from "@/components/feedback/feedback-button";
import { FEEDBACK_ATTACHMENT_LIMIT } from "@/lib/live-feedback";
import { captureFeedback, screenshotFile } from "@/components/feedback/capture-feedback";

const ports = vi.hoisted(() => ({ api: vi.fn(), upload: vi.fn(), auth: vi.fn() }));
vi.mock("@/lib/api-client", async load => ({ ...(await load<typeof import("@/lib/api-client")>()), apiRequest: ports.api }));
vi.mock("@/lib/live-feedback", async load => ({ ...(await load<typeof import("@/lib/live-feedback")>()), uploadFeedbackAttachment: ports.upload }));
vi.mock("@/components/session/session-provider", () => ({ useOptionalSession: ports.auth }));
vi.mock("@/components/feedback/capture-feedback", () => ({ captureFeedback: vi.fn(), screenshotFile: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => "/share/chat/private-token", useRouter: () => ({ push: vi.fn() }) }));

const image = new File(["sample"], "paste.png", { type: "image/png" });
const revoke = vi.fn();
const app = () => (
  <FeedbackProvider floating>
    <FeedbackProvider>
      <FeedbackButton target={{ kind: "agent", agentId: "a" }} targetLabel="Agent" testid="agent-entry" />
    </FeedbackProvider>
  </FeedbackProvider>
);
const byId = screen.getByTestId;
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
  vi.mocked(captureFeedback).mockResolvedValue(document.createElement("canvas"));
  vi.mocked(screenshotFile).mockResolvedValue(new File(["png"], "screenshot.png", { type: "image/png" }));
  fireEvent.click(byId("feedback-screenshot"));
  await screen.findByTestId("feedback-screenshot-preview");
  expect(ports.upload).toHaveBeenCalledTimes(2);
  fireEvent.click(byId("feedback-screenshot-confirm"));
  await waitFor(() => expect(ports.upload).toHaveBeenCalledTimes(3));
  expect(revoke).not.toHaveBeenCalled();
  fireEvent.click(byId("feedback-proceed-review"));
  fireEvent.click(await screen.findByTestId("feedback-submit"));
  await waitFor(() => expect(ports.api).toHaveBeenCalledWith("/feedback", expect.objectContaining({
    body: expect.objectContaining({ occurredRoute: "/share/chat/[token]", attachmentIds: ["id-1", "id-2", "id-3"] }),
  })));
  await waitFor(() => expect(revoke).toHaveBeenCalledTimes(3));
});

it("hides the whole backdrop by default, restores after cancellation, and allows including the dialog without losing the draft", async () => {
  let finish!: (frame: HTMLCanvasElement) => void;
  vi.mocked(captureFeedback).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  render(app());
  fireEvent.click(byId("floating-feedback-button"));
  const input = byId("feedback-detail-input");
  fireEvent.change(input, { target: { value: "Unsaved" } });
  for (const hidden of [true, false]) {
    if (!hidden) fireEvent.click(byId("feedback-screenshot-hide"));
    fireEvent.click(byId("feedback-screenshot"));
    expect(byId("feedback-dialog-backdrop").classList.contains("opacity-0")).toBe(hidden);
    await act(async () => finish(document.createElement("canvas")));
    fireEvent.click(byId("feedback-screenshot-cancel"));
    expect(byId("feedback-dialog-backdrop")).toBeVisible();
    expect(input).toHaveValue("Unsaved");
  }
  vi.mocked(captureFeedback).mockRejectedValue(new DOMException("Denied", "NotAllowedError"));
  fireEvent.click(byId("feedback-screenshot-hide"));
  fireEvent.click(byId("feedback-screenshot"));
  expect(await screen.findByText(/截图已取消/)).toBeVisible();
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
