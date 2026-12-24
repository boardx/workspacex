import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { RecApp } from "@/components/rec/rec-app";
import { ApiError } from "@/lib/api-client";
import { EditionProvider } from "@/lib/edition";
import { mockIdentity } from "@/lib/identity";

// These regressions exercise recording behavior; authentication belongs to shell tests.
vi.mock("@/components/shell/app-shell", () => ({ AppShell: ({ children }: { children: ReactNode }) => <>{children}</> }));

vi.mock("next/navigation", () => ({
  usePathname: () => "/rec",
  useRouter: () => ({ replace: vi.fn() }),
  // #728：TopBar 新增读 useSearchParams 解析 /chat?projectId=…（本屏是 /rec，不需要
  // 真的解析，但 TopBar 无条件调用这个 hook，缺席会在挂载阶段直接抛错）。
  useSearchParams: () => new URLSearchParams(),
}));

const api = vi.hoisted(() => ({
  orgId: "org-yuanyang",
  create: vi.fn(),
  link: vi.fn(),
  list: vi.fn(),
  read: vi.fn(),
  update: vi.fn(),
  listTags: vi.fn(),
  updateMetadata: vi.fn(),
  deleteTranscription: vi.fn(),
  stopTranscription: vi.fn(),
  openAsr: vi.fn(),
  stopAsr: vi.fn(),
  openAsrDraft: vi.fn(),
  stopAsrDraft: vi.fn(),
  draftHandlers: null as null | {
    onPartial: (text: string) => void;
    onFinal: (text: string) => void;
    onError: (reason: string) => void;
    onFinished: () => void;
  },
  handlers: null as null | {
    onTransport?: (transport: "local" | "cloud") => void;
    onState: (state: "idle" | "connecting" | "recording" | "stopping" | "error") => void;
    onInterim: (text: string) => void;
    onFinal: (event: { captureId: string; segmentId: string; ordinal: number; text: string; startMs: number; endMs: number }) => void;
    onError: (reason: string) => void;
  },
}));

vi.mock("@/components/session/session-provider", () => ({
  useOptionalSession: () => ({ session: { sessionToken: "session-token", userId: "rec-user", currentOrgId: api.orgId } }),
}));

vi.mock("@/lib/live-personal-transcriptions", () => ({
  createPersonalTranscription: api.create,
  listPersonalTranscriptions: api.list,
  readPersonalTranscription: api.read,
  updatePersonalTranscriptionContent: api.update,
  listPersonalTranscriptionTags: api.listTags,
  updatePersonalTranscriptionMetadata: api.updateMetadata,
  deletePersonalTranscription: api.deleteTranscription,
  stopPersonalTranscription: api.stopTranscription,
}));

vi.mock("@/lib/BoardxRealtimeAsrClient", () => ({
  openBoardxRealtimeAsr: api.openAsr,
}));
vi.mock("@/lib/live-project-resources", () => ({ linkProjectResource: api.link }));

vi.mock("@/lib/live-asr-draft", () => ({
  openAsrDraftStream: api.openAsrDraft,
}));

type TestAsrHandlers = NonNullable<typeof api.handlers>;

const EUROPE = {
  sessionId: "europe-entry",
  name: "欧洲市场进入讨论",
  tags: ["客户", "市场研究"],
  status: "idle",
  durationMs: 3_492_000,
  createdAt: "2026-08-11T06:30:00.000Z",
  updatedAt: "2026-08-11T07:28:12.000Z",
} as const;

beforeEach(() => {
  api.orgId = "org-yuanyang";
  api.create.mockReset();
  api.link.mockReset();
  api.list.mockReset();
  api.read.mockReset();
  api.update.mockReset();
  api.listTags.mockReset();
  api.updateMetadata.mockReset();
  api.deleteTranscription.mockReset();
  api.stopTranscription.mockReset();
  api.openAsr.mockReset();
  api.stopAsr.mockReset();
  api.openAsrDraft.mockReset();
  api.stopAsrDraft.mockReset();
  api.draftHandlers = null;
  api.handlers = null;
  api.stopAsr.mockResolvedValue(undefined);
  api.openAsr.mockImplementation(async (_sessionId: string, options: { handlers: TestAsrHandlers }) => {
    api.handlers = options.handlers;
    options.handlers.onTransport?.("local");
    return { captureId: "capture-live", stop: api.stopAsr };
  });
  api.stopAsrDraft.mockResolvedValue(undefined);
  api.openAsrDraft.mockImplementation(async (handlers: typeof api.draftHandlers) => {
    api.draftHandlers = handlers;
    return { stop: api.stopAsrDraft };
  });
  api.list.mockResolvedValue({ items: [EUROPE], nextCursor: null });
  api.listTags.mockResolvedValue({ tags: ["客户", "市场研究"] });
  api.read.mockResolvedValue({
    ...EUROPE,
    content: "这是数据库中保存的真实逐字稿。",
  });
  api.update.mockImplementation(async (_sessionId: string, content: string) => ({ ...EUROPE, content }));
  api.updateMetadata.mockImplementation(async (_sessionId: string, input: { name: string; tags: string[] }) => {
    const updated = { ...EUROPE, name: input.name, tags: input.tags };
    api.list.mockResolvedValue({ items: [updated], nextCursor: null });
    return updated;
  });
  api.deleteTranscription.mockResolvedValue({ deleted: true });
  api.stopTranscription.mockImplementation(async (sessionId: string) => ({
    ...EUROPE,
    sessionId,
    status: "idle",
  }));
});

function renderHistory(edition: "cloud" | "local" = "cloud", qs: Record<string, string> = {}) {
  return render(
    <EditionProvider edition={edition}>
      <RecApp
        identity={mockIdentity("org-yuanyang", null)}
        uiState="default"
        screen="live"
        carrier="interview"
        view="facilitator"
        qs={qs}
      />
    </EditionProvider>,
  );
}

function enterTerm(from = "星河", to = "星禾") {
  fireEvent.click(screen.getByRole("button", { name: "专名纠正" }));
  fireEvent.change(screen.getByLabelText("识别错词"), { target: { value: from } });
  fireEvent.change(screen.getByLabelText("正确专名"), { target: { value: to } });
}

