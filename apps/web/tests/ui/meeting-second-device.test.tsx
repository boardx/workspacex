import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { operations } from "@repo/contracts/workspace-messaging";
import { ApiError } from "@/lib/api-client";
import type { WorkspaceYjsClient } from "@/lib/workspace-messaging/yjs-client";
import { MeetingSessionProvider } from "@/components/workspace-messaging/meeting/meeting-session";
import { Meetings } from "@/components/workspace-messaging/meeting/meetings";

const mocks = vi.hoisted(() => ({
  account: { sessionToken: "account", userId: "bob", currentOrgId: "one" },
  request: vi.fn(), join: vi.fn(), list: vi.fn(), lease: vi.fn(), release: vi.fn(),
  call: vi.fn(), stage: vi.fn(), abandon: vi.fn(), leave: vi.fn(),
}));
vi.mock("@/lib/api-client", async (original) => ({
  ...await original<typeof import("@/lib/api-client")>(), apiRequest: mocks.request,
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(location.search) }));
vi.mock("@/components/session/session-provider", () => ({
  useOptionalSession: () => ({ session: mocks.account, status: "authenticated" }),
}));
vi.mock("@/components/shell/edition-switch", () => ({ EditionSwitch: () => null }));
vi.mock("@/lib/workspace-messaging/api", () => ({ listActiveHuddles: mocks.list }));
vi.mock("@/lib/workspace-messaging/meeting-api", () => ({ joinMeeting: mocks.join, leaveMeeting: mocks.leave }));
vi.mock("@/lib/workspace-messaging/meeting-call", () => ({ MeetingCall: mocks.call }));
vi.mock("@/lib/workspace-messaging/yjs-client", () => ({ acquireWorkspaceYjsClient: mocks.lease }));
vi.mock("@/components/workspace-messaging/meeting/report", () => ({ Report: () => <div>账号报告</div> }));
vi.mock("@/components/workspace-messaging/meeting/stage", () => ({
  Stage: (props: { guest: boolean; token: string }) => {
    mocks.stage(props);
    return <div>{props.guest ? "访客会中" : "账号会中"}</div>;
  },
}));

const id = "115a62db-19a0-488e-b96b-7d87d93a1851";
const roomId = "eff9fc18-bf3c-421a-b5b6-41e371700b6c";
const meeting = {
  huddleId: id, roomId: id, active: true, mode: "video", title: "评审会",
  meeting: true, standalone: true, startedAt: new Date().toISOString(),
};
const pass = { token: "guest", userId: "meeting-guest-abcd", displayName: "访客 ABCD", meeting };
const linked = { ...meeting, roomId, standalone: undefined, participants: [{ userId: "bob" }] };
const client = { onState: () => () => {}, connectionState: "connected" } as unknown as WorkspaceYjsClient;
const tree = () => (
  <MeetingSessionProvider>
    <Meetings token={mocks.account.sessionToken} selfId="bob" name="Bob" local={false} client={client}
      connected blocked={false} joinSpatial={vi.fn()} onShared={vi.fn()} />
  </MeetingSessionProvider>
);

