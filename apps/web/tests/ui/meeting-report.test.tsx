import * as React from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api-client";
import { meetingCode } from "@/components/workspace-messaging/meeting/meeting-code";
import { History, Report } from "@/components/workspace-messaging/meeting/report";
import { MeetingTaskProvider, useMeetingTasks } from "@/components/workspace-messaging/meeting/meeting-task-provider";
import { meetingDigest } from "@/lib/workspace-messaging/meeting-report";

const { getMeeting, listMeetings, renameMeeting, sendRoomMessage } = vi.hoisted(() => ({
  getMeeting: vi.fn(),
  listMeetings: vi.fn(),
  renameMeeting: vi.fn(),
  sendRoomMessage: vi.fn(),
}));

vi.mock("@/lib/workspace-messaging/meeting-api", () => ({
  MEETING_FINALIZATION_MS: 30000,
  getMeeting,
  listMeetings,
  renameMeeting,
}));
vi.mock("@/lib/workspace-messaging/api", () => ({ sendRoomMessage }));
vi.mock("@/lib/workspace-messaging/meeting-report", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/workspace-messaging/meeting-report")>()),
  localMeetingSummary: async () => null,
}));

const detail = {
  title: "项目周会",
  roomId: "room",
  huddleId: "meeting",
  startedAt: "2026-01-01T01:00:00Z",
  endedAt: "2026-01-01T01:01:00Z",
  participants: [{ displayName: "甲" }, { displayName: "乙" }],
  segments: ["甲", "乙"].map((displayName, i) => ({
    segmentId: "1",
    userId: "speaker-" + i,
    displayName,
    text: "我来跟进。",
    startMs: 1000 * i,
    endMs: 1000 * i + 500,
    sequence: i + 1,
  })),
};

