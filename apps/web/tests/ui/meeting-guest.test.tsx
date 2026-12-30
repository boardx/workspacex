import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, afterEach, it, vi, expect } from "vitest";
import { meetingDigits, operations } from "@repo/contracts/workspace-messaging";
import { MeetingEntry } from "@/components/workspace-messaging/meeting/meeting-entry";
import { meetingLink } from "@/components/workspace-messaging/meeting/meeting-link";
import { requestGuestPass } from "@/components/workspace-messaging/meeting/guest-pass";
import { ApiError } from "@/lib/api-client";

const mocks = vi.hoisted(() => ({
  request: vi.fn(), getUserMedia: vi.fn(), query: "", state: "anonymous",
}));
vi.mock("@/lib/api-client", async (original) => ({
  ...await original<typeof import("@/lib/api-client")>(), apiRequest: mocks.request,
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(mocks.query) }));
vi.mock("@/components/session/session-provider", () => ({ useOptionalSession: () => ({ status: mocks.state }) }));
vi.mock("@/lib/edition", () => ({ useEdition: () => "cloud" }));
vi.mock("@/components/workspace-messaging/meeting/stage", () => ({ Stage: () => null }));

const id = "115a62db-19a0-488e-b96b-7d87d93a1851";
const plan = "eff9fc18-bf3c-421a-b5b6-41e371700b6c";
const pass = {
  token: "test-guest-pass", userId: "meeting-guest-test", displayName: "访客 ABCD",
  meeting: {
    huddleId: id, roomId: id, active: true, mode: "video", title: "评审会",
    meeting: true, standalone: true, startedAt: new Date().toISOString(),
  },
};
const link = () => meetingLink(id, true);
const invite = () => "invite=" + link().split("/").pop();
const renderEntry = () => render(<MeetingEntry><div>个人工作区</div></MeetingEntry>);
beforeEach(() => {
  mocks.query = invite();
  mocks.state = "anonymous";
  mocks.request.mockReset().mockResolvedValue(pass);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: mocks.getUserMedia, enumerateDevices: async () => [] } });
  HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
  HTMLDialogElement.prototype.close ??= function () { this.open = false; };
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

it("allows a guest name at confirmation while leaving the meeting title and pass intact", async () => {
  vi.stubGlobal("RTCPeerConnection", class {});
  vi.stubGlobal("MediaStream", class { getTracks() { return []; } });
  renderEntry();
  const name = await screen.findByTestId("meeting-display-name");
  expect(name).toHaveValue(pass.displayName);
  expect(screen.getByLabelText("会议主题")).toHaveAttribute("readonly");
  fireEvent.change(name, { target: { value: "  顾问小杨  " } });
  expect(screen.getByText("以 顾问小杨 加入会议")).toBeVisible();
  expect(mocks.request).toHaveBeenCalledTimes(1);
  mocks.request.mockRejectedValueOnce(new Error("admission declined"));
  fireEvent.click(screen.getByTestId("join-meeting"));
  await screen.findByRole("alert");
  expect(mocks.request).toHaveBeenLastCalledWith(operations.startOrJoinHuddle.path.replace(":roomId", id), {
    method: "POST", sessionToken: pass.token,
    body: { meetingDisplayName: "顾问小杨", expectedId: id, mode: "video", record: false },
  });
  expect(screen.getByText("顾问小杨（我）")).toBeVisible();
  expect(mocks.getUserMedia).not.toHaveBeenCalled();
});

it.each(["link", "code"])("asks the guest for a password after resolving the %s and retries with the same pass", async (source) => {
  vi.stubGlobal("RTCPeerConnection", class {});
  vi.stubGlobal("MediaStream", class { getTracks() { return []; } });
  mocks.request.mockResolvedValueOnce({ ...pass, meeting: { ...pass.meeting, passwordRequired: true } })
    .mockRejectedValueOnce(new ApiError(403, "MEETING_PASSWORD_INVALID", {}))
    .mockRejectedValueOnce(new ApiError(403, "ROOM_NOT_FOUND", {}));
  if (source === "code") mocks.query = "";
  renderEntry();
  if (source === "code") {
    fireEvent.change(screen.getByTestId("guest-code"), { target: { value: meetingDigits(id) } });
    fireEvent.click(screen.getByTestId("guest-preview"));
  }
  const password = await screen.findByTestId("meeting-password");
  const join = screen.getByTestId("join-meeting");
  expect(join).toBeDisabled();
  expect(screen.queryByTestId("meeting-password-toggle")).toBeNull();
  fireEvent.change(password, { target: { value: "访客口令" } });
  expect(document.body.innerHTML).not.toContain("访客口令");
  expect(mocks.request).toHaveBeenCalledTimes(1);
  fireEvent.click(join);
  expect(await screen.findByTestId("meeting-password-error")).toHaveTextContent("密码错误");
  expect(password).toHaveValue("");
  expect(join).toBeDisabled();
  expect(mocks.request).toHaveBeenLastCalledWith(operations.startOrJoinHuddle.path.replace(":roomId", id), {
    method: "POST", sessionToken: pass.token,
    body: { expectedId: id, mode: "video", record: false, password: "访客口令" },
  });
  fireEvent.change(password, { target: { value: "再次输入" } });
  fireEvent.click(join);
  expect(await screen.findByRole("alert")).toHaveTextContent("预览已过期");
  expect(mocks.request).toHaveBeenCalledTimes(3);
  expect(mocks.request.mock.calls[2]?.[1].sessionToken).toBe(pass.token);
  expect(document.body.innerHTML).not.toContain("再次输入");
  expect(mocks.getUserMedia).not.toHaveBeenCalled();
});

