import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MeetingCenter } from "@/components/workspace-messaging/meeting/center";
import { dateKey, offsetDate } from "@/components/workspace-messaging/meeting/center/schedule";
import { meetingAccess, meetingLink } from "@/components/workspace-messaging/meeting/meeting-link";
import { meetingCode } from "@/components/workspace-messaging/meeting/meeting-code";
import { ApiError } from "@/lib/api-client";
import type { HuddleSession, MeetingPlan } from "@/lib/workspace-messaging/meeting-api";

const api = vi.hoisted(() => ({
  listMeetingPlans: vi.fn(),
  listMeetings: vi.fn(),
  previewInstantMeeting: vi.fn(),
  resolveInstantMeeting: vi.fn(),
  createMeetingPlan: vi.fn(),
  updateMeetingPlan: vi.fn(),
  cancelMeetingPlan: vi.fn(),
}));
const directory = vi.hoisted(() => ({ listChannels: vi.fn(), listDirectRooms: vi.fn() }));
vi.mock("@/lib/workspace-messaging/api", () => directory);
vi.mock("@/components/shell/edition-switch", () => ({ EditionSwitch: () => <span>切换云端</span> }));
vi.mock("@/lib/workspace-messaging/meeting-api", () => ({
  ...api,
  MEETING_PLAN_CONFLICT: "MEETING_PLAN_CONFLICT",
  MEETING_PLAN_PAST: "MEETING_PLAN_PAST",
}));

const props = {
  token: "one",
  selfId: "me",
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
  directory.listChannels.mockResolvedValue({
    items: [{ roomId: "r", name: "研发组", isMember: true, archived: false, memberCount: 3 }],
  });
  directory.listDirectRooms.mockResolvedValue({ items: [] });
  api.resolveInstantMeeting.mockImplementation(async (_token: string, digits: string) => {
    if (digits !== meetingCode("reservation").replaceAll(" ", "")) throw new ApiError(404, "ROOM_NOT_FOUND", {});
    return { ...live, standalone: true, roomId: live.huddleId, roomName: "会议" };
  });
});
afterEach(cleanup);