beforeEach(() => {
  HTMLDialogElement.prototype.showModal ??= function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function () {
    this.open = false;
  };
  getMeeting.mockReset().mockResolvedValue(detail);
  renameMeeting.mockReset();
  sendRoomMessage.mockReset().mockResolvedValue({});
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function openReport() {
  return render(<Report id="meeting" token="token" close={vi.fn()} shared={vi.fn()} />);
}

it("独立会议报告仅发起人可改名，保存后刷新列表，不向会话发消息", async () => {
  const refresh = vi.fn();
  getMeeting.mockResolvedValue({ ...detail, standalone: true, startedByUserId: "owner" });
  renameMeeting.mockResolvedValue("产品复盘");
  const view = (selfId: string) => (
    <Report id="meeting" token="token" selfId={selfId} close={vi.fn()} shared={refresh} />
  );
  const { rerender } = render(view("participant"));
  await screen.findByTestId("meeting-report");
  expect(screen.queryByTestId("meeting-rename")).toBeNull();
  expect(screen.queryByRole("button", { name: /分享/ })).toBeNull();
  rerender(view("owner"));
  fireEvent.click(screen.getByTestId("meeting-rename"));
  fireEvent.change(screen.getByLabelText("会议名称"), { target: { value: " 产品复盘 " } });
  fireEvent.click(screen.getByTestId("meeting-title-save"));
  expect(await screen.findByRole("heading", { name: "产品复盘" })).toBeVisible();
  expect(renameMeeting).toHaveBeenCalledWith("token", "meeting", "产品复盘", expect.anything());
  expect(refresh).toHaveBeenCalledWith("room");
  expect(sendRoomMessage).not.toHaveBeenCalled();
});

it("会后改名不被较早启动的末段转录轮询覆盖", async () => {
  vi.useFakeTimers();
  const ended = { ...detail, endedAt: new Date().toISOString(), startedByUserId: "owner" };
  let resolve!: (result: typeof ended) => void;
  getMeeting.mockResolvedValueOnce(ended).mockReturnValueOnce(new Promise((done) => { resolve = done; }));
  renameMeeting.mockResolvedValue("复盘");
  render(<Report id="meeting" token="token" selfId="owner" close={vi.fn()} shared={vi.fn()} />);
  await act(() => vi.advanceTimersByTimeAsync(4000));
  fireEvent.click(screen.getByTestId("meeting-rename"));
  fireEvent.change(screen.getByLabelText("会议名称"), { target: { value: "复盘" } });
  await act(async () => { fireEvent.click(screen.getByTestId("meeting-title-save")); });
  await act(async () => resolve(ended));
  expect(screen.getByRole("heading", { name: "复盘" })).toBeVisible();
});

it("会中勾选带入报告，相同文字和段号的不同发言人和不同会议互相隔离", async () => {
  const [first] = meetingDigest(detail.segments).tasks;
  function LiveTask() {
    const { toggleTask } = useMeetingTasks(detail.huddleId);
    return <button onClick={() => toggleTask(first!)}>完成第一项</button>;
  }
  const tree = (id?: string) => (
    <MeetingTaskProvider>
      {id ? <Report key={id} id={id} token="token" close={vi.fn()} shared={vi.fn()} /> : <LiveTask />}
    </MeetingTaskProvider>
  );
  const view = render(tree());
  fireEvent.click(screen.getByText("完成第一项"));
  view.rerender(tree("meeting"));
  const tasks = await screen.findAllByRole("checkbox");
  expect(tasks[0]).toBeChecked();
  expect(tasks[1]).not.toBeChecked();
  getMeeting.mockResolvedValueOnce({ ...detail, huddleId: "other" });
  view.rerender(tree("other"));
  expect((await screen.findAllByRole("checkbox"))[0]).not.toBeChecked();
});

it("结束事件先于持久化或请求临时失败时自动恢复，不暴露进行中的报告", async () => {
  vi.useFakeTimers();
  getMeeting
    .mockResolvedValueOnce({ ...detail, endedAt: null })
    .mockRejectedValueOnce(new ApiError(503, null, null));
  openReport();
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(screen.queryByTestId("meeting-report")).toBeNull();
  await act(() => vi.advanceTimersByTimeAsync(5_000));
  expect(getMeeting).toHaveBeenCalledTimes(3);
  expect(screen.getByTestId("meeting-report")).toHaveTextContent("项目周会");
});

it("持续失败时有限重试，保留手动重试入口", async () => {
  vi.useFakeTimers();
  getMeeting.mockRejectedValue(new TypeError("offline"));
  openReport();
  await act(() => vi.advanceTimersByTimeAsync(60_000));
  expect(getMeeting).toHaveBeenCalledTimes(4);
  getMeeting.mockResolvedValue(detail);
  fireEvent.click(screen.getByRole("button", { name: "重新加载" }));
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(screen.getByTestId("meeting-report")).toBeVisible();
});

it.each([401, 403, 404])("报告请求返回 %i 时不重试、不展示会议内容", async (status) => {
  vi.useFakeTimers();
  getMeeting.mockRejectedValueOnce(new ApiError(status, null, null));
  openReport();
  await act(() => vi.advanceTimersByTimeAsync(60_000));
  expect(getMeeting).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("status")).toHaveTextContent("无法访问");
  expect(screen.queryByText("项目周会")).toBeNull();
});

it("最后的转录同步期间失去权限，关闭已展示的报告并停止拉取", async () => {
  vi.useFakeTimers();
  getMeeting
    .mockResolvedValueOnce({ ...detail, endedAt: new Date().toISOString() })
    .mockRejectedValueOnce(new ApiError(403, null, null));
  openReport();
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(screen.getByTestId("meeting-report")).toBeVisible();
  await act(() => vi.advanceTimersByTimeAsync(60_000));
  expect(screen.queryByTestId("meeting-report")).toBeNull();
  expect(getMeeting).toHaveBeenCalledTimes(2);
});

it("离开报告页后取消待处理的重试", async () => {
  vi.useFakeTimers();
  getMeeting.mockRejectedValueOnce(new TypeError("offline"));
  const { unmount } = openReport();
  await act(() => vi.advanceTimersByTimeAsync(0));
  unmount();
  await act(() => vi.advanceTimersByTimeAsync(60_000));
  expect(getMeeting).toHaveBeenCalledTimes(1);
});

it("搜索保留逐字稿总数，覆盖人数按发言用户去重", async () => {
  getMeeting.mockResolvedValue({
    ...detail,
    segments: detail.segments.map((s, i) => ({
      ...s,
      segmentId: String(i),
      userId: "one",
      displayName: "甲",
    })),
  });
  openReport();
  expect(await screen.findByTestId("meeting-report")).toHaveTextContent("2 人参会 · 1 人有定稿");
  fireEvent.change(screen.getByLabelText("搜索逐字稿"), { target: { value: "预算" } });
  expect(screen.getByLabelText("逐字稿")).toHaveTextContent("命中 0 / 共 2 条");
  fireEvent.click(screen.getByLabelText("清除搜索"));
  expect(screen.getByLabelText("逐字稿")).toHaveTextContent("我来跟进。");
});

it.each([false, true])("分享原文需主动勾选，发送内容与预览一致（附原文 %s）", async (include) => {
  openReport();
  fireEvent.click(await screen.findByRole("button", { name: /分享/ }));
  const modal = screen.getByRole("dialog", { name: "分享到原会话" });
  expect(modal).not.toHaveTextContent("我来跟进");
  if (include) fireEvent.click(within(modal).getByRole("checkbox"));
  const preview = modal.querySelector(".wr-preview")!.textContent;
  expect(preview?.includes("我来跟进")).toBe(include);
  fireEvent.click(within(modal).getByText("确认分享"));
  await screen.findByText("已分享");
  expect(sendRoomMessage).toHaveBeenCalledWith(
    "token",
    "room",
    expect.objectContaining({ text: preview }),
  );
});

it("发送失败后原内容重试保持幂等，更改附带原文选项后重新生成消息 ID", async () => {
  sendRoomMessage.mockRejectedValueOnce(new Error("offline")).mockRejectedValueOnce(new Error("offline"));
  openReport();
  fireEvent.click(await screen.findByRole("button", { name: /分享/ }));
  const dialog = within(screen.getByRole("dialog", { name: "分享到原会话" }));
  for (let i = 0; i < 2; i++) {
    fireEvent.click(dialog.getByText("确认分享"));
    await dialog.findByRole("alert");
  }
  fireEvent.click(dialog.getByRole("checkbox"));
  fireEvent.click(dialog.getByText("确认分享"));
  await screen.findByText("已分享");
  const [a, b, c] = sendRoomMessage.mock.calls.map((call) => call[2].clientMessageId);
  expect(a).toBe(b);
  expect(b).not.toBe(c);
});

it("在同步窗口内仅能分享访问链接，结束后才可选择包含最新定稿", async () => {
  vi.useFakeTimers();
  const endedAt = new Date().toISOString();
  getMeeting.mockResolvedValueOnce({ ...detail, endedAt, segments: detail.segments.slice(0, 1) });
  getMeeting.mockResolvedValue({ ...detail, endedAt });
  openReport();
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(screen.getByRole("button", { name: /导出/ })).toHaveTextContent("草稿");
  fireEvent.click(screen.getByRole("button", { name: /分享/ }));
  const dialog = screen.getByRole("dialog", { name: "分享到原会话" });
  expect(within(dialog).getByRole("checkbox")).toBeDisabled();
  expect(dialog).not.toHaveTextContent("我来跟进");
  await act(() => vi.advanceTimersByTimeAsync(32_000));
  fireEvent.click(within(dialog).getByRole("checkbox"));
  expect(dialog).toHaveTextContent("2 人有定稿");
});

it("历史列表按主题或姓名筛选并跳过进行中的会议", async () => {
  listMeetings.mockResolvedValueOnce([
    detail,
    {
      ...detail,
      title: "产品讨论",
      participants: [{ displayName: "丙" }],
      huddleId: "2",
      interrupted: true,
      endedAt: null,
    },
    { ...detail, title: "会中", endedAt: null, huddleId: "3" },
  ]);
  render(<History token="token" roomId="room" close={vi.fn()} open={vi.fn()} />);
  await screen.findByText("项目周会");
  expect(screen.queryByText("会中")).toBeNull();
  fireEvent.change(screen.getByLabelText("搜索历史会议"), { target: { value: "丙" } });
  expect(screen.queryByText("项目周会")).toBeNull();
  expect(screen.getByText("会议中断", { exact: false })).toBeVisible();
});

it("同一段里一项待办是另一项的前缀时，可以单独勾选", async () => {
  getMeeting.mockResolvedValue({
    ...detail,
    segments: [{ ...detail.segments[0], text: "我来整理方案并发给大家。我来整理方案" }],
  });
  render(<Report id="meeting" token="token" close={vi.fn()} shared={vi.fn()} />);
  const tasks = await screen.findAllByRole("checkbox");
  expect(tasks).toHaveLength(2);
  fireEvent.click(tasks[0]!);
  expect(tasks[0]).toBeChecked();
  expect(tasks[1]).not.toBeChecked();
});

it("同一句承诺由两个人分别提出时，勾选和 Markdown 导出只影响对应的人", async () => {
  render(<Report id="meeting" token="token" close={vi.fn()} shared={vi.fn()} />);
  const tasks = await screen.findAllByRole("checkbox");
  expect(tasks).toHaveLength(2);
  fireEvent.click(tasks[0]!);
  expect(tasks[0]).toBeChecked();
  expect(tasks[1]).not.toBeChecked();

  let file: Blob | undefined;
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL(blob: Blob) {
        file = blob;
        return "blob:meeting";
      }
      static revokeObjectURL() {}
    },
  );
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  vi.useFakeTimers();
  fireEvent.click(screen.getByRole("button", { name: /导出/ }));
  vi.advanceTimersByTime(1000);
  vi.useRealTimers();
  expect(file).toBeDefined();
  const reader = new FileReader();
  const markdown = await new Promise<string>((resolve, reject) => {
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsText(file!);
  });
  expect(markdown).toContain("- [x] 我来跟进。 · 甲");
  expect(markdown).toContain("- [ ] 我来跟进。 · 乙");
  expect(markdown).toContain("2 人参会 · 2 人有定稿");
  expect(markdown).toContain("## 关键决策\n\n未识别到明确决策。");
  expect(markdown).toContain("## 待确认\n\n未识别到待确认事项。");
  expect(markdown).toContain("我来跟进。 (乙 · 00:00:01)");
});