it("previews a scoped invitation with no account shell, device capture or implicit join", async () => {
  renderEntry();
  await screen.findByTestId("meeting-lobby");
  expect(screen.queryByText("个人工作区")).toBeNull();
  expect(screen.queryByTestId("lobby-record")).toBeNull();
  expect(screen.getByTestId("guest-login")).toHaveAttribute("href",
    "/login?next=" + encodeURIComponent("/workspace/meetings?" + invite()));
  expect(screen.getByTestId("join-meeting")).toBeEnabled();
  expect(mocks.request).toHaveBeenCalledTimes(1);
  expect(mocks.request).toHaveBeenCalledWith(operations.createMeetingGuest.path, expect.objectContaining({
    method: "POST", body: { huddleId: id }, sessionToken: null,
  }));
  expect(mocks.getUserMedia).not.toHaveBeenCalled();
  expect(localStorage.getItem("wsx.sessionToken")).toBeNull();
  expect(document.body.innerHTML).not.toContain(pass.token);
});

it("discards single-use passes before freezing and previews again on browser Back", async () => {
  renderEntry();
  await screen.findByTestId("meeting-lobby");
  fireEvent(window, new PageTransitionEvent("pagehide", { persisted: true }));
  expect(screen.queryByTestId("meeting-lobby")).toBeNull();
  mocks.request.mockResolvedValueOnce({ ...pass, displayName: "访客 NEW" });
  fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
  await screen.findByText("以 访客 NEW 加入会议");
  expect(mocks.request).toHaveBeenCalledTimes(2);
  expect(mocks.getUserMedia).not.toHaveBeenCalled();
});

it("does not request a guest token for an authenticated account or while restoring identity", () => {
  for (const state of ["authenticated", "loading", "dependency-failed"]) {
    mocks.state = state;
    const view = renderEntry();
    expect(screen.getByText("个人工作区")).toBeInTheDocument();
    expect(mocks.request).not.toHaveBeenCalled();
    view.unmount();
  }
});

it("supports manual numbers, clearly reports limits, and retries the exact input", async () => {
  mocks.query = "";
  mocks.request.mockRejectedValueOnce(new ApiError(429, "MEETING_LOOKUP_LIMIT", {}));
  renderEntry();
  expect(mocks.request).not.toHaveBeenCalled();
  const number = meetingDigits(id);
  fireEvent.change(screen.getByTestId("guest-code"), { target: { value: number.match(/.../g)!.join(" ") } });
  fireEvent.click(screen.getByTestId("guest-preview"));
  expect(await screen.findByRole("alert")).toHaveTextContent("尝试次数过多");
  fireEvent.click(screen.getByRole("button", { name: "重试" }));
  await waitFor(() => expect(screen.getByTestId("meeting-lobby")).toBeInTheDocument());
  expect(mocks.request).toHaveBeenLastCalledWith(operations.createMeetingGuest.path, expect.objectContaining({
    body: { code: number }, sessionToken: null,
  }));
});

it("rejects foreign links, mismatched numbers and previews containing channel addresses", async () => {
  const resolve = (value: string) => requestGuestPass(value, new AbortController().signal);
  await expect(resolve("https://other.invalid/m/" + link().split("/").pop())).resolves.toMatchObject({ error: expect.any(String) });
  expect(mocks.request).not.toHaveBeenCalled();
  await expect(resolve(meetingDigits(plan))).resolves.toMatchObject({ error: expect.any(String) });
  mocks.request.mockResolvedValueOnce({ ...pass, meeting: { ...pass.meeting, roomId: plan, standalone: undefined } });
  await expect(resolve(link())).resolves.toMatchObject({ error: expect.any(String) });
  mocks.request.mockResolvedValueOnce({ ...pass, meeting: { ...pass.meeting, planId: plan } });
  await expect(resolve(meetingDigits(plan))).resolves.toMatchObject({ pass: { userId: pass.userId } });
});
