import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MeetingCenter } from "@/components/workspace-messaging/meeting/center";
import { meetingCode } from "@/components/workspace-messaging/meeting/meeting-code";
import { ApiError } from "@/lib/api-client";
import type { HuddleSession, MeetingPlan } from "@/lib/workspace-messaging/meeting-api";

const api = vi.hoisted(() => ({
  listMeetingPlans: vi.fn(),
  listMeetings: vi.fn(),
  createMeetingPlan: vi.fn(),
  updateMeetingPlan: vi.fn(),
  cancelMeetingPlan: vi.fn(),
}));
vi.mock("@/components/shell/edition-switch", () => ({ EditionSwitch: () => <span>切换云端</span> }));
vi.mock("@/lib/workspace-messaging/meeting-api", () => ({
  ...api,
  MEETING_PLAN_CONFLICT: "MEETING_PLAN_CONFLICT",
  MEETING_PLAN_PAST: "MEETING_PLAN_PAST",
}));

const props = {
  token: "one",
  selfId: "me",
  rooms: [{ roomId: "r", name: "研发组" }],
  active: [],
  liveStatus: "ready" as const,
  local: false,
  open: vi.fn(),
  report: vi.fn(),
  resume: vi.fn(),
  currentRoom: null,
  refreshRooms: vi.fn(),
  refreshKey: 0,
};
const live: HuddleSession = {
  huddleId: "live",
  roomId: "r",
  roomName: "研发组",
  title: "设计评审",
  theme: "warm_studio",
  startedAt: new Date().toISOString(),
  participants: [],
  startedByUserId: "them",
  active: true,
  mode: "video",
  meeting: true,
  planId: "reservation",
};
const plan: MeetingPlan = {
  planId: "p",
  roomId: "r",
  title: "产品周会",
  createdByUserId: "me",
  note: "汇总评审意见",
  startsAt: new Date().toISOString(),
  durationMinutes: 30,
};

const click = (id: string) => fireEvent.click(screen.getByTestId(id));
const fill = (id: string, value: string) => fireEvent.change(screen.getByTestId(id), { target: { value } });
const byCode = (code: string) => {
  click("open-join");
  fill("join-id", code);
  click("join-next");
};

beforeEach(() => {
  vi.resetAllMocks();
  HTMLDialogElement.prototype.showModal ??= function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function () {
    this.open = false;
  };
  api.listMeetingPlans.mockResolvedValue([]);
  api.listMeetings.mockResolvedValue([]);
});
afterEach(cleanup);