describe("实时转录历史工作台", () => {
  const cloudId = "personal-transcription-35602091-405e-4973-8dc4-fc6ad9cbbb99";
  const localId = "rec-0123456789abcdef0123456789abcdef";
  it.each([cloudId, localId])("desktop project links only a cloud-owned recording %s", async sessionId => {
    api.create.mockResolvedValue({ ...EUROPE, sessionId });
    renderHistory("local", { projectId: "project", create: "1" });
    fireEvent.click(await screen.findByTestId("rec-create-submit"));
    await screen.findByTestId("rec-live-workspace");
    expect(api.create).toHaveBeenCalledWith(expect.anything(), "session-token", "project");
    expect(api.list).toHaveBeenCalledWith({}, "session-token", expect.any(AbortSignal), "project");
    if (sessionId === cloudId) {
      expect(api.link).toHaveBeenCalledWith({ projectId: "project", kind: "personal_transcription", resourceId: cloudId });
    } else {
      expect(api.link).not.toHaveBeenCalled();
      expect(screen.getByTestId("rec-project-link-error")).toBeVisible();
    }
  });

  async function recordFinal(sessionId: string, transport: "cloud" | "local") {
    const detail = { ...EUROPE, sessionId, content: "原文。" };
    api.read.mockResolvedValue(detail);
    api.update.mockImplementation(async (_, content: string) => ({ ...detail, content }));
    renderHistory("local", { session: sessionId, projectId: "project" });
    fireEvent.click(await screen.findByTestId("rec-live-toggle"));
    await waitFor(() => expect(api.handlers).not.toBeNull());
    act(() => {
      api.handlers!.onTransport?.(transport);
      api.handlers!.onState("recording");
      const event = { captureId: "c", segmentId: "s", ordinal: 1, text: "确认内容。", startMs: 0, endMs: 500 };
      api.handlers!.onFinal(event);
      api.handlers!.onFinal(event);
      api.handlers!.onInterim("未确认");
    });
  }

  it("desktop project saves only confirmed local text to its cloud owner and allows retry after failure", async () => {
    await recordFinal(cloudId, "local");
    api.update.mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(screen.getByTestId("rec-live-toggle"));
    const retry = await screen.findByRole("button", { name: "重试保存" });
    expect(screen.getByTestId("rec-live-content")).toHaveTextContent("原文。 确认内容。");
    expect(api.update).toHaveBeenCalledWith(cloudId, "原文。 确认内容。", "session-token", expect.any(AbortSignal));
    fireEvent.click(retry);
    await waitFor(() => expect(screen.queryByTestId("rec-live-error")).toBeNull());
    expect(api.update).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("rec-live-content")).toHaveTextContent("原文。 确认内容。");
    expect(api.openAsr).toHaveBeenCalledOnce();
  });

  it("desktop project does not overwrite concurrent cloud edits", async () => {
    await recordFinal(cloudId, "local");
    api.read.mockResolvedValue({ ...EUROPE, sessionId: cloudId, content: "其他设备的正文" });
    fireEvent.click(screen.getByTestId("rec-live-toggle"));
    expect(await screen.findByTestId("rec-live-error")).toHaveTextContent("云端");
    expect(api.update).not.toHaveBeenCalled();
    expect(screen.getByTestId("rec-live-content")).toHaveTextContent("原文。 确认内容。");
  });

  it("desktop project reconciles a lost save response without submitting the same text twice", async () => {
    await recordFinal(cloudId, "local");
    api.update.mockRejectedValueOnce(new Error("response-lost"));
    fireEvent.click(screen.getByTestId("rec-live-toggle"));
    const retry = await screen.findByRole("button", { name: "重试保存" });
    api.read.mockResolvedValue({ ...EUROPE, sessionId: cloudId, content: "原文。 确认内容。" });
    fireEvent.click(retry);
    await waitFor(() => expect(screen.queryByRole("button", { name: "重试保存" })).toBeNull());
    expect(api.update).toHaveBeenCalledOnce();
    expect(screen.getByTestId("rec-live-content")).toHaveTextContent("原文。 确认内容。");
  });

  it.each([[cloudId, "cloud"], [localId, "local"]] as const)("desktop project does not duplicate normal persistence for %s", async (id, transport) => {
    await recordFinal(id, transport);
    api.read.mockResolvedValue({ ...EUROPE, sessionId: id, content: "已保存的正文" });
    fireEvent.click(screen.getByTestId("rec-live-toggle"));
    await waitFor(() => expect(screen.getByTestId("rec-live-content")).toHaveTextContent("已保存的正文"));
    expect(api.update).not.toHaveBeenCalled();
  });

  it("启用仅本页的录音纠正，首次连接和重连带同一条规则，临时文字不改", async () => {
    api.read.mockResolvedValue({ ...EUROPE, content: "" });
    renderHistory();
    fireEvent.click(await screen.findByTestId("rec-history-open-europe-entry"));
    await screen.findByTestId("rec-live-toggle");
    enterTerm();
    fireEvent.click(screen.getByRole("button", { name: "启用本页纠正" }));
    expect(api.update).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("rec-live-toggle"));
    await waitFor(() => expect(api.handlers).not.toBeNull());
    act(() => { api.handlers!.onState("recording"); api.handlers!.onInterim("星河"); });
    expect(screen.getByTestId("rec-live-interim")).toHaveTextContent("星河");
    act(() => api.handlers!.onError("CONNECTION_FAILED"));
    await waitFor(() => expect(api.openAsr).toHaveBeenCalledTimes(2), { timeout: 2500 });
    for (const [, options] of api.openAsr.mock.calls) expect(options.correction).toEqual({ from: "星河", to: "星禾" });
  });

  it("只替换草稿的精确匹配，默认不续用，取消校对后清空待启用规则", async () => {
    api.read.mockResolvedValue({ ...EUROPE, content: "Xy xy Xy" });
    renderHistory();
    fireEvent.click(await screen.findByTestId("rec-history-open-europe-entry"));
    fireEvent.click(await screen.findByTestId("rec-live-edit"));
    enterTerm(" Xy ", "Xy");
    expect(screen.getByRole("button", { name: "全部替换到草稿" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("识别错词"), { target: { value: "Yz" } });
    expect(screen.getByText("草稿中精确匹配 0 处")).toBeVisible();
    expect(screen.getByRole("button", { name: "全部替换到草稿" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("识别错词"), { target: { value: " Xy " } });
    fireEvent.change(screen.getByLabelText("正确专名"), { target: { value: "XY" } });
    expect(screen.getByText("草稿中精确匹配 2 处")).toBeVisible();
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "全部替换到草稿" }));
    expect(screen.getByTestId("rec-live-editor")).toHaveValue("XY xy XY");
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    expect(screen.getByTestId("rec-live-content")).toHaveTextContent("Xy xy Xy");
    expect(api.update).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("rec-live-toggle"));
    expect(api.openAsr.mock.calls[0]![1]).not.toHaveProperty("correction");
  });

  it("草稿预览和替换均跳过完整专名，重复校对无可替换项", async () => {
    api.read.mockResolvedValue({ ...EUROPE, content: "北城新区，北城" });
    renderHistory();
    fireEvent.click(await screen.findByTestId("rec-history-open-europe-entry"));
    fireEvent.click(await screen.findByTestId("rec-live-edit"));
    enterTerm("北城", "北城新区");
    expect(screen.getByText("草稿中精确匹配 1 处")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "全部替换到草稿" }));
    expect(screen.getByTestId("rec-live-editor")).toHaveValue("北城新区，北城新区");
    enterTerm("北城", "北城新区");
    expect(screen.getByText("草稿中精确匹配 0 处")).toBeVisible();
    expect(screen.getByRole("button", { name: "全部替换到草稿" })).toBeDisabled();
  });

  it.each(["重试", "取消"] as const)("保存失败不启用规则，%s 后续录遵循保存结果", async (action) => {
    api.read.mockResolvedValue({ ...EUROPE, content: "星河项目" });
    api.update.mockRejectedValueOnce(new Error("offline"));
    renderHistory();
    fireEvent.click(await screen.findByTestId("rec-history-open-europe-entry"));
    fireEvent.click(await screen.findByTestId("rec-live-edit"));
    enterTerm();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "全部替换到草稿" }));
    fireEvent.click(screen.getByTestId("rec-live-save"));
    await screen.findByTestId("rec-live-error");
    expect(screen.getByTestId("rec-live-editor")).toHaveValue("星禾项目");
    expect(screen.getByText(/保存后用于续录/)).toBeVisible();
    expect(screen.getByTestId("rec-live-toggle")).toBeDisabled();
    if (action === "取消") {
      fireEvent.click(screen.getByRole("button", { name: "取消" }));
      fireEvent.click(screen.getByTestId("rec-live-toggle"));
      expect(api.openAsr.mock.calls[0]![1]).not.toHaveProperty("correction");
      return;
    }
    fireEvent.click(screen.getByTestId("rec-live-save"));
    expect(await screen.findByTestId("rec-live-content")).toHaveTextContent("星禾项目");
    expect(api.update).toHaveBeenCalledWith(EUROPE.sessionId, "星禾项目", "session-token");
    fireEvent.click(screen.getByTestId("rec-live-toggle"));
    expect(api.openAsr.mock.calls[0]![1].correction).toEqual({ from: "星河", to: "星禾" });
  });

  it.each(["移除规则", "返回历史后重新打开", "切换组织"] as const)("%s 后清空纠正规则", async (action) => {
    const view = renderHistory();
    fireEvent.click(await screen.findByTestId("rec-history-open-europe-entry"));
    await screen.findByTestId("rec-live-toggle");
    enterTerm();
    fireEvent.click(screen.getByRole("button", { name: "启用本页纠正" }));
    if (action === "移除规则") fireEvent.click(screen.getByRole("button", { name: action }));
    else {
      if (action === "切换组织") {
        api.orgId = "org-next";
        view.rerender(<RecApp identity={mockIdentity(api.orgId, null)} uiState="default" screen="live"
          carrier="interview" view="facilitator" qs={{}} />);
      } else fireEvent.click(screen.getByTestId("rec-live-back"));
      fireEvent.click(await screen.findByTestId("rec-history-open-europe-entry"));
    }
    fireEvent.click(await screen.findByTestId("rec-live-toggle"));
    expect(api.openAsr.mock.calls[0]![1]).not.toHaveProperty("correction");
  });

  it("keeps one header creation entry when history is empty", async () => {
    api.list.mockResolvedValueOnce({ items: [], nextCursor: null });
    renderHistory();
    const empty = await screen.findByTestId("rec-history-empty");
    expect(within(empty).queryAllByRole("button")).toHaveLength(0);
    fireEvent.click(screen.getByTestId("rec-create-open"));
    expect(await screen.findByTestId("rec-create-dialog")).toBeVisible();
  });

  it("区分同日转录的更新时间、状态指引和打开按钮", async () => {
    const first = { ...EUROPE, updatedAt: new Date(2026, 7, 11, 15, 28).toISOString() };
    const earlier = { ...EUROPE, sessionId: "morning", name: "晨会", durationMs: 0,
      updatedAt: new Date(2026, 7, 11, 9, 14).toISOString() };
    api.list.mockResolvedValue({ items: [first, earlier], nextCursor: null });
    renderHistory();
    const saved = await screen.findByTestId("rec-history-card-europe-entry");
    const pending = screen.getByTestId("rec-history-card-morning");
    expect(within(saved).getByRole("button", { name: "进入转录 · 欧洲市场进入讨论" })).toBeEnabled();
    expect(within(pending).getByRole("button", { name: "进入转录 · 晨会" })).toBeEnabled();
    expect(saved).toHaveTextContent("校对正文");
    expect(pending).toHaveTextContent("选择麦克风");
    expect(saved.querySelector("time")).toHaveTextContent("15:28");
    expect(pending.querySelector("time")).toHaveTextContent("09:14");
    fireEvent.click(screen.getByTestId("rec-history-sort"));
    expect(screen.getAllByRole("article")).toEqual([pending, saved]);
    expect(api.list).toHaveBeenCalledOnce();
  });

  it("does not move focus when an in-flight history request finishes", async () => {
    let finishList: (result: { items: readonly typeof EUROPE[]; nextCursor: null }) => void = () => undefined;
    api.list.mockImplementationOnce(() => new Promise((resolve) => { finishList = resolve; }));
    renderHistory();
    const sort = screen.getByTestId("rec-history-sort");
    sort.focus();
    finishList({ items: [EUROPE], nextCursor: null });
    await screen.findByTestId("rec-history-open-europe-entry");
    expect(sort).toHaveFocus();
  });

  it("allows returning after a stale recording cannot be stopped", async () => {
    api.read.mockResolvedValueOnce({ ...EUROPE, status: "recording", content: "已有正文" });
    api.stopTranscription.mockRejectedValueOnce(new Error("offline"));
    renderHistory();
    fireEvent.click(await screen.findByTestId("rec-history-open-europe-entry"));
    fireEvent.click(await screen.findByTestId("rec-live-toggle"));
    expect(await screen.findByRole("alert")).toHaveTextContent("无法结束遗留转录状态");
    fireEvent.click(screen.getByTestId("rec-live-back"));
    expect(await screen.findByTestId("rec-history-page")).toBeVisible();
    expect(api.stopTranscription).toHaveBeenCalledOnce();
    expect(api.openAsr).not.toHaveBeenCalled();
  });

  it("offers a single list error and reloads without leaving the page", async () => {
    api.list.mockRejectedValueOnce(new Error("offline"));
    renderHistory();
    const retry = await screen.findByRole("button", { name: "重新加载" });
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    retry.focus();
    fireEvent.click(retry);
    expect(screen.getByTestId("rec-history-search")).toHaveFocus();
    expect(await screen.findByTestId("rec-history-open-europe-entry")).toBeVisible();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("clears an unsuccessful search instead of creating an unrelated transcription", async () => {
    renderHistory();
    await screen.findByTestId("rec-history-open-europe-entry");
    api.list.mockResolvedValueOnce({ items: [], nextCursor: null });
    fireEvent.change(screen.getByTestId("rec-history-search"), { target: { value: "没有的转录" } });
    const clear = await screen.findByRole("button", { name: "清除筛选" });
    clear.focus();
    fireEvent.click(clear);
    expect(screen.getByTestId("rec-history-search")).toHaveFocus();
    expect(screen.getByTestId("rec-history-search")).toHaveValue("");
    expect(await screen.findByTestId("rec-history-open-europe-entry")).toBeVisible();
    expect(api.create).not.toHaveBeenCalled();
  });

  it("persists a title rename without replacing live transcript content or tags", async () => {
    renderHistory();
    expect(document.title).toBe("录音转写");
    fireEvent.click(await screen.findByTestId("rec-history-open-europe-entry"));
    await waitFor(() => expect(document.title).toBe(EUROPE.name));
    fireEvent.doubleClick(await screen.findByTestId("rec-live-title"));
    fireEvent.change(screen.getByRole("textbox", { name: "录音名称" }), { target: { value: "改名后的录音" } });
    fireEvent.keyDown(screen.getByRole("textbox", { name: "录音名称" }), { key: "Enter" });
    await waitFor(() => expect(api.updateMetadata).toHaveBeenCalledWith(EUROPE.sessionId,
      { name: "改名后的录音", tags: [...EUROPE.tags] }, "session-token"));
    await waitFor(() => expect(screen.getByTestId("rec-live-title")).toHaveTextContent("改名后的录音"));
    expect(screen.getByTestId("rec-live-content")).toHaveTextContent("这是数据库中保存的真实逐字稿。");
    expect(document.title).toBe("改名后的录音");
    fireEvent.click(screen.getByTestId("rec-live-back"));
    expect(document.title).toBe("录音转写");
  });

  it("does not claim missing audio when the very first connection never reached capture", async () => {
    api.openAsr.mockRejectedValueOnce(new TypeError("offline"));
    renderHistory();
    fireEvent.click(await screen.findByTestId("rec-history-open-europe-entry"));
    fireEvent.click(await screen.findByTestId("rec-live-toggle"));
    expect(await screen.findByText("正在重连")).toBeVisible();
    expect(screen.queryByText(/断线期间的音频未转录/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("rec-live-toggle"));
  });

  it("offers manual reconnect after five failed retries and stops retrying", async () => {
    renderHistory();
    fireEvent.click(await screen.findByTestId("rec-history-open-europe-entry"));
    fireEvent.click(await screen.findByTestId("rec-live-toggle"));
    await waitFor(() => expect(api.handlers).not.toBeNull());
    api.openAsr.mockRejectedValue(new Error("CONNECTION_FAILED"));
    vi.useFakeTimers();
    try {
      act(() => api.handlers!.onError("CONNECTION_FAILED"));
      for (const delay of [1000, 2000, 4000, 8000, 8000]) {
        await act(async () => { await vi.advanceTimersByTimeAsync(delay); });
      }
      expect(api.openAsr).toHaveBeenCalledTimes(6);
      expect(screen.getByTestId("rec-live-reconnect-dialog")).toBeVisible();
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      expect(api.openAsr).toHaveBeenCalledTimes(6);
    } finally { vi.useRealTimers(); }
  });

  it("does not reconnect after leaving the workspace", async () => {
    renderHistory();
    fireEvent.click(await screen.findByTestId("rec-history-open-europe-entry"));
    fireEvent.click(await screen.findByTestId("rec-live-toggle"));
    await waitFor(() => expect(api.handlers).not.toBeNull());
    act(() => api.handlers!.onError("CONNECTION_FAILED"));
    fireEvent.click(screen.getByTestId("rec-live-back"));
    await new Promise((resolve) => setTimeout(resolve, 1200));
    expect(api.openAsr).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("rec-history-page")).toBeVisible();
  });
  it("automatically reconnects a dropped stream and retains saved text without stale events", async () => {
    renderHistory();
    fireEvent.click(await screen.findByTestId("rec-history-open-europe-entry"));
    fireEvent.click(await screen.findByTestId("rec-live-toggle"));
    await waitFor(() => expect(api.handlers).not.toBeNull());
    const old = api.handlers!;
    act(() => { old.onState("recording"); old.onError("CONNECTION_FAILED"); });
    expect(screen.getByText("正在重连")).toBeVisible();
    expect(screen.queryByTestId("rec-live-reconnect-dialog")).not.toBeInTheDocument();
    await waitFor(() => expect(api.openAsr).toHaveBeenCalledTimes(2), { timeout: 2500 });
    act(() => { api.handlers!.onState("recording"); old.onInterim("过期连接文字"); });
    expect(screen.queryByText("过期连接文字")).not.toBeInTheDocument();
    expect(screen.getByTestId("rec-live-content")).toHaveTextContent("这是数据库中保存的真实逐字稿。");
    expect(screen.getByText(/断线期间的音频未转录/)).toBeVisible();
  });

  it("cancels scheduled reconnect when the user stops", async () => {
    renderHistory();
    fireEvent.click(await screen.findByTestId("rec-history-open-europe-entry"));
    fireEvent.click(await screen.findByTestId("rec-live-toggle"));
    await waitFor(() => expect(api.handlers).not.toBeNull());
    act(() => { api.handlers!.onState("recording"); api.handlers!.onError("CONNECTION_FAILED"); });
    fireEvent.click(screen.getByTestId("rec-live-toggle"));
    await new Promise((resolve) => setTimeout(resolve, 1200));
    expect(api.openAsr).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("正在重连")).not.toBeInTheDocument();
  });

  it("shows permanent errors without automatically retrying", async () => {
    renderHistory();
    fireEvent.click(await screen.findByTestId("rec-history-open-europe-entry"));
    fireEvent.click(await screen.findByTestId("rec-live-toggle"));
    await waitFor(() => expect(api.handlers).not.toBeNull());
    act(() => api.handlers!.onError("QUOTA_EXCEEDED"));
    expect(screen.getByTestId("rec-live-error")).toHaveTextContent("额度不足");
    expect(screen.queryByText("正在重连")).not.toBeInTheDocument();
  });

  it("offers model management without reconnecting when desktop ASR cannot start", async () => {
    renderHistory("local");
    fireEvent.click(await screen.findByTestId("rec-history-open-europe-entry"));
    fireEvent.click(await screen.findByTestId("rec-live-toggle"));
    await waitFor(() => expect(api.handlers).not.toBeNull());
    act(() => api.handlers!.onError("ASR_NOT_CONFIGURED"));
    expect(screen.getByTestId("rec-live-error")).toHaveTextContent("本地语音");
    expect(screen.queryByText("正在重连")).toBeNull();
    fireEvent.click(screen.getByTestId("local-model-manager-btn"));
    expect(screen.getByTestId("multimodal-catalog-section")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "关闭模型管理" }));
    fireEvent.click(screen.getByTestId("rec-live-toggle"));
    await waitFor(() => expect(api.openAsr).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId("rec-live-error")).toBeNull();
  });

  it.each(["stream", "stop"])("distinguishes desktop ASR decode errors from missing models during %s", async (phase) => {
    renderHistory("local");
    fireEvent.click(await screen.findByTestId("rec-history-open-europe-entry"));
    fireEvent.click(await screen.findByTestId("rec-live-toggle"));
    await waitFor(() => expect(api.handlers).not.toBeNull());
    act(() => api.handlers!.onState("recording"));
    if (phase === "stop") {
      api.stopAsr.mockRejectedValueOnce(new Error("ASR_PROVIDER_UNAVAILABLE"));
      fireEvent.click(screen.getByTestId("rec-live-toggle"));
    } else {
      act(() => api.handlers!.onError("ASR_PROVIDER_UNAVAILABLE"));
    }
    expect(await screen.findByTestId("rec-live-error")).toHaveTextContent("本地语音识别失败");
    expect(screen.queryByTestId("local-model-manager-btn")).toBeNull();
    expect(screen.queryByText("正在重连")).toBeNull();
    expect(screen.getByTestId("rec-live-content")).toHaveTextContent("这是数据库中保存的真实逐字稿。");
  });

  it("keeps the saved transcript and points to the local model if ASR fails on the last frame", async () => {
    api.stopAsr.mockRejectedValueOnce(new Error("ASR_NOT_CONFIGURED"));
    renderHistory("local");
    fireEvent.click(await screen.findByTestId("rec-history-open-europe-entry"));
    fireEvent.click(await screen.findByTestId("rec-live-toggle"));
    await waitFor(() => expect(api.handlers).not.toBeNull());
    act(() => api.handlers!.onState("recording"));
    fireEvent.click(screen.getByTestId("rec-live-toggle"));
    expect(await screen.findByTestId("rec-live-error")).toHaveTextContent("本地语音");
    expect(screen.getByTestId("rec-live-content")).toHaveTextContent("这是数据库中保存的真实逐字稿。");
    expect(screen.getByTestId("local-model-manager-btn")).toBeVisible();
  });

  it.each(["local", "cloud"] as const)("keeps cloud provider failures retryable on %s without offering a desktop installation", async (edition) => {
    renderHistory(edition);
    fireEvent.click(await screen.findByTestId("rec-history-open-europe-entry"));
    fireEvent.click(await screen.findByTestId("rec-live-toggle"));
    await waitFor(() => expect(api.handlers).not.toBeNull());
    act(() => api.handlers!.onTransport?.("cloud"));
    act(() => api.handlers!.onError("ASR_PROVIDER_UNAVAILABLE"));
    expect(screen.getByTestId("rec-live-error")).toHaveTextContent("阿里云");
    expect(screen.getByText("正在重连")).toBeVisible();
    expect(screen.queryByTestId("local-model-manager-btn")).toBeNull();
  });
  it("历史卡片来自真实 API，并能打开包含名称与标签的创建弹窗", async () => {
    renderHistory();

    expect(screen.getByTestId("rec-history-page")).toBeInTheDocument();
    await waitFor(() => expect(api.list).toHaveBeenCalledWith({}, "session-token", expect.any(AbortSignal)));
    expect(await screen.findAllByTestId(/^rec-history-card-/)).toHaveLength(1);

    fireEvent.click(screen.getByTestId("rec-create-open"));

    expect(screen.getByTestId("rec-create-dialog")).toBeVisible();
    const name = screen.getByTestId<HTMLInputElement>("rec-create-name").value;
    expect(name).toMatch(/^语音转录 \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    expect(screen.getByTestId("rec-create-name-count")).toHaveTextContent(`${name.length}/100`);
    expect(screen.getByTestId("rec-create-tag-count")).toHaveTextContent("0/5");
    expect(screen.getByTestId("rec-create-submit")).not.toBeDisabled();
  });

  it("提交新建转录走真实 API，保留自定义标签并立即进入该场工作台", async () => {
    api.create.mockResolvedValue({
      sessionId: "jiujiang",
      name: "江西九江",
      tags: ["客户成功"],
      status: "idle",
      durationMs: 0,
      createdAt: "2026-08-12T00:00:00.000Z",
      updatedAt: "2026-08-12T00:00:00.000Z",
    });
    renderHistory();

    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByTestId("rec-create-open"));
    fireEvent.change(screen.getByTestId("rec-create-name"), { target: { value: "江西九江" } });
    fireEvent.change(screen.getByTestId("rec-create-tag-input"), { target: { value: "客户成功" } });
    fireEvent.keyDown(screen.getByTestId("rec-create-tag-input"), { key: "Enter" });
    fireEvent.click(screen.getByTestId("rec-create-submit"));

    await waitFor(() => expect(api.create).toHaveBeenCalledWith(
      { name: "江西九江", tags: ["客户成功"] },
      "session-token",
    ));
    expect(await screen.findByTestId("rec-live-workspace")).toBeVisible();
    expect(screen.getByTestId("rec-live-title")).toHaveTextContent("江西九江");
    expect(screen.queryByTestId("rec-live-status")).not.toBeInTheDocument();
    expect(screen.getByTestId("rec-live-toggle")).toHaveTextContent("开始转录");
    expect(screen.queryByText(/已连接/)).not.toBeInTheDocument();
    expect(screen.queryByTestId("rec-history-page")).not.toBeInTheDocument();
  });

  it("提交时把尚未按回车确认的标签一并传给创建 API", async () => {
    api.create.mockResolvedValue({
      sessionId: "jiujiang-draft-tag",
      name: "江西九江",
      tags: ["江西"],
      status: "idle",
      durationMs: 0,
      createdAt: "2026-08-12T00:00:00.000Z",
      updatedAt: "2026-08-12T00:00:00.000Z",
    });
    renderHistory();

    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByTestId("rec-create-open"));
    fireEvent.change(screen.getByTestId("rec-create-name"), { target: { value: "江西九江" } });
    fireEvent.change(screen.getByTestId("rec-create-tag-input"), { target: { value: "江西" } });
    fireEvent.click(screen.getByTestId("rec-create-submit"));

    await waitFor(() => expect(api.create).toHaveBeenCalledWith(
      { name: "江西九江", tags: ["江西"] },
      "session-token",
    ));
  });

  it("点击 API 返回的历史卡片进入对应转录详情", async () => {
    renderHistory();

    fireEvent.click(await screen.findByTestId("rec-history-open-europe-entry"));

    await waitFor(() => expect(api.read).toHaveBeenCalledWith("europe-entry", "session-token", expect.any(AbortSignal)));
    expect(screen.getByTestId("rec-live-workspace")).toBeVisible();
    expect(screen.getByTestId("rec-live-title")).toHaveTextContent("欧洲市场进入讨论");
    expect(screen.queryByTestId("rec-live-status")).not.toBeInTheDocument();
    expect(screen.getByText("这是数据库中保存的真实逐字稿。")).toBeVisible();
    expect(screen.queryByText(/本次转录已完成，可以继续生成总结/)).not.toBeInTheDocument();
  });

  it("详情页使用个人持久化 ASR，并按 segmentId 去重拼接 final 文本", async () => {
    renderHistory();
    fireEvent.click(await screen.findByTestId("rec-history-open-europe-entry"));
    const button = await screen.findByTestId("rec-live-toggle");
    expect(button).toBeEnabled();
    fireEvent.click(button);
    await waitFor(() => expect(api.openAsr).toHaveBeenCalledWith(
      "europe-entry",
      expect.objectContaining({
        sessionToken: "session-token",
        handlers: expect.objectContaining({
          onState: expect.any(Function),
          onInterim: expect.any(Function),
          onFinal: expect.any(Function),
          onError: expect.any(Function),
        }),
      }),
    ));
    expect(api.openAsrDraft).not.toHaveBeenCalled();
    expect(screen.queryByTestId("rec-live-transient-notice")).not.toBeInTheDocument();

    api.handlers!.onInterim("正在识别");
    expect(await screen.findByTestId("rec-live-interim")).toHaveTextContent("正在识别");
    api.handlers!.onFinal({ captureId: "capture-live", segmentId: "segment-1", ordinal: 1, text: "第一句。", startMs: 0, endMs: 1_000 });
    api.handlers!.onFinal({ captureId: "capture-live", segmentId: "segment-1", ordinal: 1, text: "第一句。", startMs: 0, endMs: 1_000 });
    api.handlers!.onFinal({ captureId: "capture-live", segmentId: "segment-2", ordinal: 2, text: "第二句。", startMs: 1_000, endMs: 2_000 });
    await waitFor(() => expect(screen.getByTestId("rec-live-content")).toHaveTextContent(
      "这是数据库中保存的真实逐字稿。 第一句。 第二句。",
    ));
    expect(screen.queryByTestId("rec-live-interim")).not.toBeInTheDocument();
    expect(api.update).not.toHaveBeenCalled();
  });

  it("停止后等待个人 ASR 完成并重新读取持久化正文", async () => {
    renderHistory();
    fireEvent.click(await screen.findByTestId("rec-history-open-europe-entry"));
    fireEvent.click(await screen.findByTestId("rec-live-toggle"));
    await waitFor(() => expect(api.handlers).not.toBeNull());
    api.handlers!.onState("recording");
    await waitFor(() => expect(screen.getByTestId("rec-live-toggle")).toHaveTextContent("停止转录"));
    api.read.mockClear();
    api.read.mockResolvedValue({
      ...EUROPE,
      content: "这是数据库中保存的真实逐字稿。 已持久化的尾部结果。",
    });

    fireEvent.click(screen.getByTestId("rec-live-toggle"));

    await waitFor(() => expect(api.stopAsr).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(api.read).toHaveBeenCalledWith("europe-entry", "session-token", expect.any(AbortSignal)));
    expect(screen.getByTestId("rec-live-content")).toHaveTextContent("已持久化的尾部结果");
  });

  it("retries a temporary refresh failure after stopping without reporting ASR failure", async () => {
    renderHistory();
    fireEvent.click(await screen.findByTestId("rec-history-open-europe-entry"));
    fireEvent.click(await screen.findByTestId("rec-live-toggle"));
    await waitFor(() => expect(api.handlers).not.toBeNull());
    api.handlers!.onState("recording");
    await waitFor(() => expect(screen.getByTestId("rec-live-toggle")).toHaveTextContent("停止转录"));
    api.read.mockRejectedValueOnce(new Error("network")).mockResolvedValue({ ...EUROPE, content: "完整尾句" });
    fireEvent.click(screen.getByTestId("rec-live-toggle"));
    await waitFor(() => expect(screen.getByTestId("rec-live-content")).toHaveTextContent("完整尾句"));
    expect(screen.queryByText(/转录收尾失败/)).not.toBeInTheDocument();
    expect(api.stopAsr).toHaveBeenCalledTimes(1);
  });

  it("keeps saved text and distinguishes persistent refresh failure from stopping failure", async () => {
    renderHistory();
    fireEvent.click(await screen.findByTestId("rec-history-open-europe-entry"));
    fireEvent.click(await screen.findByTestId("rec-live-toggle"));
    await waitFor(() => expect(api.handlers).not.toBeNull());
    api.handlers!.onState("recording");
    await waitFor(() => expect(screen.getByTestId("rec-live-toggle")).toHaveTextContent("停止转录"));
    api.read.mockRejectedValue(new Error("network"));
    api.list.mockRejectedValue(new Error("network"));
    fireEvent.click(screen.getByTestId("rec-live-toggle"));
    expect(await screen.findByText(/转录已停止.*刷新/, {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByTestId("rec-live-content")).toHaveTextContent("这是数据库中保存的真实逐字稿。");
    expect(screen.getByTestId("rec-live-toggle")).toHaveTextContent("继续转录");
    expect(api.stopAsr).toHaveBeenCalledTimes(1);
    expect(api.list).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("rec-live-back"));
    expect(await screen.findByTestId("rec-history-open-europe-entry")).toBeInTheDocument();
  });

  it("编辑完整正文调用持久化 API 并显示服务端结果", async () => {
    renderHistory();
    fireEvent.click(await screen.findByTestId("rec-history-open-europe-entry"));
    fireEvent.click(await screen.findByTestId("rec-live-edit"));
    fireEvent.change(screen.getByTestId("rec-live-editor"), { target: { value: "修改后的全文" } });
    fireEvent.click(screen.getByTestId("rec-live-save"));
    await waitFor(() => expect(api.update).toHaveBeenCalledWith("europe-entry", "修改后的全文", "session-token"));
    expect(screen.getByTestId("rec-live-content")).toHaveTextContent("修改后的全文");
  });

  it("刷新后仍从 API 读回已创建转录，不依赖组件内存", async () => {
    api.list.mockResolvedValueOnce({ items: [], nextCursor: null }).mockResolvedValueOnce({
      items: [{ ...EUROPE, sessionId: "persisted", name: "刷新后仍在" }],
      nextCursor: null,
    });
    const first = render(
      <RecApp identity={mockIdentity("org-yuanyang", null)} uiState="default" screen="live" carrier="interview" view="facilitator" qs={{}} />,
    );
    await screen.findByTestId("rec-history-empty");
    first.unmount();

    renderHistory();

    expect(await screen.findByText("刷新后仍在")).toBeVisible();
    expect(api.list).toHaveBeenCalledTimes(2);
  });

  it("沿服务端游标读取全部历史，并把搜索与标签传给 API", async () => {
    api.list
      .mockResolvedValueOnce({ items: [EUROPE], nextCursor: "cursor-2" })
      .mockResolvedValueOnce({
        items: [{ ...EUROPE, sessionId: "older", name: "更早的持久化转录" }],
        nextCursor: null,
      })
      .mockResolvedValue({ items: [], nextCursor: null });
    renderHistory();

    await waitFor(() => expect(api.listTags).toHaveBeenCalledWith("session-token"));

    expect(await screen.findByText("更早的持久化转录")).toBeVisible();
    expect(api.list).toHaveBeenNthCalledWith(1, {}, "session-token", expect.any(AbortSignal));
    expect(api.list).toHaveBeenNthCalledWith(2, { cursor: "cursor-2" }, "session-token", expect.any(AbortSignal));

    fireEvent.change(screen.getByTestId("rec-history-search"), { target: { value: "合规要求" } });
    await waitFor(() => expect(api.list).toHaveBeenCalledWith({ query: "合规要求" }, "session-token", expect.any(AbortSignal)));

    fireEvent.click(screen.getByTestId("rec-history-tag-客户"));
    await waitFor(() => expect(api.list).toHaveBeenCalledWith(
      { query: "合规要求", tag: "客户" },
      "session-token", expect.any(AbortSignal),
    ));
  });

  it("标签筛选只展示当前用户 API 返回的真实标签", async () => {
    api.listTags.mockResolvedValue({ tags: ["客户成功", "江西"] });
    renderHistory();

    expect(await screen.findByTestId("rec-history-tag-客户成功")).toBeVisible();
    expect(screen.getByTestId("rec-history-tag-江西")).toBeVisible();
    expect(screen.queryByTestId("rec-history-tag-客户")).not.toBeInTheDocument();
    expect(screen.queryByTestId("rec-history-tag-高优先级")).not.toBeInTheDocument();
  });

  it("keeps the first available page and lets the reader retry after a network failure", async () => {
    api.list.mockResolvedValueOnce({ items: [EUROPE], nextCursor: "next" })
      .mockRejectedValueOnce(new TypeError("Network error"));
    renderHistory();
    expect(await screen.findByTestId("rec-history-open-europe-entry")).toBeEnabled();
    expect(screen.getByRole("alert")).toHaveTextContent("已显示部分录音");
    fireEvent.click(screen.getByRole("button", { name: "重新加载" }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(await screen.findByTestId("rec-history-open-europe-entry")).toBeEnabled();
  });

  it("keeps newly refreshed tags when the original request completes later", async () => {
    let finishInitial!: (result: { tags: string[] }) => void;
    api.listTags.mockImplementationOnce(() => new Promise(resolve => { finishInitial = resolve; }));
    api.listTags.mockResolvedValue({ tags: ["新标签"] });
    renderHistory();
    fireEvent.pointerDown(await screen.findByTestId("rec-history-more-europe-entry"), { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByTestId("rec-history-edit-europe-entry"));
    fireEvent.change(screen.getByTestId("rec-edit-name"), { target: { value: "新名称" } });
    fireEvent.click(screen.getByTestId("rec-edit-submit"));
    expect(await screen.findByTestId("rec-history-tag-新标签")).toBeVisible();
    await act(async () => finishInitial({ tags: [] }));
    expect(screen.getByTestId("rec-history-tag-新标签")).toBeVisible();
  });

  it("卡片菜单可修改名称与标签并刷新真实标签", async () => {
    renderHistory();
    fireEvent.pointerDown(await screen.findByTestId("rec-history-more-europe-entry"), { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByTestId("rec-history-edit-europe-entry"));
    expect(screen.getByTestId("rec-edit-dialog")).toBeVisible();
    fireEvent.change(screen.getByTestId("rec-edit-name"), { target: { value: "欧洲市场复盘" } });
    fireEvent.change(screen.getByTestId("rec-edit-tag-input"), { target: { value: "合规" } });
    fireEvent.keyDown(screen.getByTestId("rec-edit-tag-input"), { key: "Enter" });
    fireEvent.click(screen.getByTestId("rec-edit-submit"));

    await waitFor(() => expect(api.updateMetadata).toHaveBeenCalledWith("europe-entry", {
      name: "欧洲市场复盘",
      tags: ["客户", "市场研究", "合规"],
    }, "session-token"));
    expect(await screen.findByText("欧洲市场复盘")).toBeVisible();
    expect(api.listTags).toHaveBeenCalledTimes(2);
  });

  it("修改后按当前标签重新读取列表，不保留已不匹配的卡片", async () => {
    const OTHER = {
      ...EUROPE,
      sessionId: "other-entry",
      name: "仍属于客户标签的转录",
    } as const;
    api.list
      .mockResolvedValueOnce({ items: [EUROPE, OTHER], nextCursor: null })
      .mockResolvedValueOnce({ items: [EUROPE, OTHER], nextCursor: null })
      .mockResolvedValueOnce({ items: [OTHER], nextCursor: null });
    api.updateMetadata.mockResolvedValue({
      ...EUROPE,
      name: "欧洲市场复盘",
      tags: ["市场研究"],
    });
    renderHistory();

    fireEvent.click(await screen.findByTestId("rec-history-tag-客户"));
    await waitFor(() => expect(api.list).toHaveBeenCalledWith({ tag: "客户" }, "session-token", expect.any(AbortSignal)));
    fireEvent.pointerDown(screen.getByTestId("rec-history-more-europe-entry"), { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByTestId("rec-history-edit-europe-entry"));
    fireEvent.click(screen.getByLabelText("移除标签 客户"));
    fireEvent.click(screen.getByTestId("rec-edit-submit"));

    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(3));
    expect(screen.queryByTestId("rec-history-card-europe-entry")).not.toBeInTheDocument();
    expect(screen.getByTestId("rec-history-card-other-entry")).toBeVisible();
  });

  it("does not restore a deleted recording from a prior same-filter refresh", async () => {
    let finish!: (value: { items: typeof EUROPE[]; nextCursor: null }) => void;
    api.updateMetadata.mockImplementationOnce(async () => {
      api.list.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
      return { ...EUROPE, name: "Updated" };
    });
    renderHistory();
    const more = await screen.findByTestId("rec-history-more-europe-entry");
    fireEvent.pointerDown(more, { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByTestId("rec-history-edit-europe-entry"));
    fireEvent.change(screen.getByTestId("rec-edit-name"), { target: { value: "Updated" } });
    fireEvent.click(screen.getByTestId("rec-edit-submit"));
    await waitFor(() => expect(finish).toBeTypeOf("function"));
    fireEvent.pointerDown(more, { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByTestId("rec-history-delete-europe-entry"));
    fireEvent.click(screen.getByTestId("rec-delete-confirm"));
    await waitFor(() => expect(more).not.toBeInTheDocument());
    await act(async () => finish({ items: [EUROPE], nextCursor: null }));
    expect(screen.queryByTestId("rec-history-card-europe-entry")).not.toBeInTheDocument();
  });

  it("永久删除前二次确认，成功后移除卡片并刷新标签", async () => {
    renderHistory();
    fireEvent.pointerDown(await screen.findByTestId("rec-history-more-europe-entry"), { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByTestId("rec-history-delete-europe-entry"));
    expect(screen.getByTestId("rec-delete-dialog")).toHaveTextContent("欧洲市场进入讨论");
    expect(api.deleteTranscription).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("rec-delete-confirm"));

    await waitFor(() => expect(api.deleteTranscription).toHaveBeenCalledWith("europe-entry", "session-token"));
    expect(screen.queryByTestId("rec-history-card-europe-entry")).not.toBeInTheDocument();
    expect(api.listTags).toHaveBeenCalledTimes(2);
  });

  it("遗留的转录中卡片可以结束状态，也可以直接永久删除", async () => {
    const recording = { ...EUROPE, status: "recording" as const };
    api.list.mockResolvedValue({ items: [recording], nextCursor: null });
    api.read.mockResolvedValue({ ...recording, content: "遗留正文" });
    renderHistory();

    fireEvent.pointerDown(await screen.findByTestId("rec-history-more-europe-entry"), { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByTestId("rec-history-stop-europe-entry"));
    await waitFor(() => expect(api.stopTranscription).toHaveBeenCalledWith("europe-entry", "session-token"));
    expect(screen.getByTestId("rec-history-card-europe-entry")).toHaveTextContent("可续录");

    api.list.mockResolvedValue({ items: [recording], nextCursor: null });
    fireEvent.pointerDown(screen.getByTestId("rec-history-more-europe-entry"), { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByTestId("rec-history-delete-europe-entry"));
    fireEvent.click(screen.getByTestId("rec-delete-confirm"));
    await waitFor(() => expect(api.deleteTranscription).toHaveBeenCalledWith("europe-entry", "session-token"));
  });

  it("重新打开遗留转录后，停止按钮会调用服务端恢复操作", async () => {
    const recording = { ...EUROPE, status: "recording" as const };
    api.list.mockResolvedValue({ items: [recording], nextCursor: null });
    api.read.mockResolvedValue({ ...recording, content: "遗留正文" });
    renderHistory();

    fireEvent.click(await screen.findByTestId("rec-history-open-europe-entry"));
    fireEvent.click(await screen.findByTestId("rec-live-toggle"));

    await waitFor(() => expect(api.stopTranscription).toHaveBeenCalledWith("europe-entry", "session-token"));
    expect(screen.getByTestId("rec-live-toggle")).toHaveTextContent("继续转录");
    expect(api.stopAsrDraft).not.toHaveBeenCalled();
  });

  it("删除成功后即使标签刷新失败也关闭弹窗并保留删除结果", async () => {
    api.list.mockResolvedValue({ items: [EUROPE, { ...EUROPE, sessionId: "remaining-entry", name: "保留的转录" }], nextCursor: null });
    api.listTags
      .mockResolvedValueOnce({ tags: ["客户", "市场研究"] })
      .mockRejectedValueOnce(new Error("TAG_REFRESH_FAILED"));
    renderHistory();
    fireEvent.pointerDown(await screen.findByTestId("rec-history-more-europe-entry"), { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByTestId("rec-history-delete-europe-entry"));
    fireEvent.click(screen.getByTestId("rec-delete-confirm"));

    await waitFor(() => expect(api.deleteTranscription).toHaveBeenCalledWith("europe-entry", "session-token"));
    await waitFor(() => expect(screen.queryByTestId("rec-delete-dialog")).not.toBeInTheDocument());
    expect(screen.queryByTestId("rec-history-card-europe-entry")).not.toBeInTheDocument();
    expect(await screen.findByTestId("rec-history-tag-error")).toBeVisible();
    expect(screen.getByTestId("rec-history-card-remaining-entry")).toBeVisible();
    expect(screen.queryByTestId("rec-history-error")).not.toBeInTheDocument();
  });

  it("详情读取失败保留历史卡片，用户可以立即重试打开", async () => {
    api.read.mockRejectedValueOnce(new Error("TRANSCRIPTION_READ_FAILED"));
    renderHistory();
    fireEvent.click(await screen.findByTestId("rec-history-open-europe-entry"));
    expect(await screen.findByTestId("rec-history-api-error")).toBeVisible();
    expect(screen.getByTestId("rec-history-card-europe-entry")).toBeVisible();
    fireEvent.click(screen.getByTestId("rec-history-open-europe-entry"));
    expect(await screen.findByTestId("rec-live-workspace")).toBeVisible();
    expect(api.read).toHaveBeenCalledTimes(2);
  });

  it("结束遗留转录失败保留卡片与可重试的菜单", async () => {
    api.list.mockResolvedValue({ items: [{ ...EUROPE, status: "recording" }], nextCursor: null });
    api.stopTranscription.mockRejectedValueOnce(new Error("TRANSCRIPTION_STOP_FAILED"));
    renderHistory();
    fireEvent.pointerDown(await screen.findByTestId("rec-history-more-europe-entry"), { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByTestId("rec-history-stop-europe-entry"));
    expect(await screen.findByTestId("rec-history-api-error")).toBeVisible();
    expect(screen.getByTestId("rec-history-card-europe-entry")).toHaveTextContent("转录中");
    fireEvent.pointerDown(screen.getByTestId("rec-history-more-europe-entry"), { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByTestId("rec-history-stop-europe-entry"));
    await waitFor(() => expect(screen.getByTestId("rec-history-card-europe-entry")).toHaveTextContent("可续录"));
  });

  it("标签读取失败不隐藏已经加载的历史列表", async () => {
    api.listTags.mockRejectedValueOnce(new Error("TRANSCRIPTION_TAGS_FAILED"));
    api.listTags.mockResolvedValue({ tags: ["客户"] });
    renderHistory();
    const tagError = await screen.findByTestId("rec-history-tag-error");
    fireEvent.click(within(tagError).getByRole("button"));
    await waitFor(() => expect(screen.queryByTestId("rec-history-tag-error")).not.toBeInTheDocument());
    expect(await screen.findByTestId("rec-history-tag-客户")).toBeVisible();
    expect(await screen.findByTestId("rec-history-card-europe-entry")).toBeVisible();
  });

  it("筛选列表请求失败仍阻止显示旧筛选结果", async () => {
    renderHistory();
    expect(await screen.findByTestId("rec-history-card-europe-entry")).toBeVisible();
    api.list.mockRejectedValueOnce(new Error("TRANSCRIPTION_LIST_FAILED"));
    fireEvent.change(screen.getByTestId("rec-history-search"), { target: { value: "另一场转录" } });
    expect(await screen.findByTestId("rec-history-error")).toBeVisible();
    expect(screen.queryByTestId("rec-history-card-europe-entry")).not.toBeInTheDocument();
  });

  it("项目录制旧屏仍可通过显式模式访问", () => {
    render(
      <RecApp
        identity={mockIdentity("org-yuanyang", "facilitator")}
        uiState="default"
        screen="prep"
        carrier="interview"
        view="facilitator"
        qs={{ mode: "project" }}
      />,
    );

    expect(screen.getByTestId("rec-prep")).toBeVisible();
    expect(screen.queryByTestId("rec-history-page")).not.toBeInTheDocument();
  });
});

describe("personal transcription recovery boundaries", () => {
  async function beginCapture() {
    const view = renderHistory();
    fireEvent.click(await screen.findByTestId("rec-history-open-europe-entry"));
    fireEvent.click(await screen.findByTestId("rec-live-toggle"));
    await waitFor(() => expect(api.handlers).not.toBeNull());
    act(() => api.handlers!.onState("recording"));
    api.read.mockClear();
    return view;
  }

  it("releases a server-completed capture, refreshes its tail and allows recording again", async () => {
    await beginCapture();
    api.read.mockResolvedValue({ ...EUROPE, content: "服务端确认的尾句" });
    act(() => { api.handlers!.onInterim("未确认"); api.handlers!.onState("idle"); });
    expect(await screen.findByText("服务端确认的尾句")).toBeVisible();
    expect(screen.queryByTestId("rec-live-interim")).toBeNull();
    fireEvent.click(screen.getByTestId("rec-live-toggle"));
    await waitFor(() => expect(api.openAsr).toHaveBeenCalledTimes(2));
    expect(api.stopAsr).not.toHaveBeenCalled();
  });

  it("expires a stalled completion read, preserving the final and ignoring a late response", async () => {
    await beginCapture();
    let release!: (value: unknown) => void;
    api.read.mockImplementation(() => new Promise(resolve => { release = resolve; }));
    vi.useFakeTimers();
    try {
      fireEvent.click(screen.getByTestId("rec-live-toggle"));
      await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
      expect(api.read.mock.calls[0]?.[2]?.aborted).toBe(true);
      expect(screen.getByTestId("rec-live-toggle")).toBeEnabled();
      expect(screen.getByTestId("rec-live-error")).toHaveTextContent("转录已停止");
      await act(async () => release({ ...EUROPE, content: "迟到读回" }));
      expect(screen.getByTestId("rec-live-content")).not.toHaveTextContent("迟到读回");
    } finally { vi.useRealTimers(); }
  });

  it("does not retry denied reads after a successful stop", async () => {
    await beginCapture();
    api.read.mockRejectedValue(new ApiError(403, "FORBIDDEN", {}));
    fireEvent.click(screen.getByTestId("rec-live-toggle"));
    expect(await screen.findByTestId("rec-live-error")).toHaveTextContent("转录已停止");
    expect(api.read).toHaveBeenCalledTimes(1);
  });

  it("aborts the final read when leaving the route without sending stop twice", async () => {
    const view = await beginCapture();
    api.read.mockImplementation(() => new Promise(() => {}));
    fireEvent.click(screen.getByTestId("rec-live-toggle"));
    await waitFor(() => expect(api.read).toHaveBeenCalledTimes(1));
    view.unmount();
    expect(api.read.mock.calls[0]?.[2]?.aborted).toBe(true);
    expect(api.stopAsr).toHaveBeenCalledTimes(1);
  });

  it("drops late callbacks after a failed stop before the next capture", async () => {
    await beginCapture();
    const old = api.handlers!;
    api.stopAsr.mockRejectedValue(new Error("FINISH_TIMEOUT"));
    fireEvent.click(screen.getByTestId("rec-live-toggle"));
    expect(await screen.findByTestId("rec-live-error")).toHaveTextContent("未及时确认");
    act(() => {
      old.onFinal({ captureId: "capture-live", segmentId: "late", ordinal: 4, text: "过期尾句", startMs: 0, endMs: 1 });
      old.onError("CONNECTION_FAILED");
    });
    expect(screen.getByTestId("rec-live-content")).not.toHaveTextContent("过期尾句");
    expect(screen.queryByText("正在重连")).toBeNull();
  });

  it("shows device guidance instead of offering to reconnect to a missing microphone", async () => {
    await beginCapture();
    act(() => api.handlers!.onError("no-microphone"));
    expect(screen.getByTestId("rec-live-error")).toHaveTextContent("未找到可用麦克风");
    expect(screen.queryByTestId("rec-live-reconnect-dialog")).toBeNull();
  });

  it("explains audio backlog instead of reporting a generic startup failure", async () => {
    await beginCapture();
    act(() => api.handlers!.onError("AUDIO_BACKPRESSURE"));
    expect(screen.getByTestId("rec-live-error")).toHaveTextContent("音频积压");
  });

  it("recovers a stalled reconnect read without opening a socket against stale text", async () => {
    await beginCapture();
    api.read.mockImplementationOnce(() => new Promise(() => {}));
    vi.useFakeTimers();
    try {
      act(() => api.handlers!.onError("CONNECTION_FAILED"));
      await act(async () => { await vi.advanceTimersByTimeAsync(12_000); });
      expect(api.read.mock.calls[0]?.[2]?.aborted).toBe(true);
      expect(api.read).toHaveBeenCalledTimes(2);
      expect(api.openAsr).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); }
  });

  it("clears a stale recording status when a resumed capture fails to stop", async () => {
    await beginCapture();
    act(() => api.handlers!.onError("CONNECTION_FAILED"));
    api.read.mockResolvedValue({ ...EUROPE, status: "recording", content: "恢复正文" });
    await waitFor(() => expect(api.openAsr).toHaveBeenCalledTimes(2), { timeout: 2500 });
    act(() => api.handlers!.onState("recording"));
    api.stopAsr.mockRejectedValue(new Error("FINISH_TIMEOUT"));
    fireEvent.click(screen.getByTestId("rec-live-toggle"));
    await screen.findByTestId("rec-live-error");
    expect(screen.getByTestId("rec-live-toggle")).toHaveTextContent("继续转录");
  });

  it("isolates the active capture and visible content on organization change", async () => {
    const view = await beginCapture();
    const old = api.handlers!;
    api.orgId = "org-next";
    api.list.mockResolvedValue({ items: [], nextCursor: null });
    view.rerender(<RecApp identity={mockIdentity("org-next", null)} uiState="default" screen="live"
      carrier="interview" view="facilitator" qs={{}} />);
    act(() => old.onInterim("旧组织"));
    expect(screen.queryByTestId("rec-live-workspace")).toBeNull();
    expect(api.stopAsr).toHaveBeenCalledTimes(1);
    expect(await screen.findByTestId("rec-history-empty")).toBeVisible();
  });
});