it("按带空格、连字符或连续数字的预约会议号查找历史报告", async () => {
  const planId = "appointment";
  listMeetings.mockResolvedValueOnce([detail, { ...detail, huddleId: "second", title: "验收", planId }]);
  const open = vi.fn();
  render(<History token="token" roomId="room" close={vi.fn()} open={open} />);
  const input = await screen.findByLabelText("搜索历史会议");
  for (const gap of ["", "-", " "]) {
    fireEvent.change(input, { target: { value: meetingCode(planId).replaceAll(" ", gap) } });
    expect(screen.queryByText("项目周会")).toBeNull();
    expect(screen.getByText("验收")).toBeVisible();
  }
  fireEvent.click(screen.getByText("验收"));
  expect(open).toHaveBeenCalledWith("second");
});

it("待办按完成状态过滤，进度保持全量，勾选最后一项后提示完成", async () => {
  openReport();
  const filter = await screen.findByLabelText("按待办状态筛选");
  fireEvent.change(filter, { target: { value: "已完成" } });
  expect(screen.getByText("还没有已完成的待办")).toBeVisible();
  fireEvent.change(filter, { target: { value: "未完成" } });
  fireEvent.click(screen.getAllByRole("checkbox")[0]!);
  expect(screen.getByLabelText("待办进度")).toHaveAttribute("max", "2");
  expect(screen.getByLabelText("待办进度")).toHaveAttribute("value", "1");
  fireEvent.click(screen.getByRole("checkbox"));
  expect(screen.getByText("全部待办已完成")).toBeVisible();
  fireEvent.change(filter, { target: { value: "已完成" } });
  expect(screen.getAllByRole("checkbox")).toHaveLength(2);
});