describe("独立会议中心", () => {
  it("waits for active meetings before resolving a number, even when plans are ready", async () => {
    const ui = render(<MeetingCenter {...props} liveStatus="loading" />);
    await screen.findByTestId("empty");
    click("open-join");
    fill("join-id", meetingCode("reservation"));
    expect(screen.getByTestId("join-next")).toBeDisabled();
    ui.rerender(<MeetingCenter {...props} liveStatus="failed" />);
    expect(screen.getByRole("alert")).toHaveTextContent("日程暂不可用");
    ui.rerender(<MeetingCenter {...props} active={[live]} />);
    click("join-next");
    expect(props.open).toHaveBeenCalledWith(expect.objectContaining({ expectedId: "live" }));
  });

  it("preserves an edited title on transient refresh failure but closes on confirmed removal", async () => {
    api.listMeetingPlans.mockResolvedValueOnce([plan]).mockRejectedValueOnce(new Error("offline"));
    const ui = render(<MeetingCenter {...props} />);
    fireEvent.click(await screen.findByTestId("detail-p"));
    click("edit-event");
    fill("schedule-title", "修改中的主题");
    ui.rerender(<MeetingCenter {...props} refreshKey={1} />);
    await screen.findByTestId("err-schedule");
    expect(screen.getByTestId("schedule-title")).toHaveValue("修改中的主题");
    ui.rerender(<MeetingCenter {...props} refreshKey={2} />);
    await screen.findByTestId("refresh-stale");
    expect(screen.queryByTestId("schedule-title")).toBeNull();
  });

  it("keeps local workspaces off the network and offers cloud access", async () => {
    render(<MeetingCenter {...props} local />);
    expect(await screen.findByText("切换云端")).toBeVisible();
    expect(api.listMeetingPlans).not.toHaveBeenCalled();
    expect(api.listMeetings).not.toHaveBeenCalled();
  });
  it("opens a private preview for the room the user picked, never joining implicitly", async () => {
    render(<MeetingCenter {...props} />);
    await screen.findByTestId("empty");
    click("open-quick");
    fill("quick-room", "r");
    expect(props.open).not.toHaveBeenCalled();
    click("quick-next");
    expect(props.open).toHaveBeenCalledWith(
      expect.objectContaining({ roomId: "r", name: "研发组", mode: "video" }),
    );
  });
  it("matches only live authorized meetings by number, preserving the exact live session, even for a consumed plan", async () => {
    api.listMeetingPlans.mockResolvedValue([{ ...plan, planId: "reservation" }]);
    render(
      <MeetingCenter
        {...props}
        active={[live, { ...live, huddleId: "other", planId: undefined, meeting: undefined }]}
      />,
    );
    await screen.findByText("会议结束后，可在这里查看报告。");
    expect(screen.queryByTestId("event-reservation")).toBeNull();
    byCode(meetingCode("other"));
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(props.open).not.toHaveBeenCalled();
    fill("join-id", meetingCode("reservation").replaceAll(" ", ""));
    click("join-next");
    await waitFor(() =>
      expect(props.open).toHaveBeenCalledWith(
        expect.objectContaining({ roomId: "r", expectedId: "live", name: "设计评审" }),
      ),
    );
  });
  it("does not pick a meeting on code collision", async () => {
    expect(meetingCode("Aa")).toBe(meetingCode("BB"));
    render(
      <MeetingCenter
        {...props}
        active={["Aa", "BB"].map((huddleId) => ({ ...live, huddleId, planId: undefined }))}
      />,
    );
    await screen.findByText("会议结束后，可在这里查看报告。");
    byCode(meetingCode("BB"));
    expect(await screen.findByRole("alert")).toHaveTextContent(/多个|多场/);
    expect(props.open).not.toHaveBeenCalled();
  });
  it("restricts starting, editing and canceling reservations to their organizer", async () => {
    api.listMeetingPlans.mockResolvedValue([{ ...plan, createdByUserId: "them" }]);
    render(<MeetingCenter {...props} />);
    await screen.findByTestId("event-p");
    click("detail-p");
    expect(screen.queryByTestId("edit-event")).toBeNull();
    expect(screen.queryByTestId("delete-event")).toBeNull();
    expect(screen.queryByTestId("detail-join")).toBeNull();
    expect(props.open).not.toHaveBeenCalled();
  });
  it("keeps the agenda available on history errors and allows a manual retry", async () => {
    api.listMeetingPlans.mockResolvedValue([plan]);
    api.listMeetings.mockRejectedValueOnce(new Error("offline"));
    render(<MeetingCenter {...props} />);
    expect(await screen.findByTestId("err-schedule")).toHaveTextContent("会议报告未能加载");
    expect(screen.getByTestId("event-p")).toBeVisible();
    click("retry");
    await waitFor(() => expect(screen.queryByTestId("err-schedule")).toBeNull());
    expect(props.refreshRooms).toHaveBeenCalledOnce();
    expect(api.listMeetings).toHaveBeenCalledTimes(2);
  });
  it("keeps the draft and does not claim success after a scheduling conflict", async () => {
    api.createMeetingPlan.mockRejectedValueOnce(new ApiError(409, "MEETING_PLAN_CONFLICT", null));
    render(<MeetingCenter {...props} />);
    await screen.findByTestId("empty");
    click("open-schedule");
    fill("schedule-title", "团队周会");
    fill("schedule-room", "r");
    click("schedule-save");
    expect(await screen.findByRole("alert")).toHaveTextContent("预约冲突");
    expect(screen.getByTestId("schedule-title")).toHaveValue("团队周会");
    expect(screen.getByTestId("schedule-save")).toBeEnabled();
    expect(screen.queryByTestId("success")).toBeNull();
  });
  it("hands the full selected plan ID to the lobby", async () => {
    api.listMeetingPlans.mockResolvedValue([plan]);
    render(<MeetingCenter {...props} />);
    await screen.findByTestId("event-p");
    byCode(meetingCode(plan.planId));
    await waitFor(() =>
      expect(props.open).toHaveBeenCalledWith(
        expect.objectContaining({ planId: "p", roomId: "r", name: plan.title }),
      ),
    );
  });
  it("validates, saves real local time as UTC, updates and confirms cancel before removal", async () => {
    let rows: MeetingPlan[] = [];
    api.listMeetingPlans.mockImplementation(async () => rows);
    api.createMeetingPlan.mockImplementation(async (_, input) => {
      const item = { ...plan, ...input };
      rows = [item];
      return item;
    });
    api.updateMeetingPlan.mockImplementation(async (_, id, input) => {
      const item = { ...plan, ...input, planId: id };
      rows = [item];
      return item;
    });
    api.cancelMeetingPlan.mockImplementation(async () => {
      rows = [];
    });
    render(<MeetingCenter {...props} />);
    await screen.findByTestId("empty");
    click("open-schedule");
    fill("schedule-room", "r");
    click("schedule-save");
    expect(api.createMeetingPlan).not.toHaveBeenCalled();
    fill("schedule-title", "产品评审");
    fill("schedule-date", "2039-06-28");
    fill("schedule-time", "12:30");
    fill("schedule-duration", "45");
    click("schedule-save");
    await screen.findByTestId("event-p");
    expect(api.createMeetingPlan).toHaveBeenCalledWith(
      "one",
      expect.objectContaining({
        roomId: "r",
        title: "产品评审",
        startsAt: new Date(2039, 5, 28, 12, 30).toISOString(),
        durationMinutes: 45,
      }),
    );
    click("detail-p");
    click("edit-event");
    expect(screen.getByTestId("schedule-room")).toBeDisabled();
    fill("schedule-title", "设计联席会");
    click("schedule-save");
    await screen.findByText("设计联席会");
    expect(api.updateMeetingPlan).toHaveBeenCalledWith(
      "one",
      "p",
      expect.objectContaining({ title: "设计联席会" }),
    );
    click("detail-p");
    click("delete-event");
    expect(api.cancelMeetingPlan).not.toHaveBeenCalled();
    click("yes-cancel");
    await waitFor(() => expect(screen.queryByTestId("event-p")).toBeNull());
    expect(api.cancelMeetingPlan).toHaveBeenCalledWith("one", "p");
  });
  it("invalidates late responses when changing identity and refreshes history after the meeting", async () => {
    let resolve!: (rows: MeetingPlan[]) => void;
    api.listMeetingPlans.mockReturnValueOnce(
      new Promise<MeetingPlan[]>((accept) => {
        resolve = accept;
      }),
    );
    const ui = render(<MeetingCenter {...props} />);
    await waitFor(() => expect(api.listMeetingPlans).toHaveBeenCalledOnce());
    ui.rerender(<MeetingCenter {...props} token="two" selfId="other" />);
    await screen.findByTestId("empty");
    await act(async () => resolve([plan]));
    expect(screen.queryByText(plan.title)).toBeNull();
    api.listMeetings.mockResolvedValue([{ ...live, endedAt: new Date().toISOString() }]);
    ui.rerender(<MeetingCenter {...props} token="two" selfId="other" refreshKey={1} />);
    await screen.findByTestId("report-live");
    click("report-live");
    expect(props.report).toHaveBeenCalledWith(live.huddleId);
    click("refresh-meetings");
    expect(props.refreshRooms).toHaveBeenCalledOnce();
  });
});