beforeEach(() => {
  vi.resetAllMocks();
  Object.assign(mocks.account, { sessionToken: "account", userId: "bob", currentOrgId: "one" });
  HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
  HTMLDialogElement.prototype.close ??= function () { this.open = false; };
  vi.stubGlobal("RTCPeerConnection", class {});
  vi.stubGlobal("MediaStream", class { getTracks() { return []; } });
  window.history.replaceState(null, "", "/workspace/messages?room=" + roomId + "&meeting=" + id);
  mocks.list.mockResolvedValue({ items: [linked] });
  mocks.request.mockResolvedValue(pass);
  mocks.join.mockRejectedValueOnce(new ApiError(409, "MEETING_ALREADY_JOINED", {}));
  mocks.lease.mockReturnValue({ client, release: mocks.release });
  mocks.call.mockImplementation(function () {
    return { snapshot: () => ({ session: meeting }), subscribe: () => () => {}, abandon: mocks.abandon };
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

it("offers a separate guest seat only after a conflict, keeping recording and account credentials isolated", async () => {
  const view = render(tree());
  fireEvent.change(await screen.findByTestId("meeting-display-name"), { target: { value: "小沈" } });
  fireEvent.click(screen.getByTestId("lobby-record"));
  expect(screen.queryByTestId("join-as-guest")).toBeNull();
  fireEvent.click(screen.getByTestId("join-meeting"));
  const guest = await screen.findByTestId("join-as-guest");
  expect(mocks.request).not.toHaveBeenCalled();
  expect(mocks.join).toHaveBeenCalledWith("account", roomId, expect.objectContaining({ record: true }));
  mocks.join.mockResolvedValueOnce(meeting);
  fireEvent.click(guest);
  await screen.findByText("访客会中");
  expect(mocks.request).toHaveBeenCalledWith(operations.createMeetingGuest.path,
    expect.objectContaining({ sessionToken: null, body: { huddleId: id } }));
  expect(mocks.join).toHaveBeenLastCalledWith("guest", id, {
    mode: "video", expectedId: id, meetingDisplayName: "小沈", record: false,
  });
  expect(mocks.call).toHaveBeenCalledWith("guest", pass.userId, client, meeting, expect.any(MediaStream), false, expect.any(Function));
  expect(mocks.call.mock.calls[0]?.[4].getTracks()).toEqual([]);
  expect(mocks.lease).toHaveBeenCalledWith("guest");
  expect(mocks.leave).not.toHaveBeenCalled();
  Object.assign(mocks.account, { sessionToken: "rotated", currentOrgId: "two" });
  view.rerender(tree());
  expect(mocks.stage).toHaveBeenLastCalledWith(expect.objectContaining({ token: "guest", guest: true }));
  expect(mocks.release).not.toHaveBeenCalled();
  act(() => mocks.call.mock.calls[0]?.[6](id));
  expect(mocks.release).toHaveBeenCalledOnce();
  expect(screen.queryByText("账号报告")).toBeNull();
  expect(screen.getByText("会议已结束。")).toBeVisible();
});

it("still validates a password and allows retry without disclosing the private conversation", async () => {
  mocks.list.mockResolvedValue({ items: [{ ...linked, passwordRequired: true }] });
  mocks.join.mockRejectedValueOnce(new ApiError(403, "MEETING_PASSWORD_INVALID", {})).mockResolvedValueOnce(meeting);
  const view = render(tree());
  const field = await screen.findByTestId("meeting-password");
  const value = crypto.randomUUID().slice(0, 8);
  fireEvent.change(field, { target: { value } });
  fireEvent.click(screen.getByTestId("join-meeting"));
  fireEvent.click(await screen.findByTestId("join-as-guest"));
  expect(await screen.findByTestId("meeting-password-error")).toHaveTextContent("密码错误");
  expect(field).toHaveValue("");
  expect(screen.getByTestId("join-as-guest")).toBeDisabled();
  expect(mocks.call).not.toHaveBeenCalled();
  expect(mocks.join).toHaveBeenLastCalledWith("guest", id, expect.objectContaining({ password: value }));
  fireEvent.change(field, { target: { value: value + "x" } });
  fireEvent.click(screen.getByTestId("join-as-guest"));
  await screen.findByText("访客会中");
  expect(mocks.join).toHaveBeenLastCalledWith("guest", id, expect.objectContaining({ password: value + "x" }));
  mocks.account.userId = "another";
  view.rerender(tree());
  expect(mocks.abandon).toHaveBeenCalledOnce();
  expect(mocks.release).toHaveBeenCalledOnce();
});

it("never joins a replacement meeting or issues a guest request after an unrelated rejection", async () => {
  mocks.join.mockRejectedValueOnce(new ApiError(403, "FORBIDDEN", {}));
  mocks.request.mockResolvedValueOnce({ ...pass, meeting: { ...meeting, roomId, huddleId: roomId } });
  render(tree());
  fireEvent.click(await screen.findByTestId("join-meeting"));
  fireEvent.click(await screen.findByTestId("join-as-guest"));
  await screen.findByText("会议已变化，请重新打开邀请。");
  expect(mocks.join).toHaveBeenCalledTimes(1);
  expect(mocks.call).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId("join-meeting"));
  await screen.findByText(/入会失败/);
  expect(mocks.request).toHaveBeenCalledTimes(1);
  expect(screen.queryByTestId("join-as-guest")).toBeNull();
});

it("cleans up only the newly admitted guest seat when the mobile page closes during a request", async () => {
  let resolve!: (result: unknown) => void;
  mocks.join.mockReturnValueOnce(new Promise((done) => { resolve = done; }));
  render(tree());
  fireEvent.click(await screen.findByTestId("join-meeting"));
  fireEvent.click(await screen.findByTestId("join-as-guest"));
  await waitFor(() => expect(mocks.join).toHaveBeenCalledTimes(2));
  fireEvent(window, new Event("pagehide"));
  const joinedAt = new Date().toISOString();
  await act(async () => resolve({ ...meeting, participants: [{ userId: "bob" }, { userId: pass.userId, joinedAt }] }));
  expect(mocks.leave).toHaveBeenCalledTimes(1);
  expect(mocks.leave).toHaveBeenCalledWith(pass.token, id, id, undefined, joinedAt);
  expect(mocks.call).not.toHaveBeenCalled();
});

it("lets the account retry on this device after the other device left", async () => {
  render(tree());
  mocks.join.mockResolvedValueOnce(linked);
  fireEvent.click(await screen.findByTestId("join-meeting"));
  fireEvent.click(await screen.findByText("账号重试"));
  await screen.findByText("账号会中");
  expect(mocks.request).not.toHaveBeenCalled();
  expect(mocks.join).toHaveBeenLastCalledWith("account", roomId, expect.objectContaining({ expectedId: id }));
});