it("按人和关键词交叉筛选并高亮，点击其他人的原文引用时自动解除筛选", async () => {
  vi.stubGlobal("requestAnimationFrame", vi.fn());
  openReport();
  const filter = await screen.findByLabelText("按发言人筛选");
  fireEvent.change(filter, { target: { value: "speaker-0" } });
  const query = screen.getByLabelText("搜索逐字稿");
  fireEvent.change(query, { target: { value: "跟进" } });
  const transcript = screen.getByLabelText("逐字稿");
  expect(transcript).toHaveTextContent("命中 1 / 共 2 条");
  expect(transcript.querySelector("mark")).toHaveTextContent("跟进");
  fireEvent.click(screen.getAllByRole("button", { name: /定位原文.*乙/ })[0]!);
  expect(filter).toHaveValue("");
  expect(query).toHaveValue("");
  expect(transcript.querySelectorAll(".wr-quote")).toHaveLength(2);
  expect(transcript.querySelector("[data-active=true]")).toHaveTextContent("乙");
});

it("复制当前逐字稿仅含筛选结果和时间，空结果时禁用复制和 TXT", async () => {
  openReport();
  const filter = await screen.findByLabelText("按发言人筛选");
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  fireEvent.change(filter, { target: { value: "speaker-1" } });
  fireEvent.click(screen.getByLabelText("复制当前逐字稿"));
  expect(writeText).toHaveBeenCalledWith("00:00:01 乙  我来跟进。");
  const copy = await screen.findByText("已复制");
  fireEvent.change(screen.getByLabelText("搜索逐字稿"), { target: { value: "无结果" } });
  expect(copy.closest("button")).toBeDisabled();
  expect(screen.getByLabelText("保存当前逐字稿 TXT")).toBeDisabled();
});

it("TXT 保存严格限定筛选结果，包含会议时间、会议号和原文时间戳", async () => {
  openReport();
  const filter = await screen.findByLabelText("按发言人筛选");
  fireEvent.change(filter, { target: { value: "speaker-1" } });
  let file: Blob | undefined;
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL(blob: Blob) { file = blob; return "blob:transcript"; }
    static revokeObjectURL() {}
  });
  let filename = "";
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    filename = this.download;
  });
  vi.useFakeTimers();
  fireEvent.click(screen.getByLabelText("保存当前逐字稿 TXT"));
  vi.advanceTimersByTime(1000);
  vi.useRealTimers();
  expect(filename).toBe("项目周会-筛选结果.txt");
  expect(file?.type).toBe("text/plain;charset=utf-8");
  const text = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsText(file!);
  });
  expect(text).toContain("2026");
  expect(text).toContain(meetingCode(detail.huddleId));
  expect(text).toContain("包含 1 / 2 条定稿");
  expect(text).toContain("00:00:01 乙  我来跟进。");
  expect(text).not.toContain("甲");
});