describe("独立会议中心", () => {
  it("V2 是独立的数字人快速会议，保留原视频入口", async () => {
    render(<MeetingCenter {...props} />);
    await screen.findByTestId("empty");
    click("open-quick-v2");
    expect(props.open).toHaveBeenCalledWith({ roomId: "", name: "快速会议 V2", mode: "video", avatarV2: true });
    click("open-quick");
    expect(props.open).toHaveBeenLastCalledWith({ roomId: "", name: "快速会议", mode: "video" });
  });
  it("allows a global lookup while the local agenda loads, retaining matching chat access", async () => {
    const ui = render(<MeetingCenter {...props} liveStatus="loading" />);
    await screen.findByTestId("empty");
    click("open-join");
    fill("join-id", meetingCode("reservation"));
    expect(screen.getByTestId("join-next")).toBeEnabled();
    ui.rerender(<MeetingCenter {...props} liveStatus="failed" />);
    expect(screen.getByRole("alert")).toHaveTextContent("日程暂不可用");
    expect(screen.getByTestId("join-next")).toBeEnabled();
    ui.rerender(<MeetingCenter {...props} active={[live]} />);
    click("join-next");
    await waitFor(() => expect(props.open).toHaveBeenCalledWith(expect.objectContaining({ expectedId: "live", roomId: "r" })));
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
  it("opens the lobby directly without a room, even while the directory is unavailable", async () => {
    render(<MeetingCenter {...props} liveStatus="failed" />);
    await screen.findByTestId("empty");
    click("open-quick");
    expect(screen.queryByTestId("quick-room")).toBeNull();
    expect(props.open).toHaveBeenCalledWith({ roomId: "", name: "快速会议", mode: "video" });
    expect(api.previewInstantMeeting).not.toHaveBeenCalled();
  });

  it("resumes a minimized meeting without opening a second preview", async () => {
    render(<MeetingCenter {...props} currentRoom="instant" />);
    await screen.findByTestId("empty");
    click("open-quick");
    expect(props.resume).toHaveBeenCalledOnce();
    expect(props.open).not.toHaveBeenCalled();
  });

  it("refreshes history immediately after leaving, even without a room update", async () => {
    const ui = render(<MeetingCenter {...props} currentRoom="instant" />);
    await screen.findByTestId("empty");
    const endedAt = new Date().toISOString();
    api.listMeetings.mockResolvedValue([{
      huddleId: "instant", title: "快速讨论", startedAt: endedAt, endedAt, participants: [],
    }]);
    ui.rerender(<MeetingCenter {...props} currentRoom={null} />);
    expect(await screen.findByTestId("past-instant")).toHaveTextContent("快速讨论");
    expect(api.listMeetings).toHaveBeenCalledTimes(2);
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
    click("schedule-save");
    expect(await screen.findByRole("alert")).toHaveTextContent("预约冲突");
    expect(screen.getByTestId("schedule-title")).toHaveValue("团队周会");
    expect(screen.getByTestId("schedule-save")).toBeEnabled();
    expect(screen.queryByTestId("success")).toBeNull();
  });
  it("does not request a directory for personal or already started plans", async () => {
    api.listMeetingPlans.mockResolvedValue([
      { ...plan, standalone: true },
      { ...plan, planId: "started", huddleId: "live" },
    ]);
    render(<MeetingCenter {...props} />);
    expect(await screen.findByTestId("event-p")).toHaveTextContent("个人日程");
    expect(directory.listChannels).not.toHaveBeenCalled();
    expect(directory.listDirectRooms).not.toHaveBeenCalled();
    click("detail-p");
    expect(screen.queryByRole("link", { name: "查看原会话" })).toBeNull();
    click("detail-join");
    expect(props.open).toHaveBeenCalledWith(expect.objectContaining({ roomId: "", planId: "p" }));
    expect(props.open.mock.calls[0]?.[0]).not.toHaveProperty("roomName");
  });

  it("shows personal plans and resolves legacy direct recipients while channel lookup is pending", async () => {
    directory.listChannels.mockReturnValue(new Promise(() => {}));
    directory.listDirectRooms.mockResolvedValue({ items: [{ roomId: "r", peer: { displayName: "林明" } }] });
    api.listMeetingPlans.mockResolvedValue([plan, { ...plan, planId: "mine", roomId: "mine", standalone: true }]);
    render(<MeetingCenter {...props} />);
    expect(await screen.findByTestId("event-mine")).toHaveTextContent("个人日程");
    await screen.findByText("林明");
    click("enter-p");
    expect(props.open).toHaveBeenCalledWith(expect.objectContaining({ roomId: "r", roomName: "林明" }));
  });

  it("offers the original conversation before launch when no accessible name is available", async () => {
    directory.listDirectRooms.mockRejectedValue(new Error("offline"));
    directory.listChannels.mockResolvedValue({ items: [
      { roomId: "r", name: "未加入", isMember: false, archived: false },
      { roomId: "r", name: "已归档", isMember: true, archived: true },
    ] });
    api.listMeetingPlans.mockResolvedValue([plan]);
    render(<MeetingCenter {...props} />);
    fireEvent.click(await screen.findByTestId("enter-p"));
    expect(props.open).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "查看原会话" })).toHaveAttribute("href", "/workspace/messages?room=r");
    expect(screen.queryByText(/未加入|已归档/)).toBeNull();
    expect(screen.getByText(/会通知该会话的其他成员/)).toBeVisible();
    click("detail-join");
    expect(props.open).toHaveBeenCalledWith(expect.objectContaining({ roomId: "r", planId: "p" }));
  });

  it("shows the same legacy channel recipient in the agenda, edit form and lobby", async () => {
    api.listMeetingPlans.mockResolvedValue([plan]);
    render(<MeetingCenter {...props} />);
    const roomName = "#研发组（3 人）";
    await screen.findByText(roomName);
    click("detail-p");
    click("edit-event");
    expect(screen.getByText(/会通知「#研发组（3 人）」/)).toBeVisible();
    click("cancel-dialog");
    byCode(meetingCode(plan.planId));
    await waitFor(() =>
      expect(props.open).toHaveBeenCalledWith(
        expect.objectContaining({ planId: "p", roomId: "r", name: plan.title, roomName }),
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
    expect(screen.getByTestId<HTMLInputElement>("schedule-title").value).toMatch(/^预约会议 /);
    fill("schedule-title", "产品评审");
    fill("schedule-date", "2039-06-28");
    fill("schedule-time", "12:30");
    fill("schedule-duration", "45");
    click("schedule-save");
    await screen.findByTestId("event-p");
    expect(api.createMeetingPlan).toHaveBeenCalledWith(
      "one",
      expect.objectContaining({
        title: "产品评审",
        startsAt: new Date(2039, 5, 28, 12, 30).toISOString(),
        durationMinutes: 45,
      }),
    );
    click("detail-p");
    click("edit-event");
    expect(screen.queryByTestId("schedule-room")).toBeNull();
    fill("schedule-title", "设计联席会");
    click("schedule-save");
    await screen.findByText("设计联席会");
    expect(api.updateMeetingPlan).toHaveBeenCalledWith(
      "one",
      "p",
      expect.objectContaining({ title: "设计联席会", roomId: "r" }),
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

const crossDay: MeetingPlan = {
  ...plan,
  startsAt: new Date(2039, 0, 31, 23, 45).toISOString(),
};
const previous = {
  ...live,
  huddleId: "ended",
  planId: "old",
  title: "历史周报",
  active: false,
  endedAt: new Date().toISOString(),
  participants: [{ userId: "history", displayName: "李悠" }],
};
const participant = {
  userId: "u",
  displayName: "林晨",
  color: "blue",
  muted: true,
  cameraOn: false,
  handRaised: false,
  screenSharing: false,
  speaking: false,
  seatIndex: 0,
  joinedAt: live.startedAt,
};

describe("日程与报告查找", () => {
  it("matches grouped full-width meeting numbers in reservations and ended session reports", async () => {
    api.listMeetingPlans.mockResolvedValue([plan]);
    api.listMeetings.mockResolvedValue([previous]);
    render(<MeetingCenter {...props} />);
    await screen.findByTestId("event-p");
    click("open-query");
    const grouped = (id: string) =>
      meetingCode(id)
        .replaceAll(" ", "-")
        .replace(/\d/g, (n) => String.fromCharCode(65296 + Number(n)));
    fill("plan-query", grouped("p"));
    expect(screen.getByTestId("event-p")).toBeVisible();
    expect(screen.queryByTestId("past-ended")).toBeNull();
    fill("plan-query", grouped("old"));
    expect(screen.queryByTestId("event-p")).toBeNull();
    click("past-ended");
    expect(props.report).toHaveBeenCalledWith("ended");
  });

  it("finds meetings by agenda notes and current speakers without merging fields", async () => {
    api.listMeetingPlans.mockResolvedValue([crossDay]);
    render(<MeetingCenter {...props} active={[{ ...live, participants: [participant] }]} />);
    await screen.findByText("会议结束后，可在这里查看报告。");
    click("open-query");
    fill("plan-query", "汇总评审意见");
    expect(screen.getByTestId("event-p")).toBeVisible();
    expect(screen.queryByTestId("event-live")).toBeNull();
    fill("plan-query", "林 晨");
    expect(screen.getByTestId("event-live")).toBeVisible();
    expect(screen.queryByTestId("event-p")).toBeNull();
    fill("plan-query", "评审研发组");
    expect(screen.getByTestId("empty")).toHaveTextContent("没有匹配");
  });

  it("filters the report archive independently and recovers from no results", async () => {
    api.listMeetings.mockResolvedValue([previous, { ...previous, huddleId: "second", participants: [] }]);
    render(<MeetingCenter {...props} />);
    await screen.findByTestId("all-reports");
    click("open-query");
    fill("plan-query", "周报");
    click("all-reports");
    fill("history-query", "李悠");
    expect(screen.getByTestId("history-ended")).toBeVisible();
    expect(screen.queryByTestId("history-second")).toBeNull();
    fill("history-query", "不存在");
    click("clear-history");
    click("history-second");
    expect(props.report).toHaveBeenCalledWith("second");
    expect(screen.getByTestId("plan-query")).toHaveValue("周报");
  });

  it("jumps to the next scheduled date and marks only the occupied days across midnight", async () => {
    api.listMeetingPlans.mockResolvedValue([
      { ...crossDay, planId: "later", startsAt: new Date(2039, 2, 1).toISOString() },
      crossDay,
      { ...crossDay, planId: "exact", durationMinutes: 15 },
    ]);
    render(<MeetingCenter {...props} />);
    expect(await screen.findByTestId("next-plan")).toHaveTextContent("1月31日 23:45");
    click("next-plan");
    expect(screen.getByTestId("date-2039-01-31")).toHaveAccessibleName(/2039年1月31日.*2 场会议/);
    expect(screen.getByTestId("event-p")).toHaveTextContent("次日 00:15");
    click("after");
    expect(screen.getByTestId("event-p")).toHaveTextContent("1月31日");
    expect(screen.queryByTestId("event-exact")).toBeNull();
    expect(screen.getByTestId("date-2039-02-01")).toHaveAttribute("data-has", "true");
    expect(screen.getByTestId("date-2039-02-01")).toHaveAccessibleName(/1 场会议/);
  });

  it("clamps the selected day when paging a month and supports keyboard navigation across weeks", async () => {
    api.listMeetingPlans.mockResolvedValue([crossDay]);
    render(<MeetingCenter {...props} />);
    await screen.findByTestId("next-plan");
    click("next-plan");
    click("next-month");
    expect(screen.getByTestId("date-2039-02-28")).toHaveAttribute("aria-pressed", "true");
    click("prev-month");
    const target = screen.getByTestId("date-2039-01-28");
    target.focus();
    fireEvent.keyDown(target, { key: "ArrowDown" });
    expect(screen.getByTestId("date-2039-02-04")).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "PageUp" });
    expect(screen.getByTestId("date-2039-01-04")).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" });
    expect(screen.getByTestId("date-2039-01-03")).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "Home" });
    const home = screen.getByTestId("date-2039-01-03").getAttribute("aria-pressed");
    expect(document.activeElement).toHaveAccessibleName(/星期一/);
    expect(home).toBe("true");
    fireEvent.keyDown(document.activeElement!, { key: "End" });
    expect(document.activeElement).toHaveAccessibleName(/星期日/);
  });

  it("distinguishes imminent meetings from those waiting to start", async () => {
    api.listMeetingPlans.mockResolvedValue([
      plan,
      { ...plan, planId: "soon", startsAt: new Date(Date.now() + 30 * 60000).toISOString() },
    ]);
    render(<MeetingCenter {...props} />);
    await screen.findByTestId("event-p");
    click("open-query");
    fill("plan-query", plan.title);
    expect(screen.getByTestId("countdown-p")).toHaveTextContent("等待开始");
    expect(screen.getByTestId("countdown-soon")).toHaveTextContent("30 分钟后");
  });
});

describe("快速入会与预约管理", () => {
  it("schedules directly on a personal calendar with no directory, room or password", async () => {
    api.createMeetingPlan.mockResolvedValue({ ...plan, standalone: true });
    render(<MeetingCenter {...props} />);
    await screen.findByTestId("empty");
    click("open-schedule");
    expect(screen.queryByTestId("schedule-room")).toBeNull();
    expect(screen.queryByText(/团队会话/)).toBeNull();
    expect(screen.getByTestId("meeting-password-toggle")).toHaveAttribute("aria-checked", "false");
    fill("schedule-date", "2039-06-28");
    fill("schedule-time", "12:30");
    click("schedule-save");
    await screen.findByTestId("success");
    const input = api.createMeetingPlan.mock.calls[0]?.[1];
    expect(input).toMatchObject({ title: "预约会议 2039-06-28 12:30", durationMinutes: 30 });
    expect(input).not.toHaveProperty("roomId");
    expect(input).not.toHaveProperty("password");
  });

  it("does not retain a password when returning to a reservation draft", async () => {
    api.createMeetingPlan.mockResolvedValue({ ...plan, standalone: true, passwordRequired: true });
    render(<MeetingCenter {...props} />);
    await screen.findByTestId("empty");
    click("open-schedule");
    click("meeting-password-toggle");
    expect(screen.getByTestId("meeting-password-toggle")).toHaveAttribute("aria-checked", "true");
    fill("meeting-password", "保密字段");
    expect(document.body.innerHTML).not.toContain("保密字段");
    click("cancel-dialog");
    click("keep-draft");
    expect(screen.getByTestId("meeting-password")).toHaveValue("");
    expect(screen.getByTestId("schedule-save")).toBeDisabled();
    fill("meeting-password", "  单独告知  ");
    click("schedule-save");
    await screen.findByTestId("success");
    expect(api.createMeetingPlan.mock.calls[0]?.[1]).toMatchObject({ password: "单独告知" });
    expect(api.createMeetingPlan.mock.calls[0]?.[1]).not.toHaveProperty("roomId");
    expect(document.body.innerHTML).not.toContain("单独告知");
  });

  it.each(["keep", "remove", "replace"])("edits a protected personal plan, action %s", async (action) => {
    const appointment = { ...crossDay, standalone: true, passwordRequired: true };
    api.listMeetingPlans.mockResolvedValue([appointment]);
    api.updateMeetingPlan.mockResolvedValue(appointment);
    render(<MeetingCenter {...props} />);
    await screen.findByTestId("next-plan");
    click("next-plan");
    click("detail-p");
    click("edit-event");
    expect(screen.getByTestId("meeting-password")).toHaveValue("");
    if (action === "remove") click("meeting-password-toggle");
    if (action === "replace") fill("meeting-password", "新密码1");
    click("schedule-save");
    await screen.findByTestId("success");
    const body = api.updateMeetingPlan.mock.calls[0]?.[2];
    expect(body).not.toHaveProperty("roomId");
    if (action === "keep") expect(body).not.toHaveProperty("password");
    else expect(body.password).toBe(action === "remove" ? null : "新密码1");
  });

  it.each(["keep", "replace", "untouched"])("requires a choice only when a replacement was cleared (%s)", async (action) => {
    const appointment = { ...crossDay, standalone: true, passwordRequired: true };
    api.listMeetingPlans.mockResolvedValue([appointment]);
    api.updateMeetingPlan.mockResolvedValue(appointment);
    render(<MeetingCenter {...props} />);
    await screen.findByTestId("next-plan");
    click("next-plan");
    click("detail-p");
    click("edit-event");
    fill("schedule-title", "运营复盘");
    if (action !== "untouched") fill("meeting-password", "保密字段");
    click("cancel-dialog");
    click("keep-draft");

    const password = screen.getByTestId("meeting-password");
    expect(password).toHaveValue("");
    expect(screen.getByTestId("schedule-title")).toHaveValue("运营复盘");
    if (action !== "untouched") {
      expect(password).toBeRequired();
      expect(password).toHaveAccessibleDescription("新密码已清空，请重新输入或选择保留原密码。");
      expect(screen.getByTestId("schedule-save")).toBeDisabled();
      fireEvent.submit(screen.getByTestId("schedule-form"));
      expect(api.updateMeetingPlan).not.toHaveBeenCalled();
      if (action === "keep") {
        click("meeting-password-keep");
        expect(password).not.toBeRequired();
      } else {
        fill("meeting-password", "短");
        expect(screen.getByTestId("meeting-password-error")).toHaveTextContent("4 至 32");
        expect(screen.getByTestId("schedule-save")).toBeDisabled();
        fill("meeting-password", "替换口令");
      }
    } else {
      expect(screen.queryByTestId("meeting-password-keep")).toBeNull();
      expect(password).not.toBeRequired();
    }
    expect(screen.queryByTestId("meeting-password-error")).toBeNull();
    expect(screen.getByTestId("schedule-save")).toBeEnabled();
    click("schedule-save");
    await screen.findByTestId("success");
    const body = api.updateMeetingPlan.mock.calls[0]?.[2];
    if (action === "replace") expect(body.password).toBe("替换口令");
    else expect(body).not.toHaveProperty("password");
  });

  const id = "53775e6a-f4b7-4024-a07e-2fd09ce04058";
  const link = window.location.origin + "/workspace/meetings?room=" + id + "&meeting=" + id;
  const instant: HuddleSession = { ...live, huddleId: id, roomId: id, standalone: true, planId: undefined };

  it("does not choose a local match when a number is globally ambiguous", async () => {
    api.resolveInstantMeeting.mockRejectedValueOnce(new ApiError(409, "MEETING_PLAN_CONFLICT", {}));
    render(<MeetingCenter {...props} active={[live]} />);
    await screen.findByTestId("event-live");
    byCode(meetingCode("reservation"));
    expect(await screen.findByRole("alert")).toHaveTextContent("多场会议");
    expect(props.open).not.toHaveBeenCalled();
  });

  it.each([
    meetingLink(id, false),
    window.location.origin + "/workspace/messages?room=89b418a3-a9b6-43e5-98c8-aaba12802ddb&meeting=" + id,
  ])("opens an outside conversation's meeting without its room for %s", async (url) => {
    api.previewInstantMeeting.mockResolvedValue({ ...instant, planId: "reservation", roomName: "会议" });
    render(<MeetingCenter {...props} />);
    await screen.findByTestId("empty");
    const text = "产品评审\n会议号 " + meetingCode("reservation") + "\n" + meetingAccess + "\n" + url;
    byCode(text.replace(meetingCode("reservation"), "999 999 999"));
    expect(await screen.findByRole("alert")).toHaveTextContent("不一致");
    expect(props.open).not.toHaveBeenCalled();
    fill("join-id", text);
    click("join-next");
    await waitFor(() => expect(props.open).toHaveBeenCalledWith(expect.objectContaining({
      roomId: id, expectedId: id, codeId: "reservation", roomName: "会议",
    })));
  });

  it("shows the number and compact link together on the agenda and detail", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", Object.create(navigator, { clipboard: { value: { writeText } } }));
    try {
      render(<MeetingCenter {...props} active={[instant]} />);
      const event = await screen.findByTestId("event-" + id);
      expect(event).toHaveTextContent(meetingCode(id));
      click("copy-link-" + id);
      await screen.findByText("邀请已复制");
      expect(writeText).toHaveBeenCalledWith(meetingLink(id, true));
      click("detail-" + id);
      const detail = screen.getByRole("dialog", { name: "会议详情" });
      expect(detail).toHaveTextContent(meetingCode(id));
      expect(within(detail).getByText("复制邀请链接")).toBeVisible();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each(["订单 123456789 复盘", "新会议号讨论"])("ignores numbers in a copied title %s", async (title) => {
    api.previewInstantMeeting.mockResolvedValueOnce(instant);
    render(<MeetingCenter {...props} />);
    await screen.findByTestId("empty");
    byCode(title + "\n仅本组织成员可凭邀请链接加入\n" + link);
    await waitFor(() => expect(props.open).toHaveBeenCalledWith(expect.objectContaining({ expectedId: id })));
  });

  it("accepts a standalone number after explicit submit and checks the returned number", async () => {
    api.resolveInstantMeeting.mockResolvedValueOnce({ ...instant, huddleId: "wrong", roomId: "wrong" })
      .mockResolvedValueOnce(instant);
    render(<MeetingCenter {...props} />);
    await screen.findByTestId("empty");
    click("open-join");
    fill("join-id", meetingCode(id));
    expect(api.resolveInstantMeeting).not.toHaveBeenCalled();
    click("join-next");
    expect(await screen.findByRole("alert")).toHaveTextContent("没有访问权限");
    expect(props.open).not.toHaveBeenCalled();
    click("join-next");
    await waitFor(() => expect(props.open).toHaveBeenCalledWith(expect.objectContaining({ expectedId: id })));
    expect(api.resolveInstantMeeting).toHaveBeenCalledWith("one", meetingCode(id).replaceAll(" ", ""), expect.any(AbortSignal));
  });

  it("accepts compact links with a numeric title and rejects a conflicting meeting number", async () => {
    api.previewInstantMeeting.mockResolvedValueOnce(instant);
    render(<MeetingCenter {...props} />);
    await screen.findByTestId("empty");
    const text = "订单 123456789 复盘\n会议号 " + meetingCode(id) + "\n" + meetingAccess + "\n" + meetingLink(id, true);
    byCode(text.replace(meetingCode(id), "999 999 999"));
    expect(screen.getByRole("alert")).toHaveTextContent("不一致");
    expect(api.previewInstantMeeting).not.toHaveBeenCalled();
    fill("join-id", text);
    click("join-next");
    await waitFor(() => expect(props.open).toHaveBeenCalledWith(expect.objectContaining({ expectedId: id })));
  });

  it("checks a legacy private invitation only after submitting its full link", async () => {
    api.previewInstantMeeting.mockResolvedValue(instant);
    render(<MeetingCenter {...props} />);
    await screen.findByTestId("empty");
    click("open-join");
    for (const bad of [
      link.replace("room=" + id, "room=other"), link + "&meeting=" + id,
      link.replace(window.location.origin, "https://external.invalid"), "会议号 123 456 789\n" + link,
    ]) {
      fill("join-id", bad);
      click("join-next");
      expect(screen.getByRole("alert")).toBeVisible();
    }
    fill("join-id", "视频会议 2026-12-30 09:04:05\n会议号 " + meetingCode(id) + "\n" + link);
    expect(api.previewInstantMeeting).not.toHaveBeenCalled();
    click("join-next");
    expect(api.previewInstantMeeting).toHaveBeenCalledWith(props.token, id, expect.any(AbortSignal));
    await waitFor(() => expect(props.open).toHaveBeenCalledWith(
      expect.objectContaining({ roomId: id, expectedId: id, name: instant.title }),
    ));
  });

  it("uses the same generic denial for expired, unauthorized and mismatched invitations", async () => {
    api.previewInstantMeeting.mockRejectedValueOnce(new Error("private reason"))
      .mockResolvedValueOnce({ ...instant, active: false })
      .mockResolvedValueOnce({ ...instant, standalone: undefined })
      .mockResolvedValueOnce({ ...instant, huddleId: "other" });
    render(<MeetingCenter {...props} liveStatus="failed" />);
    await screen.findByTestId("empty");
    click("open-join");
    fill("join-id", link);
    for (let attempt = 0; attempt < 4; attempt++) {
      click("join-next");
      expect(await screen.findByRole("alert")).toHaveTextContent("会议不存在、已结束或你没有访问权限。");
      expect(screen.queryByText(instant.title)).toBeNull();
      expect(props.open).not.toHaveBeenCalled();
    }
  });

  it("ignores a late private preview after the invitation dialog is dismissed", async () => {
    let finish!: (h: HuddleSession) => void;
    api.previewInstantMeeting.mockReturnValue(new Promise<HuddleSession>((done) => { finish = done; }));
    render(<MeetingCenter {...props} />);
    await screen.findByTestId("empty");
    byCode(link);
    expect(screen.getByTestId("join-next")).toBeDisabled();
    click("cancel-dialog");
    expect(api.previewInstantMeeting.mock.calls[0]?.[2].aborted).toBe(true);
    await act(async () => finish(instant));
    expect(props.open).not.toHaveBeenCalled();
  });

  it("only resolves exact same-origin invite links and rejects conflicting or stale pasted invitations", async () => {
    const code = meetingCode("reservation");
    const link = window.location.origin + "/workspace/messages?room=r&meeting=live";
    const text = "设计评审\n会议号 " + code + "\n研发组 · 仅原会话成员可加入\n";
    render(<MeetingCenter {...props} active={[live]} />);
    await screen.findByText("会议结束后，可在这里查看报告。");
    click("open-join");
    for (const wrong of [
      link.replace(window.location.origin, "https://external.invalid"),
      link.replace("room=r", "room=other"),
      link.replace("messages", "other"),
      link.replace("live", "closed"),
      link + "&room=r",
      link + "\n" + link,
    ]) {
      fill("join-id", text + wrong);
      click("join-next");
      expect(screen.getByRole("alert")).toBeVisible();
      expect(props.open).not.toHaveBeenCalled();
    }
    fill("join-id", text.replace(code, "999 999 999") + link);
    click("join-next");
    expect(screen.getByRole("alert")).toHaveTextContent("不一致");
    expect(props.open).not.toHaveBeenCalled();
    fill("join-id", link);
    click("join-next");
    expect(props.open).toHaveBeenCalledWith(expect.objectContaining({ expectedId: "live" }));
    byCode(text + link);
    expect(props.open).toHaveBeenCalledTimes(2);
    byCode("会议号：" + code.replaceAll(" ", "－"));
    await waitFor(() => expect(props.open).toHaveBeenCalledTimes(3));
  });

  it("recognizes one labeled number inline with the start time but rejects a second number", async () => {
    render(<MeetingCenter {...props} active={[live]} />);
    await screen.findByText("会议结束后，可在这里查看报告。");
    const code = meetingCode("reservation").replaceAll(" ", "-");
    const invite = "邀请你参加会议 会议号 " + code + "，16:00 开始";
    click("open-join");
    for (const ambiguous of [invite + "，会议号 999-999-999", invite + " / 888 888 888"]) {
      fill("join-id", ambiguous);
      click("join-next");
      expect(screen.getByRole("alert")).toHaveTextContent("单份邀请");
      expect(props.open).not.toHaveBeenCalled();
    }
    fill("join-id", invite);
    click("join-next");
    await waitFor(() => expect(props.open).toHaveBeenCalledWith(expect.objectContaining({ expectedId: "live" })));
  });

  it("starts personal plans without a chat room and shares the same short link before and after launch", async () => {
    const appointment: MeetingPlan = {
      ...plan, title: "订单 123456789 讨论", standalone: true, passwordRequired: true, planId: id, roomId: id,
    };
    const copy = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", Object.create(navigator, { clipboard: { value: { writeText: copy } } }));
    try {
      api.listMeetingPlans.mockResolvedValue([appointment]);
      render(<MeetingCenter {...props} />);
      await screen.findByTestId("event-" + id);
      click("detail-" + id);
      click("copy-invite");
      await screen.findByText("邀请已复制");
      const text = copy.mock.calls[0]?.[0] as string;
      expect(text).toContain("会议号 " + meetingCode(id));
      expect(text).toContain("入会密码请向主持人索取");
      expect(text).toContain(meetingLink(id, true));
      expect(text).not.toContain(appointment.note);
      click("detail-join");
      expect(props.open).toHaveBeenCalledWith(expect.objectContaining({
        roomId: "", planId: id, passwordRequired: true,
      }));
      api.previewInstantMeeting.mockResolvedValueOnce({ ...instant, planId: id, passwordRequired: true });
      byCode(text);
      await waitFor(() => expect(props.open).toHaveBeenCalledWith(expect.objectContaining({
        roomId: id, expectedId: id, passwordRequired: true,
      })));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("copies and reuses a scheduled invitation without disclosing notes, even with a blocked clipboard", async () => {
    const writeText = vi.fn().mockRejectedValueOnce(new Error("denied")).mockResolvedValueOnce(undefined);
    vi.stubGlobal("navigator", Object.create(navigator, { clipboard: { value: { writeText } } }));
    try {
      api.listMeetingPlans.mockResolvedValue([plan]);
      render(<MeetingCenter {...props} />);
      await screen.findByTestId("event-p");
      click("detail-p");
      click("copy-invite");
      const invite = ((await screen.findByLabelText("会议邀请")) as HTMLTextAreaElement).value;
      expect(invite).toContain("会议号 " + meetingCode("p"));
      expect(invite).not.toContain("研发组");
      expect(invite).toContain(plan.title);
      expect(invite).toContain(Intl.DateTimeFormat().resolvedOptions().timeZone);
      expect(invite).not.toContain(plan.note);
      click("copy-invite");
      await screen.findByText("邀请已复制");
      expect(writeText).toHaveBeenLastCalledWith(invite);
      fireEvent.click(screen.getByRole("button", { name: "关闭" }));
      byCode(invite);
      await waitFor(() => expect(props.open).toHaveBeenCalledWith(expect.objectContaining({ planId: "p" })));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("warns about personal conflicts across virtual rooms and permits adjacent reservations", async () => {
    const item = { ...crossDay, standalone: true, startsAt: new Date(2039, 0, 31, 23, 30).toISOString() };
    api.listMeetingPlans.mockResolvedValue([
      { ...item, planId: "next", roomId: "next", startsAt: new Date(2039, 1, 1, 0, 5).toISOString() },
      { ...item, planId: "other", standalone: undefined, roomId: "another", startsAt: new Date(2039, 1, 1, 0, 35).toISOString() },
      item,
    ]);
    render(<MeetingCenter {...props} />);
    await screen.findByTestId("empty");
    click("open-schedule");
    fill("schedule-date", "2039-01-31");
    fill("schedule-time", "23:00");
    expect(screen.queryByTestId("schedule-conflict")).toBeNull();
    fill("schedule-time", "23:45");
    expect(screen.getByText(/预计 次日 00:15/)).toBeVisible();
    expect(screen.getByTestId("schedule-conflict")).toHaveTextContent(item.title);
    expect(screen.getByTestId("next-free")).toHaveTextContent("2月1日 00:35");
    expect(api.createMeetingPlan).not.toHaveBeenCalled();
    click("next-free");
    expect(screen.getByTestId("schedule-date")).toHaveValue("2039-02-01");
    expect(screen.getByTestId("schedule-time")).toHaveValue("00:35");
    expect(screen.queryByTestId("schedule-conflict")).toBeNull();
  });

  it("preserves draft fields through close, avoids self conflicts and supports deliberate discard", async () => {
    api.listMeetingPlans.mockResolvedValue([crossDay]);
    render(<MeetingCenter {...props} />);
    await screen.findByTestId("next-plan");
    click("next-plan");
    click("detail-p");
    click("edit-event");
    expect(screen.queryByTestId("schedule-conflict")).toBeNull();
    fill("schedule-title", "变更标题");
    click("schedule-tomorrow");
    const tomorrow = offsetDate(dateKey(new Date()), 1);
    expect(screen.getByTestId("schedule-date")).toHaveValue(tomorrow);
    expect(screen.getByTestId("schedule-time")).toHaveValue("23:45");
    click("cancel-dialog");
    click("keep-draft");
    expect(screen.getByTestId("schedule-title")).toHaveValue("变更标题");
    expect(screen.getByTestId("schedule-date")).toHaveValue(tomorrow);
    fireEvent.click(screen.getByRole("button", { name: "关闭" }));
    click("discard-draft");
    expect(screen.queryByTestId("schedule-form")).toBeNull();
    expect(api.updateMeetingPlan).not.toHaveBeenCalled();
    click("detail-p");
    click("edit-event");
    click("cancel-dialog");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
