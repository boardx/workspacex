/**
 * UC-17.8 研发闭环（反馈 → 设计 → 排期）—— 核心交互的可执行断言。
 *
 * 断的几件事：
 *   ① 字段集随「这是什么」切换（缺陷 3 项 ↔ 需求 3 项）。
 *   ② 附件到 5 个后上传入口**隐藏**（不是置灰）。
 *   ③ 收件箱三态：loading / empty / dep-failed 分得开，各自的请求参数正确。
 *   ④ 转「不做」在理由为空时确认按钮禁用；填了理由才能确认，调 `triageFeedback` 带上理由。
 *   ⑤ 看板卡片拖到另一列触发真实迁移调用（反馈 → `PUT /feedback/:id/status`，
 *      系统异常 → `PUT /system/error-logs/:id`）；系统异常拖进「已完成」列**不发请求**。
 *   ⑥ `sources.exception === "withheld"` 时「系统异常」筛选 Chip 禁用并提示「仅平台运维可见」。
 *   ⑦ （原 mock store 的 `pushProject` 用例已随 UC-17.8 B6.1 删除原型 store 一起删去；
 *      推送的真栈断言见 ⑩。）
 *   ⑧ UC-17.8 B4.4「用 PM 设计工作台深化」：点击后调真栈 `POST /feedback/:id/deepen`，
 *      跳转带的是服务端返回的**真实** `project.id`（不再是已删除的原型 store 本地
 *      拼出来的 mock id），失败时提示错误且 drawer 不关。
 *   ⑨ UC-17.8 B4.5：PM 设计工作台首页 —— loading/empty/dep-failed 三态；「新建」的
 *      生成中过渡等待真实 `createProject` 返回才导航（不是固定超时）；删除调真实
 *      `deleteProject` 成功才从列表移除。
 *   ⑩ UC-17.8 B4.5：设计详情页 —— 按 `id` 在 `listMyProjects()` 里找不到时展示
 *      「找不到这个设计项目」；发消息调真实 `appendProjectChat`，用服务端整体返回的
 *      `chat`（用户消息 + 固定回执两条）覆盖本地；推送调真实 `pushToInbox`，成功页
 *      两个出口读的是服务端返回的真实 `inboxCode`。
 *   ⑪ UC-17.8 B3.7：收件箱关联标（「已生成方案」/「源自反馈」）可点击——同屏换 drawer
 *      到目标条目、目标卡片/行短暂 `data-highlighted`、生产落点把 `?open=<id>` 写进 URL；
 *      目标不在已加载列表里时老实提示而不是静默。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const apiRequest = vi.fn();
// 迭代 8：PNG 导出的 html2canvas 在 jsdom 里跑不了——用 vi.hoisted 定义的 mock（vi.mock 工厂会被提升到 import 之前）。
type FakeCanvas = { toBlob: (cb: (b: Blob | null) => void, type?: string) => void };
const { html2canvasMock } = vi.hoisted(() => ({ html2canvasMock: vi.fn<(el: HTMLElement, opts?: unknown) => Promise<FakeCanvas>>() }));
vi.mock("html2canvas", () => ({ default: html2canvasMock }));
vi.mock("@/lib/api-client", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api-client")>("@/lib/api-client");
  return { ...actual, apiRequest: (...a: unknown[]) => apiRequest(...a) };
});
const navQuery = vi.hoisted(() => ({ value: "" }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/chat",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(navQuery.value),
}));
vi.mock("@/lib/live-asr-draft", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/live-asr-draft")>()),
  openAsrDraftStream: vi.fn(),
}));

import * as React from "react";
import { FeedbackDialog } from "@/components/feedback/feedback-dialog";
import { DesignLoopInboxScreen, INBOX_REFRESH_MS } from "@/components/design-loop/inbox-screen";
import { PreviewSessionProvider } from "@/components/session/session-provider";
import { FeedbackProvider } from "@/components/feedback/feedback-provider";
import { DesignLoopInboxAdminScreen } from "@/components/admin/design-loop-screens";
import { DesignWorkbenchHome } from "@/components/design-loop/workbench-screen";
import { DESIGN_WORKBENCH_STARTERS } from "@/lib/live-design-workbench";
import { ApiError } from "@/lib/api-client";
import { designWorkbench, feedbackLoop } from "@repo/contracts";
import { DesignDetailScreen } from "@/components/design-loop/detail-screen";
import { ImportThreadDialog } from "@/components/design-loop/import-thread-dialog";
import { describeFailure } from "@/lib/design-failure";
import { refImageRejectText } from "@/components/design-loop/ref-image-strip";
import { PROJECT_TEMPLATE_LABEL } from "@/lib/live-design-workbench";
import { PrototypeBoard } from "@/components/design-loop/prototype-board";
import { DEVICE_PRESETS } from "@/components/design-loop/prototype-canvas";
import { humanTime as when } from "@/lib/human-time";
import type { InboxItem } from "@/lib/live-inbox";
import type { DesignProject } from "@/lib/live-design-workbench";

afterEach(() => { cleanup(); vi.resetAllMocks(); navQuery.value = ""; });

type Call = [string, { method?: string; body?: Record<string, unknown>; query?: Record<string, string | undefined> } | undefined];
const callsTo = (path: string, method = "GET") =>
  (apiRequest.mock.calls as Call[]).filter(([p, o]) => p === path && (o?.method ?? "GET") === method);


describe("① 快速反馈：review 阶段只有标题 + 详细说说", () => {
  it("2026-09-10 人类反馈：不再渲染任何一排结构化输入框，类型切换也不变出来", async () => {
    render(<FeedbackDialog target={{ kind: "product" }} targetLabel={null} onClose={() => undefined} />);
    fireEvent.change(screen.getByTestId("feedback-detail-input"), { target: { value: "占位" } });
    fireEvent.click(screen.getByTestId("feedback-proceed-review"));
    await screen.findByTestId("feedback-title-input");
    // 只剩这两个可编辑的东西。
    expect(screen.getByTestId("feedback-title-input")).toBeTruthy();
    expect(screen.getByTestId("feedback-detail-input")).toBeTruthy();
    // 「使用场景 / 期望能力 / 优先级 / 复现步骤……」一个都不该在。
    expect(screen.queryByTestId("feedback-fields-bug")).toBeNull();
    expect(screen.queryByTestId("feedback-fields-req")).toBeNull();
    expect(screen.queryByTestId("feedback-field-actual")).toBeNull();
    expect(screen.queryByTestId("feedback-field-scene")).toBeNull();
    fireEvent.click(screen.getByTestId("feedback-kind-需求"));
    expect(screen.queryByTestId("feedback-fields-req")).toBeNull();
    expect(screen.queryByTestId("feedback-field-scene")).toBeNull();
  });
});

describe("② 附件到 5 个后上传入口隐藏", () => {
  it("attachments 达到上限时不再渲染「加文件」入口，而是提示已满", async () => {
    const createObjectURL = vi.fn(() => "blob:x");
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true, status: 201, text: async () => JSON.stringify({ attachmentId: "a", url: "/x" }),
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      render(<FeedbackDialog target={{ kind: "product" }} targetLabel={null} onClose={() => undefined} />);
      // 2026-09-10 人类反馈：附件区第一屏（compose 阶段）就在，不用先点「下一步」。
      await screen.findByTestId("feedback-attachment-input");
      const files = Array.from({ length: 5 }, (_, i) => new File([new Uint8Array([1])], `f${i}.png`, { type: "image/png" }));
      fireEvent.change(screen.getByTestId("feedback-attachment-input"), { target: { files } });
      expect(screen.queryByTestId("feedback-attachment-add")).toBeNull();
      expect(screen.getByTestId("feedback-attachment-full")).toBeTruthy();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

/* ─────────────────────────── 收件箱（B3.4 真栈）─────────────────────────── */

const baseCounts = {
  byStage: { backlog: 1, doing: 0, done: 0, archived: 0 },
  byKind: { feedback: 1, exception: 0, design: 0 },
  total: 1,
  archived: 0,
  byTag: [] as { tag: string; count: number }[],
  sources: { exception: "included" as const },
};

function feedbackItem(over: Partial<InboxItem> = {}): InboxItem {
  return {
    id: "x1", kind: "feedback", code: "B-1", title: "标题一", body: "正文一",
    structured: null, feedbackKind: "缺陷", sourceStatus: "待处理", stage: "backlog",
    statusReason: null, severe: false, votes: 1, reporter: "谁",
    createdAt: "2026-09-01T00:00:00.000Z", github: null, attachments: [], linkedFeedbackId: null,
    resolvedByDesignId: null, exception: null, submittedByMe: false, votedByMe: false,
    boardOrder: 0, tags: [],
    ...over,
  };
}

function exceptionItem(over: Partial<InboxItem> = {}): InboxItem {
  return {
    id: "e1", kind: "exception", code: "E-1", title: "异常一", body: "异常正文",
    structured: null, feedbackKind: null, sourceStatus: "待处理", stage: "backlog",
    statusReason: null, severe: false, votes: 0, reporter: null,
    createdAt: "2026-09-01T00:00:00.000Z", github: null, attachments: [], linkedFeedbackId: null,
    resolvedByDesignId: null,
    exception: { location: "svc", count: 3, affectedUsers: 1, devNote: null, lastSeenAt: "2026-09-01T00:00:00.000Z", occurrences: ["2026-09-01T00:00:00.000Z"] },
    submittedByMe: false, votedByMe: false,
    boardOrder: 0, tags: [],
    ...over,
  };
}

function mockInbox(items: InboxItem[], sources: { exception: "included" | "withheld" | "unavailable" } = { exception: "included" }) {
  apiRequest.mockImplementation(async (path: string, opts?: { method?: string; body?: Record<string, unknown> }) => {
    if (path === "/inbox") return { items, nextCursor: null, sources };
    if (path === "/inbox/counts") return { ...baseCounts, sources };
    if (/^\/feedback\/[^/]+\/status$/.test(path) && opts?.method === "PUT") return { status: opts.body?.status };
    if (/^\/feedback\/[^/]+\/events$/.test(path)) return { events: [] };
    if (/^\/feedback\/[^/]+\/github-issue\/comments$/.test(path)) return { comments: [] };
    if (/^\/system\/error-logs\/[^/]+$/.test(path) && opts?.method === "PUT") return { status: opts.body?.status };
    if (path === "/inbox/order" && opts?.method === "PUT") {
      const orderedIds = (opts.body?.orderedIds as { kind: string; id: string }[] | undefined) ?? [];
      return { stage: opts.body?.stage, count: orderedIds.length };
    }
    throw new Error(`unexpected ${path}`);
  });
}

describe("③ 收件箱三态", () => {
  it("筛空提示与空箱分开，清空搜索保留系统异常显示设置和输入焦点", async () => {
    apiRequest.mockImplementation(async (path: string, opts?: { query?: Record<string, string> }) => {
      if (path === "/inbox/counts") return { ...baseCounts, byKind: { feedback: 0, exception: 1, design: 0 } };
      if (path === "/inbox") return {
        items: opts?.query?.q || opts?.query?.excludeKind ? [] : [exceptionItem()],
        nextCursor: null, sources: { exception: "included" },
      };
      throw new Error(path);
    });
    render(<DesignLoopInboxScreen state="default" />);
    fireEvent.click(await screen.findByTestId("inbox-empty-show-exceptions"));
    await screen.findByTestId("inbox-card-E-1");
    const search = screen.getByTestId("inbox-search");
    fireEvent.change(search, { target: { value: "查无此项" } });
    fireEvent.keyDown(search, { key: "Enter" });
    expect(await screen.findByTestId("inbox-no-results")).toHaveTextContent("没有符合当前筛选的条目");
    expect(screen.queryByTestId("empty")).toBeNull();
    fireEvent.click(screen.getByTestId("inbox-search-clear"));
    await screen.findByTestId("inbox-card-E-1");
    expect(search).toHaveFocus();
    expect(search).toHaveValue("");
    expect(screen.getByTestId("inbox-toggle-show-exceptions")).toHaveAttribute("aria-pressed", "true");
  });

  it("清除搜索时旧查询的迟到响应不能覆盖已恢复的列表", async () => {
    let resolveSearch!: (result: unknown) => void;
    apiRequest.mockImplementation(async (path: string, opts?: { query?: Record<string, string> }) => {
      if (path === "/inbox/counts") return baseCounts;
      if (opts?.query?.q) return new Promise(resolve => { resolveSearch = resolve; });
      return { items: [feedbackItem()], nextCursor: null, sources: { exception: "included" } };
    });
    render(<DesignLoopInboxScreen state="default" />);
    await screen.findByTestId("inbox-card-B-1");
    const search = screen.getByTestId("inbox-search");
    fireEvent.change(search, { target: { value: "旧查询" } });
    fireEvent.keyDown(search, { key: "Enter" });
    await waitFor(() => expect(resolveSearch).toBeTypeOf("function"));
    fireEvent.keyDown(search, { key: "Escape" });
    await screen.findByTestId("inbox-card-B-1");
    await act(async () => { resolveSearch({ items: [], nextCursor: null, sources: { exception: "included" } }); });
    expect(screen.getByTestId("inbox-card-B-1")).toBeInTheDocument();
    expect(search).toHaveFocus();
  });

  it("读取中 ⇒ loading；回空 ⇒ empty", async () => {
    let resolve!: (v: unknown) => void;
    apiRequest.mockImplementation((path: string) => {
      if (path === "/inbox") return new Promise((r) => { resolve = r; });
      return Promise.resolve({ ...baseCounts, byStage: { backlog: 0, doing: 0, done: 0, archived: 0 }, byKind: { feedback: 0, exception: 0, design: 0 }, total: 0 });
    });
    render(<DesignLoopInboxScreen state="default" />);
    expect(screen.getByTestId("loading")).toBeTruthy();
    resolve({ items: [], nextCursor: null, sources: { exception: "included" } });
    expect(await screen.findByTestId("empty")).toBeTruthy();
  });

  it("读取失败 ⇒ dep-failed，可重试", async () => {
    apiRequest.mockImplementation((path: string) => {
      if (path === "/inbox") return Promise.reject(new Error("offline"));
      return Promise.resolve(baseCounts);
    });
    render(<DesignLoopInboxScreen state="default" />);
    expect(await screen.findByTestId("dep-failed")).toBeTruthy();
    mockInbox([feedbackItem()]);
    fireEvent.click(screen.getByTestId("inbox-retry"));
    expect(await screen.findByTestId("inbox-card-B-1")).toBeTruthy();
  });
});

describe("④ 转不做：理由为空禁用，填了才能确认且调真实迁移", () => {
  it("展开理由后确认按钮禁用；填理由后可确认，触发 PUT /feedback/:id/status 带 reason", async () => {
    mockInbox([feedbackItem()]);
    render(<DesignLoopInboxScreen state="default" />);
    await screen.findByTestId("inbox-card-B-1");
    fireEvent.click(screen.getByTestId("inbox-card-B-1"));
    fireEvent.click(await screen.findByTestId("inbox-action-decline"));
    expect(screen.getByTestId("err-reason")).toBeTruthy();
    expect((screen.getByTestId("inbox-decline-confirm") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByTestId("inbox-decline-reason"), { target: { value: "与别的能力重叠" } });
    expect((screen.getByTestId("inbox-decline-confirm") as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByTestId("inbox-decline-confirm"));
    await waitFor(() => expect(callsTo("/feedback/x1/status", "PUT")).toHaveLength(1));
    const [, opts] = callsTo("/feedback/x1/status", "PUT")[0]!;
    expect(opts!.body!.status).toBe("不做");
    expect(opts!.body!.reason).toBe("与别的能力重叠");
    await waitFor(() => expect(screen.getByTestId("inbox-drawer-reason").textContent).toContain("与别的能力重叠"));
  });
});

describe("⑤ 看板拖放触发真实状态迁移", () => {
  it("反馈（尚无 issue）：拖到进行中列 ⇒ 不发请求，落到 drawer 的 issue 确认表单（转入开发与建 issue 绑定）", async () => {
    mockInbox([feedbackItem()]);
    render(<DesignLoopInboxScreen state="default" />);
    await screen.findByTestId("inbox-card-B-1");
    fireEvent.drop(screen.getByTestId("inbox-column-doing"), { dataTransfer: { getData: () => "x1" } });
    expect(await screen.findByTestId("inbox-issue-form")).toBeTruthy();
    expect(callsTo("/feedback/x1/status", "PUT")).toHaveLength(0);
    // 没有乐观挪列：确认之前状态不变。
    expect(screen.getByTestId("inbox-column-count-backlog").textContent).toBe("1");
  });

  it("反馈（已有 issue）：拖到进行中列 ⇒ 乐观挪列 + PUT /feedback/:id/status(已进入迭代)", async () => {
    mockInbox([feedbackItem({ github: { kind: "issue", number: 5, url: "https://github.com/x/y/issues/5", state: "open" } })]);
    render(<DesignLoopInboxScreen state="default" />);
    await screen.findByTestId("inbox-card-B-1");
    expect(screen.getByTestId("inbox-column-count-backlog").textContent).toBe("1");
    fireEvent.drop(screen.getByTestId("inbox-column-doing"), { dataTransfer: { getData: () => "x1" } });
    // 乐观更新：列头数字立刻反映挪列（不用等网络）。
    expect(screen.getByTestId("inbox-column-count-backlog").textContent).toBe("0");
    expect(screen.getByTestId("inbox-column-count-doing").textContent).toBe("1");
    await waitFor(() => expect(callsTo("/feedback/x1/status", "PUT")).toHaveLength(1));
    const [, opts] = callsTo("/feedback/x1/status", "PUT")[0]!;
    expect(opts!.body!.status).toBe("已进入迭代");
    expect(opts!.body!.reason).toBeNull();
  });

  it("系统异常：拖到已完成列不发请求（该边不存在）", async () => {
    mockInbox([exceptionItem()]);
    render(<DesignLoopInboxScreen state="default" />);
    // issue #2752 ①——「全部」视图默认隐藏系统异常，测试显式打开开关切回可见。
    fireEvent.click(await screen.findByTestId("inbox-toggle-show-exceptions"));
    await screen.findByTestId("inbox-card-E-1");
    fireEvent.drop(screen.getByTestId("inbox-column-done"), { dataTransfer: { getData: () => "e1" } });
    expect(screen.getByTestId("inbox-drag-error")).toBeTruthy();
    expect(callsTo("/system/error-logs/e1", "PUT")).toHaveLength(0);
    // 卡片仍在原列（没有发生迁移）。
    expect(screen.getByTestId("inbox-card-E-1")).toBeTruthy();
  });

  it("系统异常：拖到进行中列 ⇒ PUT /system/error-logs/:id(已转入开发)", async () => {
    mockInbox([exceptionItem()]);
    render(<DesignLoopInboxScreen state="default" />);
    fireEvent.click(await screen.findByTestId("inbox-toggle-show-exceptions"));
    await screen.findByTestId("inbox-card-E-1");
    fireEvent.drop(screen.getByTestId("inbox-column-doing"), { dataTransfer: { getData: () => "e1" } });
    await waitFor(() => expect(callsTo("/system/error-logs/e1", "PUT")).toHaveLength(1));
    const [, opts] = callsTo("/system/error-logs/e1", "PUT")[0]!;
    expect(opts!.body!.status).toBe("已转入开发");
  });

  it("失败时回滚：卡片仍在原列", async () => {
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string; body?: Record<string, unknown> }) => {
      if (path === "/inbox") {
        return {
          items: [feedbackItem({ github: { kind: "issue", number: 5, url: "https://github.com/x/y/issues/5", state: "open" } })],
          nextCursor: null,
          sources: { exception: "included" },
        };
      }
      if (path === "/inbox/counts") return baseCounts;
      if (/^\/feedback\/[^/]+\/status$/.test(path) && opts?.method === "PUT") throw new Error("network down");
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignLoopInboxScreen state="default" />);
    await screen.findByTestId("inbox-card-B-1");
    fireEvent.drop(screen.getByTestId("inbox-column-doing"), { dataTransfer: { getData: () => "x1" } });
    await screen.findByTestId("inbox-drag-error");
    // 回滚后卡片回到待处理列。
    expect(screen.getByTestId("inbox-column-count-backlog").textContent).toBe("1");
    expect(screen.getByTestId("inbox-card-B-1")).toBeTruthy();
  });
});

describe("⑫ 归档动作：只对 feedback 且 sourceStatus ∈ {已修复,不做} 显示，点击调 triageFeedback(已归档)", () => {
  it.each([false, true])("慢请求失败后只重查当前筛选，不向新列表插入旧条目（从归档箱恢复=%s）", async (reopening) => {
    const active = feedbackItem({ sourceStatus: "已修复", stage: "done", title: "匹配 活跃" });
    const archived = feedbackItem({ id: "a1", code: "B-9", sourceStatus: "已归档", stage: "archived", title: "匹配 归档" });
    let failWrite!: (error: Error) => void;
    apiRequest.mockImplementation(async (path: string, opts?: Call[1]) => {
      if (path === "/inbox") return {
        items: [opts?.query?.view === "archived" ? archived : active], nextCursor: null, sources: baseCounts.sources,
      };
      if (path === "/inbox/counts") return { ...baseCounts, archived: 1 };
      if (path === (reopening ? "/feedback/a1/status" : "/feedback/x1/status") && opts?.method === "PUT") {
        return new Promise((_, reject) => { failWrite = reject; });
      }
      throw new Error(path);
    });
    render(<DesignLoopInboxScreen state="default" />);
    await screen.findByTestId("inbox-card-B-1");
    const toggle = screen.getByTestId("inbox-toggle-archived");
    if (reopening) fireEvent.click(toggle);
    const menu = reopening ? "inbox-row-menu" : "inbox-card-menu";
    fireEvent.pointerDown(await screen.findByTestId(menu + (reopening ? "-B-9" : "-B-1")), { button: 0 });
    fireEvent.click(await screen.findByTestId(menu + (reopening ? "-reopen-B-9" : "-archive-B-1")));
    await waitFor(() => expect(failWrite).toBeTypeOf("function"));
    fireEvent.click(toggle);
    const search = screen.getByTestId("inbox-search");
    fireEvent.change(search, { target: { value: "匹配" } });
    fireEvent.keyDown(search, { key: "Enter" });
    const expected = reopening ? "inbox-card-B-1" : "inbox-row-B-9";
    const unexpected = reopening ? "inbox-card-B-9" : "inbox-row-B-1";
    await screen.findByTestId(expected);
    const reads = callsTo("/inbox").length;
    const counts = callsTo("/inbox/counts").length;
    await act(async () => { failWrite(new Error("offline")); });
    await waitFor(() => expect(callsTo("/inbox")).toHaveLength(reads + 1));
    expect(callsTo("/inbox").at(-1)?.[1]?.query).toMatchObject({ q: "匹配", view: reopening ? "active" : "archived" });
    expect(callsTo("/inbox/counts")).toHaveLength(counts + 1);
    expect(await screen.findByTestId(expected)).toBeVisible();
    expect(screen.queryByTestId(unexpected)).toBeNull();
    expect(screen.getByTestId("inbox-archived-count")).toHaveTextContent("1");
  });

  it("已修复的反馈卡片：菜单里有「归档」，点击后离开看板进「归档箱」（计数 +1）并调 PUT /feedback/:id/status(已归档)", async () => {
    mockInbox([feedbackItem({ id: "x1", sourceStatus: "已修复", stage: "done" }), feedbackItem({ id: "x2", code: "B-2" })]);
    render(<DesignLoopInboxScreen state="default" />);
    await screen.findByTestId("inbox-card-B-1");
    expect(screen.getByTestId("inbox-archived-count").textContent).toBe("0");
    fireEvent.pointerDown(screen.getByTestId("inbox-card-menu-B-1"), { button: 0 });
    expect(await screen.findByTestId("inbox-card-menu-archive-B-1")).toBeTruthy();
    fireEvent.click(screen.getByTestId("inbox-card-menu-archive-B-1"));
    // 2026-09-08 ③：归档 = 离开看板（不再挪进「不做」列），归档箱徽标 +1。
    await waitFor(() => expect(screen.queryByTestId("inbox-card-B-1")).toBeNull());
    expect(screen.getByTestId("inbox-card-B-2")).toBeTruthy();
    expect(screen.getByTestId("inbox-archived-count").textContent).toBe("1");
    await waitFor(() => expect(callsTo("/feedback/x1/status", "PUT")).toHaveLength(1));
    const [, opts] = callsTo("/feedback/x1/status", "PUT")[0]!;
    expect(opts!.body!.status).toBe("已归档");
    // 已归档不需要理由——不像「不做」那样必填。
    expect(opts!.body!.reason).toBeNull();
  });

  it("待处理的反馈：菜单里没有「归档」（状态机不允许直接归档）", async () => {
    mockInbox([feedbackItem({ id: "x1", sourceStatus: "待处理", stage: "backlog" })]);
    render(<DesignLoopInboxScreen state="default" />);
    await screen.findByTestId("inbox-card-B-1");
    fireEvent.pointerDown(screen.getByTestId("inbox-card-menu-B-1"), { button: 0 });
    await screen.findByTestId("inbox-card-menu-start-B-1");
    expect(screen.queryByTestId("inbox-card-menu-archive-B-1")).toBeNull();
  });

  it("系统异常：即使落在「不做」列也没有「归档」菜单项（系统异常没有已归档状态）", async () => {
    mockInbox([exceptionItem({ id: "e1", sourceStatus: "不做", stage: "archived" })]);
    render(<DesignLoopInboxScreen state="default" />);
    // issue #2752 ①——「全部」视图默认隐藏系统异常，先切回可见。
    fireEvent.click(await screen.findByTestId("inbox-toggle-show-exceptions"));
    await screen.findByTestId("inbox-card-E-1");
    fireEvent.pointerDown(screen.getByTestId("inbox-card-menu-E-1"), { button: 0 });
    await waitFor(() => expect(screen.getByTestId("inbox-card-menu-content-E-1")).toBeTruthy());
    expect(screen.queryByTestId("inbox-card-menu-archive-E-1")).toBeNull();
  });
});

describe("⑬ 列内排序：↑↓ 按钮与拖拽落库，且不触发跨列状态迁移", () => {
  it("↑↓ 按钮交换同列内相邻两张卡片的顺序，并调 PUT /inbox/order（不改状态）", async () => {
    mockInbox([
      feedbackItem({ id: "x1", code: "B-1", boardOrder: 0 }),
      feedbackItem({ id: "x2", code: "B-2", boardOrder: 1 }),
    ]);
    render(<DesignLoopInboxScreen state="default" />);
    await screen.findByTestId("inbox-card-B-1");
    const col = screen.getByTestId("inbox-column-backlog");
    // 初始顺序：B-1 在 B-2 前面。
    const before = within(col).getAllByRole("button", { name: /^B-\d/ });
    expect(before[0]!.getAttribute("aria-label")).toContain("B-1");
    // 第二张卡片点「上移」，应当与第一张互换。
    fireEvent.click(screen.getByTestId("inbox-card-move-up-B-2"));
    await waitFor(() => expect(callsTo("/inbox/order", "PUT")).toHaveLength(1));
    const [, opts] = callsTo("/inbox/order", "PUT")[0]!;
    expect(opts!.body!.stage).toBe("backlog");
    expect((opts!.body!.orderedIds as { id: string }[]).map((o) => o.id)).toEqual(["x2", "x1"]);
    await waitFor(() => {
      const after = within(col).getAllByRole("button", { name: /^B-\d/ });
      expect(after[0]!.getAttribute("aria-label")).toContain("B-2");
    });
    // 没有发状态迁移请求——排序不是分诊。
    expect(callsTo("/feedback/x1/status", "PUT")).toHaveLength(0);
    expect(callsTo("/feedback/x2/status", "PUT")).toHaveLength(0);
  });

  it("列首的卡片「上移」按钮禁用，列尾的「下移」按钮禁用", async () => {
    mockInbox([
      feedbackItem({ id: "x1", code: "B-1", boardOrder: 0 }),
      feedbackItem({ id: "x2", code: "B-2", boardOrder: 1 }),
    ]);
    render(<DesignLoopInboxScreen state="default" />);
    await screen.findByTestId("inbox-card-B-1");
    expect((screen.getByTestId("inbox-card-move-up-B-1") as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId("inbox-card-move-down-B-2") as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId("inbox-card-move-down-B-1") as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByTestId("inbox-card-move-up-B-2") as HTMLButtonElement).disabled).toBe(false);
  });

  it("同列内拖拽落到另一张卡片上 ⇒ 只调 /inbox/order，不触发跨列状态迁移", async () => {
    mockInbox([
      feedbackItem({ id: "x1", code: "B-1", boardOrder: 0 }),
      feedbackItem({ id: "x2", code: "B-2", boardOrder: 1 }),
    ]);
    render(<DesignLoopInboxScreen state="default" />);
    await screen.findByTestId("inbox-card-B-1");
    // 把 B-1 拖到 B-2 上面（同列）：应当插到 B-2 前面（顺序不变，因为 B-1 本就在前面）
    // ——换一种更能体现效果的手法：把 B-2 拖到 B-1 上面，B-2 应当被插到 B-1 前面。
    fireEvent.drop(screen.getByTestId("inbox-card-B-1"), { dataTransfer: { getData: () => "x2" } });
    await waitFor(() => expect(callsTo("/inbox/order", "PUT")).toHaveLength(1));
    const [, opts] = callsTo("/inbox/order", "PUT")[0]!;
    expect((opts!.body!.orderedIds as { id: string }[]).map((o) => o.id)).toEqual(["x2", "x1"]);
    expect(callsTo("/feedback/x1/status", "PUT")).toHaveLength(0);
    expect(callsTo("/feedback/x2/status", "PUT")).toHaveLength(0);
  });
});

describe("⑥ 系统异常 withheld：Chip 禁用并提示仅平台运维可见", () => {
  it.each(["list", "counts", "counts-only"])("静默刷新从 %s 收到权限撤销后清除异常及其详情，保留反馈", async (source) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let revoked = false;
      apiRequest.mockImplementation(async (path: string) => {
        if (revoked && source === "counts-only" && path === "/inbox") throw new Error("offline");
        if (path === "/inbox") return {
          items: revoked && source === "list" ? [feedbackItem()] : [feedbackItem(), exceptionItem()],
          nextCursor: null, sources: { exception: revoked && source === "list" ? "withheld" : "included" },
        };
        if (path === "/inbox/counts") return { ...baseCounts, sources: { exception: revoked && source !== "list" ? "withheld" : "included" } };
        throw new Error(path);
      });
      render(<DesignLoopInboxScreen state="default" />);
      fireEvent.click(await screen.findByTestId("inbox-toggle-show-exceptions"));
      fireEvent.click(await screen.findByTestId("inbox-card-E-1"));
      expect(await screen.findByTestId("inbox-drawer")).toHaveTextContent("异常一");
      revoked = true;
      await act(async () => { await vi.advanceTimersByTimeAsync(INBOX_REFRESH_MS + 50); });
      expect(screen.getByTestId("inbox-kind-exception")).toBeDisabled();
      expect(screen.queryByTestId("inbox-card-E-1")).toBeNull();
      expect(screen.queryByTestId("inbox-drawer")).toBeNull();
      expect(screen.getByTestId("inbox-card-B-1")).toBeVisible();
      revoked = false;
      await act(async () => { await vi.advanceTimersByTimeAsync(INBOX_REFRESH_MS + 50); });
      expect(screen.getByTestId("inbox-card-E-1")).toBeVisible();
      expect(screen.queryByTestId("inbox-drawer")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("sources.exception === withheld ⇒ 系统异常 Chip 禁用、旁边有提示，点它不生效", async () => {
    mockInbox([feedbackItem()], { exception: "withheld" });
    render(<DesignLoopInboxScreen state="default" />);
    await screen.findByTestId("inbox-card-B-1");
    const chip = await screen.findByTestId("inbox-kind-exception");
    expect((chip as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId("inbox-exception-withheld-hint")).toBeTruthy();
    fireEvent.click(chip);
    expect((chip as HTMLButtonElement).getAttribute("aria-pressed")).toBe("false");
  });
});

/*
 * #3921（2026-09-23 本地真栈实测 + 人类裁决）：系统异常这一路**读失败**。
 * 本地版原来整个收件箱 500、屏上叫人「稍后重试」；现在其余两路照常，只有这一格说读不到。
 */
describe("系统异常这一路读失败（unavailable）：只丢这一路，也不说成「仅平台运维可见」", () => {
  it("反馈照常显示；系统异常 Chip 禁用；提示说「这次没读到」，不是「仅平台运维可见」", async () => {
    mockInbox([feedbackItem()], { exception: "unavailable" });
    render(<DesignLoopInboxScreen state="default" />);
    // ⭐ 反证锚点：前端不认 unavailable（只认 withheld）⇒ 后三条红——Chip 可以点，点下去是一片空，
    //   用户以为系统零异常。
    expect(await screen.findByTestId("inbox-card-B-1")).toBeTruthy();
    const chip = await screen.findByTestId("inbox-kind-exception");
    expect((chip as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId("inbox-exception-unavailable-hint").textContent).toContain("这次没读到");
    // 两种原因不许混着说：这不是权限问题。
    expect(screen.queryByTestId("inbox-exception-withheld-hint")).toBeNull();
    // ⭐ 反证锚点（本地真栈截图抓到的）：禁用的那一格还挂着服务端给的 0 ⇒ 读起来是「系统零异常」；
    //   图标用锁 ⇒ 说成了权限问题。这两条各自转红。
    expect(chip.textContent).not.toMatch(/\d/);
    expect(within(chip).getByTestId("inbox-kind-exception-unavailable-icon")).toBeTruthy();
  });
});

/* ─────────────────────────── B3.5：GitHub 徽标现查升级 + 建 issue 编辑器 ─────────────────────────── */

function mockInboxWithGithub(
  items: InboxItem[],
  githubIssueHandler: (feedbackId: string) => unknown,
) {
  apiRequest.mockImplementation(async (path: string, opts?: { method?: string; body?: Record<string, unknown> }) => {
    if (path === "/inbox") return { items, nextCursor: null, sources: { exception: "included" } };
    if (path === "/inbox/counts") return baseCounts;
    if (/^\/feedback\/[^/]+\/status$/.test(path) && opts?.method === "PUT") return { status: opts.body?.status, notified: true, imageUploadWarnings: [] };
    if (/^\/feedback\/[^/]+\/events$/.test(path)) return { events: [] };
    if (/^\/feedback\/[^/]+\/github-issue\/comments$/.test(path)) return { comments: [] };
    const ghMatch = /^\/feedback\/([^/]+)\/github-issue$/.exec(path);
    if (ghMatch) return githubIssueHandler(ghMatch[1]!);
    throw new Error(`unexpected ${path}`);
  });
}

describe("⑧ GitHub 徽标 drawer 展开现查升级", () => {
  it("drawer 打开触发现查；PR 按 merged > open > closed 优先级升级徽标", async () => {
    const item = feedbackItem({
      github: { kind: "issue", number: 10, url: "https://github.com/x/y/issues/10", state: "open" },
    });
    mockInboxWithGithub([item], () => ({
      feedbackId: "x1",
      url: "https://github.com/x/y/issues/10",
      number: 10,
      state: "open",
      stateReason: null,
      linkedPullRequests: [
        { number: 20, url: "https://github.com/x/y/pull/20", title: "closed pr", state: "closed" },
        { number: 21, url: "https://github.com/x/y/pull/21", title: "merged pr", state: "merged" },
        { number: 22, url: "https://github.com/x/y/pull/22", title: "open pr", state: "open" },
      ],
      linkedPullRequestsAvailable: true,
    }));
    render(<DesignLoopInboxScreen state="default" />);
    await screen.findByTestId("inbox-card-B-1");
    fireEvent.click(screen.getByTestId("inbox-card-B-1"));
    await waitFor(() => expect(callsTo("/feedback/x1/github-issue")).toHaveLength(1));
    // merged 优先级最高，即使 closed/open 也在列表里。
    expect(await screen.findByTestId("github-badge-merged")).toBeTruthy();
    expect(screen.getByTestId("github-badge-merged").textContent).toContain("PR #21");
  });

  it("没有关联 PR 时用现查回来的 issue 真实状态覆盖列表推断值", async () => {
    const item = feedbackItem({
      github: { kind: "issue", number: 10, url: "https://github.com/x/y/issues/10", state: "open" },
    });
    mockInboxWithGithub([item], () => ({
      feedbackId: "x1",
      url: "https://github.com/x/y/issues/10",
      number: 10,
      state: "closed",
      stateReason: "completed",
      linkedPullRequests: [],
      linkedPullRequestsAvailable: true,
    }));
    render(<DesignLoopInboxScreen state="default" />);
    await screen.findByTestId("inbox-card-B-1");
    fireEvent.click(screen.getByTestId("inbox-card-B-1"));
    expect(await screen.findByTestId("github-badge-closed")).toBeTruthy();
  });

  it("现查失败：不阻塞 drawer 其它内容，徽标退回列表推断值 + 失败提示", async () => {
    const item = feedbackItem({
      github: { kind: "issue", number: 10, url: "https://github.com/x/y/issues/10", state: "open" },
    });
    mockInboxWithGithub([item], () => { throw new Error("rate limited"); });
    render(<DesignLoopInboxScreen state="default" />);
    await screen.findByTestId("inbox-card-B-1");
    fireEvent.click(screen.getByTestId("inbox-card-B-1"));
    await screen.findByTestId("inbox-drawer-github-check-failed");
    // 退回列表推断值（open）而不是整块消失。
    expect(within(screen.getByTestId("inbox-drawer")).getByTestId("github-badge-open")).toBeTruthy();
    // 其余内容（时间线）不受影响，照常渲染。
    expect(screen.getByTestId("inbox-drawer-timeline")).toBeTruthy();
  });

  it("kind === exception / design：github 恒 null，drawer 不渲染徽标区块也不现查", async () => {
    mockInboxWithGithub([exceptionItem()], () => {
      throw new Error("不该被调用");
    });
    render(<DesignLoopInboxScreen state="default" />);
    fireEvent.click(await screen.findByTestId("inbox-toggle-show-exceptions"));
    await screen.findByTestId("inbox-card-E-1");
    fireEvent.click(screen.getByTestId("inbox-card-E-1"));
    await screen.findByTestId("inbox-drawer");
    expect(screen.queryByTestId("inbox-drawer-github-loading")).toBeNull();
    expect(screen.queryByTestId("inbox-drawer-github-check-failed")).toBeNull();
    expect(callsTo("/exception/e1/github-issue")).toHaveLength(0);
  });
});

describe("⑨ 转入开发 ⇔ 建 GitHub Issue（2026-09-05：不再有独立的「创建 GitHub Issue」按钮）", () => {
  it("待处理且未关联 github：「转入开发」打开整合全部字段的 issue 确认表单，提交调用 triageFeedback(已进入迭代, null, issueDraft)", async () => {
    mockInboxWithGithub(
      [feedbackItem({
        structured: { reproSteps: "1. 打开\n2. 点导出", expectedResult: "导出成功" },
        attachments: [{ id: "fbattach-1", url: "/feedback/attachments/fbattach-1", mime: "application/pdf" }],
      })],
      () => ({
        feedbackId: "x1",
        url: "https://github.com/x/y/issues/30",
        number: 30,
        state: "open",
        stateReason: null,
        linkedPullRequests: [],
        linkedPullRequestsAvailable: true,
      }),
    );
    render(<DesignLoopInboxScreen state="default" />);
    await screen.findByTestId("inbox-card-B-1");
    fireEvent.click(screen.getByTestId("inbox-card-B-1"));
    expect(screen.queryByTestId("inbox-action-create-issue")).toBeNull();
    fireEvent.click(await screen.findByTestId("inbox-action-start"));
    expect((screen.getByTestId("inbox-issue-title") as HTMLInputElement).value).toBe("标题一");
    const body = (screen.getByTestId("inbox-issue-body") as HTMLTextAreaElement).value;
    // 正文整合：原文 / 结构化字段 / 编号 / 类型 / 提交人 / 票数 / 附件清单 / 来源 id。
    for (const frag of ["正文一", "复现步骤", "1. 打开", "期望结果", "导出成功", "B-1", "缺陷", "谁", "票数", "附件（1 个", "fbattach-1", "反馈 ID x1"]) {
      expect(body).toContain(frag);
    }
    // 表单里列出将随 issue 上传的附件。
    expect(screen.getByTestId("inbox-issue-attachments").textContent).toContain("1 个附件");
    expect(screen.getByTestId("inbox-issue-attachment-fbattach-1")).toBeTruthy();
    fireEvent.change(screen.getByTestId("inbox-issue-title"), { target: { value: "改过的标题" } });
    fireEvent.click(screen.getByTestId("inbox-issue-submit"));
    await waitFor(() => expect(callsTo("/feedback/x1/status", "PUT")).toHaveLength(1));
    const [, opts] = callsTo("/feedback/x1/status", "PUT")[0]!;
    expect(opts!.body!.status).toBe("已进入迭代");
    expect(opts!.body!.reason).toBeNull();
    const draft = opts!.body!.issueDraft as { title: string; labels: string[] };
    expect(draft.title).toBe("改过的标题");
    expect(draft.labels).toEqual(["user-feedback", "bug"]);
    await waitFor(() => expect(screen.getByTestId("inbox-column-count-doing").textContent).toBe("1"));
  });

  it("建 issue 失败后错误在抽屉内可见，草稿保留且状态不迁移", async () => {
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string }) => {
      if (path === "/inbox") return { items: [feedbackItem()], nextCursor: null, sources: { exception: "included" } };
      if (path === "/inbox/counts") return baseCounts;
      if (path.endsWith("/events")) return { events: [] };
      if (path.endsWith("/status") && opts?.method === "PUT") throw new Error("offline");
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignLoopInboxScreen state="default" />);
    fireEvent.click(await screen.findByTestId("inbox-card-B-1"));
    fireEvent.click(await screen.findByTestId("inbox-action-start"));
    fireEvent.change(screen.getByTestId("inbox-issue-title"), { target: { value: "保留我修改的标题" } });
    fireEvent.click(screen.getByTestId("inbox-issue-submit"));
    const drawer = screen.getByTestId("inbox-drawer");
    expect(await within(drawer).findByRole("alert")).toHaveTextContent("草稿已保留");
    expect(screen.getByTestId("inbox-issue-title")).toHaveValue("保留我修改的标题");
    expect(screen.getByTestId("inbox-issue-submit")).toBeEnabled();
    expect(screen.getByTestId("inbox-column-count-doing")).toHaveTextContent("0");
  });

  it("服务端回 imageUploadWarnings ⇒ 展示持续的附件上传警告，不吞", async () => {
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string; body?: Record<string, unknown> }) => {
      if (path === "/inbox") return { items: [feedbackItem()], nextCursor: null, sources: { exception: "included" } };
      if (path === "/inbox/counts") return baseCounts;
      if (/^\/feedback\/[^/]+\/events$/.test(path)) return { events: [] };
      if (/^\/feedback\/[^/]+\/github-issue\/comments$/.test(path)) return { comments: [] };
      if (/^\/feedback\/[^/]+\/github-issue$/.test(path)) throw new Error("not yet");
      if (/^\/feedback\/[^/]+\/status$/.test(path) && opts?.method === "PUT") {
        return { feedbackId: "x1", status: "已进入迭代", notified: true, githubIssueUrl: "u", imageUploadWarnings: ["附件 fbattach-9:推送到 GitHub 失败(403)"] };
      }
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignLoopInboxScreen state="default" />);
    fireEvent.click(await screen.findByTestId("inbox-card-B-1"));
    fireEvent.click(await screen.findByTestId("inbox-action-start"));
    fireEvent.click(screen.getByTestId("inbox-issue-submit"));
    const warn = await screen.findByTestId("inbox-attachment-upload-warning");
    expect(warn.textContent).toContain("fbattach-9");
  });

  it("已进入迭代态（doing）没有「转入开发」入口——doing → doing 是幂等重放，不会真的建 issue", async () => {
    mockInboxWithGithub([feedbackItem({ id: "x2", code: "B-2", stage: "doing", sourceStatus: "已进入迭代" })], () => ({
      feedbackId: "x2", url: "u", number: 1, state: "open", stateReason: null,
      linkedPullRequests: [], linkedPullRequestsAvailable: true,
    }));
    render(<DesignLoopInboxScreen state="default" />);
    await screen.findByTestId("inbox-card-B-2");
    fireEvent.click(screen.getByTestId("inbox-card-B-2"));
    await screen.findByTestId("inbox-drawer");
    expect(screen.queryByTestId("inbox-action-start")).toBeNull();
    expect(screen.queryByTestId("inbox-issue-form")).toBeNull();
  });

  it("已关联 github 的待处理反馈：「开始处理」直接迁移，不再弹 issue 表单", async () => {
    mockInboxWithGithub(
      [feedbackItem({ github: { kind: "issue", number: 5, url: "https://github.com/x/y/issues/5", state: "open" } })],
      () => ({
        feedbackId: "x1", url: "https://github.com/x/y/issues/5", number: 5, state: "open", stateReason: null,
        linkedPullRequests: [], linkedPullRequestsAvailable: true,
      }),
    );
    render(<DesignLoopInboxScreen state="default" />);
    await screen.findByTestId("inbox-card-B-1");
    fireEvent.click(screen.getByTestId("inbox-card-B-1"));
    fireEvent.click(await screen.findByTestId("inbox-action-start"));
    expect(screen.queryByTestId("inbox-issue-form")).toBeNull();
    await waitFor(() => expect(callsTo("/feedback/x1/status", "PUT")).toHaveLength(1));
    expect((callsTo("/feedback/x1/status", "PUT")[0]![1]!.body!.issueDraft)).toBeNull();
  });

  it("系统异常：「开始处理」直接迁移（没有建 issue 的源操作）", async () => {
    mockInboxWithGithub([exceptionItem()], () => {
      throw new Error("不该被调用");
    });
    render(<DesignLoopInboxScreen state="default" />);
    fireEvent.click(await screen.findByTestId("inbox-toggle-show-exceptions"));
    await screen.findByTestId("inbox-card-E-1");
    fireEvent.click(screen.getByTestId("inbox-card-E-1"));
    fireEvent.click(await screen.findByTestId("inbox-action-start"));
    expect(screen.queryByTestId("inbox-issue-form")).toBeNull();
    await waitFor(() => expect(callsTo("/system/error-logs/e1", "PUT")).toHaveLength(1));
  });
});

describe("2026-09-05：GitHub 徽标是可点击的外链", () => {
  it("卡片上的 Issue 徽标是 <a target=_blank href=url>，点它不会顺带打开 drawer", async () => {
    mockInboxWithGithub(
      [feedbackItem({ github: { kind: "issue", number: 5, url: "https://github.com/x/y/issues/5", state: "open" } })],
      () => { throw new Error("卡片不现查"); },
    );
    render(<DesignLoopInboxScreen state="default" />);
    const badge = await screen.findByTestId("github-badge-open");
    expect(badge.tagName).toBe("A");
    expect(badge.getAttribute("href")).toBe("https://github.com/x/y/issues/5");
    expect(badge.getAttribute("target")).toBe("_blank");
    expect(badge.getAttribute("rel")).toContain("noopener");
    fireEvent.click(badge);
    expect(screen.queryByTestId("inbox-drawer")).toBeNull();
  });

  it("drawer：升级成 PR 徽标后，issue 本体与每条关联 PR 都各有一枚可点的徽标", async () => {
    mockInboxWithGithub(
      [feedbackItem({ github: { kind: "issue", number: 5, url: "https://github.com/x/y/issues/5", state: "open" } })],
      () => ({
        feedbackId: "x1", url: "https://github.com/x/y/issues/5", number: 5, state: "closed", stateReason: "completed",
        linkedPullRequests: [
          { number: 21, url: "https://github.com/x/y/pull/21", title: "fix", state: "merged" },
          { number: 22, url: "https://github.com/x/y/pull/22", title: "follow-up", state: "open" },
        ],
        linkedPullRequestsAvailable: true,
      }),
    );
    render(<DesignLoopInboxScreen state="default" />);
    fireEvent.click(await screen.findByTestId("inbox-card-B-1"));
    const area = await screen.findByTestId("inbox-drawer-github");
    await waitFor(() => expect(within(area).getByTestId("github-badge-merged")).toBeTruthy());
    const hrefs = Array.from(area.querySelectorAll("a")).map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(expect.arrayContaining([
      "https://github.com/x/y/pull/21",
      "https://github.com/x/y/pull/22",
      "https://github.com/x/y/issues/5",
    ]));
  });
});

describe("2026-09-05：drawer 里看 / 发 GitHub issue 评论", () => {
  function mockWithComments(initial: unknown[]) {
    const store = [...initial];
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string; body?: Record<string, unknown> }) => {
      if (path === "/inbox") {
        return {
          items: [feedbackItem({ github: { kind: "issue", number: 5, url: "https://github.com/x/y/issues/5", state: "open" } })],
          nextCursor: null,
          sources: { exception: "included" },
        };
      }
      if (path === "/inbox/counts") return baseCounts;
      if (/^\/feedback\/[^/]+\/events$/.test(path)) return { events: [] };
      if (/^\/feedback\/[^/]+\/github-issue$/.test(path)) {
        return { feedbackId: "x1", url: "https://github.com/x/y/issues/5", number: 5, state: "open", stateReason: null, linkedPullRequests: [], linkedPullRequestsAvailable: true };
      }
      if (/^\/feedback\/[^/]+\/github-issue\/comments$/.test(path) && opts?.method === "POST") {
        store.push({ id: 99, url: "https://github.com/x/y/issues/5#issuecomment-99", author: "ops-bot", body: opts.body?.body, createdAt: "2026-09-05T03:00:00Z" });
        return { feedbackId: "x1", commentUrl: "https://github.com/x/y/issues/5#issuecomment-99" };
      }
      if (/^\/feedback\/[^/]+\/github-issue\/comments$/.test(path)) return { comments: store };
      throw new Error(`unexpected ${path}`);
    });
  }

  it("打开 drawer 拉评论列表并渲染作者/正文；没有 issue 的条目不渲染评论区", async () => {
    mockWithComments([{ id: 7, url: "https://github.com/x/y/issues/5#issuecomment-7", author: "dev-a", body: "已定位到原因", createdAt: "2026-09-05T01:00:00Z" }]);
    render(<DesignLoopInboxScreen state="default" />);
    fireEvent.click(await screen.findByTestId("inbox-card-B-1"));
    const list = await screen.findByTestId("inbox-github-comments-list");
    expect(within(list).getByTestId("inbox-github-comment-7").textContent).toContain("dev-a");
    expect(within(list).getByTestId("inbox-github-comment-7").textContent).toContain("已定位到原因");
  });

  it("没有 issue 的反馈：不渲染评论区、不调评论接口", async () => {
    mockInbox([feedbackItem()]);
    render(<DesignLoopInboxScreen state="default" />);
    fireEvent.click(await screen.findByTestId("inbox-card-B-1"));
    await screen.findByTestId("inbox-drawer");
    expect(screen.queryByTestId("inbox-github-comments")).toBeNull();
    expect(callsTo("/feedback/x1/github-issue/comments")).toHaveLength(0);
  });

  it("发评论：空白禁用；填了 ⇒ POST /feedback/:id/github-issue/comments，成功后清空输入并重拉列表", async () => {
    mockWithComments([]);
    render(<DesignLoopInboxScreen state="default" />);
    fireEvent.click(await screen.findByTestId("inbox-card-B-1"));
    await screen.findByTestId("inbox-github-comments-list");
    const submit = screen.getByTestId("inbox-github-comment-submit") as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.change(screen.getByTestId("inbox-github-comment-input"), { target: { value: "  " } });
    expect(submit.disabled).toBe(true);
    fireEvent.change(screen.getByTestId("inbox-github-comment-input"), { target: { value: "请补充复现视频" } });
    expect(submit.disabled).toBe(false);
    fireEvent.click(submit);
    await waitFor(() => expect(callsTo("/feedback/x1/github-issue/comments", "POST")).toHaveLength(1));
    expect(callsTo("/feedback/x1/github-issue/comments", "POST")[0]![1]!.body!.body).toBe("请补充复现视频");
    await waitFor(() => expect(screen.getByTestId("inbox-github-comment-99").textContent).toContain("请补充复现视频"));
    expect((screen.getByTestId("inbox-github-comment-input") as HTMLTextAreaElement).value).toBe("");
  });
});

describe("2026-09-05：每 2 分钟静默刷新——服务端轮询把 issue 关闭的反馈转已修复后，这里自动挪到「已完成」", () => {
  it("到点重拉 /inbox + /inbox/counts，按 id 原地合并，卡片挪列且已打开的 drawer 不被关掉", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let round = 0;
      apiRequest.mockImplementation(async (path: string) => {
        if (path === "/inbox") {
          round += 1;
          const status = round === 1 ? "待处理" : "已修复";
          const stage = round === 1 ? "backlog" : "done";
          return {
            items: [feedbackItem({ sourceStatus: status, stage, github: { kind: "issue", number: 5, url: "https://github.com/x/y/issues/5", state: round === 1 ? "open" : "closed" } })],
            nextCursor: null,
            sources: { exception: "included" },
          };
        }
        if (path === "/inbox/counts") return baseCounts;
        if (/^\/feedback\/[^/]+\/events$/.test(path)) return { events: [] };
        if (/^\/feedback\/[^/]+\/github-issue\/comments$/.test(path)) return { comments: [] };
        if (/^\/feedback\/[^/]+\/github-issue$/.test(path)) throw new Error("offline");
        throw new Error(`unexpected ${path}`);
      });
      render(<DesignLoopInboxScreen state="default" />);
      fireEvent.click(await screen.findByTestId("inbox-card-B-1"));
      await screen.findByTestId("inbox-drawer");
      expect(within(screen.getByTestId("inbox-column-backlog")).getByTestId("inbox-card-B-1")).toBeTruthy();
      await act(async () => { await vi.advanceTimersByTimeAsync(INBOX_REFRESH_MS + 50); });
      await waitFor(() => expect(within(screen.getByTestId("inbox-column-done")).getByTestId("inbox-card-B-1")).toBeTruthy());
      expect(callsTo("/inbox").length).toBeGreaterThanOrEqual(2);
      // drawer 仍然开着（静默刷新不把 load 打回 loading），且状态标签已是「已完成」。
      expect(within(screen.getByTestId("inbox-drawer")).getByTestId("status-badge-done")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });
});

/* ─────────────────────────── B3.7：关联标可点击跳转并高亮 ─────────────────────────── */

/** 反馈 B-1（已生成方案 → 设计 d1）与设计 D-1（源自反馈 → x1）互相指向，两端都在同一屏。 */
function designItem(over: Partial<InboxItem> = {}): InboxItem {
  return {
    id: "d1", kind: "design", code: "D-1", title: "方案一", body: null,
    structured: null, feedbackKind: null, sourceStatus: "已推送", stage: "backlog",
    statusReason: null, severe: false, votes: 0, reporter: "我",
    createdAt: "2026-09-02T00:00:00.000Z", github: null, attachments: [], linkedFeedbackId: "x1",
    resolvedByDesignId: null, exception: null, submittedByMe: false, votedByMe: false,
    boardOrder: 0, tags: [],
    ...over,
  };
}
const linkedPair = () => [feedbackItem({ resolvedByDesignId: "d1" }), designItem()];

describe("UC-17.8 B3.7：关联标可点击跳转并高亮", () => {
  it("看板：drawer 里点「已生成方案」→ drawer 换成设计条目、目标卡片高亮、回调拿到目标 id；再点「源自反馈」跳回", async () => {
    mockInbox(linkedPair());
    const onOpenLinked = vi.fn();
    render(<DesignLoopInboxScreen state="default" onOpenLinked={onOpenLinked} />);
    fireEvent.click(await screen.findByTestId("inbox-card-B-1"));
    const drawer = screen.getByTestId("inbox-drawer");
    expect(drawer).toHaveTextContent("标题一");

    fireEvent.click(within(drawer).getByTestId("link-generated-B-1"));
    await waitFor(() => expect(screen.getByTestId("inbox-drawer")).toHaveTextContent("方案一"));
    expect(screen.getByTestId("inbox-card-D-1")).toHaveAttribute("data-highlighted", "true");
    expect(screen.getByTestId("inbox-card-B-1")).not.toHaveAttribute("data-highlighted");
    expect(onOpenLinked).toHaveBeenCalledWith("d1");

    fireEvent.click(within(screen.getByTestId("inbox-drawer")).getByTestId("link-from-D-1"));
    await waitFor(() => expect(screen.getByTestId("inbox-drawer")).toHaveTextContent("标题一"));
    expect(screen.getByTestId("inbox-card-B-1")).toHaveAttribute("data-highlighted", "true");
    expect(onOpenLinked).toHaveBeenLastCalledWith("x1");
  });

  it("列表：行内点「源自反馈」→ 目标行高亮、drawer 是目标条目（徽标点击不冒泡成打开本行）", async () => {
    mockInbox(linkedPair());
    render(<DesignLoopInboxScreen state="default" />);
    await screen.findByTestId("inbox-card-B-1");
    fireEvent.click(screen.getByTestId("inbox-view-list"));
    const row = screen.getByTestId("inbox-row-D-1");
    fireEvent.click(within(row).getByTestId("link-from-D-1"));
    await waitFor(() => expect(screen.getByTestId("inbox-drawer")).toHaveTextContent("标题一"));
    expect(screen.getByTestId("inbox-drawer")).not.toHaveTextContent("方案一");
    expect(screen.getByTestId("inbox-row-B-1")).toHaveAttribute("data-highlighted", "true");
  });

  it("目标不在当前已加载列表里：老实提示，不开 drawer、不回调", async () => {
    mockInbox([feedbackItem({ resolvedByDesignId: "ghost" })]);
    const onOpenLinked = vi.fn();
    render(<DesignLoopInboxScreen state="default" onOpenLinked={onOpenLinked} />);
    const card = await screen.findByTestId("inbox-card-B-1");
    fireEvent.click(within(card).getByTestId("link-generated-B-1"));
    expect(await screen.findByTestId("inbox-link-target-missing")).toBeInTheDocument();
    expect(screen.queryByTestId("inbox-drawer")).toBeNull();
    expect(onOpenLinked).not.toHaveBeenCalled();
  });

  it("生产落点 DesignLoopInboxAdminScreen：跳转后 URL 带 ?open=<目标 id>", async () => {
    mockInbox(linkedPair());
    render(<PreviewSessionProvider><FeedbackProvider><DesignLoopInboxAdminScreen state="default" /></FeedbackProvider></PreviewSessionProvider>);
    const card = await screen.findByTestId("inbox-card-B-1");
    fireEvent.click(within(card).getByTestId("link-generated-B-1"));
    await waitFor(() => expect(screen.getByTestId("inbox-drawer")).toHaveTextContent("方案一"));
    expect(new URL(window.location.href).searchParams.get("open")).toBe("d1");
  });
});

/* ─────────────────────────── issue #2752：默认隐藏系统异常 + 处理默认方案 + hover 操作 ─────────────────────────── */

describe("issue #2752 ①：「全部」视图默认隐藏系统异常，可切换查看", () => {
  it("混合列表里，默认『全部』视图不渲染系统异常卡片；点开关后出现", async () => {
    mockInbox([feedbackItem(), exceptionItem()]);
    render(<DesignLoopInboxScreen state="default" />);
    await screen.findByTestId("inbox-card-B-1");
    expect(screen.queryByTestId("inbox-card-E-1")).toBeNull();
    fireEvent.click(screen.getByTestId("inbox-toggle-show-exceptions"));
    expect(await screen.findByTestId("inbox-card-E-1")).toBeTruthy();
  });

  it("『全部』= 反馈（需求/缺陷）+ 设计方案：请求带 excludeKind=exception 让服务端过滤；开关打开后不带", async () => {
    mockInbox([feedbackItem()]);
    render(<DesignLoopInboxScreen state="default" />);
    await screen.findByTestId("inbox-card-B-1");
    const first = callsTo("/inbox")[0]![1] as { query?: Record<string, string | undefined> };
    expect(first.query?.excludeKind).toBe("exception");
    expect(first.query?.kind).toBeUndefined();
    fireEvent.click(screen.getByTestId("inbox-toggle-show-exceptions"));
    await waitFor(() => expect(callsTo("/inbox").length).toBeGreaterThanOrEqual(2));
    const last = callsTo("/inbox").at(-1)![1] as { query?: Record<string, string | undefined> };
    expect(last.query?.excludeKind).toBeUndefined();
  });

  it("『全部』徽标数不含系统异常；打开开关后才是 total", async () => {
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/inbox") return { items: [feedbackItem()], nextCursor: null, sources: { exception: "included" } };
      if (path === "/inbox/counts") return { ...baseCounts, byKind: { feedback: 33, exception: 134, design: 0 }, total: 167 };
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignLoopInboxScreen state="default" />);
    await screen.findByTestId("inbox-card-B-1");
    await waitFor(() => expect(screen.getByTestId("inbox-kind-all").textContent).toContain("33"));
    expect(screen.getByTestId("inbox-kind-all").textContent).not.toContain("167");
    fireEvent.click(screen.getByTestId("inbox-toggle-show-exceptions"));
    await waitFor(() => expect(screen.getByTestId("inbox-kind-all").textContent).toContain("167"));
  });

  it("服务端已排除后列表为空、但 counts 里有系统异常 ⇒ 展示隐藏态而不是『收件箱是空的』", async () => {
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/inbox") return { items: [], nextCursor: null, sources: { exception: "included" } };
      if (path === "/inbox/counts") return { ...baseCounts, byKind: { feedback: 0, exception: 5, design: 0 }, total: 5 };
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignLoopInboxScreen state="default" />);
    expect(await screen.findByTestId("empty-hidden-exceptions")).toBeTruthy();
    expect(screen.queryByTestId("empty")).toBeNull();
  });

  it("单独点『系统异常』筛选 chip 不受开关影响，照常可见", async () => {
    mockInbox([exceptionItem()]);
    render(<DesignLoopInboxScreen state="default" />);
    fireEvent.click(await screen.findByTestId("inbox-kind-exception"));
    expect(await screen.findByTestId("inbox-card-E-1")).toBeTruthy();
  });

  it("全部条目都是系统异常时，展示专门的隐藏态提示，点『显示系统异常』切回", async () => {
    mockInbox([exceptionItem()]);
    render(<DesignLoopInboxScreen state="default" />);
    expect(await screen.findByTestId("empty-hidden-exceptions")).toBeTruthy();
    fireEvent.click(screen.getByTestId("inbox-empty-show-exceptions"));
    expect(await screen.findByTestId("inbox-card-E-1")).toBeTruthy();
  });
});

describe("issue #2752 ②：系统异常的「不做」理由预填默认模板", () => {
  it("系统异常展开不做表单时理由框非空、可直接确认；反馈类仍是空白", async () => {
    mockInbox([exceptionItem()], { exception: "included" });
    render(<DesignLoopInboxScreen state="default" />);
    fireEvent.click(await screen.findByTestId("inbox-toggle-show-exceptions"));
    fireEvent.click(await screen.findByTestId("inbox-card-E-1"));
    fireEvent.click(await screen.findByTestId("inbox-action-decline"));
    const textarea = screen.getByTestId("inbox-decline-reason") as HTMLTextAreaElement;
    expect(textarea.value.trim()).not.toBe("");
    expect(screen.queryByTestId("err-reason")).toBeNull();
    expect((screen.getByTestId("inbox-decline-confirm") as HTMLButtonElement).disabled).toBe(false);
  });

  it("反馈类展开不做表单时理由框仍是空白，需要手填", async () => {
    mockInbox([feedbackItem()]);
    render(<DesignLoopInboxScreen state="default" />);
    fireEvent.click(await screen.findByTestId("inbox-card-B-1"));
    fireEvent.click(await screen.findByTestId("inbox-action-decline"));
    const textarea = screen.getByTestId("inbox-decline-reason") as HTMLTextAreaElement;
    expect(textarea.value).toBe("");
  });
});

describe("issue #2752 ③：hover 卡片/行的快捷操作菜单", () => {
  it("看板卡片：待处理态菜单『开始处理』——已有 issue 的反馈一键迁移、不开 drawer", async () => {
    mockInbox([feedbackItem({ github: { kind: "issue", number: 5, url: "https://github.com/x/y/issues/5", state: "open" } })]);
    render(<DesignLoopInboxScreen state="default" />);
    await screen.findByTestId("inbox-card-B-1");
    fireEvent.pointerDown(screen.getByTestId("inbox-card-menu-B-1"), { button: 0 });
    fireEvent.click(await screen.findByTestId("inbox-card-menu-start-B-1"));
    await waitFor(() => expect(callsTo("/feedback/x1/status", "PUT")).toHaveLength(1));
    expect(callsTo("/feedback/x1/status", "PUT")[0]![1]!.body!.status).toBe("已进入迭代");
    // 菜单动作不应该顺带把 drawer 打开。
    expect(screen.queryByTestId("inbox-drawer")).toBeNull();
  });

  it("看板卡片：待处理态菜单『开始处理』——尚无 issue 的反馈落到 drawer 的 issue 确认表单，不直接发请求（2026-09-05）", async () => {
    mockInbox([feedbackItem()]);
    render(<DesignLoopInboxScreen state="default" />);
    await screen.findByTestId("inbox-card-B-1");
    fireEvent.pointerDown(screen.getByTestId("inbox-card-menu-B-1"), { button: 0 });
    fireEvent.click(await screen.findByTestId("inbox-card-menu-start-B-1"));
    expect(await screen.findByTestId("inbox-issue-form")).toBeTruthy();
    expect(callsTo("/feedback/x1/status", "PUT")).toHaveLength(0);
  });

  it("看板卡片：『关闭（不做）…』菜单项落点到 drawer 理由表单，不直接发请求", async () => {
    mockInbox([feedbackItem()]);
    render(<DesignLoopInboxScreen state="default" />);
    await screen.findByTestId("inbox-card-B-1");
    fireEvent.pointerDown(screen.getByTestId("inbox-card-menu-B-1"), { button: 0 });
    fireEvent.click(await screen.findByTestId("inbox-card-menu-close-B-1"));
    expect(await screen.findByTestId("inbox-decline-form")).toBeTruthy();
    expect(callsTo("/feedback/x1/status", "PUT")).toHaveLength(0);
  });

  it("设计方案卡片不渲染快捷菜单（没有对应源操作）", async () => {
    mockInbox([
      {
        id: "d1", kind: "design", code: "D-1", title: "方案一", body: "方案正文",
        structured: null, feedbackKind: null, sourceStatus: "待处理", stage: "backlog",
        statusReason: null, severe: false, votes: 0, reporter: null,
        createdAt: "2026-09-01T00:00:00.000Z", github: null, attachments: [], linkedFeedbackId: null,
        resolvedByDesignId: null, exception: null, submittedByMe: false, votedByMe: false,
        boardOrder: 0, tags: [],
      },
    ]);
    render(<DesignLoopInboxScreen state="default" />);
    await screen.findByTestId("inbox-card-D-1");
    expect(screen.queryByTestId("inbox-card-menu-D-1")).toBeNull();
  });

  it("列表视图：行菜单同样能一键『开始处理』", async () => {
    mockInbox([feedbackItem({ github: { kind: "issue", number: 5, url: "https://github.com/x/y/issues/5", state: "open" } })]);
    render(<DesignLoopInboxScreen state="default" />);
    fireEvent.click(await screen.findByTestId("inbox-view-list"));
    fireEvent.pointerDown(await screen.findByTestId("inbox-row-menu-B-1"), { button: 0 });
    fireEvent.click(await screen.findByTestId("inbox-row-menu-start-B-1"));
    await waitFor(() => expect(callsTo("/feedback/x1/status", "PUT")).toHaveLength(1));
  });
});


/**
 * 迭代 24：明暗 / 强调色 / 设备收进了「外观」面板（`canvas-appearance.tsx`），
 * 所以要先把它点开才够得着——这几条用例断的是那些控件的**行为**，不是它们摆在哪。
 */
const openAppearance = async (): Promise<void> => {
  if (screen.queryByTestId("design-detail-appearance-panel") === null) {
    await clickMore("design-detail-appearance");
  }
};

/* ─────────────────────────── B4.5：PM 设计工作台真栈 ─────────────────────────── */

/**
 * design-delta `novice-progressive-disclosure`：批注、外观、方案、演示、重做、页管理、说明、导出、交给开发、
 * 从对话导入、代码 从首屏收进详情页的「更多」菜单（Radix，pointerdown 打开）。菜单项沿用原来的 testid。
 */
async function openMore(): Promise<HTMLElement> {
  fireEvent.pointerDown(await screen.findByTestId("design-detail-more"), { button: 0, ctrlKey: false });
  return screen.findByTestId("design-detail-more-menu");
}
async function clickMore(testid: string): Promise<void> {
  await openMore();
  fireEvent.click(await screen.findByTestId(testid));
}
/** design-delta `novice-workbench-list`：卡片的编辑 / 删除收进每张卡的「⋯」菜单（Radix，pointerdown 打开），菜单项沿用原 testid。 */
// ⚠ 用同步的 getByTestId：有的用例开着假时钟，findBy* 靠计时器轮询会一直等下去（Radix 菜单在 pointerdown 后是同步渲染的）。
async function clickCardMenu(projectId: string, testid: string): Promise<void> {
  fireEvent.pointerDown(screen.getByTestId(`project-more-${projectId}`), { button: 0, ctrlKey: false });
  fireEvent.click(screen.getByTestId(testid));
}

function project(over: Partial<DesignProject> = {}): DesignProject {
  return {
    theme: "dark",
  accent: "neutral",
    tokens: { brand: null, font: "sans", radius: "default", density: "default" },
    tags: [],
    refImages: [],
    share: null,
    id: "p1", name: "深化 B-3", template: "wireframe", problem: "问题",
    criteria: ["a"], frames: ["草稿页 1"], prototype: [], frameNotes: [], pushed: false, pushedAt: null,
    linkedFeedbackId: null, githubIssueUrl: null, githubIssueNumber: null,
    chat: [], ownerId: "u1", ownerName: "我",
    createdAt: "2026-09-01T00:00:00.000Z", updatedAt: "2026-09-01T00:00:00.000Z",
    ...over,
  };
}

describe("UC-17.8 B4.4：收件箱「用 PM 设计工作台深化」调真栈 POST /feedback/:id/deepen", () => {
  it("点击后调真栈接口，拿到返回的真实 project.id 并关掉 drawer", async () => {
    const onDeepen = vi.fn();
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string }) => {
      if (path === "/inbox") return { items: [feedbackItem({ stage: "backlog" })], nextCursor: null, sources: { exception: "included" } };
      if (path === "/inbox/counts") return baseCounts;
      if (path === "/feedback/x1/deepen" && opts?.method === "POST") {
        return { created: true, project: { id: "dp-real-1", name: "标题一", template: "wireframe", problem: "正文一" } };
      }
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignLoopInboxScreen state="default" onDeepen={onDeepen} />);
    await screen.findByTestId("inbox-card-B-1");
    fireEvent.click(screen.getByTestId("inbox-card-B-1"));
    fireEvent.click(await screen.findByTestId("inbox-action-deepen"));
    await waitFor(() => expect(callsTo("/feedback/x1/deepen", "POST")).toHaveLength(1));
    // 跳转拿到的是服务端返回的**真实** project.id，不是本地拼出来的 mock id。
    await waitFor(() => expect(onDeepen).toHaveBeenCalledWith("dp-real-1"));
    // 深化成功后 drawer 关闭。
    expect(screen.queryByTestId("inbox-drawer")).toBeNull();
  });

  it("接口失败时提示错误，drawer 保持打开，不跳转", async () => {
    const onDeepen = vi.fn();
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string }) => {
      if (path === "/inbox") return { items: [feedbackItem({ stage: "backlog" })], nextCursor: null, sources: { exception: "included" } };
      if (path === "/inbox/counts") return baseCounts;
      if (path === "/feedback/x1/deepen" && opts?.method === "POST") throw new Error("dependency_unavailable");
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignLoopInboxScreen state="default" onDeepen={onDeepen} />);
    await screen.findByTestId("inbox-card-B-1");
    fireEvent.click(screen.getByTestId("inbox-card-B-1"));
    fireEvent.click(await screen.findByTestId("inbox-action-deepen"));
    await waitFor(() => expect(callsTo("/feedback/x1/deepen", "POST")).toHaveLength(1));
    expect(onDeepen).not.toHaveBeenCalled();
    expect(screen.getByTestId("inbox-drawer")).toBeTruthy();
  });
});

describe("⑨ PM 设计工作台首页：真栈 listMyProjects / createProject / deleteProject", () => {
  it("读取中 ⇒ loading；回空 ⇒ empty", async () => {
    let resolve!: (v: unknown) => void;
    apiRequest.mockImplementation((path: string) => {
      if (path === "/pm-designs") return new Promise((r) => { resolve = r; });
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignWorkbenchHome state="default" />);
    expect(screen.getByTestId("loading")).toBeTruthy();
    resolve({ items: [] });
    expect(await screen.findByTestId("empty")).toBeTruthy();
  });

  it("读取失败 ⇒ dep-failed，可重试", async () => {
    apiRequest.mockImplementation((path: string) => {
      if (path === "/pm-designs") return Promise.reject(new Error("offline"));
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignWorkbenchHome state="default" />);
    expect(await screen.findByTestId("dep-failed")).toBeTruthy();
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/pm-designs") return { items: [project()] };
      throw new Error(`unexpected ${path}`);
    });
    fireEvent.click(screen.getByTestId("workbench-retry"));
    expect(await screen.findByTestId("project-card-p1")).toBeTruthy();
  });


  /**
   * 迭代 13（delta §3）—— V63 / §3.6。引导是**帮忙不是关卡**：跳过之后不再拦。
   * 三张模板卡片已删：它让「挑模板」成了流程第一步，而设备形态本该是澄清完之后的结论。
   */

  /**
   * 迭代 13（delta §5.2）—— V68。**这是本节的核心**：原型主题与后台主题不能分开的话，
   * 这个功能等于没加（做深色 app 的人要看浅色稿，不该被迫把整个后台切成浅色）。
   */

  /**
   * 2026-09-08 CI 实测：编辑改名回 400。原因是 F59 之后编辑路径把 `intake: []` 也捎进了
   * PATCH 体，而 `updateProject.in` 是 .strict()、没有这个字段。
   * 现在类型上就不给带，这条用真实请求体钉住——本地能红，不用等六分钟的 e2e。
   */
  it("编辑保存的 PATCH 体只含可改字段，不夹带 intake", async () => {
    const bodies: unknown[] = [];
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string; body?: unknown }) => {
      if (path === "/pm-designs" && (opts?.method ?? "GET") === "GET") return { items: [project({ id: "p1", name: "旧名" })] };
      if (opts?.method === "PATCH") { bodies.push(opts.body); return { project: project({ id: "p1", name: "新名" }) }; }
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignWorkbenchHome state="default" />);
    await screen.findByTestId("project-card-p1");
    await clickCardMenu("p1", "project-edit-p1");
    fireEvent.change(screen.getByTestId("project-dialog-name"), { target: { value: "新名" } });
    fireEvent.click(screen.getByTestId("project-dialog-submit"));
    await waitFor(() => expect(bodies).toHaveLength(1));
    // ⭐ 反证锚点：把 intake 塞回编辑路径 ⇒ 这条红（服务端 .strict() 会判 400）。
    // 迭代 13：`tags` 进了这个集合——它**总是**发（清空标签框 = 全删，不发就删不掉最后一个）。
    expect(Object.keys(bodies[0] as object).sort()).toEqual(["name", "problem", "tags", "template"]);
  });

  /**
   * 迭代 13（delta `design-chat-inputs` §1）—— V59。参考图三条入口一条上传路径，
   * 且**每一轮对话都带上项目当前的全部参考图**（它是"贴在墙上的参考"，不是某句话的附件）。
   */
  describe("V59 参考图：按钮 / 拖拽 / 粘贴，并随每轮对话发出", () => {
    const png = () => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "参考.png", { type: "image/png" });
    const withImage = (over: Partial<DesignProject> = {}) =>
      project({ id: "p1", refImages: [{ id: "ri1", name: "参考.png", size: 4, mime: "image/png", createdAt: "2026-09-08T00:00:00.000Z" }], ...over });

    /** 上传走 multipart（原生 fetch），不经 apiRequest——所以这里两条 mock 都要有。 */
    const stubUpload = (status = 201) => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: status < 400,
        status,
        text: async () =>
          status < 400
            ? JSON.stringify({ image: withImage().refImages[0], project: withImage() })
            : JSON.stringify({ reasonCode: "REF_IMAGE_REJECTED", rejectReason: "SIZE" }),
      });
      vi.stubGlobal("fetch", fetchMock);
      return fetchMock;
    };

    it("一次拖进来三张 ⇒ 只收得下一张，就明说收了哪一张、剩几张要再来", async () => {
      /*
       * ⭐ 反证锚点：把 drop 改回 `take(e.dataTransfer.files[0])` ⇒ 这条红。
       * 服务端一次只收一张，而原来多余的那两张**静默消失**：条上多了一张，
       * 用户以为三张都在，下一句「照这三张画」就全错了。
       */
      apiRequest.mockImplementation(async (path: string) => {
        if (path === "/pm-designs") return { items: [project({ id: "p1" })] };
        throw new Error(`unexpected ${path}`);
      });
      stubUpload();
      render(<DesignDetailScreen projectId="p1" />);
      const strip = await screen.findByTestId("design-ref-images");
      const three = [png(), png(), png()];
      fireEvent.drop(strip, { dataTransfer: { files: three, items: [], types: ["Files"] } });
      const note = await screen.findByTestId("design-ref-image-error");
      expect(note.textContent).toContain("一次只能传一张");
      expect(note.textContent).toContain("另外 2 张");
    });

    it("拖进来的根本不是图片 ⇒ 说一句，而不是没反应", async () => {
      // ⭐ 反证锚点：去掉 takeMany 里那条判断 ⇒ 这条红（旧代码会把 files[0] 直接发上去或静默丢掉）。
      apiRequest.mockImplementation(async (path: string) => {
        if (path === "/pm-designs") return { items: [project({ id: "p1" })] };
        throw new Error(`unexpected ${path}`);
      });
      stubUpload();
      render(<DesignDetailScreen projectId="p1" />);
      const strip = await screen.findByTestId("design-ref-images");
      const doc = new File([new Uint8Array([1])], "需求.pdf", { type: "application/pdf" });
      fireEvent.drop(strip, { dataTransfer: { files: [doc], items: [], types: ["Files"] } });
      expect((await screen.findByTestId("design-ref-image-error")).textContent).toContain("只收图片");
    });

    it("选文件后 POST 到本项目的 ref-images，条上出现这张图", async () => {
      apiRequest.mockImplementation(async (path: string) => {
        if (path === "/pm-designs") return { items: [project({ id: "p1" })] };
        throw new Error(`unexpected ${path}`);
      });
      const fetchMock = stubUpload();
      try {
        render(<DesignDetailScreen projectId="p1" />);
        await screen.findByTestId("design-ref-images");
        expect(screen.queryAllByTestId("design-ref-image")).toHaveLength(0);
        fireEvent.change(screen.getByTestId("design-ref-image-file"), { target: { files: [png()] } });
        await waitFor(() => expect(screen.getAllByTestId("design-ref-image")).toHaveLength(1));
        const [url, init] = fetchMock.mock.calls[0] as [string, { method: string; body: FormData; headers: Record<string, string> }];
        expect(url).toContain("/pm-designs/p1/ref-images");
        expect(init.method).toBe("POST");
        // ⚠ 绝不手设 Content-Type：fetch 要自己带 multipart boundary。
        expect(init.headers["Content-Type"]).toBeUndefined();
        expect((init.body as FormData).get("file")).toBeInstanceOf(File);
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it("拖进来与粘贴截图走同一条上传路径", async () => {
      apiRequest.mockImplementation(async (path: string) => {
        if (path === "/pm-designs") return { items: [project({ id: "p1" })] };
        throw new Error(`unexpected ${path}`);
      });
      const fetchMock = stubUpload();
      try {
        render(<DesignDetailScreen projectId="p1" />);
        const strip = await screen.findByTestId("design-ref-images");
        // 拖拽悬停时放置区高亮，离开消失（V59 逐字要求的那一半）。
        fireEvent.dragOver(strip);
        expect(strip.className).toContain("border-primary");
        fireEvent.dragLeave(strip);
        expect(strip.className).not.toContain("border-primary");

        fireEvent.dragOver(strip);
        fireEvent.drop(strip, { dataTransfer: { files: [png()] } });
        expect(strip.className).not.toContain("border-primary");
        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

        cleanup();
        vi.mocked(fetchMock).mockClear();
        render(<DesignDetailScreen projectId="p1" />);
        await screen.findByTestId("design-ref-images");
        // 粘贴挂在 window 上：截图后焦点常常不在输入框里（见 ref-image-strip.tsx 头注）。
        const evt = new Event("paste", { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown };
        Object.defineProperty(evt, "clipboardData", {
          value: { items: [{ kind: "file", getAsFile: () => png() }] },
        });
        window.dispatchEvent(evt);
        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
        // ⭐ 反证：把监听挂到 textarea 上 ⇒ 这条红（事件是从 window 派发的）。
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it("发消息时带上项目当前的全部参考图 id", async () => {
      const bodies: unknown[] = [];
      apiRequest.mockImplementation(async (path: string, opts?: { method?: string; body?: unknown }) => {
        if (path === "/pm-designs" && (opts?.method ?? "GET") === "GET") return { items: [withImage()] };
        if (path === "/pm-designs/p1/chat" && opts?.method === "POST") {
          bodies.push(opts.body);
          return { project: withImage(), reply: { source: "model", applied: [], suggestions: [] } };
        }
        throw new Error(`unexpected ${path}`);
      });
      render(<DesignDetailScreen projectId="p1" />);
      await screen.findByTestId("design-detail-input");
      fireEvent.change(screen.getByTestId("design-detail-input"), { target: { value: "照着这张画" } });
      fireEvent.click(screen.getByTestId("design-detail-send"));
      await waitFor(() => expect(bodies).toHaveLength(1));
      // ⭐ 反证：实现若不带 refImageIds，模型永远看不到用户传的图——这条红。
      expect(bodies[0]).toEqual({ text: "照着这张画", refImageIds: ["ri1"] });
    });

    it("服务端拒绝时说清是哪一种拒绝，不是一句「失败了」", async () => {
      apiRequest.mockImplementation(async (path: string) => {
        if (path === "/pm-designs") return { items: [project({ id: "p1" })] };
        throw new Error(`unexpected ${path}`);
      });
      stubUpload(400);
      try {
        render(<DesignDetailScreen projectId="p1" />);
        await screen.findByTestId("design-ref-images");
        fireEvent.change(screen.getByTestId("design-ref-image-file"), { target: { files: [png()] } });
        // rejectReason=SIZE ⇒ 说的是"太大"，而不是笼统的失败文案
        const err = await screen.findByTestId("design-ref-image-error");
        expect(err.textContent).toContain("4MB");
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it("已满 3 张时加号禁用，且不发请求", async () => {
      const three = Array.from({ length: 3 }, (_, i) => ({
        id: `ri${i}`, name: `p${i}.png`, size: 4, mime: "image/png" as const, createdAt: "2026-09-08T00:00:00.000Z",
      }));
      apiRequest.mockImplementation(async (path: string) => {
        if (path === "/pm-designs") return { items: [project({ id: "p1", refImages: three })] };
        throw new Error(`unexpected ${path}`);
      });
      const fetchMock = stubUpload();
      try {
        render(<DesignDetailScreen projectId="p1" />);
        await screen.findByTestId("design-ref-images");
        expect(screen.getAllByTestId("design-ref-image")).toHaveLength(3);
        expect((screen.getByTestId("design-ref-image-add") as HTMLButtonElement).disabled).toBe(true);
        // 拖进来也不该发：上限是前端就知道的事，白跑一次往返只会让用户等一下再被拒。
        fireEvent.drop(screen.getByTestId("design-ref-images"), { dataTransfer: { files: [png()] } });
        await waitFor(() => expect(screen.getByTestId("design-ref-image-error")).toBeTruthy());
        expect(fetchMock).not.toHaveBeenCalled();
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it("删除后条上少一张，且用的是服务端回来的那份项目", async () => {
      apiRequest.mockImplementation(async (path: string, opts?: { method?: string }) => {
        if (path === "/pm-designs" && (opts?.method ?? "GET") === "GET") return { items: [withImage()] };
        if (path === "/pm-designs/p1/ref-images/ri1" && opts?.method === "DELETE") {
          return { project: project({ id: "p1", refImages: [] }) };
        }
        throw new Error(`unexpected ${path} ${opts?.method}`);
      });
      render(<DesignDetailScreen projectId="p1" />);
      await screen.findByTestId("design-ref-image");
      fireEvent.click(screen.getByTestId("design-ref-image-delete"));
      await waitFor(() => expect(screen.queryAllByTestId("design-ref-image")).toHaveLength(0));
    });
  });

  /** 迭代 13（delta §4）—— V66 的前端一半：chip 词表从项目派生，过滤走服务端参数。 */
  describe("V66 标签过滤（前端）", () => {
    // ⚠ dp-4 的「设计系统」是**只有它带**的标签：按「移动端」过滤会把 dp-4 整个排除，
    //   于是"从当前结果派生词表"的实现会让这个 chip 消失。第一版夹具里没有这样一个标签，
    //   那条断言于是**抓不住**这个变异（实测：改成从结果派生，5 条全绿）。
    const seeded = (tags?: readonly string[]) => [
      project({ id: "dp-1", name: "后台项目", tags: ["后台", "移动端"] }),
      project({ id: "dp-2", name: "只有后台", tags: ["后台"] }),
      project({ id: "dp-3", name: "没标签", tags: [] }),
      project({ id: "dp-4", name: "设计系统", tags: ["设计系统"] }),
    ].filter((p) => (tags ?? []).every((t) => p.tags.includes(t)));

    const mockList = () => {
      const queries: (Record<string, string | undefined> | undefined)[] = [];
      apiRequest.mockImplementation(async (path: string, opts?: { query?: Record<string, string | undefined> }) => {
        if (path !== "/pm-designs") throw new Error(`unexpected ${path}`);
        queries.push(opts?.query);
        const tags = opts?.query?.tags;
        return { items: seeded(tags === undefined ? [] : tags.split(",")) };
      });
      return queries;
    };

    it("chip 词表是**我所有项目**上出现过的标签，去重且不随过滤结果缩水", async () => {
      mockList();
      render(<DesignWorkbenchHome state="default" />);
      await screen.findByTestId("workbench-tag-filter");
      expect(screen.getByTestId("workbench-tag-后台")).toBeTruthy();
      expect(screen.getByTestId("workbench-tag-移动端")).toBeTruthy();

      fireEvent.click(screen.getByTestId("workbench-tag-移动端"));
      await waitFor(() => expect(screen.queryByTestId("project-card-dp-2")).toBeNull());
      // ⭐ 反证：词表若取自"当前结果里的标签"，点一下「移动端」之后「后台」还在（dp-1 有它），
      //   但只要再点一个只有一个项目带的标签，词表就会塌成只剩自己，再也点不到第二个。
      //   这里钉住：过滤后词表**一个都不少**——包括当前结果里已经没有的「设计系统」。
      expect(screen.getByTestId("workbench-tag-后台")).toBeTruthy();
      expect(screen.getByTestId("workbench-tag-移动端")).toBeTruthy();
      expect(screen.queryByTestId("project-card-dp-4")).toBeNull();
      expect(screen.getByTestId("workbench-tag-设计系统")).toBeTruthy();
    });

    it("选两个标签 ⇒ 一个请求带上两个（交集在服务端判，前端不本地过滤）", async () => {
      const queries = mockList();
      render(<DesignWorkbenchHome state="default" />);
      await screen.findByTestId("workbench-tag-后台");
      fireEvent.click(screen.getByTestId("workbench-tag-后台"));
      fireEvent.click(await screen.findByTestId("workbench-tag-移动端"));
      await waitFor(() => expect(queries[queries.length - 1]?.tags).toBe("后台,移动端"));
      // ⭐ 反证：改成前端本地过滤 ⇒ 请求里永远没有 tags，这条红。
      expect(screen.getByTestId("project-card-dp-1")).toBeTruthy();
      expect(screen.queryByTestId("project-card-dp-2")).toBeNull();
    });

    it("「清除筛选」把 tags 参数拿掉，不是发一个空串", async () => {
      const queries = mockList();
      render(<DesignWorkbenchHome state="default" />);
      await screen.findByTestId("workbench-tag-后台");
      fireEvent.click(screen.getByTestId("workbench-tag-后台"));
      await screen.findByTestId("workbench-tag-all");
      fireEvent.click(screen.getByTestId("workbench-tag-all"));
      await waitFor(() => expect(screen.getByTestId("project-card-dp-3")).toBeTruthy());
      expect(queries[queries.length - 1]?.tags).toBeUndefined();
    });

    it("卡片上显示标签；没有标签的卡片不渲染空的标签行", async () => {
      mockList();
      render(<DesignWorkbenchHome state="default" />);
      await screen.findByTestId("project-tags-dp-1");
      expect(screen.getByTestId("project-tags-dp-1").textContent).toContain("移动端");
      expect(screen.queryByTestId("project-tags-dp-3")).toBeNull();
    });

    /**
     * 2026-09-09 人类指令「统一体验」：这里换成全仓共用的 `TagInput`（胶囊 + 回车/逗号
     * 确认），判据一条没放宽——中英文逗号仍要认、仍去空白、仍去重。
     */
    it("弹窗里的标签输入：中英文逗号与回车都确认，去空白，重复的不再加一遍", async () => {
      mockList();
      render(<DesignWorkbenchHome state="default" />);
      fireEvent.click(await screen.findByTestId("workbench-new"));
      const input = await screen.findByTestId("project-tags-input");

      fireEvent.change(input, { target: { value: " 后台 " } });
      fireEvent.keyDown(input, { key: "，" });          // 中文逗号
      fireEvent.change(input, { target: { value: "后台" } });
      fireEvent.keyDown(input, { key: "," });           // 英文逗号，且是重复的
      fireEvent.change(input, { target: { value: "移动端" } });
      fireEvent.keyDown(input, { key: "Enter" });       // 回车

      expect(screen.getByTestId("project-tags-chip-后台")).toBeTruthy();
      expect(screen.getByTestId("project-tags-chip-移动端")).toBeTruthy();
      expect(screen.getAllByTestId(/^project-tags-chip-/)).toHaveLength(2);
    });

    /**
     * ⚠ 这条钉的是**换控件本身带来的风险**。迭代 13 当初拒绝用 chip 编辑器的唯一理由
     * 写在代码注释里：「常见 bug 是最后一个没按回车就丢了」。换成 chip 就必须堵死它，
     * 否则是拿一个 bug 换另一个。反证：把 `submitTags()` 改回 `tags`，本条即红。
     */
    it("打完标签没按回车就直接保存：那个标签不许丢", async () => {
      mockList();
      const created: unknown[] = [];
      apiRequest.mockImplementation(async (path: string, opts?: { method?: string; body?: unknown }) => {
        if (path === "/pm-designs" && (opts?.method ?? "GET") === "GET") return { items: [] };
        if (path === "/pm-designs" && opts?.method === "POST") {
          created.push(opts.body);
          return { project: project({ id: "new" }) };
        }
        return {};
      });
      render(<DesignWorkbenchHome state="default" />);
      fireEvent.click(await screen.findByTestId("workbench-new"));
      fireEvent.change(await screen.findByTestId("project-dialog-name"), { target: { value: "chat" } });
      // 打进去但**不按回车**
      fireEvent.change(screen.getByTestId("project-tags-input"), { target: { value: "移动端" } });
      fireEvent.click(screen.getByTestId("intake-skip-all"));

      expect(created).toHaveLength(1);
      expect((created[0] as { tags?: readonly string[] }).tags).toEqual(["移动端"]);
    });
  });

  /**
   * issue #3340（barbara 实测）：「我提交一个设计需求需要开发5个页面……一次性生成了全部
   * 5个页面，且界面质量很差，似乎未经过迭代」。
   *
   * 实际发生的是：分页生成里 5 页有 2 页失败，而**失败的页此前直接从页序里消失**——
   * 用户看到 5 页只出来 3 页，画布上没有任何痕迹说明另外 2 页去哪了。契约 §1.2 本来就写了
   * 「该页在画布上标为『未生成』」，只是当时因为 §1.2b 一并放弃了。
   */
  describe("#3340 规划了没画出来的页：留在原位、说出事实、能补画", () => {
    const withHole = () => project({
      id: "p1",
      frames: ["首页", "聊天", "设置"],
      // 第 0 页没画出来（`null`），另外两页有树。
      prototype: [null, { id: "n1", type: "text", props: { content: "聊天页" } }, { id: "n2", type: "text", props: { content: "设置页" } }],
      frameNotes: ["", "", ""],
      frameLinks: [[], [], []],
    } as unknown as Partial<DesignProject>);

    const mount = async () => {
      const sent: unknown[] = [];
      apiRequest.mockImplementation(async (path: string, opts?: { method?: string; body?: unknown }) => {
        if (path === "/pm-designs/p1" && (opts?.method ?? "GET") === "GET") return { project: withHole() };
        if (path === "/pm-designs" && (opts?.method ?? "GET") === "GET") return { items: [withHole()] };
        if (path === "/pm-designs/p1/chat" && opts?.method === "POST") {
          sent.push(opts.body);
          return { project: withHole(), reply: { source: "model", applied: [], suggestions: [] } };
        }
        return {};
      });
      render(<DesignDetailScreen projectId="p1" />);
      await screen.findByTestId("design-detail");
      fireEvent.click(screen.getByTestId("design-detail-view-single"));
      return sent;
    };

    it("未生成的页不再消失：3 个页签都在，且停在第 0 页时说的是「没画出来」而不是空项目引导语", async () => {
      await mount();
      expect(screen.getByTestId("design-detail-frame-0")).toBeTruthy();
      expect(screen.getByTestId("design-detail-frame-2")).toBeTruthy();
      const box = await screen.findByTestId("design-detail-phone-ungenerated");
      expect(box.textContent).toContain("这一页没画出来");
      // ⚠ 两种空必须分开：空项目那句引导语不许出现在这里，否则事实被盖住。
      expect(box.textContent).not.toContain("还没有原型");
      expect(screen.queryByTestId("design-detail-phone-placeholder")).toBeNull();
    });

    it("点「补画这一页」发的是一句普通对话，带着这一页的标签——不新开接口", async () => {
      const sent = await mount();
      fireEvent.click(await screen.findByTestId("design-detail-regenerate-frame"));
      await waitFor(() => expect(sent).toHaveLength(1));
      expect((sent[0] as { text: string }).text).toBe("补画「首页」");
    });

    it("有树的页照常渲染，不受同项目里那个洞影响", async () => {
      await mount();
      fireEvent.click(screen.getByTestId("design-detail-frame-1"));
      const tree = await screen.findByTestId("design-detail-phone-tree");
      expect(tree.textContent).toContain("聊天页");
    });
  });

  /**
   * 迭代 13（delta §6）—— V70 的前端一半：视觉组默认折叠、内容组默认展开，
   * 且视觉档位改完真的发得出去（含数字档位的回转）。
   */
  describe("V70 属性面板的视觉组", () => {
    const gridProject = () => project({
      id: "p1",
      frames: ["首页"],
      prototype: [{ id: "root", type: "stack", children: [{ id: "g1", type: "grid", props: { columns: 3 }, children: [] }] }],
      frameLinks: [[]],
    });

    const mount = async () => {
      const posted: unknown[] = [];
      apiRequest.mockImplementation(async (path: string, opts?: { method?: string; body?: unknown }) => {
        if (path === "/pm-designs" && (opts?.method ?? "GET") === "GET") return { items: [gridProject()] };
        if (path === "/pm-designs/p1/prototype/patch" && opts?.method === "POST") {
          posted.push(opts.body);
          return { project: gridProject() };
        }
        throw new Error(`unexpected ${path}`);
      });
      render(<DesignDetailScreen projectId="p1" />);
      await screen.findByTestId("design-detail-phone-tree");
      fireEvent.click(screen.getByTestId("design-detail-view-single"));
      fireEvent.click(screen.getByTestId("design-detail-phone-tree").querySelector('[data-node-id="g1"]') as HTMLElement);
      await screen.findByTestId("design-inspector");
      return posted;
    };

    it("视觉组默认折叠，展开后才出现；折叠时视觉字段一个都不渲染", async () => {
      await mount();
      expect(screen.queryByTestId("design-inspector-visual")).toBeNull();
      expect(screen.queryByTestId("design-inspector-gap")).toBeNull();
      const toggle = screen.getByTestId("design-inspector-visual-toggle");
      expect(toggle.getAttribute("aria-expanded")).toBe("false");
      fireEvent.click(toggle);
      expect(screen.getByTestId("design-inspector-visual")).toBeTruthy();
      expect(screen.getByTestId("design-inspector-gap")).toBeTruthy();
      // ⭐ 反证：视觉组默认展开 ⇒ 第一条红。「像 Figma 但简化」的简化就落在这里。
    });

    it("视觉字段全是下拉，没有一个是自由输入的数字框", async () => {
      await mount();
      fireEvent.click(screen.getByTestId("design-inspector-visual-toggle"));
      const visual = screen.getByTestId("design-inspector-visual");
      const inputs = [...visual.querySelectorAll("input")];
      // ⭐ 反证：把 gap 做成 px 输入 ⇒ 这条红。自由数值会造出落在设计系统之外的值。
      expect(inputs.filter((i) => i.type === "number")).toHaveLength(0);
      expect(visual.querySelectorAll("select").length).toBeGreaterThan(0);
    });

    it("数字档位（grid.columns）显示的是当前值，改完发出去的是**数字**不是字符串", async () => {
      const posted = await mount();
      fireEvent.click(screen.getByTestId("design-inspector-visual-toggle"));
      const sel = screen.getByTestId("design-inspector-columns") as HTMLSelectElement;
      // ⭐ 反证：把它当普通 enum 读 ⇒ 这里会是 ""（"明明是 3 列，面板里显示（默认）"）。
      expect(sel.value).toBe("3");
      fireEvent.change(sel, { target: { value: "2" } });
      fireEvent.click(screen.getByTestId("design-inspector-apply"));
      await waitFor(() => expect(posted).toHaveLength(1));
      // ⭐ 反证：不回转成数字 ⇒ 发出去的是 "2"，被服务端 .strict() 的 props schema 判拒。
      expect((posted[0] as { ops: { props: unknown }[] }).ops[0]!.props).toEqual({ columns: 2 });
    });

    it("清掉一个视觉档位发的是 null（删该键），不是被 JSON 丢掉的 undefined", async () => {
      const posted = await mount();
      fireEvent.click(screen.getByTestId("design-inspector-visual-toggle"));
      fireEvent.change(screen.getByTestId("design-inspector-columns"), { target: { value: "" } });
      fireEvent.click(screen.getByTestId("design-inspector-apply"));
      await waitFor(() => expect(posted).toHaveLength(1));
      // ⭐ 反证：onChange 写 undefined ⇒ 这条红，且现象是"点了应用什么都没发生"（静默失效）。
      expect((posted[0] as { ops: { props: unknown }[] }).ops[0]!.props).toEqual({ columns: null });
    });
  });

  /**
   * 迭代 14 —— 预览时换设备镜头。核心取舍：**镜头不写库**（它是"我现在用什么尺寸看"，
   * 不是"这稿是给什么设备的"），以及机身真的画出来（模拟的意义在于比例与外观是真的）。
   */
  describe("迭代 14 设备模拟", () => {
    const mount = async (template: "mobile" | "ui" | "wireframe" = "mobile") => {
      const bodies: unknown[] = [];
      apiRequest.mockImplementation(async (path: string, opts?: { method?: string; body?: unknown }) => {
        if (path === "/pm-designs" && (opts?.method ?? "GET") === "GET") {
          return { items: [project({ id: "p1", template, frames: ["首页"], frameLinks: [[]],
            prototype: [{ id: "root", type: "stack", children: [{ id: "b1", type: "button", props: { label: "发送" } }] }] })] };
        }
        if (opts?.method === "PATCH") { bodies.push(opts.body); return { project: project({ id: "p1", template }) }; }
        throw new Error(`unexpected ${path}`);
      });
      render(<DesignDetailScreen projectId="p1" />);
      await screen.findByTestId("design-detail-phone-tree");
      fireEvent.click(screen.getByTestId("design-detail-view-single"));
      return bodies;
    };

    it("默认镜头跟项目模板走；切换后画板尺寸与机身形态都变", async () => {
      await mount("mobile");
      const frame = () => screen.getByTestId("design-detail-phone");
      expect(frame().getAttribute("data-device")).toBe("iphone");
      expect(frame().getAttribute("data-chrome")).toBe("phone");
      expect(frame().style.width).toBe("393px");

      expect(screen.queryByTestId("design-detail-appearance-panel")).toBeNull();
      fireEvent.change(screen.getByTestId("design-detail-device"), { target: { value: "laptop" } });
      expect(frame().getAttribute("data-device")).toBe("laptop");
      expect(frame().getAttribute("data-chrome")).toBe("browser");
      expect(frame().style.width).toBe("1280px");
      // ⭐ 反证：尺寸若还从旧的 DEVICE_SIZE 三档来 ⇒ 宽度不会是 1280，这条红。
    });

    it("换镜头**不写库**——一次 PATCH 都不发", async () => {
      const bodies = await mount("mobile");
      await openAppearance();
      fireEvent.change(screen.getByTestId("design-detail-device"), { target: { value: "ipad" } });
      await openAppearance();
      fireEvent.click(screen.getByTestId("design-detail-rotate"));
      await waitFor(() => expect(screen.getByTestId("design-detail-phone").getAttribute("data-device")).toBe("ipad"));
      // ⭐ 反证：把镜头做成 DesignProject 的字段（像 theme 那样 PATCH）⇒ 这条红。
      //   那会让「这稿是给 iPhone 的」和「我现在用 iPhone 尺寸看」混成同一件事。
      expect(bodies).toEqual([]);
    });

    it("旋转交换宽高；桌面浏览器的旋转按钮禁用", async () => {
      await mount("mobile");
      const frame = () => screen.getByTestId("design-detail-phone");
      expect(frame().style.width).toBe("393px");
      await openAppearance();
      fireEvent.click(screen.getByTestId("design-detail-rotate"));
      expect(frame().style.width).toBe("852px");
      expect(frame().getAttribute("data-landscape")).toBe("true");

      await openAppearance();
      fireEvent.change(screen.getByTestId("design-detail-device"), { target: { value: "desktop" } });
      await openAppearance();
      expect((screen.getByTestId("design-detail-rotate") as HTMLButtonElement).disabled).toBe(true);
      // 不可旋转的镜头即便 landscape 状态还留着，也不该被转过来
      expect(frame().getAttribute("data-landscape")).toBe("false");
      expect(frame().style.width).toBe("1440px");
    });

    it("机身 chrome 真的画出来了：手机有灵动岛 + home 条，浏览器有工具栏", async () => {
      await mount("mobile");
      const frame = () => screen.getByTestId("design-detail-phone");
      expect(frame().querySelector('[data-chrome="island"]')).toBeTruthy();
      expect(frame().querySelector('[data-chrome="status"]')).toBeTruthy();
      expect(frame().querySelector('[data-chrome="home"]')).toBeTruthy();
      expect(frame().querySelector('[data-chrome="browser"]')).toBeNull();

      // iPhone SE 是上下额头，不是灵动岛——两者靠形状区分，不是同一个东西
      await openAppearance();
      fireEvent.change(screen.getByTestId("design-detail-device"), { target: { value: "iphone-se" } });
      expect(frame().querySelector('[data-chrome="notch"]')).toBeTruthy();
      expect(frame().querySelector('[data-chrome="island"]')).toBeNull();

      await openAppearance();
      fireEvent.change(screen.getByTestId("design-detail-device"), { target: { value: "laptop" } });
      expect(frame().querySelector('[data-chrome="browser"]')).toBeTruthy();
      expect(frame().querySelector('[data-chrome="home"]')).toBeNull();
      // ⭐ 反证：chrome 若只是换个圆角、不画状态栏/工具栏 ⇒ 这一组全红。"模拟"就剩个空壳。
    });

    it("chrome 是装饰：不进原语树，选不中", async () => {
      await mount("mobile");
      const tree = screen.getByTestId("design-detail-phone-tree");
      // 状态栏/灵动岛都在树**外面**——否则属性面板会多出一批用户根本改不了的目标
      expect(tree.querySelector('[data-chrome]')).toBeNull();
      expect(tree.querySelectorAll('[data-proto]').length).toBeGreaterThan(0);
    });
  });

  /**
   * 迭代 15 —— 画布上的直接操作（图层面板 / 复制 / 重排 / 键盘）。
   * 三个入口共用 `lib/prototype-node-actions` 那一份纯逻辑，这里验的是**接线**：
   * 点了真的发出正确的 op，且走的是与模型同一条 patchPrototype。
   */
  describe("迭代 15 画布直接操作", () => {
    const treeProject = () => project({
      id: "p1", frames: ["首页"], frameLinks: [[]],
      prototype: [{ id: "root", type: "stack", children: [
        { id: "a", type: "button", props: { label: "甲" } },
        { id: "b", type: "card", props: { title: "乙" }, children: [{ id: "b1", type: "text", props: { content: "丙" } }] },
      ] }],
    });

    const mount = async () => {
      const posted: { ops: unknown[]; summary?: string }[] = [];
      apiRequest.mockImplementation(async (path: string, opts?: { method?: string; body?: unknown }) => {
        if (path === "/pm-designs" && (opts?.method ?? "GET") === "GET") return { items: [treeProject()] };
        if (path === "/pm-designs/p1/prototype/patch" && opts?.method === "POST") {
          posted.push(opts.body as { ops: unknown[]; summary?: string });
          return { project: treeProject() };
        }
        throw new Error(`unexpected ${path} ${opts?.method}`);
      });
      render(<DesignDetailScreen projectId="p1" />);
      await screen.findByTestId("design-detail-phone-tree");
      fireEvent.click(screen.getByTestId("design-detail-view-single"));
      // design-delta `novice-progressive-disclosure`：图层树要用才出现——这组用例测的是树本身，先主动打开。
      fireEvent.click(screen.getByTestId("design-detail-side-toggle"));
      return posted;
    };

    it("#4331 U2 默认不摊开图层树，只有一句怎么改的提示；在画布上选中一个元素，树才出现", async () => {
      apiRequest.mockImplementation(async (path: string, opts?: { method?: string }) => {
        if (path === "/pm-designs" && (opts?.method ?? "GET") === "GET") return { items: [treeProject()] };
        throw new Error(`unexpected ${path} ${opts?.method}`);
      });
      render(<DesignDetailScreen projectId="p1" />);
      await screen.findByTestId("design-detail-phone-tree");
      fireEvent.click(screen.getByTestId("design-detail-view-single"));
      // ⭐ 反证锚点：把图层树改回编辑态常驻 ⇒ 这两条红（首屏又是一整棵「纵向布局 / 卡片」）。
      expect(screen.queryByTestId("design-layers")).toBeNull();
      expect(screen.getByTestId("design-detail-side-hint")).toHaveTextContent("点画布上的任意一处");
      fireEvent.click(within(screen.getByTestId("design-detail-phone")).getByText("甲"));
      expect(await screen.findByTestId("design-layers")).toBeTruthy();
      expect(screen.queryByTestId("design-detail-side-hint")).toBeNull();
    });

    it("图层面板列出整棵树、按层级缩进，点一行就选中", async () => {
      await mount();
      const layers = await screen.findByTestId("design-layers");
      expect(layers.textContent).toContain("纵向布局");
      expect(layers.textContent).toContain("按钮「甲」");
      expect(layers.textContent).toContain("卡片「乙」");
      // 层级靠 depth 表达：root=0，它的孩子=1，卡片的孩子=2
      expect(screen.getByTestId("design-layer-root").getAttribute("data-depth")).toBe("0");
      expect(screen.getByTestId("design-layer-a").getAttribute("data-depth")).toBe("1");
      expect(screen.getByTestId("design-layer-b1").getAttribute("data-depth")).toBe("2");
      // ⭐ 反证：摊平时不带 depth ⇒ 一列平铺，"外面那个容器"仍然分不出来，这三条红。

      fireEvent.click(screen.getByTestId("design-layer-b"));
      await waitFor(() => expect(screen.getByTestId("design-inspector").textContent).toContain("卡片「乙」"));
    });

    it("复制：发 insert 到原节点后面，且副本不带 id", async () => {
      const posted = await mount();
      fireEvent.click(screen.getByTestId("design-layer-a"));
      fireEvent.click(await screen.findByTestId("design-inspector-duplicate"));
      await waitFor(() => expect(posted).toHaveLength(1));
      expect(posted[0]!.ops).toEqual([{ op: "insert", parentId: "root", index: 1, node: { type: "button", props: { label: "甲" } } }]);
    });

    it("上移/下移：到头了按钮禁用，不发空请求", async () => {
      const posted = await mount();
      fireEvent.click(screen.getByTestId("design-layer-a"));
      await screen.findByTestId("design-inspector-move-up");
      // a 是第一个 ⇒ 上移禁用；下移可用
      expect((screen.getByTestId("design-inspector-move-up") as HTMLButtonElement).disabled).toBe(true);
      expect((screen.getByTestId("design-inspector-move-down") as HTMLButtonElement).disabled).toBe(false);
      fireEvent.click(screen.getByTestId("design-inspector-move-down"));
      await waitFor(() => expect(posted).toHaveLength(1));
      // ⭐ 反证：移动做成"只发 insert 不发 remove" ⇒ 会多出一个节点而不是移动，这条红。
      expect(posted[0]!.ops).toEqual([
        { op: "remove", id: "a" },
        { op: "insert", parentId: "root", index: 1, node: { id: "a", type: "button", props: { label: "甲" } } },
      ]);
    });

    it("键盘：方向键在树里走，Esc 取消选中，⌘D 复制", async () => {
      const posted = await mount();
      fireEvent.click(screen.getByTestId("design-layer-a"));
      await screen.findByTestId("design-inspector");

      fireEvent.keyDown(window, { key: "ArrowRight" });  // a → b（兄弟）
      await waitFor(() => expect(screen.getByTestId("design-inspector").textContent).toContain("卡片「乙」"));
      fireEvent.keyDown(window, { key: "ArrowDown" });   // b → b1（第一个孩子）
      await waitFor(() => expect(screen.getByTestId("design-inspector").textContent).toContain("文本「丙」"));
      fireEvent.keyDown(window, { key: "ArrowUp" });     // b1 → b（父）
      await waitFor(() => expect(screen.getByTestId("design-inspector").textContent).toContain("卡片「乙」"));

      fireEvent.keyDown(window, { key: "d", metaKey: true });
      await waitFor(() => expect(posted).toHaveLength(1));
      expect((posted[0]!.ops[0] as { op: string }).op).toBe("insert");

      fireEvent.keyDown(window, { key: "Escape" });
      await waitFor(() => expect(screen.queryByTestId("design-inspector")).toBeNull());
    });

    it("**在输入框里打字时快捷键不生效**——否则删一个字会删掉一个节点", async () => {
      const posted = await mount();
      fireEvent.click(screen.getByTestId("design-layer-a"));
      await screen.findByTestId("design-inspector");
      const input = screen.getByTestId("design-detail-input");
      // 从输入框派发：Delete 与 ⌘D 都必须被忽略
      fireEvent.keyDown(input, { key: "Delete" });
      fireEvent.keyDown(input, { key: "d", metaKey: true });
      await new Promise((r) => setTimeout(r, 20));
      // ⭐ 反证：不判 target 是不是输入框 ⇒ 这条红。这是这类快捷键最常见的翻车方式。
      expect(posted).toEqual([]);
      expect(screen.getByTestId("design-inspector")).toBeTruthy();  // 选中也还在
    });

    it("预览态不显示图层面板（那时候没有「选中」这回事）", async () => {
      await mount();
      expect(screen.getByTestId("design-layers")).toBeTruthy();
      fireEvent.click(screen.getByTestId("design-detail-mode-preview"));
      await waitFor(() => expect(screen.queryByTestId("design-layers")).toBeNull());
    });
  });

  /**
   * 迭代 16 —— 页管理与一键撤销。
   * `addScreen`/`removeScreen` 从迭代 12 起就在契约里，但**从来没有 UI 够得着**：
   * 模型能加删页，用户不能。这一组验的是那条接线，外加新增的 `renameScreen`。
   */
  describe("迭代 16 页管理 + 撤销", () => {
    const twoPages = () => project({
      id: "p1", frames: ["首页", "设置"], frameLinks: [[], []],
      prototype: [
        { id: "r0", type: "stack", children: [{ id: "a", type: "button", props: { label: "甲" } }] },
        { id: "r1", type: "stack", children: [] },
      ],
    });

    const mount = async (proj = twoPages) => {
      const posted: { ops: unknown[]; summary?: string }[] = [];
      apiRequest.mockImplementation(async (path: string, opts?: { method?: string; body?: unknown }) => {
        if (path === "/pm-designs" && (opts?.method ?? "GET") === "GET") return { items: [proj()] };
        if (path === "/pm-designs/p1/prototype/patch" && opts?.method === "POST") {
          posted.push(opts.body as { ops: unknown[]; summary?: string });
          return { project: proj() };
        }
        throw new Error(`unexpected ${path} ${opts?.method}`);
      });
      render(<DesignDetailScreen projectId="p1" />);
      // ⚠ 默认是画板视图，两页 ⇒ 两个 `design-detail-phone-tree`。等单个会抛
      // "Found multiple elements"，所以先切单页。
      await screen.findByTestId("design-detail-view-single");
      fireEvent.click(screen.getByTestId("design-detail-view-single"));
      if (proj().frames.length > 0) await screen.findByTestId("design-detail-phone-tree");
      return posted;
    };

    it("空设计在位置零创建第一页", async () => {
      const posted = await mount(() => project({ id: "p1", frames: [], frameLinks: [], prototype: [] }));
      await clickMore("design-detail-page-add");
      await waitFor(() => expect(posted).toHaveLength(1));
      expect(posted[0]!.ops).toEqual([{ op: "addScreen", at: 0, frame: "新页面 1" }]);
    });

    it("加页：插在**当前页之后**，不是追加到末尾", async () => {
      const posted = await mount();
      fireEvent.click(screen.getByTestId("design-detail-frame-0"));  // 停在第 1 页
      await clickMore("design-detail-page-add");
      await waitFor(() => expect(posted).toHaveLength(1));
      // ⭐ 反证：写成 at: frames.length（追加末尾）⇒ 这条红。在第 1 页点"加一页"，
      //   新页该出现在它旁边，而不是跑到最后。
      expect(posted[0]!.ops).toEqual([{ op: "addScreen", at: 1, frame: "新页面 3" }]);
    });

    it("复制整页：带上这一页的树，且树里的 id **去掉**", async () => {
      const posted = await mount();
      fireEvent.click(screen.getByTestId("design-detail-frame-0"));
      await clickMore("design-detail-page-duplicate");
      await waitFor(() => expect(posted).toHaveLength(1));
      const op = posted[0]!.ops[0] as { op: string; at: number; frame: string; root: { id?: string; children: { id?: string }[] } };
      expect([op.op, op.at, op.frame]).toEqual(["addScreen", 1, "首页 副本"]);
      // ⭐ 反证：不去 id ⇒ 两页里各有一个 id="a"，之后按 id 寻址一律命中第一页。
      expect(op.root.id).toBeUndefined();
      expect(op.root.children[0]?.id).toBeUndefined();
    });

    it("删页：只剩一页时禁用（契约也会拒，但不该让用户点了才知道）", async () => {
      const posted = await mount();
      fireEvent.click(screen.getByTestId("design-detail-frame-1"));
      await openMore();
      // 菜单项的禁用走 Radix 的 data-disabled（不是 button.disabled）。
      expect(screen.getByTestId("design-detail-page-remove")).not.toHaveAttribute("data-disabled");
      fireEvent.click(screen.getByTestId("design-detail-page-remove"));
      await waitFor(() => expect(posted).toHaveLength(1));
      expect(posted[0]!.ops).toEqual([{ op: "removeScreen", screen: 1 }]);
    });

    it("只有一页时删页按钮禁用", async () => {
      await mount(() => project({ id: "p1", frames: ["唯一一页"], frameLinks: [[]],
        prototype: [{ id: "r0", type: "stack", children: [] }] }));
      await openMore();
      expect(screen.getByTestId("design-detail-page-remove")).toHaveAttribute("data-disabled");
    });

    it("双击页签改名：发 renameScreen，只动一个字段", async () => {
      const posted = await mount();
      const prompt = vi.spyOn(window, "prompt").mockReturnValue("首屏");
      try {
        fireEvent.click(screen.getByTestId("design-detail-frame-0"));
        fireEvent.doubleClick(screen.getByTestId("design-detail-frame-0"));
        await waitFor(() => expect(posted).toHaveLength(1));
        // ⭐ 反证：用 removeScreen + addScreen 拼改名 ⇒ 这条红。那样会丢掉这一页的 notes，
        //   而且 shiftLinkTargets 先 -1 再 +1，中间那步已经改掉了指向本页的跳转。
        expect(posted[0]!.ops).toEqual([{ op: "renameScreen", screen: 0, frame: "首屏" }]);
      } finally { prompt.mockRestore(); }
    });

    it("改名取消 / 没改动 ⇒ 不发请求", async () => {
      const posted = await mount();
      const prompt = vi.spyOn(window, "prompt");
      try {
        fireEvent.click(screen.getByTestId("design-detail-frame-0"));
        prompt.mockReturnValue(null);           // 用户点了取消
        fireEvent.doubleClick(screen.getByTestId("design-detail-frame-0"));
        prompt.mockReturnValue("首页");          // 原样不变
        fireEvent.doubleClick(screen.getByTestId("design-detail-frame-0"));
        prompt.mockReturnValue("   ");          // 只有空白
        fireEvent.doubleClick(screen.getByTestId("design-detail-frame-0"));
        await new Promise((r) => setTimeout(r, 20));
        expect(posted).toEqual([]);
      } finally { prompt.mockRestore(); }
    });

    it("撤销：回到**上一版**（不是最后一版，那就是现在这份）", async () => {
      const restored: string[] = [];
      apiRequest.mockImplementation(async (path: string, opts?: { method?: string }) => {
        if (path === "/pm-designs" && (opts?.method ?? "GET") === "GET") return { items: [twoPages()] };
        if (path === "/pm-designs/p1/versions" && (opts?.method ?? "GET") === "GET") {
          return { items: [
            { id: "v1", seq: 1, source: "model", summary: "画好了", frames: ["首页"], notes: [], createdAt: "2026-09-08T01:00:00.000Z" },
            { id: "v2", seq: 2, source: "user", summary: "改了按钮", frames: ["首页"], notes: [], createdAt: "2026-09-08T02:00:00.000Z" },
            { id: "v3", seq: 3, source: "user", summary: "又改了一下", frames: ["首页"], notes: [], createdAt: "2026-09-08T03:00:00.000Z" },
          ] };
        }
        if (/\/versions\/(.+)\/restore$/.test(path) && opts?.method === "POST") {
          restored.push(path.split("/")[4]!);
          return { project: twoPages() };
        }
        throw new Error(`unexpected ${path} ${opts?.method}`);
      });
      render(<DesignDetailScreen projectId="p1" />);
      await screen.findByTestId("design-detail-undo");
      fireEvent.click(screen.getByTestId("design-detail-undo"));
      // ⭐ 反证：取 `.at(-1)`（最后一版）⇒ 恢复到"现在这份"，点了等于什么都没发生。
      await waitFor(() => expect(restored).toEqual(["v2"]));
    });

    it("没有可回退的版本时说一句，而不是静默", async () => {
      apiRequest.mockImplementation(async (path: string, opts?: { method?: string }) => {
        if (path === "/pm-designs" && (opts?.method ?? "GET") === "GET") return { items: [twoPages()] };
        if (path === "/pm-designs/p1/versions") return { items: [{ id: "v1", seq: 1, source: "model", summary: "只有一版", frames: ["首页"], notes: [], createdAt: "2026-09-08T01:00:00.000Z" }] };
        throw new Error(`unexpected ${path}`);
      });
      render(<DesignDetailScreen projectId="p1" />);
      fireEvent.click(await screen.findByTestId("design-detail-undo"));
      expect((await screen.findByTestId("design-detail-chat-error")).textContent).toContain("没有可回退的版本");
    });
  });

  it("V68 切原型主题只改画布，后台的 .dark 一动不动", async () => {
    const bodies: unknown[] = [];
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string; body?: unknown }) => {
      if (path === "/pm-designs" && (opts?.method ?? "GET") === "GET") return { items: [project({ id: "p1", theme: "dark" })] };
      if (opts?.method === "PATCH") {
        bodies.push(opts.body);
        return { project: project({ id: "p1", theme: "light" }) };
      }
      throw new Error(`unexpected ${path}`);
    });
    // 后台整体是深色（真实形态：html 上挂 .dark）
    document.documentElement.classList.add("dark");
    render(<DesignDetailScreen projectId="p1" />);
    const phone = await screen.findByTestId("design-detail-phone");
    expect(phone.className).toContain("dark");

    await openAppearance();
    fireEvent.click(screen.getByTestId("design-detail-theme-light"));
    await waitFor(() => expect(screen.getByTestId("design-detail-phone").getAttribute("data-theme")).toBe("light"));
    // 画布拿到浅色作用域
    expect(screen.getByTestId("design-detail-phone").className).toContain("wx-light");
    // ⭐ 反证锚点：实现若去切页面全局的 .dark，这条红——那就把后台一起改了。
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    // 改的是原型不是别的字段
    expect(bodies).toEqual([{ theme: "light" }]);
    document.documentElement.classList.remove("dark");
  });

  it("V63 整段跳过 ⇒ 直接创建，一次问题都不生成；提交体里没有 intake", async () => {
    const calls: { path: string; body?: unknown }[] = [];
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string; body?: unknown }) => {
      calls.push({ path, body: opts?.body });
      if (path === "/pm-designs" && (opts?.method ?? "GET") === "GET") return { items: [] };
      if (path === "/pm-designs" && opts?.method === "POST") return { project: project({ id: "p9", name: "跳过建的" }) };
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignWorkbenchHome state="default" onOpenProject={vi.fn()} />);
    await screen.findByTestId("empty");
    fireEvent.click(screen.getByTestId("workbench-new"));
    fireEvent.change(screen.getByTestId("project-dialog-name"), { target: { value: "跳过建的" } });
    fireEvent.click(screen.getByTestId("intake-skip-all"));
    await waitFor(() => expect(calls.some((c) => c.path === "/pm-designs" && c.body !== undefined)).toBe(true));
    // ⭐ 反证锚点：实现若在跳过后仍去生成问题（或再拦一次），这两条红。
    expect(calls.some((c) => c.path === "/pm-designs/intake-questions")).toBe(false);
    const created = calls.find((c) => c.path === "/pm-designs" && c.body !== undefined)?.body as Record<string, unknown>;
    expect(created).not.toHaveProperty("intake");
  });

  it("V61/V63 走完问答：只有答了的题进 intake，跳过的不进", async () => {
    const calls: { path: string; body?: unknown }[] = [];
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string; body?: unknown }) => {
      calls.push({ path, body: opts?.body });
      if (path === "/pm-designs" && (opts?.method ?? "GET") === "GET") return { items: [] };
      if (path === "/pm-designs/intake-questions") {
        return { fallback: false, questions: [
          { dimension: "who", text: "会员分几档？", hint: "例：两档" },
          { dimension: "task", text: "最想省掉哪一步？" },
          { dimension: "success", text: "几步算合格？" },
        ] };
      }
      if (path === "/pm-designs" && opts?.method === "POST") return { project: project({ id: "p8" }) };
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignWorkbenchHome state="default" onOpenProject={vi.fn()} />);
    await screen.findByTestId("empty");
    fireEvent.click(screen.getByTestId("workbench-new"));
    fireEvent.change(screen.getByTestId("project-dialog-name"), { target: { value: "牙膏站" } });
    fireEvent.change(screen.getByTestId("project-dialog-problem"), { target: { value: "会员在线下单" } });
    fireEvent.click(screen.getByTestId("intake-ask"));
    await screen.findByTestId("intake-questions");
    // brief 真的发出去了（问题是按它生成的，不是固定问卷）
    expect((calls.find((c) => c.path === "/pm-designs/intake-questions")?.body as { brief: string }).brief).toBe("会员在线下单");
    fireEvent.change(screen.getByTestId("intake-answer-who"), { target: { value: "两档：普通与金卡" } });
    fireEvent.change(screen.getByTestId("intake-answer-success"), { target: { value: "三步之内" } });
    // task 那条**故意不答** —— 它不该出现在 intake 里
    fireEvent.click(screen.getByTestId("intake-next"));
    const guideline = await screen.findByTestId("intake-guideline");
    expect((guideline as HTMLTextAreaElement).value).toContain("两档：普通与金卡");
    fireEvent.click(screen.getByTestId("project-dialog-submit"));
    await waitFor(() => expect(calls.some((c) => c.path === "/pm-designs" && c.body !== undefined)).toBe(true));
    const body = calls.find((c) => c.path === "/pm-designs" && c.body !== undefined)?.body as {
      intake: { question: string; dimension?: string }[];
    };
    expect(body.intake.map((x) => x.question)).toEqual(["会员分几档？", "几步算合格？"]);
    /*
     * ⭐ 迭代 17 反证锚点：`answered()` 不带 `dimension` ⇒ 这条红。
     *
     * 维度就在前端手上（`q.dimension`），此前被丢掉，于是服务端无从分辨哪一条属于
     * 「成功长什么样」那一维——它退而求其次把**全部**答案都当成验收标准，
     * 「会员分几档」这种背景句就这样进了验收口径，一路走到设计文档和排期里。
     */
    expect(body.intake.map((x) => x.dimension)).toEqual(["who", "success"]);
  });

  it("V62 模型没能生成针对性问题 ⇒ 界面如实说是兜底", async () => {
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string }) => {
      if (path === "/pm-designs" && (opts?.method ?? "GET") === "GET") return { items: [] };
      if (path === "/pm-designs/intake-questions") {
        return { fallback: true, questions: [
          { dimension: "who", text: "谁会用这个东西？" }, { dimension: "problem", text: "现在怎么绕过去的？" }, { dimension: "success", text: "做成什么样算做对了？" },
        ] };
      }
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignWorkbenchHome state="default" onOpenProject={vi.fn()} />);
    await screen.findByTestId("empty");
    fireEvent.click(screen.getByTestId("workbench-new"));
    fireEvent.change(screen.getByTestId("project-dialog-name"), { target: { value: "随便" } });
    fireEvent.click(screen.getByTestId("intake-ask"));
    // ⭐ 静默用兜底而不说，会让用户以为这就是"针对他"的问题。
    await screen.findByTestId("intake-fallback-notice");
  });

  it("§3.6 三张模板卡片已删，主入口是「新建设计」", async () => {
    apiRequest.mockImplementation(async () => ({ items: [] }));
    render(<DesignWorkbenchHome state="default" />);
    await screen.findByTestId("empty");
    for (const t of ["mobile", "ui", "wireframe"]) {
      expect(screen.queryByTestId(`workbench-template-${t}`)).toBeNull();
    }
    expect(screen.getByTestId("workbench-new")).toBeTruthy();
  });

  it("新建：生成中过渡等待真实 createProject 返回才导航（不是固定超时）", async () => {
    const onOpenProject = vi.fn();
    let resolveCreate!: (v: unknown) => void;
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string }) => {
      if (path === "/pm-designs" && (opts?.method ?? "GET") === "GET") return { items: [] };
      if (path === "/pm-designs" && opts?.method === "POST") {
        return new Promise((r) => { resolveCreate = r; });
      }
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignWorkbenchHome state="default" onOpenProject={onOpenProject} />);
    await screen.findByTestId("empty");
    fireEvent.click(screen.getByTestId("workbench-new"));
    fireEvent.change(screen.getByTestId("project-dialog-name"), { target: { value: "新设计" } });
    // 迭代 13：新建走三步问答，「跳过，直接创建」是等价的一步创建路径（提交按钮在第三步）。
    fireEvent.click(screen.getByTestId("intake-skip-all"));
    // 请求还没返回：仍在生成中过渡，没有导航。
    expect(screen.getByTestId("workbench-generating")).toBeTruthy();
    expect(onOpenProject).not.toHaveBeenCalled();
    resolveCreate({ project: project({ id: "p-real", name: "新设计" }) });
    // 迭代 16（#3773 R7）：第二个参数 `justCreated` 说明这一次是**刚建出来的**——
    // 详情页据它决定要不要照背景自动画第一版（列表里点开老项目不带它）。
    await waitFor(() => expect(onOpenProject).toHaveBeenCalledWith("p-real", true));
  });

  it("删除：调真实 deleteProject 成功才从列表移除", async () => {
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string }) => {
      if (path === "/pm-designs" && (opts?.method ?? "GET") === "GET") return { items: [project()] };
      if (path === "/pm-designs/p1" && opts?.method === "DELETE") return { projectId: "p1" };
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignWorkbenchHome state="default" />);
    await screen.findByTestId("project-card-p1");
    await clickCardMenu("p1", "project-delete-p1");
    // 迭代 39 起删除要先确认（见 UIUX 18 那一组）——这一条断的是确认之后真的走 DELETE。
    fireEvent.click(await screen.findByTestId("workbench-delete-yes"));
    await waitFor(() => expect(screen.queryByTestId("project-card-p1")).toBeNull());
    expect(apiRequest).toHaveBeenCalledWith("/pm-designs/p1", expect.objectContaining({ method: "DELETE" }));
  });
});

describe("⑩ 设计详情页：真栈 listMyProjects / appendProjectChat / pushToInbox", () => {
  it("id 在 listMyProjects() 里找不到 ⇒ 找不到这个设计项目", async () => {
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/pm-designs") return { items: [project({ id: "other" })] };
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    expect(await screen.findByTestId("design-detail-missing")).toBeTruthy();
  });

  it("发消息：调真实 appendProjectChat，用服务端返回的 chat 整体覆盖本地", async () => {
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string; body?: Record<string, unknown> }) => {
      if (path === "/pm-designs") return { items: [project()] };
      if (path === "/pm-designs/p1/chat" && opts?.method === "POST") {
        expect(opts.body?.text).toBe("加个筛选");
        return {
          project: project({
            chat: [
              { role: "user", text: "加个筛选", at: "2026-09-04T00:00:00.000Z" },
              { role: "ai", text: "好的，我记下了这个调整，稍后会更新原型画布。", at: "2026-09-04T00:00:01.000Z", source: "fallback" },
            ],
          }),
          reply: { source: "fallback", applied: [], suggestions: [], fallbackReason: "MODEL_NOT_CONFIGURED" },
        };
      }
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    fireEvent.change(screen.getByTestId("design-detail-input"), { target: { value: "加个筛选" } });
    fireEvent.click(screen.getByTestId("design-detail-send"));
    await waitFor(() => expect(within(screen.getByTestId("design-detail-chat")).getByText("加个筛选")).toBeTruthy());
    expect(within(screen.getByTestId("design-detail-chat")).getByText(/更新原型画布/)).toBeTruthy();
    // B5.2：退路如实标「未生成」，没写回就没有「已更新」
    expect(screen.getAllByTestId("design-detail-turn-fallback")).toHaveLength(1);
    // 2026-09-07：退路必须说清**为什么**——用户实测时只看到"稍后会更新画布"，等了很久
    // 才发现根本没有东西在生成。原因取自契约闭集，不透传服务端细节。
    expect(screen.getByTestId("design-detail-fallback-reason").textContent).toMatch(/还没配置 AI 模型/);
    expect(screen.queryByTestId("design-detail-chat-applied")).toBeNull();
    // 发送成功后输入框清空。
    expect((screen.getByTestId("design-detail-input") as HTMLTextAreaElement).value).toBe("");
  });

  it("B5.2 发消息：模型写回 criteria/frames ⇒ 右侧随返回的 project 更新，最后一条 AI 气泡下显示「已更新：…」，不挂固定回执标识", async () => {
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string }) => {
      if (path === "/pm-designs") return { items: [project()] };
      if (path === "/pm-designs/p1/chat" && opts?.method === "POST") {
        return {
          project: project({
            criteria: ["导出成功率 ≥ 99%"],
            frames: ["首页", "导出页"],
            chat: [
              { role: "user", text: "把成功率写进验收标准", at: "2026-09-04T00:00:00.000Z" },
              { role: "ai", text: "加上了，画布也分成两页。", at: "2026-09-04T00:00:01.000Z", source: "model" },
            ],
          }),
          reply: { source: "model", applied: ["criteria", "frames"], suggestions: [] },
        };
      }
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    fireEvent.change(screen.getByTestId("design-detail-input"), { target: { value: "把成功率写进验收标准" } });
    fireEvent.click(screen.getByTestId("design-detail-send"));
    const applied = await screen.findByTestId("design-detail-chat-applied");
    expect(applied.textContent).toContain("验收标准");
    expect(applied.textContent).toContain("画布页");
    expect(applied.textContent).not.toContain("背景");
    expect(screen.queryByTestId("design-detail-turn-fallback")).toBeNull();
    // design-delta `novice-progressive-disclosure`：画板视图不再有页签条，页名读画板上每一页的标记。
    expect(screen.getByTestId("design-detail-board-frame-1").getAttribute("data-frame-label")).toBe("导出页");
  });

  it("B5.3 发消息：模型写回 prototype ⇒ 画布从占位块变成渲染的组件树，切页看到另一页；「已更新」列原型画布", async () => {
    const chatTree = {
      type: "stack" as const, props: { direction: "column" as const },
      children: [
        { type: "navbar" as const, props: { title: "ChatGPT", right: "新对话" } },
        { type: "stack" as const, props: { fill: true }, children: [{ type: "card" as const, children: [{ type: "text" as const, props: { content: "帮我写一封邮件" } }] }] },
        { type: "input" as const, props: { placeholder: "发送消息" } },
        { type: "button" as const, props: { label: "发送", full: true } },
      ],
    };
    const settingsTree = { type: "stack" as const, children: [{ type: "list" as const, props: { items: ["账号", "外观"], leading: "check" as const } }] };
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string }) => {
      if (path === "/pm-designs") return { items: [project()] };
      if (path === "/pm-designs/p1/chat" && opts?.method === "POST") {
        return {
          project: project({
            frames: ["聊天", "设置"], prototype: [chatTree, settingsTree],
            chat: [
              { role: "user", text: "给我设计一个 chat 的 UI，模拟 chatgpt", at: "2026-09-06T00:00:00.000Z" },
              { role: "ai", text: "画好了两页。", at: "2026-09-06T00:00:01.000Z", source: "model" },
            ],
          }),
          reply: { source: "model", applied: ["frames", "prototype"], suggestions: [] },
        };
      }
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    expect(screen.getByTestId("design-detail-phone-placeholder")).toBeTruthy();
    fireEvent.change(screen.getByTestId("design-detail-input"), { target: { value: "给我设计一个 chat 的 UI，模拟 chatgpt" } });
    fireEvent.click(screen.getByTestId("design-detail-send"));
    expect(await screen.findByTestId("design-detail-generating")).toBeTruthy();
    await screen.findAllByTestId("design-detail-phone-tree");
    fireEvent.click(screen.getByTestId("design-detail-view-single")); // 迭代 4 起默认是画板视图（多页并排），这条断言看单页
    const tree = await screen.findByTestId("design-detail-phone-tree");
    expect(screen.queryByTestId("design-detail-phone-placeholder")).toBeNull();
    expect(tree.textContent).toContain("ChatGPT");
    expect(tree.textContent).toContain("帮我写一封邮件");
    expect(tree.textContent).toContain("发送消息");
    expect(within(tree).getAllByText("发送").length).toBeGreaterThan(0);
    expect(screen.getByTestId("design-detail-chat-applied").textContent).toContain("原型画布");
    fireEvent.click(screen.getByTestId("design-detail-frame-1"));
    expect(screen.getByTestId("design-detail-phone-tree").textContent).toContain("外观");
    expect(screen.queryByTestId("design-detail-generating")).toBeNull();
  });

  it("迭代 2 选中态：点画布节点 ⇒ 焦点 chip 显示标签与路径；发送带 focusNodeId；点 × 清除；节点消失后 chip 自动消失", async () => {
    const tree = {
      type: "stack" as const, id: "n1",
      children: [
        { type: "navbar" as const, id: "n2", props: { title: "首页" } },
        { type: "button" as const, id: "n3", props: { label: "发送" } },
      ],
    };
    const posted: unknown[] = [];
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string; body?: unknown }) => {
      if (path === "/pm-designs") return { items: [project({ frames: ["聊天"], prototype: [tree] })] };
      if (path === "/pm-designs/p1/chat" && opts?.method === "POST") {
        posted.push(opts.body);
        // 模型把按钮删了 ⇒ 返回的树里没有 n3
        return {
          project: project({ frames: ["聊天"], prototype: [{ ...tree, children: [tree.children[0]!] }], chat: [
            { role: "user", text: "删掉它", at: "2026-09-06T00:00:00.000Z" },
            { role: "ai", text: "删了。", at: "2026-09-06T00:00:01.000Z", source: "model" },
          ] }),
          reply: { source: "model", applied: ["prototype"], suggestions: [] },
        };
      }
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    expect(screen.queryByTestId("design-detail-focus")).toBeNull();
    const btn = screen.getByTestId("design-detail-phone-tree").querySelector('[data-node-id="n3"]') as HTMLElement;
    fireEvent.click(btn);
    const chip = screen.getByTestId("design-detail-focus");
    expect(chip.textContent).toContain("按钮「发送」");
    expect(chip.textContent).toContain("纵向布局");
    expect(btn.getAttribute("data-selected")).toBe("true");
    expect((screen.getByTestId("design-detail-input") as HTMLTextAreaElement).placeholder).toContain("这个节点");
    // 清除再选回
    fireEvent.click(screen.getByTestId("design-detail-focus-clear"));
    expect(screen.queryByTestId("design-detail-focus")).toBeNull();
    fireEvent.click(btn);
    fireEvent.change(screen.getByTestId("design-detail-input"), { target: { value: "删掉它" } });
    fireEvent.click(screen.getByTestId("design-detail-send"));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toEqual({ text: "删掉它", focusNodeId: "n3" });
    await waitFor(() => expect(screen.queryByTestId("design-detail-focus")).toBeNull()); // n3 没了 ⇒ chip 消失
    // 键盘可选：Tab 到节点、Enter 选中、Space 取消
    const nav = screen.getByTestId("design-detail-phone-tree").querySelector('[data-node-id="n2"]') as HTMLElement;
    expect(nav.getAttribute("role")).toBe("button");
    expect(nav.getAttribute("tabindex")).toBe("0");
    fireEvent.keyDown(nav, { key: "Enter" });
    expect(screen.getByTestId("design-detail-focus").textContent).toContain("导航栏「首页」");
    expect(nav.getAttribute("aria-pressed")).toBe("true");
    fireEvent.keyDown(nav, { key: " " });
    expect(screen.queryByTestId("design-detail-focus")).toBeNull();
  });

  it("迭代 2 整页重生成后选中清空：applied 含 frames ⇒ 即使新树里有同名 id 也不沿用（Codex P1）", async () => {
    const tree = { type: "stack" as const, id: "n1", children: [{ type: "button" as const, id: "n2", props: { label: "发送" } }] };
    const regenerated = { type: "stack" as const, id: "n1", children: [{ type: "text" as const, id: "n2", props: { content: "全新的 n2" } }] };
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string }) => {
      if (path === "/pm-designs") return { items: [project({ frames: ["页"], prototype: [tree] })] };
      if (path === "/pm-designs/p1/chat" && opts?.method === "POST") {
        return { project: project({ frames: ["新页"], prototype: [regenerated], chat: [{ role: "user", text: "重画", at: "2026-09-06T00:00:00.000Z" }, { role: "ai", text: "重画了。", at: "2026-09-06T00:00:01.000Z", source: "model" }] }), reply: { source: "model", applied: ["frames", "prototype"], suggestions: [] } };
      }
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    fireEvent.click(screen.getByTestId("design-detail-phone-tree").querySelector('[data-node-id="n2"]') as HTMLElement);
    expect(screen.getByTestId("design-detail-focus").textContent).toContain("按钮「发送」");
    fireEvent.change(screen.getByTestId("design-detail-input"), { target: { value: "重画" } });
    fireEvent.click(screen.getByTestId("design-detail-send"));
    await waitFor(() => expect(screen.getByTestId("design-detail-phone-tree").textContent).toContain("全新的 n2"));
    expect(screen.queryByTestId("design-detail-focus")).toBeNull();
  });

  it("迭代 3 版本历史：打开面板拉列表；点一版 ⇒ 预览横幅 + 画布显示旧树、不可点选；恢复 ⇒ POST、项目整体替换、退出预览、列表刷新", async () => {
    const now = { type: "text" as const, id: "n1", props: { content: "现在的" } };
    const old = { type: "text" as const, id: "n1", props: { content: "旧的" } };
    const calls: string[] = [];
    let restored = false;
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string }) => {
      calls.push(`${opts?.method ?? "GET"} ${path}`);
      if (path === "/pm-designs") return { items: [project({ frames: ["页"], prototype: [now] })] };
      if (path === "/pm-designs/p1/versions") return { items: [
        ...(restored ? [{ id: "v3", seq: 3, source: "restore", summary: "恢复自 v1", frames: ["页"], notes: [], createdAt: "2026-09-06T03:00:00.000Z" }] : []),
        { id: "v2", seq: 2, source: "model", summary: "改成现在的", frames: ["页"], notes: [], createdAt: "2026-09-06T02:00:00.000Z" },
        { id: "v1", seq: 1, source: "model", summary: "第一版", frames: ["旧页名"], notes: [], createdAt: "2026-09-06T01:00:00.000Z" },
      ] };
      if (path === "/pm-designs/p1/versions/v1") return { version: { id: "v1", seq: 1, source: "model", summary: "第一版", frames: ["旧页名"], notes: [], createdAt: "2026-09-06T01:00:00.000Z", prototype: [old] } };
      if (path === "/pm-designs/p1/versions/v1/restore" && opts?.method === "POST") {
        restored = true;
        return { project: project({ frames: ["旧页名"], prototype: [old] }), version: { id: "v3", seq: 3, source: "restore", summary: "恢复自 v1", frames: ["旧页名"], notes: [], createdAt: "2026-09-06T03:00:00.000Z" } };
      }
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    expect(screen.getByTestId("design-detail-phone-tree").textContent).toContain("现在的");
    fireEvent.click(screen.getByTestId("design-detail-history-toggle"));
    await screen.findByTestId("design-history-item-2");
    expect(screen.getByTestId("design-history-item-1").textContent).toContain("第一版");
    fireEvent.click(screen.getByTestId("design-history-preview-1"));
    await screen.findByTestId("design-detail-preview-banner");
    expect(screen.getByTestId("design-detail-phone-tree").textContent).toContain("旧的");
    expect(screen.getByTestId("design-detail-board-frame-0").getAttribute("data-frame-label")).toBe("旧页名");
    // 预览态不可点选
    fireEvent.click(screen.getByTestId("design-detail-phone-tree").querySelector('[data-node-id="n1"]') as HTMLElement);
    expect(screen.queryByTestId("design-detail-focus")).toBeNull();
    fireEvent.click(screen.getByTestId("design-history-restore-1"));
    await waitFor(() => expect(calls).toContain("POST /pm-designs/p1/versions/v1/restore"));
    await waitFor(() => expect(screen.queryByTestId("design-detail-preview-banner")).toBeNull());
    expect(screen.getByTestId("design-detail-phone-tree").textContent).toContain("旧的");
    await screen.findByTestId("design-history-item-3");
    // 退出预览按钮 / 再点同一版取消预览
    fireEvent.click(screen.getByTestId("design-history-preview-1"));
    await screen.findByTestId("design-detail-preview-banner");
    fireEvent.click(screen.getByTestId("design-detail-preview-exit"));
    expect(screen.queryByTestId("design-detail-preview-banner")).toBeNull();
  });

  it("迭代 4 画板视图：默认所有页并排；点标题聚焦该页；−/＋/1:1 改缩放；Ctrl+滚轮缩放、滚轮平移；单页/画板可切换", async () => {
    const t = (c: string) => ({ type: "text" as const, id: `t-${c}`, props: { content: c } });
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/pm-designs") return { items: [project({ frames: ["聊天", "设置", "关于"], prototype: [t("一"), t("二"), t("三")] })] };
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    const board = screen.getByTestId("design-detail-board");
    expect(screen.getAllByTestId("design-detail-phone-tree")).toHaveLength(3);
    expect(screen.getByTestId("design-detail-board-frame-2").textContent).toContain("三");
    // 聚焦第 2 页 ⇒ 画板上它被标成当前页（画板视图不再有页签条，见 design-delta `novice-progressive-disclosure`）
    fireEvent.click(within(screen.getByTestId("design-detail-board-frame-1")).getByRole("button", { name: /设置/ }));
    expect(screen.getByTestId("design-detail-board-frame-1").getAttribute("aria-current")).toBe("page");
    expect(screen.getByTestId("design-detail-board-frame-0").getAttribute("aria-current")).toBeNull();
    // 缩放按钮
    const level = () => screen.getByTestId("design-detail-zoom-level").textContent;
    fireEvent.click(screen.getByTestId("design-detail-zoom-level"));
    expect(level()).toBe("100%");
    fireEvent.click(screen.getByTestId("design-detail-zoom-in"));
    expect(level()).toBe("120%");
    fireEvent.click(screen.getByTestId("design-detail-zoom-out"));
    expect(level()).toBe("100%");
    // Ctrl+滚轮缩放；普通滚轮平移
    fireEvent.wheel(board, { deltaY: -100, ctrlKey: true });
    expect(level()).toBe("120%");
    const before = screen.getByTestId("design-detail-board-stage").style.transform;
    fireEvent.wheel(board, { deltaY: 40, deltaX: 0 });
    expect(screen.getByTestId("design-detail-board-stage").style.transform).not.toBe(before);
    // 缩放工具条上按下指针不会触发画板拖拽（Codex：pointer capture 会吃掉按钮 click）
    const beforeDrag = screen.getByTestId("design-detail-board-stage").style.transform;
    fireEvent.pointerDown(screen.getByTestId("design-detail-zoom-in"), { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(board, { clientX: 60, clientY: 60 });
    fireEvent.pointerUp(board);
    expect(screen.getByTestId("design-detail-board-stage").style.transform).toBe(beforeDrag);
    // 空白处拖拽会平移
    fireEvent.pointerDown(board, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(board, { clientX: 60, clientY: 60 });
    fireEvent.pointerUp(board);
    expect(screen.getByTestId("design-detail-board-stage").style.transform).not.toBe(beforeDrag);
    expect(board.className).toContain("touch-none");
    // 点画板里的节点 ⇒ 选中 + 聚焦那页
    fireEvent.click(screen.getByTestId("design-detail-board-frame-2").querySelector('[data-node-id="t-三"]') as HTMLElement);
    expect(screen.getByTestId("design-detail-focus").textContent).toContain("关于");
    // 切单页
    fireEvent.click(screen.getByTestId("design-detail-view-single"));
    expect(screen.queryByTestId("design-detail-board")).toBeNull();
    expect(screen.getAllByTestId("design-detail-phone-tree")).toHaveLength(1);
    expect(screen.getByTestId("design-detail-phone-tree").textContent).toContain("三");
  });

  it("迭代 5 属性面板：选中节点 ⇒ 右栏出现字段；改文案+样式后「应用」只发改动键的 setProps；返回的 project 替换；删除发 remove；服务端 400 的 detail 原样显示", async () => {
    const tree = { type: "stack" as const, id: "n1", children: [{ type: "button" as const, id: "n2", props: { label: "发送" } }] };
    const posted: unknown[] = [];
    let fail = false;
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string; body?: unknown }) => {
      if (path === "/pm-designs") return { items: [project({ frames: ["页"], prototype: [tree] })] };
      if (path === "/pm-designs/p1/prototype/patch" && opts?.method === "POST") {
        posted.push(opts.body);
        if (fail) throw new ApiError(400, "PROTOTYPE_PATCH_REJECTED", { reasonCode: "PROTOTYPE_PATCH_REJECTED", patchReason: "UNKNOWN_NODE", nodeId: "n2" });
        const body = opts.body as { ops: { op: string }[] };
        if (body.ops[0]?.op === "remove") return { project: project({ frames: ["页"], prototype: [{ ...tree, children: [] }] }) };
        return { project: project({ frames: ["页"], prototype: [{ ...tree, children: [{ type: "button", id: "n2", props: { label: "停止", variant: "danger" } }] }] }) };
      }
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    fireEvent.click(screen.getByTestId("design-detail-view-single"));
    fireEvent.click(screen.getByTestId("design-detail-phone-tree").querySelector('[data-node-id="n2"]') as HTMLElement);
    const inspector = await screen.findByTestId("design-inspector");
    expect(inspector.textContent).toContain("按钮「发送」");
    expect((screen.getByTestId("design-inspector-apply") as HTMLButtonElement).disabled).toBe(true); // 没改不能应用
    fireEvent.change(screen.getByTestId("design-inspector-label"), { target: { value: "停止" } });
    // 迭代 13（V70）：`variant` 是**视觉**字段，默认收在折叠的「外观」组里——要先展开。
    // 内容字段（label）则一直可见，不需要展开。
    expect(screen.queryByTestId("design-inspector-variant")).toBeNull();
    fireEvent.click(screen.getByTestId("design-inspector-visual-toggle"));
    fireEvent.change(screen.getByTestId("design-inspector-variant"), { target: { value: "danger" } });
    fireEvent.click(screen.getByTestId("design-inspector-apply"));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toEqual({ ops: [{ op: "setProps", id: "n2", props: { label: "停止", variant: "danger" } }], summary: "改了按钮「发送」" });
    // 清掉可选属性 ⇒ 发 null（不是被 JSON 丢掉的 undefined）
    await waitFor(() => expect(screen.getByTestId("design-inspector").textContent).toContain("按钮「停止」"));
    fireEvent.change(screen.getByTestId("design-inspector-variant"), { target: { value: "" } });
    fireEvent.click(screen.getByTestId("design-inspector-apply"));
    await waitFor(() => expect(posted).toHaveLength(2));
    expect((posted[1] as { ops: unknown[] }).ops).toEqual([{ op: "setProps", id: "n2", props: { variant: null } }]);
    await waitFor(() => expect(screen.getByTestId("design-detail-phone-tree").textContent).toContain("停止"));
    expect(screen.getByTestId("design-inspector").textContent).toContain("按钮「停止」"); // 选中保持，面板随新树刷新
    // 失败：detail 原样显示
    fail = true;
    fireEvent.change(screen.getByTestId("design-inspector-label"), { target: { value: "x" } });
    fireEvent.click(screen.getByTestId("design-inspector-apply"));
    expect((await screen.findByTestId("design-inspector-error")).textContent).toContain("这个节点已经不存在了");
    fail = false;
    // 删除
    fireEvent.click(screen.getByTestId("design-inspector-remove"));
    await waitFor(() => expect(posted).toHaveLength(4));
    expect(posted[3]).toEqual({ ops: [{ op: "remove", id: "n2" }], summary: "删掉了按钮「停止」" });
    await waitFor(() => expect(screen.queryByTestId("design-inspector")).toBeNull());
    expect(screen.getByTestId("design-detail-phone-tree").textContent).not.toContain("停止");
  });

  it("迭代 6：新原语渲染（hero/grid/stat/progress/chip/switch/checkbox/bottomnav）；设备尺寸由模板派生", async () => {
    const page = { type: "stack" as const, id: "r", children: [
      { type: "hero" as const, id: "h", props: { title: "本月用量", cta: "升级套餐" } },
      { type: "grid" as const, id: "g", props: { columns: 3 as const }, children: [{ type: "stat" as const, id: "s", props: { label: "对话数", value: "1,284", delta: "+12%", tone: "success" as const } }] },
      { type: "progress" as const, id: "p", props: { value: 68, label: "配额" } },
      { type: "chip" as const, id: "c", props: { label: "本周", selected: true } },
      { type: "switch" as const, id: "w", props: { label: "提醒", on: true } },
      { type: "checkbox" as const, id: "k", props: { label: "含测试", checked: true } },
      { type: "bottomnav" as const, id: "b", props: { items: ["聊天", "用量"], active: 1 } },
    ] };
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/pm-designs") return { items: [project({ template: "ui", frames: ["用量"], prototype: [page] })] };
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    fireEvent.click(screen.getByTestId("design-detail-view-single"));
    const tree = screen.getByTestId("design-detail-phone-tree");
    for (const t of ["本月用量", "升级套餐", "对话数", "1,284", "+12%", "配额", "68%", "本周", "提醒", "含测试", "聊天", "用量"]) expect(tree.textContent).toContain(t);
    expect(tree.querySelector('[data-proto="grid"]')?.className).toContain("grid-cols-3");
    expect(tree.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe("68");
    // 迭代 14：设备预设取代了 phone|tablet|desktop 三档——template ui ⇒ 笔记本镜头（浏览器壳）。
    const frame = screen.getByTestId("design-detail-phone");
    expect(frame.getAttribute("data-device")).toBe("laptop");
    expect(frame.getAttribute("data-chrome")).toBe("browser");
    // 属性面板认识新类型
    fireEvent.click(tree.querySelector('[data-node-id="s"]') as HTMLElement);
    expect(screen.getByTestId("design-inspector").textContent).toContain("指标「对话数」");
    expect(screen.getByTestId("design-inspector-delta")).toBeTruthy();
  });

  it("迭代 16（#3773 R2）生成期间画布一页页长出来：轮询读到中间态 ⇒ 页标签先出现、进度报真实页数、取消保留已画好的页", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const tree = (label: string) => ({
      type: "stack" as const, id: `s-${label}`,
      children: [{ type: "text" as const, id: `t-${label}`, props: { content: label, variant: "title" as const } }],
    });
    /**
     * 服务端那次 POST 一直挂着（真实情况：它要画好几页、几分钟才返回）；
     * 与此同时 `persistProgress` 一页页往库里写，于是 GET 每次读到的都比上次多一页。
     */
    let stage = 0;
    const STAGES = [
      // 骨架刚定下：三页全是占位（`prototype` 与 `frames` 等长、元素为 null）。
      { frames: ["待办", "详情", "我的"], prototype: [null, null, null] },
      { frames: ["待办", "详情", "我的"], prototype: [tree("待办"), null, null] },
      { frames: ["待办", "详情", "我的"], prototype: [tree("待办"), tree("详情"), null] },
    ];
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string; signal?: AbortSignal }) => {
      if (path === "/pm-designs") {
        const st = STAGES[Math.min(stage, STAGES.length - 1)]!;
        return { items: [project({ frames: st.frames, prototype: st.prototype as never })] };
      }
      if (path === "/pm-designs/p1/chat" && opts?.method === "POST") {
        return new Promise((_resolve, reject) => {
          opts.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
        });
      }
      throw new Error(`unexpected ${path}`);
    });
    try {
      render(<DesignDetailScreen projectId="p1" />);
      await screen.findByTestId("design-detail");
      fireEvent.change(screen.getByTestId("design-detail-input"), { target: { value: "做个待办 App" } });
      fireEvent.click(screen.getByTestId("design-detail-send"));
      await screen.findByTestId("design-detail-generating");

      // ① 骨架回来：三页的标签当场出现在画布上（在这之前这几分钟画布是全空的）。
      await act(async () => { await vi.advanceTimersByTimeAsync(2600); });
      await waitFor(() => expect(screen.getByTestId("design-detail-board-frame-2")).toBeTruthy());
      expect(screen.getByTestId("design-detail-generating").textContent).toContain("已完成 0 / 3 页");
      // 还没轮到的页说的是「正在画」，不是「没画出来」——后者会请用户为一件正在发生的事重新下单。
      fireEvent.click(screen.getByTestId("design-detail-view-single"));
      expect(screen.getByTestId("design-detail-phone-drawing")).toBeTruthy();
      expect(screen.queryByTestId("design-detail-regenerate-frame")).toBeNull();

      // ② 第一页画好：进度是从库里读出来的事实，不是按秒数编的文案。
      stage = 1;
      await act(async () => { await vi.advanceTimersByTimeAsync(2600); });
      await waitFor(() => expect(screen.getByTestId("design-detail-generating").textContent).toContain("已完成 1 / 3 页"));

      // ③ 取消：已经画好的页留在屏上，不是前功尽弃。
      stage = 2;
      fireEvent.click(screen.getByTestId("design-detail-cancel"));
      await waitFor(() => expect(screen.queryByTestId("design-detail-generating")).toBeNull());
      await waitFor(() => expect(screen.getByTestId("design-detail-phone-tree").textContent).toContain("待办"));
      // 取消之后还没画出来的页回到「没画出来 + 可补画」——这时候它确实不再有人在画了。
      fireEvent.click(screen.getByTestId("design-detail-frame-2"));
      expect(screen.getByTestId("design-detail-phone-ungenerated")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("迭代 7 生成体验：生成中显示已等待秒数与「取消」；取消 ⇒ 草稿保留、不报错但**说一句**；失败 ⇒ 错误条带「重试」，重试重发同一句", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let mode: "hang" | "fail" | "ok" = "hang";
    const posted: unknown[] = [];
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string; body?: unknown; signal?: AbortSignal }) => {
      if (path === "/pm-designs") return { items: [project()] };
      if (path === "/pm-designs/p1/chat" && opts?.method === "POST") {
        posted.push(opts.body);
        if (mode === "hang") {
          return new Promise((_resolve, reject) => {
            opts.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
          });
        }
        if (mode === "fail") throw new TypeError("Failed to fetch");
        return { project: project({ chat: [{ role: "user", text: "画", at: "2026-09-06T00:00:00.000Z" }, { role: "ai", text: "好", at: "2026-09-06T00:00:01.000Z", source: "model" }] }), reply: { source: "model", applied: [], suggestions: [] } };
      }
      throw new Error(`unexpected ${path}`);
    });
    try {
      render(<DesignDetailScreen projectId="p1" />);
      await screen.findByTestId("design-detail");
      fireEvent.change(screen.getByTestId("design-detail-input"), { target: { value: "画" } });
      fireEvent.click(screen.getByTestId("design-detail-send"));
      await screen.findByTestId("design-detail-generating");
      await act(async () => { await vi.advanceTimersByTimeAsync(5100); });
      expect(screen.getByTestId("design-detail-elapsed").textContent).toBe("5s");
      // 迭代 16（#3773 R2）：还没有骨架时报的是「正在规划页面」；有了骨架之后报的是
      // **真实**的「已完成 x / y 页」（另有用例钉它），不再按秒数猜阶段。
      expect(screen.getByTestId("design-detail-generating").textContent).toContain("正在规划页面");
      fireEvent.click(screen.getByTestId("design-detail-cancel"));
      await waitFor(() => expect(screen.queryByTestId("design-detail-generating")).toBeNull());
      expect(screen.queryByTestId("design-detail-chat-error")).toBeNull();
      /*
       * 迭代 27：取消**不是错误**（上面那条断言），但也不能什么都不说——
       * 已经画好的页留着了、服务端那一次可能还在跑完，这两件事只有系统知道。
       * ⭐ 反证锚点：把这句通知去掉 ⇒ 这条红；把它塞回红色的 chatError ⇒ 上面那条红。
       */
      expect((await screen.findByTestId("design-detail-notice")).textContent).toContain("取消之前画好的页留着了");
      expect((screen.getByTestId("design-detail-input") as HTMLTextAreaElement).value).toBe("画");
      // 失败 ⇒ 重试
      mode = "fail";
      fireEvent.click(screen.getByTestId("design-detail-send"));
      await screen.findByTestId("design-detail-chat-error");
      expect(screen.getByTestId("design-detail-chat-error").textContent).toContain("连不上服务器");
      mode = "ok";
      fireEvent.click(screen.getByTestId("design-detail-retry"));
      await waitFor(() => expect(posted).toHaveLength(3));
      expect(posted[2]).toEqual({ text: "画" });
      await waitFor(() => expect(screen.queryByTestId("design-detail-chat-error")).toBeNull());
      expect((screen.getByTestId("design-detail-input") as HTMLTextAreaElement).value).toBe("");
    } finally {
      vi.useRealTimers();
    }
  });

  it("迭代 8 导出菜单：JSON 规格下载含页/说明/树；复制 JSON 进剪贴板；PNG 走 html2canvas 抓当前页；说明页显示各页交互说明", async () => {
    const create = vi.fn(() => "blob:x");
    Object.defineProperty(URL, "createObjectURL", { value: create, configurable: true });
    Object.defineProperty(URL, "revokeObjectURL", { value: vi.fn(), configurable: true });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const writeText = vi.fn(async (_text: string) => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    // afterEach 会 reset 所有 mock 的实现，所以在本用例里给
    html2canvasMock.mockImplementation(async () => ({ toBlob: (cb) => cb(new Blob(["png"], { type: "image/png" })) }));
    const tree = { type: "text" as const, id: "n1", props: { content: "你好" } };
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/pm-designs") return { items: [project({ frames: ["聊天", "设置"], prototype: [tree, tree], frameNotes: ["首屏即可发消息", ""] })] };
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    await clickMore("design-detail-export");
    fireEvent.click(screen.getByTestId("design-detail-export-json"));
    // 文件名要等拼音字典按需加载完——下载因此是异步的。
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    const blob = (create.mock.calls[0] as unknown as [Blob])[0];
    const spec = JSON.parse(await blob.text()) as { version: number; screens: { frame: string; notes: string; root: unknown }[] };
    expect(spec.version).toBe(1);
    expect(spec.screens.map((s) => [s.frame, s.notes])).toEqual([["聊天", "首屏即可发消息"], ["设置", ""]]);
    expect(spec.screens[0]?.root).toEqual(tree);
    // 复制
    await clickMore("design-detail-export");
    fireEvent.click(screen.getByTestId("design-detail-export-copy"));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String(writeText.mock.calls[0]?.[0])).toContain("首屏即可发消息");
    expect((await screen.findByTestId("design-detail-export-copy")).textContent).toContain("已复制");
    // PNG：html2canvas 被 mock，抓的是 data-frame-index=当前页 的那块屏
    fireEvent.click(within(screen.getByTestId("design-detail-board-frame-1")).getByText(/^2 · /));
    fireEvent.click(screen.getByTestId("design-detail-export-png"));
    await waitFor(() => expect(html2canvasMock).toHaveBeenCalledTimes(1));
    expect((html2canvasMock.mock.calls[0] as unknown as [HTMLElement])[0].getAttribute("data-frame-index")).toBe("1");
    await waitFor(() => expect(click).toHaveBeenCalledTimes(2));
    // 说明页
    await clickMore("design-detail-tab-spec");
    expect(screen.getByTestId("design-detail-notes").textContent).toContain("首屏即可发消息");
    expect(screen.queryByTestId("design-detail-note-1")).toBeNull(); // 空说明的页不列
    click.mockRestore();
  });

  it("迭代 9 起手模板与建议 chips：空项目显示三条起手，点一下即发；AI 回复后显示 suggestions，点一下即发，下一句发出时清掉", async () => {
    const posted: string[] = [];
    let n = 0;
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string; body?: { text: string } }) => {
      if (path === "/pm-designs") return { items: [project({ chat: [] })] };
      if (path === "/pm-designs/p1/chat" && opts?.method === "POST") {
        posted.push(opts.body?.text ?? "");
        n += 1;
        return {
          project: project({ prototype: [{ type: "text", id: "n1", props: { content: "x" } }], chat: [{ role: "user", text: opts.body?.text ?? "", at: "2026-09-06T00:00:00.000Z" }, { role: "ai", text: `第 ${n} 轮`, at: "2026-09-06T00:00:01.000Z", source: "model" }] }),
          reply: { source: "model", applied: ["frames", "prototype"], suggestions: n === 1 ? ["加一个筛选", "设计详情页"] : [] },
        };
      }
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    const starters = screen.getByTestId("design-detail-starters");
    expect(starters.querySelectorAll("button")).toHaveLength(3);
    fireEvent.click(screen.getByTestId("design-detail-starter-对话助手"));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toContain("ChatGPT");
    const chips = await screen.findByTestId("design-detail-suggestions");
    expect(chips.textContent).toContain("加一个筛选");
    expect(screen.queryByTestId("design-detail-starters")).toBeNull(); // 有对话后不再显示起手
    fireEvent.click(within(chips).getByText("设计详情页"));
    await waitFor(() => expect(posted).toHaveLength(2));
    expect(posted[1]).toBe("设计详情页");
    await waitFor(() => expect(screen.queryByTestId("design-detail-suggestions")).toBeNull()); // 第二轮没给建议
  });

  it("B5.3 导出设计文档：点按钮触发一次 .md 下载，内容含问题/验收/原型大纲", async () => {
    const create = vi.fn(() => "blob:doc");
    const revoke = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { value: create, configurable: true });
    Object.defineProperty(URL, "revokeObjectURL", { value: revoke, configurable: true });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/pm-designs") return { items: [project({ frames: ["聊天"], prototype: [{ type: "text", props: { content: "你好" } }] })] };
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    await clickMore("design-detail-export");
    fireEvent.click(screen.getByTestId("design-detail-export-doc"));
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    expect(create).toHaveBeenCalledTimes(1);
    const blob = (create.mock.calls[0] as unknown as [Blob])[0];
    const md = await blob.text();
    expect(md).toContain("# 深化 B-3");
    expect(md).toContain("## 验收标准");
    expect(md).toContain("### 页 1：聊天");
    expect(md).toContain("文本：你好");
    await waitFor(() => expect(revoke).toHaveBeenCalledWith("blob:doc"), { timeout: 2000 }); // 迭代 10：revoke 延后 1s
    click.mockRestore();
  });

  it("推送：调真实 pushToInbox，成功页两个出口读服务端返回的真实 inboxCode", async () => {
    const onOpenInbox = vi.fn();
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string }) => {
      if (path === "/pm-designs") return { items: [project()] };
      if (path === "/pm-designs/p1/push" && opts?.method === "POST") {
        return { project: project({ pushed: true }), inboxCode: "D-7" };
      }
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" onOpenInbox={onOpenInbox} />);
    await screen.findByTestId("design-detail");
    await clickMore("design-detail-push");
    fireEvent.click(await screen.findByTestId("design-push-confirm-submit"));
    await screen.findByTestId("design-push-success");
    expect(screen.getByTestId("design-push-success").textContent).toContain("D-7");
    fireEvent.click(screen.getByTestId("design-success-inbox"));
    expect(onOpenInbox).toHaveBeenCalled();
  });
});

/* ─────────────── ⑪ UC-17.8 B6.5：无障碍——拖拽的键盘替代 + 焦点管理 ─────────────── */

describe("⑪ B6.5 无障碍：看板拖拽的键盘替代 + 焦点管理", () => {
  it("卡片：aria-label=编号+标题、aria-describedby 指向键盘替代说明、拖起时 aria-grabbed；列容器 role=group 带列名与数量", async () => {
    mockInbox([feedbackItem()]);
    render(<DesignLoopInboxScreen state="default" />);
    const card = await screen.findByTestId("inbox-card-B-1");
    expect(card.getAttribute("role")).toBe("button");
    expect(card.getAttribute("tabindex")).toBe("0");
    expect(card.getAttribute("aria-label")).toBe("B-1 标题一");
    expect(card.getAttribute("aria-describedby")).toBe("inbox-drag-hint");
    expect(document.getElementById("inbox-drag-hint")!.textContent).toContain("Enter");
    expect(card.getAttribute("aria-grabbed")).toBe("false");
    fireEvent.dragStart(card, { dataTransfer: { setData: () => undefined } });
    expect(card.getAttribute("aria-grabbed")).toBe("true");
    fireEvent.dragEnd(card);
    expect(card.getAttribute("aria-grabbed")).toBe("false");
    const col = screen.getByTestId("inbox-column-backlog");
    expect(col.getAttribute("role")).toBe("group");
    expect(col.getAttribute("aria-label")).toBe("待处理，1 条");
    // 窄视口下四列横向滚动是显式声明的设计（U8 断言据此放行），不是从 computed style 猜的。
    expect(screen.getByTestId("inbox-board").hasAttribute("data-allow-x-scroll")).toBe(true);
  });

  /**
   * 拖拽能做的每一条**合法**迁移，drawer 里都必须有一个按钮做同样的事（键盘用户没有拖拽）。
   * 这张表 = 两个源状态机从每一列出去的全部边（`product-feedback.ts` `ALLOWED_TRANSITIONS`、
   * `system-error-logs.ts` 头注；系统异常没有 `done` 列），见 `inbox-screen.tsx` 文件头。
   * 断言的是**恰好等于**：少一个按钮 = 某条边键盘不可达；多一个按钮 = 一条服务端会拒绝的假边。
   */
  const TRANSITION_BUTTON = /^inbox-action-(start|done|back|reopen|decline)$/;
  const LEGAL_EDGES: { kind: "feedback" | "exception"; stage: InboxItem["stage"]; buttons: string[] }[] = [
    { kind: "feedback", stage: "backlog", buttons: ["inbox-action-start", "inbox-action-decline"] },
    { kind: "feedback", stage: "doing", buttons: ["inbox-action-done", "inbox-action-back", "inbox-action-decline"] },
    { kind: "feedback", stage: "done", buttons: ["inbox-action-reopen"] },
    { kind: "feedback", stage: "archived", buttons: ["inbox-action-reopen"] },
    { kind: "exception", stage: "backlog", buttons: ["inbox-action-start", "inbox-action-decline"] },
    { kind: "exception", stage: "doing", buttons: ["inbox-action-back", "inbox-action-decline"] },
    { kind: "exception", stage: "archived", buttons: ["inbox-action-reopen"] },
  ];
  for (const edge of LEGAL_EDGES) {
    it(`${edge.kind} @ ${edge.stage}：键盘（Enter）打开 drawer 后，状态迁移按钮恰好是 ${edge.buttons.join(" / ")}`, async () => {
      const item = edge.kind === "feedback" ? feedbackItem({ stage: edge.stage }) : exceptionItem({ stage: edge.stage });
      mockInbox([item]);
      render(<DesignLoopInboxScreen state="default" />);
      // issue #2752 ①——「全部」视图默认隐藏系统异常，测试显式打开开关切回可见。
      if (edge.kind === "exception") fireEvent.click(await screen.findByTestId("inbox-toggle-show-exceptions"));
      const card = await screen.findByTestId(`inbox-card-${item.code}`);
      fireEvent.keyDown(card, { key: "Enter" });
      const drawer = await screen.findByTestId("inbox-drawer");
      const present = Array.from(drawer.querySelectorAll<HTMLElement>("[data-testid^='inbox-action-']"))
        .map((b) => b.getAttribute("data-testid")!)
        .filter((t) => TRANSITION_BUTTON.test(t))
        .sort();
      expect(present).toEqual([...edge.buttons].sort());
      for (const t of edge.buttons) expect((within(drawer).getByTestId(t) as HTMLButtonElement).disabled).toBe(false);
    });
  }

  it("焦点管理：Enter 打开 drawer 后焦点进 drawer；Esc 关闭；关闭后焦点回到触发卡片", async () => {
    mockInbox([feedbackItem()]);
    render(<DesignLoopInboxScreen state="default" />);
    const card = await screen.findByTestId("inbox-card-B-1");
    card.focus();
    expect(document.activeElement).toBe(card);
    fireEvent.keyDown(card, { key: "Enter" });
    const drawer = await screen.findByTestId("inbox-drawer");
    expect(drawer.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("inbox-drawer")).toBeNull());
    expect(document.activeElement).toBe(screen.getByTestId("inbox-card-B-1"));
  });

  it("焦点管理：drawer 的关闭按钮关闭后同样把焦点还给触发卡片（不是落回 body）", async () => {
    mockInbox([feedbackItem()]);
    render(<DesignLoopInboxScreen state="default" />);
    const card = await screen.findByTestId("inbox-card-B-1");
    card.focus();
    fireEvent.keyDown(card, { key: " " });
    await screen.findByTestId("inbox-drawer");
    fireEvent.click(screen.getByTestId("inbox-drawer-close"));
    await waitFor(() => expect(screen.queryByTestId("inbox-drawer")).toBeNull());
    expect(document.activeElement).toBe(screen.getByTestId("inbox-card-B-1"));
  });
});

describe("⑫ 2026-09-05：系统异常 drawer 的开发备注 / 标签", () => {
  it("异常 drawer 显示开发备注块与已有标签；反馈 drawer 没有这一块", async () => {
    mockInbox([exceptionItem({ exception: { location: "svc", count: 3, affectedUsers: 1, devNote: "转给 @a", lastSeenAt: "2026-09-01T00:00:00.000Z", occurrences: ["2026-09-01T00:00:00.000Z"] }, tags: ["auth"] })]);
    render(<DesignLoopInboxScreen state="default" />);
    fireEvent.click(await screen.findByTestId("inbox-toggle-show-exceptions"));
    fireEvent.click(await screen.findByTestId("inbox-card-E-1"));
    await screen.findByTestId("inbox-drawer-exception-dev");
    expect((screen.getByTestId("inbox-drawer-devnote-input") as HTMLTextAreaElement).value).toBe("转给 @a");
    expect(screen.getByTestId("inbox-drawer-tag-auth")).toBeTruthy();
  });

  it("反馈 drawer 不渲染开发备注块（这两个字段不泛化到别的来源）", async () => {
    mockInbox([feedbackItem()]);
    render(<DesignLoopInboxScreen state="default" />);
    fireEvent.click(await screen.findByTestId("inbox-card-B-1"));
    await screen.findByTestId("inbox-drawer");
    expect(screen.queryByTestId("inbox-drawer-exception-dev")).toBeNull();
  });

  it("保存备注 ⇒ PUT /system/error-logs/:id 只带 devNote，不带 status/statusReason", async () => {
    mockInbox([exceptionItem()]);
    render(<DesignLoopInboxScreen state="default" />);
    fireEvent.click(await screen.findByTestId("inbox-toggle-show-exceptions"));
    fireEvent.click(await screen.findByTestId("inbox-card-E-1"));
    const ta = await screen.findByTestId("inbox-drawer-devnote-input");
    fireEvent.change(ta, { target: { value: "回调拿不到 code" } });
    fireEvent.click(screen.getByTestId("inbox-drawer-devnote-save"));
    await waitFor(() => expect(callsTo("/system/error-logs/e1", "PUT")).toHaveLength(1));
    const body = callsTo("/system/error-logs/e1", "PUT")[0]![1]!.body!;
    expect(body.devNote).toBe("回调拿不到 code");
    // 契约的 REASON_REQUIRES_STATUS：只改备注的请求绝不能顺带带上这两个键。
    expect("status" in body).toBe(false);
    expect("statusReason" in body).toBe(false);
  });

  it("备注没有改动时保存按钮禁用（不产生一次无意义的写）", async () => {
    mockInbox([exceptionItem({ exception: { location: "svc", count: 1, affectedUsers: null, devNote: "已有备注", lastSeenAt: "2026-09-01T00:00:00.000Z", occurrences: ["2026-09-01T00:00:00.000Z"] }, tags: [] })]);
    render(<DesignLoopInboxScreen state="default" />);
    fireEvent.click(await screen.findByTestId("inbox-toggle-show-exceptions"));
    fireEvent.click(await screen.findByTestId("inbox-card-E-1"));
    const save = (await screen.findByTestId("inbox-drawer-devnote-save")) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByTestId("inbox-drawer-devnote-input"), { target: { value: "改了" } });
    expect((screen.getByTestId("inbox-drawer-devnote-save") as HTMLButtonElement).disabled).toBe(false);
  });

  it("清空备注 ⇒ 提交 null（不是空字符串）", async () => {
    mockInbox([exceptionItem({ exception: { location: "svc", count: 1, affectedUsers: null, devNote: "旧的", lastSeenAt: "2026-09-01T00:00:00.000Z", occurrences: ["2026-09-01T00:00:00.000Z"] }, tags: [] })]);
    render(<DesignLoopInboxScreen state="default" />);
    fireEvent.click(await screen.findByTestId("inbox-toggle-show-exceptions"));
    fireEvent.click(await screen.findByTestId("inbox-card-E-1"));
    fireEvent.change(await screen.findByTestId("inbox-drawer-devnote-input"), { target: { value: "   " } });
    fireEvent.click(screen.getByTestId("inbox-drawer-devnote-save"));
    await waitFor(() => expect(callsTo("/system/error-logs/e1", "PUT")).toHaveLength(1));
    expect(callsTo("/system/error-logs/e1", "PUT")[0]![1]!.body!.devNote).toBeNull();
  });

  it("加标签走回车 ⇒ 提交合并后的整个 tags 数组；重复标签不产生请求", async () => {
    mockInbox([exceptionItem({ exception: { location: "svc", count: 1, affectedUsers: null, devNote: null, lastSeenAt: "2026-09-01T00:00:00.000Z", occurrences: ["2026-09-01T00:00:00.000Z"] }, tags: ["auth"] })]);
    render(<DesignLoopInboxScreen state="default" />);
    fireEvent.click(await screen.findByTestId("inbox-toggle-show-exceptions"));
    fireEvent.click(await screen.findByTestId("inbox-card-E-1"));
    fireEvent.click(await screen.findByTestId("inbox-drawer-tag-add"));
    const input = await screen.findByTestId("inbox-drawer-tag-input");
    fireEvent.change(input, { target: { value: "P1" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(callsTo("/system/error-logs/e1", "PUT")).toHaveLength(1));
    expect(callsTo("/system/error-logs/e1", "PUT")[0]![1]!.body!.tags).toEqual(["auth", "P1"]);

    // 重复标签：不再发第二次请求。
    fireEvent.change(input, { target: { value: "auth" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(callsTo("/system/error-logs/e1", "PUT")).toHaveLength(1);
  });

  it("移除标签 ⇒ 提交去掉那一个之后的数组", async () => {
    mockInbox([exceptionItem({ exception: { location: "svc", count: 1, affectedUsers: null, devNote: null, lastSeenAt: "2026-09-01T00:00:00.000Z", occurrences: ["2026-09-01T00:00:00.000Z"] }, tags: ["auth", "P1"] })]);
    render(<DesignLoopInboxScreen state="default" />);
    fireEvent.click(await screen.findByTestId("inbox-toggle-show-exceptions"));
    fireEvent.click(await screen.findByTestId("inbox-card-E-1"));
    fireEvent.click(await screen.findByTestId("inbox-drawer-tag-remove-auth"));
    await waitFor(() => expect(callsTo("/system/error-logs/e1", "PUT")).toHaveLength(1));
    expect(callsTo("/system/error-logs/e1", "PUT")[0]![1]!.body!.tags).toEqual(["P1"]);
  });
});

describe("2026-09-08：看板五条改进（同异常折叠 / 归档箱 / 标签）", () => {
  it("同一异常折叠后卡片显示「×N · 最近」，drawer 有发生记录；count=1 时不显示", async () => {
    mockInbox([
      exceptionItem({
        id: "e1", code: "E-1",
        exception: { location: "svc", count: 3, affectedUsers: null, devNote: null, lastSeenAt: "2026-09-03T00:00:00.000Z", occurrences: ["2026-09-03T00:00:00.000Z", "2026-09-02T00:00:00.000Z", "2026-09-01T00:00:00.000Z"] },
      }),
      exceptionItem({ id: "e2", code: "E-2", exception: { location: "svc", count: 1, affectedUsers: null, devNote: null, lastSeenAt: "2026-09-01T00:00:00.000Z", occurrences: ["2026-09-01T00:00:00.000Z"] } }),
    ]);
    render(<DesignLoopInboxScreen state="default" />);
    fireEvent.click(await screen.findByTestId("inbox-toggle-show-exceptions"));
    await screen.findByTestId("inbox-card-E-1");
    expect(screen.getByTestId("inbox-card-recurrence-E-1").textContent).toContain("×3");
    expect(screen.queryByTestId("inbox-card-recurrence-E-2")).toBeNull();
    fireEvent.click(screen.getByTestId("inbox-card-E-1"));
    const occ = await screen.findByTestId("inbox-drawer-occurrences");
    expect(occ.querySelectorAll("li")).toHaveLength(3);
  });

  it("看板每一列自己滚动：列体是 overflow-y-auto 的独立容器，卡片都在列体内", async () => {
    mockInbox([feedbackItem()]);
    render(<DesignLoopInboxScreen state="default" />);
    await screen.findByTestId("inbox-card-B-1");
    for (const col of ["backlog", "doing", "done", "archived"]) {
      const body = screen.getByTestId(`inbox-column-body-${col}`);
      expect(body.className).toContain("overflow-y-auto");
      expect(screen.getByTestId(`inbox-column-${col}`).className).toContain("min-h-0");
    }
    expect(within(screen.getByTestId("inbox-column-body-backlog")).getByTestId("inbox-card-B-1")).toBeTruthy();
  });

  it("归档箱：切换后以 view=archived 请求、只有列表视图、行上「重新打开」把它移出归档箱", async () => {
    const archived = feedbackItem({ id: "a1", code: "B-9", sourceStatus: "已归档", stage: "archived" });
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string; body?: Record<string, unknown>; query?: Record<string, string | undefined> }) => {
      if (path === "/inbox") return { items: opts?.query?.view === "archived" ? [archived] : [feedbackItem()], nextCursor: null, sources: { exception: "included" } };
      if (path === "/inbox/counts") return { ...baseCounts, archived: 1 };
      if (path === "/feedback/a1/status" && opts?.method === "PUT") return { status: "待处理" };
      if (/^\/feedback\/[^/]+\/events$/.test(path)) return { events: [] };
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignLoopInboxScreen state="default" />);
    await screen.findByTestId("inbox-card-B-1");
    fireEvent.click(screen.getByTestId("inbox-toggle-archived"));
    await screen.findByTestId("inbox-archived-hint");
    expect(screen.queryByTestId("inbox-board")).toBeNull();
    expect((screen.getByTestId("inbox-view-board") as HTMLButtonElement).disabled).toBe(true);
    const row = await screen.findByTestId("inbox-row-B-9");
    expect(within(row).getByTestId("status-badge-archived-feedback").textContent).toBe("已归档");
    expect(callsTo("/inbox").some(([, o]) => o?.query?.view === "archived")).toBe(true);
    fireEvent.pointerDown(screen.getByTestId("inbox-row-menu-B-9"), { button: 0 });
    fireEvent.click(await screen.findByTestId("inbox-row-menu-reopen-B-9"));
    await waitFor(() => expect(screen.queryByTestId("inbox-row-B-9")).toBeNull());
    await waitFor(() => expect(callsTo("/feedback/a1/status", "PUT")).toHaveLength(1));
    expect(screen.getByTestId("inbox-archived-count").textContent).toBe("0");
  });

  it("卡片上加标签：反馈走 PUT /inbox/tags（覆盖式整个集合）；系统异常走 PUT /system/error-logs/:id", async () => {
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string; body?: Record<string, unknown> }) => {
      if (path === "/inbox") return { items: [feedbackItem({ tags: ["旧"] }), exceptionItem()], nextCursor: null, sources: { exception: "included" } };
      if (path === "/inbox/counts") return baseCounts;
      if (path === "/inbox/tags" && opts?.method === "PUT") return { kind: opts.body?.kind, id: opts.body?.id, tags: opts.body?.tags };
      if (path === "/system/error-logs/e1" && opts?.method === "PUT") return { status: "待处理" };
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignLoopInboxScreen state="default" />);
    fireEvent.click(await screen.findByTestId("inbox-toggle-show-exceptions"));
    await screen.findByTestId("inbox-card-E-1");
    fireEvent.click(screen.getByTestId("inbox-card-B-1-tag-add"));
    const input = screen.getByTestId("inbox-card-B-1-tag-input");
    fireEvent.change(input, { target: { value: "登录" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(callsTo("/inbox/tags", "PUT")).toHaveLength(1));
    expect(callsTo("/inbox/tags", "PUT")[0]![1]!.body).toEqual({ kind: "feedback", id: "x1", tags: ["旧", "登录"] });
    expect(screen.getByTestId("inbox-card-B-1-tag-登录")).toBeTruthy();
    // 输入框里按空格 / 回车不会把卡片当成「打开」——drawer 没有被打开。
    expect(screen.queryByTestId("inbox-drawer")).toBeNull();

    fireEvent.click(screen.getByTestId("inbox-card-E-1-tag-add"));
    const exInput = screen.getByTestId("inbox-card-E-1-tag-input");
    fireEvent.change(exInput, { target: { value: "P1" } });
    fireEvent.keyDown(exInput, { key: "Enter" });
    await waitFor(() => expect(callsTo("/system/error-logs/e1", "PUT")).toHaveLength(1));
    expect(callsTo("/system/error-logs/e1", "PUT")[0]![1]!.body!.tags).toEqual(["P1"]);
    expect(callsTo("/inbox/tags", "PUT")).toHaveLength(1);
  });

  it("顶部标签筛选：Chip 来自 counts.byTag；点 Chip 或卡片上的标签 ⇒ 以 tag 参数重新请求；再点一次取消", async () => {
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/inbox") return { items: [feedbackItem({ tags: ["登录"] })], nextCursor: null, sources: { exception: "included" } };
      if (path === "/inbox/counts") return { ...baseCounts, byTag: [{ tag: "登录", count: 3 }, { tag: "导出", count: 1 }] };
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignLoopInboxScreen state="default" />);
    await screen.findByTestId("inbox-card-B-1");
    await screen.findByTestId("inbox-tag-filter");
    expect(screen.getByTestId("inbox-tag-导出")).toBeTruthy();
    fireEvent.click(screen.getByTestId("inbox-tag-登录"));
    await waitFor(() => expect(callsTo("/inbox").some(([, o]) => o?.query?.tag === "登录")).toBe(true));
    expect(screen.getByTestId("inbox-tag-登录").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByTestId("inbox-tag-all"));
    await waitFor(() => expect(screen.getByTestId("inbox-tag-登录").getAttribute("aria-pressed")).toBe("false"));
    // 卡片上的标签芯片也是筛选入口。
    const before = callsTo("/inbox").length;
    fireEvent.click(screen.getByTestId("inbox-card-B-1-tag-登录-filter"));
    await waitFor(() => expect(callsTo("/inbox").length).toBeGreaterThan(before));
    expect(callsTo("/inbox")[callsTo("/inbox").length - 1]![1]!.query!.tag).toBe("登录");
  });

  it("列表视图重做：两层信息（标题 + 元信息行）、标签编辑器、行数", async () => {
    mockInbox([feedbackItem({ tags: ["登录"] })]);
    render(<DesignLoopInboxScreen state="default" />);
    await screen.findByTestId("inbox-card-B-1");
    fireEvent.click(screen.getByTestId("inbox-view-list"));
    const row = await screen.findByTestId("inbox-row-B-1");
    expect(within(row).getByText("标题一")).toBeTruthy();
    expect(within(row).getByText("B-1")).toBeTruthy();
    expect(within(row).getByTestId("inbox-row-B-1-tag-登录")).toBeTruthy();
    expect(screen.getByTestId("inbox-list-count").textContent).toBe("1 条");
  });
});

describe("⑬ 2026-09-05：设计方案「转开发」——收件箱 drawer 建 GitHub Issue", () => {
  it("排期详情和建 Issue 草稿均包含完整逐页设计、交互与验收，HTML 页尾文字不丢", async () => {
    const detail = project({ id: "d1", frames: ["AR 资料页"],
      prototype: [{ id: "html0", type: "html", props: { html: `<div>${"设计细节".repeat(100)}<button>扫描AR名片</button></div>` } }],
      criteria: ["AR 扫描失败可以重试"], frameNotes: ["扫描成功进入社区"], frameLinks: [[]] });
    mockInbox([designItem({ design: detail })]);
    render(<DesignLoopInboxScreen state="default" />);
    fireEvent.click(await screen.findByTestId("inbox-card-D-1"));
    const handoff = await screen.findByTestId("inbox-design-handoff");
    expect(handoff.textContent).toContain("AR 扫描失败可以重试");
    expect(handoff.textContent).toContain("扫描成功进入社区");
    expect(handoff.textContent).toContain("扫描AR名片");
    expect(within(handoff).getByText("下载完整设计包")).toBeTruthy();
    fireEvent.click(screen.getByTestId("inbox-action-design-handoff"));
    const body = (await screen.findByTestId("inbox-issue-body") as HTMLTextAreaElement).value;
    expect(body).toContain("AR 资料页");
    expect(body).toContain("AR 扫描失败可以重试");
    expect(body).toContain("扫描成功进入社区");
    expect(body).toContain("扫描AR名片");
  });

  it("没有 issue 的设计条目 ⇒ drawer 有「转入开发」按钮（此前 design 条目没有任何操作）", async () => {
    mockInbox([designItem()]);
    render(<DesignLoopInboxScreen state="default" />);
    fireEvent.click(await screen.findByTestId("inbox-card-D-1"));
    await screen.findByTestId("inbox-drawer");
    expect(screen.getByTestId("inbox-action-design-handoff")).toBeTruthy();
    expect(screen.queryByTestId("inbox-design-handed-off")).toBeNull();
  });

  it("点「转入开发」展开 issue 编辑器；设计方案不显示附件清单块（它没有附件这个概念）", async () => {
    mockInbox([designItem({ body: "要重做导出流程" })]);
    render(<DesignLoopInboxScreen state="default" />);
    fireEvent.click(await screen.findByTestId("inbox-card-D-1"));
    fireEvent.click(await screen.findByTestId("inbox-action-design-handoff"));
    await screen.findByTestId("inbox-issue-form");
    expect((screen.getByTestId("inbox-issue-title") as HTMLInputElement).value).toBe("方案一");
    expect((screen.getByTestId("inbox-issue-body") as HTMLTextAreaElement).value).toContain("要重做导出流程");
    expect(screen.queryByTestId("inbox-issue-attachments")).toBeNull();
  });

  it("确认后调 POST /pm-designs/:id/github-issue（不是反馈那条 triageFeedback）", async () => {
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string; body?: Record<string, unknown> }) => {
      if (path === "/inbox") return { items: [designItem()], nextCursor: null, sources: { exception: "included" } };
      if (path === "/inbox/counts") return baseCounts;
      if (path === "/pm-designs/d1/github-issue" && opts?.method === "POST") {
        return {
          project: {
            id: "d1", name: "方案一", template: "wireframe", problem: "", criteria: [], frames: [], prototype: [], frameNotes: [],
            pushed: true, pushedAt: "2026-09-02T00:00:00.000Z", linkedFeedbackId: "x1",
            githubIssueUrl: "https://github.com/boardx/workspacex/issues/77", githubIssueNumber: 77,
            chat: [], ownerId: "u1", ownerName: "我",
            createdAt: "2026-09-02T00:00:00.000Z", updatedAt: "2026-09-05T00:00:00.000Z",
          },
        };
      }
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignLoopInboxScreen state="default" />);
    fireEvent.click(await screen.findByTestId("inbox-card-D-1"));
    fireEvent.click(await screen.findByTestId("inbox-action-design-handoff"));
    fireEvent.click(await screen.findByTestId("inbox-issue-submit"));
    await waitFor(() => expect(callsTo("/pm-designs/d1/github-issue", "POST")).toHaveLength(1));
    // 绝不能走反馈那条：那会把一个设计方案当成反馈去转状态。
    expect(callsTo("/feedback/d1/status", "PUT")).toHaveLength(0);
    const body = callsTo("/pm-designs/d1/github-issue", "POST")[0]![1]!.body!;
    expect((body.draft as { title: string }).title).toBe("方案一");
  });

  it("成功后卡片进「进行中」列并挂上 issue 徽标（stage 由有没有 issue 派生）", async () => {
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string }) => {
      if (path === "/inbox") return { items: [designItem()], nextCursor: null, sources: { exception: "included" } };
      if (path === "/inbox/counts") return baseCounts;
      if (path === "/pm-designs/d1/github-issue" && opts?.method === "POST") {
        return {
          project: {
            id: "d1", name: "方案一", template: "wireframe", problem: "", criteria: [], frames: [], prototype: [], frameNotes: [],
            pushed: true, pushedAt: "2026-09-02T00:00:00.000Z", linkedFeedbackId: "x1",
            githubIssueUrl: "https://github.com/boardx/workspacex/issues/77", githubIssueNumber: 77,
            chat: [], ownerId: "u1", ownerName: "我",
            createdAt: "2026-09-02T00:00:00.000Z", updatedAt: "2026-09-05T00:00:00.000Z",
          },
        };
      }
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignLoopInboxScreen state="default" />);
    fireEvent.click(await screen.findByTestId("inbox-card-D-1"));
    fireEvent.click(await screen.findByTestId("inbox-action-design-handoff"));
    fireEvent.click(await screen.findByTestId("inbox-issue-submit"));
    await waitFor(() => expect(screen.getByTestId("inbox-column-count-doing").textContent).toBe("1"));
    expect(within(screen.getByTestId("inbox-column-doing")).getByTestId("inbox-card-D-1")).toBeTruthy();
  });

  it("已经有 issue 的设计条目 ⇒ 不再显示「转入开发」，改为提示已转开发", async () => {
    mockInbox([
      designItem({
        stage: "doing",
        sourceStatus: "已转开发",
        github: { kind: "issue", number: 77, url: "https://github.com/o/r/issues/77", state: "open" },
      }),
    ]);
    render(<DesignLoopInboxScreen state="default" />);
    fireEvent.click(await screen.findByTestId("inbox-card-D-1"));
    await screen.findByTestId("inbox-drawer");
    expect(screen.queryByTestId("inbox-action-design-handoff")).toBeNull();
    expect(screen.getByTestId("inbox-design-handed-off")).toBeTruthy();
  });

  it("建失败 ⇒ 显示错误、卡片留在原列（这条操作没改过状态，无需回滚）", async () => {
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string }) => {
      if (path === "/inbox") return { items: [designItem()], nextCursor: null, sources: { exception: "included" } };
      if (path === "/inbox/counts") return baseCounts;
      if (path === "/pm-designs/d1/github-issue" && opts?.method === "POST") throw new Error("github down");
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignLoopInboxScreen state="default" />);
    fireEvent.click(await screen.findByTestId("inbox-card-D-1"));
    fireEvent.click(await screen.findByTestId("inbox-action-design-handoff"));
    fireEvent.click(await screen.findByTestId("inbox-issue-submit"));
    expect(await within(screen.getByTestId("inbox-drawer")).findByRole("alert")).toHaveTextContent("没能创建 GitHub Issue");
    expect(screen.getByTestId("inbox-column-count-backlog").textContent).toBe("1");
  });
});

/**
 * 迭代 11（design-delta `prototype-navigation`，待人类签核）—— UI 先行部分的验收（delta V29 / V30 / V31 的
 * 前端半边）。跳转表由 `project.frameLinks` 给（服务端接线前夹具提供），画布只消费。
 */
/**
 * 2026-09-07 人类指令：composer 回车直接发、Shift+Enter 换行；底部不显示模型名。
 */
describe("对话输入区：回车发送 / Shift+Enter 换行 / 输入法组字不误发", () => {
  const tree = { type: "stack" as const, id: "n1", children: [{ type: "text" as const, id: "n2", props: { content: "x" } }] };
  const setup = async () => {
    const sent: unknown[] = [];
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string; body?: unknown }) => {
      if (path === "/pm-designs") return { items: [project({ frames: ["页"], prototype: [tree] })] };
      if (/\/chat$/.test(path) && opts?.method === "POST") {
        sent.push(opts.body);
        return { project: project({ frames: ["页"], prototype: [tree] }), reply: { source: "model", applied: [], suggestions: [] } };
      }
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    return { sent, input: screen.getByTestId("design-detail-input") };
  };

  it("回车发送；Shift+Enter 不发（留给换行）", async () => {
    const { sent, input } = await setup();
    fireEvent.change(input, { target: { value: "改一下标题" } });
    fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
    expect(sent).toHaveLength(0);
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ text: "改一下标题" });
  });

  it("输入法组字中的回车是在选词，不发送（中文/日文用户的半截词不该被发出去）", async () => {
    const { sent, input } = await setup();
    fireEvent.change(input, { target: { value: "改一下" } });
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    expect(sent).toHaveLength(0);
  });

  it("空内容按回车不发", async () => {
    const { sent, input } = await setup();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(sent).toHaveLength(0);
  });

  it("底部状态条不显示模型名——它此前是硬编码字面量，与部署实际用的模型无关", () => {
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/pm-designs") return { items: [project({ frames: ["页"], prototype: [tree] })] };
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    return waitFor(() => {
      const bar = screen.getByTestId("design-detail-statusbar");
      expect(bar.textContent).not.toMatch(/claude|opus|gpt/i);
      /*
       * 迭代 25：原来这里断的是「状态条上写着**设计系统 WorkspaceX UI**」——那句话对第一次
       * 来做原型的人零信息：它既不是这份原型的属性，也不是他能改的东西。换成他正在做的
       * 那份东西的真实事实（几页 / 画出来几页）。
       * 「不显示模型名」那条原意仍然由上一行守着，没有被这次替换削弱。
       */
      expect(bar.textContent).not.toContain("设计系统");
      expect(screen.getByTestId("design-detail-statusbar-pages").textContent).toBe("1 页 · 已画出 1 页");
    });
  });
});

describe("迭代 11 · 可点击原型（UI 先行，后端未接线）", () => {
  const btn = (id: string, label: string) => ({ id, type: "button" as const, props: { label } });
  const treeA = { id: "ra", type: "stack" as const, children: [btn("go", "去 B"), btn("stay", "普通按钮")] };
  const treeB = { id: "rb", type: "stack" as const, children: [{ id: "tb", type: "text" as const, props: { content: "这是 B 页" } }] };
  const linked = () => project({ frames: ["A", "B"], prototype: [treeA, treeB], frameLinks: [[{ from: "go", to: 1 }], []] });

  it("V29 预览模式：点有跳转的按钮 ⇒ 换到目标页；点没跳转的节点 ⇒ 不换页也不选中；切回编辑恢复选中语义", async () => {
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/pm-designs") return { items: [linked()] };
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    fireEvent.click(screen.getByTestId("design-detail-view-single"));
    fireEvent.click(screen.getByTestId("design-detail-mode-preview"));
    const tree = screen.getByTestId("design-detail-phone-tree");
    // 只有带跳转的可点位标了 data-linked；普通按钮没有任何可点暗示。
    expect(within(tree).getByText("去 B").closest("[data-node-id]")?.getAttribute("data-linked")).toBe("true");
    expect(within(tree).getByText("普通按钮").closest("[data-node-id]")?.getAttribute("data-linked")).toBeNull();
    // 没跳转的节点：点了不换页，也不选中（预览不是编辑）。
    fireEvent.click(within(tree).getByText("普通按钮"));
    expect(screen.queryByTestId("design-inspector")).toBeNull();
    expect(screen.getByTestId("design-detail-phone-tree").textContent).toContain("去 B");
    // 有跳转的：换到 B 页。
    fireEvent.click(within(tree).getByText("去 B"));
    expect(screen.getByTestId("design-detail-phone-tree").textContent).toContain("这是 B 页");
    // 切回编辑：点节点又是选中语义（属性面板出现）。
    fireEvent.click(screen.getByTestId("design-detail-frame-0"));
    fireEvent.click(screen.getByTestId("design-detail-mode-edit"));
    fireEvent.click(within(screen.getByTestId("design-detail-phone-tree")).getByText("普通按钮"));
    expect(await screen.findByTestId("design-inspector")).toBeTruthy();
  });

  it("V30 画板连线数 == 合法 link 数；没有 link 的项目不渲染连线层", async () => {
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/pm-designs") return { items: [linked()] };
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    expect(screen.getAllByTestId("design-detail-board-link")).toHaveLength(1);
  });
  it("V30 反证：没有 link 的项目不渲染连线层（不是按相邻页画「流程图」）", async () => {
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/pm-designs") return { items: [project({ frames: ["A", "B"], prototype: [treeA, treeB] })] };
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    expect(screen.queryByTestId("design-detail-board-links")).toBeNull();
  });

  it("V31 属性面板「跳转」：单目标一个下拉；选目标 ⇒ 发 setLinks（与模型同一条路），回包的 links 上画板", async () => {
    // 迭代 11 接线后：改跳转**不是本地更新**，而是一条 `setLinks` patch——人改与模型改同一条
    // 写回路径（I-11），所以它同样过 `validateLinks`、同样记一条 user 版本。
    // 用同文件已有的 `linked()` 夹具：它的 from 是真实存在的节点 id（"go"）——
    // 画板只画得出源节点找得到的线，编一个 id 会让这条断言变成假绿。
    const calls: unknown[] = [];
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string; body?: unknown }) => {
      if (path === "/pm-designs") return { items: [project({ frames: ["A", "B"], prototype: [treeA, treeB], frameLinks: [[], []] })] };
      if (path === "/pm-designs/p1/prototype/patch" && opts?.method === "POST") {
        calls.push(opts.body);
        return { project: linked() };
      }
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    expect(screen.queryByTestId("design-detail-board-links")).toBeNull();
    fireEvent.click(within(screen.getAllByTestId("design-detail-phone-tree")[0]!).getByText("去 B"));
    const select = await screen.findByTestId("design-inspector-link-0");
    expect(within(select).getAllByRole("option").map((o) => o.textContent)).toEqual(["无", "2 · B"]); // 本页 A 不在选项里
    fireEvent.change(select, { target: { value: "1" } });
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toMatchObject({ ops: [{ op: "setLinks", screen: 0 }] });
    await waitFor(() => expect(screen.getAllByTestId("design-detail-board-link")).toHaveLength(1));
  });
});

/* ─────────── 迭代 13（delta `design-chat-inputs` §2）：从对话导入 —— V58 ─────────── */

/**
 * 这一组断的是**写入的时机**，不是接口能不能通：
 * 选中线程只该产生一次**预览**请求（body 里没有 `problem`），项目一个字不变；
 * 只有点了确认才发第二次、带上用户**编辑之后**的文本。
 *
 * 直接写会覆盖用户已经写好的 `problem`，而这一步没有撤销——这正是本组存在的理由。
 */
describe("V58 从对话导入：不确认不写，写的是改后的文本", () => {
  const threadCard = (over: Partial<{ id: string; title: string }> = {}) => ({
    id: over.id ?? "th-1",
    title: over.title ?? "会员下单那条线",
    subtitle: "",
    badges: [],
    status: "done" as const,
    artifactCount: 0,
    lastActivityAt: "2026-09-08T02:00:00.000Z",
    visibilityScope: "plenary" as const,
    pinned: false,
  });

  /** 预览回一段服务端摘要；确认回写好之后的项目。两次都是同一条路由，靠 body 区分。 */
  const stubImport = (initial = project({ id: "p1", problem: "用户已经写好的背景" }), criteria: readonly string[] = []) => {
    const bodies: Record<string, unknown>[] = [];
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string; body?: Record<string, unknown> }) => {
      if (path === "/pm-designs") return { items: [initial] };
      if (path === "/chat/threads") return { groups: [{ label: "今天", cards: [threadCard()] }], capabilities: [] };
      if (path === "/pm-designs/p1/import-thread" && opts?.method === "POST") {
        bodies.push(opts.body ?? {});
        const problem = opts.body?.problem;
        if (problem === undefined) {
          return {
            project: initial,
            imported: { threadId: "th-1", title: "会员下单那条线", messageCount: 3, at: "2026-09-08T03:00:00.000Z" },
            summary: "服务端摘出来的背景",
            criteria,
            truncated: false,
          };
        }
        return {
          project: project({ id: "p1", problem: String(problem) }),
          imported: { threadId: "th-1", title: "会员下单那条线", messageCount: 3, at: "2026-09-08T03:00:00.000Z" },
          summary: String(problem),
          criteria: (opts.body?.criteria as string[] | undefined) ?? [],
          truncated: false,
        };
      }
      throw new Error(`unexpected ${path}`);
    });
    return bodies;
  };

  it("选中线程 ⇒ 出现可编辑的预览；不点确认 ⇒ 一次写入请求都没有", async () => {
    const bodies = stubImport();
    render(<DesignDetailScreen projectId="p1" />);
    await clickMore("design-detail-import-thread");
    fireEvent.click(await screen.findByTestId("import-thread-item-th-1"));

    const preview = (await screen.findByTestId("import-thread-preview")) as HTMLTextAreaElement;
    expect(preview.value).toBe("服务端摘出来的背景");
    // 预览框必须是可编辑的——只读的预览等于"你只能接受或放弃"。
    expect(preview.readOnly).toBe(false);
    expect(screen.getByTestId("import-thread-source").textContent).toContain("会员下单那条线");

    // 反悔：直接关掉。
    fireEvent.click(screen.getByTestId("import-thread-cancel"));
    await waitFor(() => expect(screen.queryByTestId("import-thread-dialog")).toBeNull());

    // ⭐ 反证锚点：改成"选中即写" ⇒ 这两条红。
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toEqual({ threadId: "th-1" });
    expect(Object.keys(bodies[0]!)).not.toContain("problem");
    // 屏上的背景仍是用户自己写的那份。
    await clickMore("design-detail-tab-spec");
    expect((await screen.findByTestId("design-detail-spec")).textContent).toContain("用户已经写好的背景");
  });

  it("改了预览再确认 ⇒ 写入的是**改后**的文本，且对话里出现系统留痕", async () => {
    const bodies = stubImport();
    render(<DesignDetailScreen projectId="p1" />);
    await clickMore("design-detail-import-thread");
    fireEvent.click(await screen.findByTestId("import-thread-item-th-1"));
    const preview = await screen.findByTestId("import-thread-preview");
    fireEvent.change(preview, { target: { value: "我改过的背景：首屏直接下单" } });
    fireEvent.click(screen.getByTestId("import-thread-confirm"));

    await waitFor(() => expect(bodies).toHaveLength(2));
    // ⭐ 反证锚点：确认时把服务端那份 summary 交回去（而不是编辑框里的值）⇒ 这条红。
    expect(bodies[1]).toEqual({ threadId: "th-1", problem: "我改过的背景：首屏直接下单" });
    await waitFor(() => expect(screen.queryByTestId("import-thread-dialog")).toBeNull());
    await clickMore("design-detail-tab-spec");
    expect((await screen.findByTestId("design-detail-spec")).textContent).toContain("我改过的背景");
  });

  it("迭代 17：项目的强调色档位真的落到画布上，且切换走 updateProject（乐观更新 + 失败回滚）", async () => {
    const page = {
      type: "stack" as const, id: "s",
      children: [
        { type: "text" as const, id: "t", props: { content: "我的账本", variant: "title" as const } },
        { type: "button" as const, id: "b", props: { label: "记一笔", variant: "primary" as const } },
      ],
    };
    let accent = "blue";
    let failNext = false;
    const patches: { accent?: string }[] = [];
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string; body?: { accent?: string } }) => {
      if (path === "/pm-designs") {
        // ⚠ 显式 `mobile`：默认夹具是 `wireframe`，而迭代 19 起线框图会把强调色压成灰阶
        // （那是**功能**，见下面那两条线框图用例）——这里测的是强调色，得用高保真模板。
        return { items: [project({ template: "mobile", frames: ["账本"], prototype: [page] as never, accent: accent as never })] };
      }
      if (path === "/pm-designs/p1" && opts?.method === "PATCH") {
        patches.push(opts.body ?? {});
        if (failNext) throw new TypeError("Failed to fetch");
        accent = opts.body?.accent ?? accent;
        return { project: project({ template: "mobile", frames: ["账本"], prototype: [page] as never, accent: accent as never }) };
      }
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    fireEvent.click(screen.getByTestId("design-detail-view-single"));

    /*
     * ⭐ 反证锚点：不把档位翻成画布根上的 token 覆盖 ⇒ 这条红。
     *
     * 整棵树的颜色都是 `hsl(var(--primary))` 形态，所以强调色**只能**从根上覆盖变量来实现；
     * 少了这一层，不管做的是儿童记账还是医院排班，按钮和选中态一律是同一个中性灰。
     */
    const phone = screen.getByTestId("design-detail-phone");
    expect(phone.getAttribute("data-accent")).toBe("blue");
    expect(phone.style.getPropertyValue("--primary")).toBe(
      designWorkbench.PROTOTYPE_ACCENTS.blue.dark.primary,
    );
    // 焦点环跟着主色走——只改 --primary 会让键盘焦点停在旧色上，一眼看出是补丁。
    expect(phone.style.getPropertyValue("--ring")).toBe(
      designWorkbench.PROTOTYPE_ACCENTS.blue.dark.primary,
    );

    // 切一档：乐观更新（不等往返），并真的发出 PATCH。
    await openAppearance();
    fireEvent.click(screen.getByTestId("design-detail-accent-rose"));
    await waitFor(() => expect(screen.getByTestId("design-detail-phone").getAttribute("data-accent")).toBe("rose"));
    await waitFor(() => expect(patches).toEqual([{ accent: "rose" }]));

    // 失败要回滚，不能让屏上停在一个库里没有的颜色上。
    failNext = true;
    await openAppearance();
    fireEvent.click(screen.getByTestId("design-detail-accent-green"));
    await screen.findByTestId("design-detail-chat-error");
    expect(screen.getByTestId("design-detail-phone").getAttribute("data-accent")).toBe("rose");
  });

  it("迭代 19：线框图模板真的画成线框图——语义色全部压成灰阶，强调色让位", async () => {
    const page = {
      type: "stack" as const, id: "s",
      children: [
        { type: "text" as const, id: "t", props: { content: "订单", variant: "title" as const } },
        { type: "badge" as const, id: "b", props: { label: "已发货", tone: "success" as const } },
        { type: "button" as const, id: "go", props: { label: "确认收货", variant: "primary" as const } },
      ],
    };
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/pm-designs") {
        // 项目同时设了强调色——低保真要**优先**：选了线框图还上强调色，
        // 等于把刚拿掉的那层信息又加回去。
        return { items: [project({ template: "wireframe", accent: "rose" as never, frames: ["订单"], prototype: [page] as never })] };
      }
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    fireEvent.click(screen.getByTestId("design-detail-view-single"));

    /*
     * ⭐ 反证锚点：`template` 只决定设备预设（改之前就是这样）⇒ 这条红。
     * 那时选「线框图」拿到的是彩色高保真稿，只是画在平板上——选项许诺了一件事，
     * 底下没有人去做它。
     */
    const phone = screen.getByTestId("design-detail-phone");
    expect(phone.getAttribute("data-fidelity")).toBe("wireframe");
    expect(phone.getAttribute("data-accent")).toBeNull();
    // 主色、成功、警告、危险——全部同一个灰。
    const primary = phone.style.getPropertyValue("--primary");
    expect(primary).not.toBe("");
    for (const token of ["--success", "--warning", "--destructive"]) {
      expect(phone.style.getPropertyValue(token)).toBe(primary);
    }
    // 只压颜色不压结构：字号档位照旧（线框图不是"把东西画丑"）。
    expect(phone.querySelector('[data-node-id="t"]')?.className).toContain("text-18");
  });

  it("迭代 19：非线框图模板不受影响（mobile/ui 照旧高保真 + 强调色）", async () => {
    const page = { type: "stack" as const, id: "s", children: [{ type: "text" as const, id: "t", props: { content: "订单", variant: "title" as const } }] };
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/pm-designs") return { items: [project({ template: "mobile", accent: "rose" as never, frames: ["订单"], prototype: [page] as never })] };
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    fireEvent.click(screen.getByTestId("design-detail-view-single"));
    const phone = screen.getByTestId("design-detail-phone");
    expect(phone.getAttribute("data-fidelity")).toBeNull();
    expect(phone.getAttribute("data-accent")).toBe("rose");
    expect(phone.style.getPropertyValue("--success")).toBe("");
  });

  it("迭代 17：neutral ⇒ 一个 token 都不覆盖（这个字段出现之前的行为逐字不变）", async () => {
    const page = { type: "stack" as const, id: "s", children: [{ type: "text" as const, id: "t", props: { content: "标题", variant: "title" as const } }] };
    apiRequest.mockImplementation(async (path: string) => {
      // 同上：测「neutral 不覆盖任何 token」要用高保真模板，否则压色的是线框图不是 neutral。
      if (path === "/pm-designs") return { items: [project({ template: "mobile", frames: ["页"], prototype: [page] as never })] };
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    fireEvent.click(screen.getByTestId("design-detail-view-single"));
    const phone = screen.getByTestId("design-detail-phone");
    expect(phone.getAttribute("data-accent")).toBeNull();
    expect(phone.getAttribute("data-fidelity")).toBeNull();
    expect(phone.style.getPropertyValue("--primary")).toBe("");
  });

  it("迭代 20：超时时的「只画 3 页再试」真的把页数上限交上去（那句话此前是做不到的许诺）", async () => {
    const posted: { text?: string; maxScreens?: number }[] = [];
    const withChat = (chat: unknown[]) => project({ chat: chat as never, prototype: [] as never, frames: [] });
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string; body?: { text?: string; maxScreens?: number } }) => {
      if (path === "/pm-designs") return { items: [withChat([])] };
      if (path === "/pm-designs/p1/chat" && opts?.method === "POST") {
        posted.push(opts.body ?? {});
        return {
          project: withChat([
            { role: "user", text: "做个客服待办", at: "2026-09-22T00:00:00.000Z" },
            { role: "ai", text: "稍后会更新画布。", at: "2026-09-22T00:00:01.000Z", source: "fallback" },
          ]),
          reply: { source: "fallback", applied: [], suggestions: [], fallbackReason: "MODEL_TIMEOUT" },
        };
      }
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    fireEvent.change(screen.getByTestId("design-detail-input"), { target: { value: "做个客服待办" } });
    fireEvent.click(screen.getByTestId("design-detail-send"));
    await screen.findByTestId("design-detail-fallback-reason");
    // 退路文案本来就说「试试少要几页」——现在旁边真的有这个动作。
    expect(screen.getByTestId("design-detail-fallback-reason").textContent).toContain("少要几页");

    /*
     * ⭐ 反证锚点：不把 `maxScreens` 交上去 ⇒ 这条红。
     * 在这之前用户没有任何控制页数的手段，说「只画 3 页」也只是一句模型可以不听的话。
     */
    fireEvent.click(await screen.findByTestId("design-detail-fewer-pages"));
    await waitFor(() => expect(posted).toHaveLength(2));
    expect(posted[1]?.text).toBe("做个客服待办");
    expect(posted[1]?.maxScreens).toBe(3);
    // 普通「再试一次」不带上限——它是"原样重来"，不是"少画几页"。
    expect(posted[0]?.maxScreens).toBeUndefined();
  });

  it("迭代 20：只有**超时**才给「少画几页」（别的退路原因与页数无关）", async () => {
    const withChat = (chat: unknown[]) => project({ chat: chat as never, prototype: [] as never, frames: [] });
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string }) => {
      if (path === "/pm-designs") return { items: [withChat([])] };
      if (path === "/pm-designs/p1/chat" && opts?.method === "POST") {
        return {
          project: withChat([
            { role: "user", text: "做个客服待办", at: "2026-09-22T00:00:00.000Z" },
            { role: "ai", text: "稍后会更新画布。", at: "2026-09-22T00:00:01.000Z", source: "fallback" },
          ]),
          reply: { source: "fallback", applied: [], suggestions: [], fallbackReason: "MODEL_BAD_JSON" },
        };
      }
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    fireEvent.change(screen.getByTestId("design-detail-input"), { target: { value: "做个客服待办" } });
    fireEvent.click(screen.getByTestId("design-detail-send"));
    await screen.findByTestId("design-detail-fallback-reason");
    // 输出不是 JSON 与页数无关，给了只会把人往错的方向引。
    expect(screen.queryByTestId("design-detail-fewer-pages")).toBeNull();
    expect(screen.getByTestId("design-detail-fallback-retry")).toBeTruthy();
  });

  it("迭代 16（#3773 R8）：模型层失败也有「再试一次」，而「没配模型」不给（给一个必然失败的按钮是在骗人）", async () => {
    let reason = "MODEL_TIMEOUT";
    const posted: { text?: string }[] = [];
    const withChat = (chat: unknown[]) => project({ chat: chat as never, prototype: [] as never, frames: [] });
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string; body?: { text?: string } }) => {
      if (path === "/pm-designs") return { items: [withChat([])] };
      if (path === "/pm-designs/p1/chat" && opts?.method === "POST") {
        posted.push(opts.body ?? {});
        return {
          project: withChat([
            { role: "user", text: "做个客服待办", at: "2026-09-08T00:00:00.000Z" },
            { role: "ai", text: "稍后会更新画布。", at: "2026-09-08T00:00:01.000Z", source: "fallback" },
          ]),
          reply: { source: "fallback", applied: [], suggestions: [], fallbackReason: reason },
        };
      }
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    fireEvent.change(screen.getByTestId("design-detail-input"), { target: { value: "做个客服待办" } });
    fireEvent.click(screen.getByTestId("design-detail-send"));
    await screen.findByTestId("design-detail-fallback-reason");

    /*
     * ⭐ 反证锚点：去掉这个按钮 ⇒ 这条红。在这之前屏上唯一的重试挂在"没能发送"那条
     * 错误条带上——网络层失败给了重试，**模型层失败反而没有**，而后者（超时、被截断、
     * 输出不是 JSON）才是用户真正会撞上的那一类；他当时能做的只有把刚才那句话再手打一遍。
     */
    fireEvent.click(await screen.findByTestId("design-detail-fallback-retry"));
    await waitFor(() => expect(posted).toHaveLength(2));
    expect(posted[1]?.text).toBe("做个客服待办"); // 原样重发最后那句用户的话

    // 「这个部署没配模型」不给重试：重试一百次也一样，文案里已经说了该找运维。
    reason = "MODEL_NOT_CONFIGURED";
    fireEvent.change(screen.getByTestId("design-detail-input"), { target: { value: "再来" } });
    fireEvent.click(screen.getByTestId("design-detail-send"));
    await waitFor(() => expect(screen.getByTestId("design-detail-fallback-reason").textContent).toContain("还没配置 AI 模型"));
    expect(screen.queryByTestId("design-detail-fallback-retry")).toBeNull();
  });

  it("迭代 16（#3773 R7）：刚建好的项目**自动照背景画第一版**，不让用户把刚说过的话再说一遍", async () => {
    const posted: { text?: string }[] = [];
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string; body?: { text?: string } }) => {
      if (path === "/pm-designs") {
        return { items: [project({ problem: "客服团队要一个内部对话助手", prototype: [] as never, frames: [], chat: [] })] };
      }
      if (path === "/pm-designs/p1/chat" && opts?.method === "POST") {
        posted.push(opts.body ?? {});
        return {
          project: project({ problem: "客服团队要一个内部对话助手", frames: ["聊天"], prototype: [{ type: "text", id: "t", props: { content: "聊天" } }] as never,
            chat: [{ role: "user", text: opts.body?.text ?? "", at: "2026-09-08T00:00:00.000Z" }] }),
          reply: { source: "model", applied: ["prototype"], suggestions: [] },
        };
      }
      throw new Error(`unexpected ${path}`);
    });

    // ⭐ 反证锚点：去掉自动开画 ⇒ 这条红。用户刚回答完六个澄清问题、写完背景，
    // 进来看到的却是一句「在左边描述你要的界面」——纯粹是让他重说一遍。
    render(<DesignDetailScreen projectId="p1" autoStart />);
    await waitFor(() => expect(posted).toHaveLength(1));
    // 发的是一句**真的出现在对话里**的话，不是隐形的自动行为——用户看得见它说了什么。
    expect(posted[0]?.text).toContain("画第一版原型");
    expect((await screen.findByTestId("design-detail-chat")).textContent).toContain("画第一版原型");
    // 只发一次：不会因为重渲染反复开画。
    await new Promise((r) => setTimeout(r, 50));
    expect(posted).toHaveLength(1);
  });

  it("迭代 16（#3773 R7）：**不带 `autoStart` 打开老项目不会自动开画**（不替用户花掉一次生成）", async () => {
    const posted: unknown[] = [];
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string }) => {
      if (path === "/pm-designs") {
        return { items: [project({ problem: "半年前写的背景", prototype: [] as never, frames: [], chat: [] })] };
      }
      if (path === "/pm-designs/p1/chat" && opts?.method === "POST") { posted.push(1); return {}; }
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    await new Promise((r) => setTimeout(r, 60));
    expect(posted).toHaveLength(0);
    // 这种项目照旧看到起手式示例。
    expect(screen.getByTestId("design-detail-starters")).toBeTruthy();
  });

  it("迭代 16（#3773 R7）：背景为空 ⇒ 即便带 `autoStart` 也不开画（无从画起，该让他先说）", async () => {
    const posted: unknown[] = [];
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string }) => {
      if (path === "/pm-designs") return { items: [project({ problem: "", prototype: [] as never, frames: [], chat: [] })] };
      if (path === "/pm-designs/p1/chat" && opts?.method === "POST") { posted.push(1); return {}; }
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" autoStart />);
    await screen.findByTestId("design-detail");
    await new Promise((r) => setTimeout(r, 60));
    expect(posted).toHaveLength(0);
  });

  it("迭代 16（#3773 R6）：预览里跳过去之后能**返回**，像用真的 App 一样走一遍", async () => {
    const home = {
      type: "stack" as const, id: "s0",
      children: [
        { type: "text" as const, id: "t0", props: { content: "我的订单", variant: "title" as const } },
        { type: "button" as const, id: "go", props: { label: "查看详情", variant: "primary" as const } },
      ],
    };
    const detail = {
      type: "stack" as const, id: "s1",
      children: [{ type: "text" as const, id: "t1", props: { content: "订单详情", variant: "title" as const } }],
    };
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/pm-designs") {
        return { items: [project({
          frames: ["订单", "详情"],
          prototype: [home, detail] as never,
          frameLinks: [[{ from: "go", to: 1 }], []] as never,
        })] };
      }
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    fireEvent.click(screen.getByTestId("design-detail-view-single"));
    fireEvent.click(screen.getByTestId("design-detail-mode-preview"));

    // 还没跳转 ⇒ 没有返回条。一个永远在那里、点了没反应的返回按钮比没有更糟。
    expect(screen.queryByTestId("design-detail-preview-back-bar")).toBeNull();

    fireEvent.click(screen.getByTestId("design-detail-phone-tree").querySelector('[data-node-id="go"]') as HTMLElement);
    await waitFor(() => expect(screen.getByTestId("design-detail-phone-tree").textContent).toContain("订单详情"));

    /*
     * ⭐ 反证锚点：`onNavigate={setFrame}`（不记返回栈）⇒ 这条红。
     * 预览的承诺是「像用真的 App 一样走一遍」，而真的 App 里每一次跳转都能退回来；
     * 少了它，走两层就断了，主流程根本走不完。
     */
    const bar = await screen.findByTestId("design-detail-preview-back-bar");
    expect(bar.textContent).toContain("从「订单」过来");
    fireEvent.click(screen.getByTestId("design-detail-preview-back"));
    await waitFor(() => expect(screen.getByTestId("design-detail-phone-tree").textContent).toContain("我的订单"));
    // 退回起点之后返回条消失——没有更早的地方可退了。
    expect(screen.queryByTestId("design-detail-preview-back-bar")).toBeNull();

    // 退出预览会清空返回栈：回到编辑态点页签是"我要看这一页"，不是"后退"。
    fireEvent.click(screen.getByTestId("design-detail-phone-tree").querySelector('[data-node-id="go"]') as HTMLElement);
    await screen.findByTestId("design-detail-preview-back-bar");
    fireEvent.click(screen.getByTestId("design-detail-mode-edit"));
    expect(screen.queryByTestId("design-detail-preview-back-bar")).toBeNull();
  });

  it("迭代 16（#3773 R5）：一轮对话之后，**改动过的节点**在画布上有一圈高亮，几秒后自动消失", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const before = {
      type: "stack" as const, id: "s",
      children: [
        { type: "text" as const, id: "t", props: { content: "我的待办", variant: "title" as const } },
        { type: "button" as const, id: "b1", props: { label: "保存", variant: "primary" as const } },
        { type: "button" as const, id: "b2", props: { label: "取消", variant: "ghost" as const } },
      ],
    };
    const after = {
      ...before,
      children: [
        before.children[0]!,
        { type: "button" as const, id: "b1", props: { label: "保存修改", variant: "primary" as const } },
        before.children[2]!,
      ],
    };
    let turn = 0;
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string }) => {
      if (path === "/pm-designs") {
        return { items: [project({ frames: ["待办"], prototype: [(turn === 0 ? before : after)] as never })] };
      }
      if (path === "/pm-designs/p1/chat" && opts?.method === "POST") {
        turn = 1;
        return {
          project: project({ frames: ["待办"], prototype: [after] as never }),
          reply: { source: "model", applied: ["prototype"], suggestions: [] },
        };
      }
      throw new Error(`unexpected ${path}`);
    });
    try {
      render(<DesignDetailScreen projectId="p1" />);
      await screen.findByTestId("design-detail");
      fireEvent.click(screen.getByTestId("design-detail-view-single"));
      fireEvent.change(screen.getByTestId("design-detail-input"), { target: { value: "把保存按钮说清楚点" } });
      fireEvent.click(screen.getByTestId("design-detail-send"));

      const tree = await screen.findByTestId("design-detail-phone-tree");
      /*
       * ⭐ 反证锚点：不算 diff ⇒ 这条红。三页里改了一个按钮文案、屏上没有任何痕迹说明
       * 哪里变了，用户只能逐页找——"改一点点"于是和"重看一遍全部"一样贵。
       */
      await waitFor(() => expect(tree.querySelector('[data-node-id="b1"][data-changed="true"]')).not.toBeNull());
      // 没改的节点不亮：父容器与另一个按钮都不该跟着亮（否则整条链全亮 = 等于没有高亮）。
      expect(tree.querySelector('[data-node-id="b2"][data-changed="true"]')).toBeNull();
      expect(tree.querySelector('[data-node-id="s"][data-changed="true"]')).toBeNull();

      // 它说的是"刚刚"，不是一个持续状态——几秒后自己清掉。
      await act(async () => { await vi.advanceTimersByTimeAsync(6500); });
      await waitFor(() => expect(tree.querySelector('[data-changed="true"]')).toBeNull());
    } finally {
      vi.useRealTimers();
    }
  });

  it("迭代 16（#3773 R4）：底部导航的图标**按内容**给，不是按位置轮转", async () => {
    const page = {
      type: "stack" as const, id: "s", children: [
        { type: "text" as const, id: "t", props: { content: "首页", variant: "title" as const } },
        // 模型给了 icons ⇒ 用它；没给的那几项按标签名猜。
        { type: "bottomnav" as const, id: "nav", props: { items: ["首页", "消息", "我的"], active: 0 } },
      ],
    };
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/pm-designs") return { items: [project({ frames: ["首页"], prototype: [page] as never })] };
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    fireEvent.click(screen.getByTestId("design-detail-view-single"));
    const nav = screen.getByTestId("design-detail-phone-tree").querySelector('[data-proto="bottomnav"]') as HTMLElement;
    const icons = [...nav.querySelectorAll("svg")].map((el) => el.getAttribute("class") ?? "");
    /*
     * ⭐ 反证锚点：改回 `NAV_ICONS[i % NAV_ICONS.length]` ⇒ 这条红。
     * 那时「消息」拿到的是第 2 个轮转图标（Search），与它的名字无关——
     * 图标在撒谎比没有图标更坏。这里只断言三项各自拿到了**不同**的图标、
     * 且第二项确实是消息类图标（lucide 把名字写在 class 上）。
     */
    expect(icons).toHaveLength(3);
    expect(nav.querySelector('[data-lucide], .lucide-house, .lucide-home')).not.toBeNull();
    expect(nav.innerHTML).toContain("message-circle");
    expect(nav.innerHTML).toContain("user");
  });

  it("迭代 16（#3773 R4）：列表行是三段式（主标题 / 副标题 / 右侧值），按钮能带图标，image 按语义画", async () => {
    const page = {
      type: "stack" as const, id: "s", children: [
        { type: "text" as const, id: "t", props: { content: "我的订单", variant: "title" as const } },
        {
          type: "list" as const, id: "l",
          props: {
            items: ["楼下的面馆", "书店"],
            detail: ["牛肉面 × 1，加蛋", "三本书"],
            trailing: ["¥28", "¥136"],
            leading: "icon" as const,
            icons: ["cart" as const],
          },
        },
        { type: "image" as const, id: "m", props: { alt: "取餐地点", kind: "map" as const } },
        { type: "button" as const, id: "b", props: { label: "再来一单", icon: "refresh" as const, variant: "primary" as const } },
      ],
    };
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/pm-designs") return { items: [project({ frames: ["订单"], prototype: [page] as never })] };
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    fireEvent.click(screen.getByTestId("design-detail-view-single"));
    const tree = screen.getByTestId("design-detail-phone-tree");
    // 三段都在屏上——只有一列字的列表比真实界面薄一截。
    for (const t of ["楼下的面馆", "牛肉面 × 1，加蛋", "¥28", "书店", "¥136"]) expect(tree.textContent).toContain(t);
    expect(tree.querySelectorAll('[data-proto-slot="trailing"]')).toHaveLength(2);
    // `icons` 只给了第一行 ⇒ 第二行退回圆点，不留一个空缺口让这一行比别的行窄。
    expect(tree.querySelector('[data-proto="list"]')?.innerHTML).toContain("shopping-cart");
    // image 按语义画：地图不是一个灰块。
    expect(tree.querySelector('[data-proto="image"]')?.getAttribute("data-image-kind")).toBe("map");
    expect(tree.querySelector('[data-proto="image"] svg')).not.toBeNull();
    // 按钮带图标。
    expect(tree.querySelector('[data-proto="button"]')?.innerHTML).toContain("refresh-cw");
  });

  it("迭代 16（#3773 R3）：同一段对话抽出的验收标准逐条可勾，确认时和背景一起写进项目", async () => {
    const bodies = stubImport(undefined, ["导出成功率 ≥ 99%", "历史会话可回看与继续", "首屏 2 秒内可下单"]);
    render(<DesignDetailScreen projectId="p1" />);
    await clickMore("design-detail-import-thread");
    fireEvent.click(await screen.findByTestId("import-thread-item-th-1"));
    await screen.findByTestId("import-thread-preview");

    // 三条都列出来，默认全选——模型只抽"真的定下来过"的口径，默认不选等于让用户再做一遍。
    const boxes = screen.getAllByTestId("import-thread-criterion").map((l) => l.querySelector("input") as HTMLInputElement);
    expect(boxes).toHaveLength(3);
    expect(boxes.every((b) => b.checked)).toBe(true);
    expect(screen.getByTestId("import-thread-criteria").textContent).toContain("导出成功率 ≥ 99%");

    // 取消掉中间那条，确认。
    fireEvent.click(boxes[1]!);
    fireEvent.click(screen.getByTestId("import-thread-confirm"));

    await waitFor(() => expect(bodies).toHaveLength(2));
    // ⭐ 反证锚点：把"全部候选"而不是"勾上的那些"交上去 ⇒ 这条红。
    expect(bodies[1]).toEqual({
      threadId: "th-1",
      problem: "服务端摘出来的背景",
      criteria: ["导出成功率 ≥ 99%", "首屏 2 秒内可下单"],
    });
  });

  it("迭代 16（#3773 R3）：一条验收标准都没抽到 ⇒ 不显示那一块，也**不传** criteria（语义是「不动」，不是清空）", async () => {
    const bodies = stubImport();
    render(<DesignDetailScreen projectId="p1" />);
    await clickMore("design-detail-import-thread");
    fireEvent.click(await screen.findByTestId("import-thread-item-th-1"));
    await screen.findByTestId("import-thread-preview");
    expect(screen.queryByTestId("import-thread-criteria")).toBeNull();
    fireEvent.click(screen.getByTestId("import-thread-confirm"));
    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(Object.keys(bodies[1]!)).not.toContain("criteria");
  });

  it("system 留痕在对话里标「系统」，不标成模型的「未生成」", async () => {
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/pm-designs") {
        return {
          items: [project({
            id: "p1",
            chat: [{ role: "ai" as const, text: "从线程《会员下单那条线》导入了 3 条消息作为背景。", at: "2026-09-08T03:00:00.000Z", source: "system" as const }],
          })],
        };
      }
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    // ⭐ 反证锚点：把 system 也渲染成 fallback 的「未生成」⇒ 这两条红。
    expect(await screen.findByTestId("design-detail-turn-system")).toBeTruthy();
    expect(screen.queryByTestId("design-detail-turn-fallback")).toBeNull();
  });
});

/* ═══════════ 迭代 23：工作台首屏——第一眼看到的那几句话要与事实相符 ═══════════ */

describe("工作台首屏不再指向已经不存在的东西", () => {
  it("页头副标题不提「从模板起一个设计」——三张模板卡片在迭代 13 就删了", async () => {
    /*
     * ⭐ 反证锚点：把那句话改回「从模板起一个设计……」⇒ 这条红。
     * 这是新用户看到的第一行字，而它指的那条路已经不存在。
     */
    apiRequest.mockImplementation(async () => ({ items: [] }));
    render(<DesignWorkbenchHome state="default" />);
    const head = await screen.findByTestId("design-workbench");
    expect(head.textContent).not.toContain("从模板起一个设计");
  });

  it("真空态给的是能点的下一步：三条起手 brief，点一下预填进新建弹窗", async () => {
    /*
     * ⭐ 反证锚点：把起手卡片去掉、只留一句话 ⇒ 这条红。
     * 空工作台此前只有「从上面挑一个模板开始」——指向不存在的东西，且没有任何可点的下一步。
     */
    apiRequest.mockImplementation(async () => ({ items: [] }));
    render(<DesignWorkbenchHome state="default" />);
    await screen.findByTestId("empty");
    const starters = screen.getByTestId("empty-starters");
    expect(starters.querySelectorAll("button")).toHaveLength(DESIGN_WORKBENCH_STARTERS.length);

    fireEvent.click(screen.getByTestId(`empty-starter-${DESIGN_WORKBENCH_STARTERS[0]!.label}`));
    // 预填进的是**新建弹窗的输入**，不是直接建项目——用户还能改，也还要走澄清问答。
    await screen.findByTestId("project-dialog");
    expect((screen.getByTestId("project-dialog-name") as HTMLInputElement).value).toBe(DESIGN_WORKBENCH_STARTERS[0]!.label);
    expect((screen.getByTestId("project-dialog-problem") as HTMLTextAreaElement).value).toBe(DESIGN_WORKBENCH_STARTERS[0]!.prompt);
  });

  it("项目名与标签按任意顺序组合，首词请求服务端，其余在对应项目内匹配", async () => {
    const projects = [
      project({ id: "p1", name: "会员中心", tags: ["移动端", "Beta"] }),
      project({ id: "p2", name: "会员活动", tags: ["桌面端"] }),
      project({ id: "p3", name: "其他项目", tags: ["移动端"] }),
    ];
    apiRequest.mockImplementation(async (path: string, opts?: { query?: Record<string, string> }) => {
      if (path !== "/pm-designs") throw new Error(path);
      const q = opts?.query?.q ?? "";
      return { items: projects.filter(item => [item.name, ...item.tags].some(field => field.includes(q))) };
    });
    render(<DesignWorkbenchHome state="default" />);
    await screen.findByTestId("project-card-p2");
    const search = screen.getByTestId("workbench-search");
    for (const value of ["移动端  会员 beta", "会员　移动端"]) {
      fireEvent.change(search, { target: { value } });
      fireEvent.keyDown(search, { key: "Enter" });
      await waitFor(() => expect(screen.queryByTestId("workbench-refreshing")).toBeNull());
      expect(screen.getByTestId("project-card-p1")).toBeInTheDocument();
      expect(screen.queryByTestId("project-card-p2")).toBeNull();
      expect(screen.queryByTestId("project-card-p3")).toBeNull();
    }
    fireEvent.click(screen.getByTestId("workbench-clear-filters"));
    await screen.findByTestId("project-card-p3");
    expect(search).toHaveFocus();
    expect(search).toHaveValue("");
  });

  it("搜索筛空 ⇒ 说「被筛掉了」并给清除按钮，而不是说「还没有设计项目」", async () => {
    /*
     * ⭐ 反证锚点：把两种空合回一种 ⇒ 这条红。
     * 用户刚打了两个字，屏上就告诉他自己的项目一个都没有——而它们只是被筛掉了。
     */
    apiRequest.mockImplementation(async (path: string, opts?: { query?: Record<string, string> }) => {
      if (path === "/pm-designs") return { items: (opts?.query?.q ?? "") === "" ? [project({ id: "p1" })] : [] };
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignWorkbenchHome state="default" />);
    await screen.findByTestId("project-card-p1");

    fireEvent.change(screen.getByTestId("workbench-search"), { target: { value: "查无此项" } });
    const box = await screen.findByTestId("empty-filtered", {}, { timeout: 3000 });
    expect(box.textContent).toContain("你的项目还在");
    expect(screen.queryByTestId("empty")).toBeNull();
    expect(screen.getAllByRole("button", { name: "清除筛选条件" })).toHaveLength(1);

    fireEvent.click(screen.getByTestId("empty-clear-filter"));
    await screen.findByTestId("project-card-p1");
    expect(screen.getByTestId("workbench-search")).toHaveFocus();
  });
});

describe("新建时就能带参考图（照这个画）", () => {
  const png = () => new File([new Uint8Array([1, 2, 3])], "截图.png", { type: "image/png" });

  it("建完项目再逐张上传，最后才跳转——用户只按了一次确定", async () => {
    /*
     * ⭐ 反证锚点：不上传就跳转 ⇒ 这条红。
     *
     * 契约的 `createProject` 不收字节，所以"新建时带参考图"只能是先建后传；
     * 但那是实现细节，对用户必须是一步。此前的真实路径是：建空项目 → 进详情页 →
     * 传图 → 再说一句"照这个画"，四步，而第一步要他先给还不存在的东西起名字。
     */
    const calls: string[] = [];
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string }) => {
      calls.push(`${opts?.method ?? "GET"} ${path}`);
      if (path === "/pm-designs" && (opts?.method ?? "GET") === "GET") return { items: [] };
      if (path === "/pm-designs" && opts?.method === "POST") return { project: project({ id: "p-new", name: "照着画" }) };
      throw new Error(`unexpected ${path}`);
    });
    // 上传走 multipart（原生 fetch），不经 apiRequest——所以这里两条 mock 都要有。
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      calls.push(`POST ${new URL(url, "http://x").pathname}`);
      return {
        ok: true, status: 201,
        text: async () => JSON.stringify({
          image: { id: "ri1", name: "截图.png", size: 3, mime: "image/png", createdAt: "2026-09-22T00:00:00.000Z" },
          project: project({ id: "p-new", name: "照着画" }),
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);
    const onOpen = vi.fn();
    render(<DesignWorkbenchHome state="default" onOpenProject={onOpen} />);
    await screen.findByTestId("empty");
    fireEvent.click(screen.getByTestId("workbench-new"));
    fireEvent.change(screen.getByTestId("project-dialog-name"), { target: { value: "照着画" } });
    fireEvent.change(screen.getByTestId("ref-image-input"), { target: { files: [png()] } });
    await screen.findByTestId("ref-image-picked-0");
    fireEvent.click(screen.getByTestId("intake-skip-all"));

    await waitFor(() => expect(onOpen).toHaveBeenCalledWith("p-new", true));
    // 顺序要对：先建、再传、最后才跳
    expect(calls.filter((c) => c.startsWith("POST"))).toEqual(["POST /pm-designs", "POST /pm-designs/p-new/ref-images"]);
  });

  it("图传失败不静默跳转——项目是建出来了，但 AI 看不到那张图", async () => {
    /*
     * ⭐ 反证锚点：失败也照样跳转 ⇒ 这条红。
     * 那意味着用户以为"AI 会照着我那张图画"，而模型根本没拿到它——
     * 屏上不会有任何痕迹说明发生过这件事。
     */
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string }) => {
      if (path === "/pm-designs" && (opts?.method ?? "GET") === "GET") return { items: [] };
      if (path === "/pm-designs" && opts?.method === "POST") return { project: project({ id: "p-new", name: "照着画" }) };
      throw new Error(`unexpected ${path}`);
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: false, status: 400,
      text: async () => JSON.stringify({ reasonCode: "REF_IMAGE_REJECTED", rejectReason: "SIZE" }),
    }));
    const onOpen = vi.fn();
    render(<DesignWorkbenchHome state="default" onOpenProject={onOpen} />);
    await screen.findByTestId("empty");
    fireEvent.click(screen.getByTestId("workbench-new"));
    fireEvent.change(screen.getByTestId("project-dialog-name"), { target: { value: "照着画" } });
    fireEvent.change(screen.getByTestId("ref-image-input"), { target: { files: [png()] } });
    await screen.findByTestId("ref-image-picked-0");
    fireEvent.click(screen.getByTestId("intake-skip-all"));

    const banner = await screen.findByTestId("workbench-partial-create");
    expect(banner.textContent).toContain("已经建好了");
    expect(banner.textContent).toContain("1 张参考图没传上去");
    expect(onOpen).not.toHaveBeenCalled();
    // 项目是真的存在的，得给一个直接进去的出口——不能让人以为白填了一遍。
    fireEvent.click(screen.getByTestId("workbench-partial-open"));
    expect(onOpen).toHaveBeenCalledWith("p-new", true);
  });

  it("最多三张，满了之后按钮禁用并说清为什么", async () => {
    apiRequest.mockImplementation(async () => ({ items: [] }));
    render(<DesignWorkbenchHome state="default" />);
    await screen.findByTestId("empty");
    fireEvent.click(screen.getByTestId("workbench-new"));
    fireEvent.change(screen.getByTestId("ref-image-input"), { target: { files: [png(), png(), png(), png()] } });
    await screen.findByTestId("ref-image-picked-2");
    expect(screen.queryByTestId("ref-image-picked-3")).toBeNull();
    expect((screen.getByTestId("ref-image-pick") as HTMLButtonElement).disabled).toBe(true);
    /*
     * 迭代 31 起，一次选超量时说的是**更具体**的那一句（收下了几张、剩几张没进来）；
     * 「去掉一张才能再加」留给"已经满了还想再加"的那一刻。两句都在说为什么，
     * 这条断言跟着改成前者——意图不变：满了之后按钮禁用，并且屏上说得出原因。
     */
    expect(screen.getByTestId("ref-image-picker-note").textContent).toContain("只收下了 3 张");
    expect(screen.getByTestId("ref-image-picker-note").textContent).toContain("1 张没加进来");
  });
});

/* ═══════ 迭代 25：第一次来的人，从零到第一张原型 ═══════ */

describe("界面不再把人指向一个空的地方", () => {
  /** 这一组自己的样本树——上面那些 `tree` 都是各自 describe 的局部常量。 */
  const sample = { type: "stack" as const, id: "n1", children: [{ type: "text" as const, id: "n2", props: { content: "x" } }] };

  const withEmptyCanvas = () => {
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/pm-designs") return { items: [project({ frames: [], prototype: [] })] };
      throw new Error(`unexpected ${path}`);
    });
  };

  it("空画布的话里没有方位词——md 以下对话面板在**上方**，「在左边」是错的", async () => {
    /*
     * ⭐ 反证锚点：把文案改回「在左边描述你要做的产品」⇒ 这条红。
     *
     * 布局是 `flex-col md:flex-row`：手机上对话在上、画布在下。一句带方位的引导
     * 在响应式布局里天然会说谎，而说谎的那一半恰好是新手最需要的那一半。
     */
    withEmptyCanvas();
    render(<DesignDetailScreen projectId="p1" />);
    const empty = await screen.findByTestId("design-detail-canvas-empty");
    expect(empty.textContent).not.toContain("左边");
    expect(empty.textContent).not.toContain("左侧");
    expect(empty.textContent).toContain("在对话里描述");
  });

  it("空画布中央给可点的下一步，点一下真的把那句话发出去", async () => {
    /*
     * ⭐ 反证锚点：把这组起手按钮删掉 ⇒ 这条红。
     *
     * 起手的三条 brief 此前只在左栏作为一排小 chip 存在，而第一次进来的人眼睛在**画布**上
     * ——那是整屏最大的一块，此前只有两行灰字。用的是同一份契约常量，不是第二份清单。
     */
    const sent: unknown[] = [];
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string; body?: unknown }) => {
      if (path === "/pm-designs") return { items: [project({ frames: [], prototype: [] })] };
      if (path.endsWith("/chat") && opts?.method === "POST") {
        sent.push(opts.body);
        return { project: project({ frames: [], prototype: [] }), reply: { source: "model", applied: [], suggestions: [] } };
      }
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail-canvas-empty");
    const first = DESIGN_WORKBENCH_STARTERS[0]!;
    fireEvent.click(screen.getByTestId(`design-detail-canvas-starter-${first.label}`));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect((sent[0] as { text: string }).text).toBe(first.prompt);
  });

  it("改名不再只有「双击页签」一条路——手机上没有双击这回事", async () => {
    /*
     * ⭐ 反证锚点：去掉这颗按钮 ⇒ 这条红。改名此前的唯一入口是页签上的 `onDoubleClick`，
     * 而这排按钮（加页 / 复制 / 删页）本来就在那儿，改名与它们同级。
     */
    // 改名走的是 `patchPrototype`（`renameScreen` op），不是 PATCH 项目——同页的加/删页一条路。
    const ops: unknown[] = [];
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string; body?: unknown }) => {
      if (path === "/pm-designs") return { items: [project({ frames: ["旧名"], prototype: [sample] })] };
      if (path.endsWith("/prototype/patch")) { ops.push(opts?.body); return { project: project({ frames: ["新名"], prototype: [sample] }) }; }
      throw new Error(`unexpected ${path}`);
    });
    const prompt = vi.spyOn(window, "prompt").mockReturnValue("新名");
    render(<DesignDetailScreen projectId="p1" />);
    await clickMore("design-detail-page-rename");
    await waitFor(() => expect(ops).toHaveLength(1));
    expect((ops[0] as { ops: { op: string; frame: string }[] }).ops[0]).toMatchObject({ op: "renameScreen", frame: "新名" });
    expect(prompt).toHaveBeenCalledWith("页面名字", "旧名");
    prompt.mockRestore();
  });
});

/* ═══════ 迭代 26：手机上第一眼看到的那一屏 ═══════ */

describe("窄屏的默认值按手机来，不是按桌面来", () => {
  const sample = { type: "stack" as const, id: "n1", children: [{ type: "text" as const, id: "n2", props: { content: "x" } }] };
  const mount = async (width: number) => {
    const prev = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { value: width, configurable: true, writable: true });
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/pm-designs") return { items: [project({ frames: ["A", "B", "C"], prototype: [sample, sample, sample] })] };
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail-view-single");
    return () => Object.defineProperty(window, "innerWidth", { value: prev, configurable: true, writable: true });
  };

  it("手机宽度进来默认**单页**——三页并排会被适应到 20% 上下，一个字都读不出来", async () => {
    /*
     * ⭐ 反证锚点：把默认改回恒 `board` ⇒ 这条红。
     * 「我的原型长什么样」这个问题的第一眼答案，不该是三台指甲盖大小的手机。
     */
    const restore = await mount(390);
    expect(screen.getByTestId("design-detail-view-single").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("design-detail-view-board").getAttribute("aria-pressed")).toBe("false");
    restore();
  });

  it("桌面宽度仍然默认画板——三页并排正是它的价值", async () => {
    const restore = await mount(1440);
    expect(screen.getByTestId("design-detail-view-board").getAttribute("aria-pressed")).toBe("true");
    restore();
  });

  it("顶栏那颗实心按钮指的是「分享」，不是内部流程「推送到收件箱」", async () => {
    /*
     * ⭐ 反证锚点：把 primary 换回 push ⇒ 这条红。
     * 实心按钮是一屏上最强的指路牌；它此前指着一条与第一次做原型的人无关的路
     * （推送进运营收件箱排期）。
     */
    const restore = await mount(1440);
    const share = screen.getByTestId("design-detail-share");
    expect(share.className).toContain("bg-primary");
    // design-delta `novice-progressive-disclosure`：推送是内部流程，不再占顶栏——在「更多」里，改叫「交给开发排期」。
    expect(screen.queryByTestId("design-detail-push")).toBeNull();
    await openMore();
    expect(screen.getByTestId("design-detail-push")).toHaveTextContent("交给开发排期");
    restore();
  });
});

/* ═══════ 迭代 27：出错的时候，屏上说的是人话 ═══════ */

describe("错误提示不再把内部错误码端给用户", () => {
  const sample = { type: "stack" as const, id: "n1", children: [{ type: "text" as const, id: "n2", props: { content: "x" } }] };

  it("已知错误码翻成一句能照着做的话，屏上看不到那个码", async () => {
    /*
     * ⭐ 反证锚点：把 `describeFailure` 改回 `err.reasonCode ?? http_N` ⇒ 这条红。
     *
     * 此前屏上出现的是「没能发送（PROJECT_NOT_FOUND），已保留草稿」——对一个不看代码的人，
     * 这既不说明发生了什么，更不说明下一步做什么，而那正是他最需要一句人话的时刻。
     */
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string }) => {
      if (path === "/pm-designs" && (opts?.method ?? "GET") === "GET") return { items: [project({ frames: ["A"], prototype: [sample] })] };
      throw new ApiError(403, "NOT_PROJECT_OWNER", {});
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail-input");
    fireEvent.change(screen.getByTestId("design-detail-input"), { target: { value: "改一下" } });
    fireEvent.click(screen.getByTestId("design-detail-send"));
    const err = await screen.findByTestId("design-detail-chat-error");
    expect(err.textContent).toContain("只有建它的人能改");
    expect(err.textContent).not.toContain("NOT_PROJECT_OWNER");
  });

  it("不认识的失败也给能照着做的下一步，而不是 http_500 或一段栈", () => {
    /*
     * ⭐ 反证锚点：让兜底分支回 `String(err)` ⇒ 这条红。
     * 兜底恰恰是最容易漏的地方：已知码有人翻，未知的那些才是用户真正看到的。
     */
    expect(describeFailure(new ApiError(500, null, {}))).toBe("服务器出错了，稍后再试一次");
    expect(describeFailure(new ApiError(401, null, {}))).toContain("重新登录");
    expect(describeFailure(new TypeError("Failed to fetch"))).toContain("网络");
    const weird = describeFailure(new Error("boom at Object.<anonymous> (/app/x.js:1:1)"));
    expect(weird).not.toContain("boom");
    expect(weird).toContain("稍后再试");
  });

  it("每一个契约错误码都有人话——闭集穷举，不会出现说不出话的那一种", () => {
    // ⭐ 反证锚点：契约新增一个错误码而这里没跟上 ⇒ TS 当场编译不过（Record 穷举）；
    //    真要绕过去让它落到运行期，这条也会红。
    for (const code of designWorkbench.DesignWorkbenchError.options) {
      const text = describeFailure(new ApiError(400, code, {}));
      expect(text.length, `错误码 ${code} 没有人话`).toBeGreaterThan(0);
      expect(text, `错误码 ${code} 的"人话"就是那个码本身`).not.toContain(code);
    }
  });
});

describe("迭代 28：改一张已经画出来的页——普通人看得懂的那一版", () => {
  beforeEach(() => { apiRequest.mockReset(); });

  const tree = { type: "stack" as const, id: "n1", children: [{ type: "button" as const, id: "n2", props: { label: "发送" } }] };

  const openInspector = async () => {
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    fireEvent.click(screen.getByTestId("design-detail-view-single"));
    fireEvent.click(screen.getByTestId("design-detail-phone-tree").querySelector('[data-node-id="n2"]') as HTMLElement);
    return screen.findByTestId("design-inspector");
  };

  it("属性面板的下拉给的是中文档位，不是 schema 里的英文字面量", async () => {
    /*
     * ⭐ 反证锚点：把 <option> 的文字改回 `{o}` ⇒ 这条红。
     * 一个不写代码的人在「样式」里看到 primary / secondary / ghost / danger，
     * 只能靠猜；而取值本身必须仍然是英文——改的是标签不是值，下面一并钉住。
     */
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/pm-designs") return { items: [project({ frames: ["页"], prototype: [tree] })] };
      throw new Error(`unexpected ${path}`);
    });
    await openInspector();
    fireEvent.click(screen.getByTestId("design-inspector-visual-toggle"));
    const variant = screen.getByTestId("design-inspector-variant") as HTMLSelectElement;
    const texts = [...variant.options].map((o) => o.textContent);
    expect(texts).toContain("主按钮");
    expect(texts).not.toContain("primary");
    // 值不变：真发出去的还是契约里的英文字面量
    expect([...variant.options].map((o) => o.value)).toContain("primary");
    // 图标 50 个英文单词同样是一张看不懂的表
    const icon = screen.getByTestId("design-inspector-icon") as HTMLSelectElement;
    expect([...icon.options].map((o) => o.textContent)).toContain("购物车");
  });

  it("属性面板：改完不按「应用」不生效——界面明说这件事", async () => {
    // ⭐ 反证锚点：删掉 design-inspector-dirty 那段 ⇒ 这条红。
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/pm-designs") return { items: [project({ frames: ["页"], prototype: [tree] })] };
      throw new Error(`unexpected ${path}`);
    });
    await openInspector();
    expect(screen.queryByTestId("design-inspector-dirty")).toBeNull();
    fireEvent.change(screen.getByTestId("design-inspector-label"), { target: { value: "停止" } });
    expect(screen.getByTestId("design-inspector-dirty").textContent).toContain("按「应用」");
  });

  it("属性面板：不是 patchReason 的失败也说人话，不端 http_403", async () => {
    // ⭐ 反证锚点：把 reason() 改回 `err.reasonCode ?? http_N` ⇒ 这条红。
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string }) => {
      if (path === "/pm-designs") return { items: [project({ frames: ["页"], prototype: [tree] })] };
      if (path === "/pm-designs/p1/prototype/patch" && opts?.method === "POST") {
        throw new ApiError(403, "NOT_PROJECT_OWNER", { reasonCode: "NOT_PROJECT_OWNER" });
      }
      throw new Error(`unexpected ${path}`);
    });
    await openInspector();
    fireEvent.change(screen.getByTestId("design-inspector-label"), { target: { value: "停止" } });
    fireEvent.click(screen.getByTestId("design-inspector-apply"));
    const err = await screen.findByTestId("design-inspector-error");
    expect(err.textContent).toContain("只有建它的人能改");
    expect(err.textContent).not.toContain("NOT_PROJECT_OWNER");
    expect(err.textContent).not.toContain("http_403");
  });

  it("属性面板不再把节点 id 摆在标题栏上", async () => {
    // ⭐ 反证锚点：把 {node.type} 改回 {id} ⇒ 这条红。
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/pm-designs") return { items: [project({ frames: ["页"], prototype: [tree] })] };
      throw new Error(`unexpected ${path}`);
    });
    await openInspector();
    const badge = screen.getByTestId("design-inspector-node-id");
    expect(badge.textContent).not.toContain("n2");
    expect(badge.getAttribute("title")).toBe("n2"); // 排查时仍然拿得到
  });

  it("版本历史：来源按「谁做的」说，退回按钮说清旧版不会丢", async () => {
    /*
     * ⭐ 反证锚点：把 SOURCE_LABEL 改回「模型 / 手改」、或删掉那句「随时能再回来」⇒ 这条红。
     * 「恢复」看上去像一次不可逆覆盖，普通人不敢按——而历史其实只追加。
     */
    const versions = [
      { id: "v2", seq: 2, source: "user", createdAt: new Date().toISOString(), summary: "改了按钮", frames: ["页"], notes: [] },
      { id: "v1", seq: 1, source: "model", createdAt: new Date().toISOString(), summary: "画了首页", frames: ["页"], notes: [] },
    ];
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/pm-designs") return { items: [project({ frames: ["页"], prototype: [tree] })] };
      if (path === "/pm-designs/p1/versions") return { items: versions };
      if (path === "/pm-designs/p1/versions/v1") {
        return { version: { ...versions[1], frames: ["页"], prototype: [tree] } };
      }
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    fireEvent.click(screen.getByTestId("design-detail-history-toggle"));
    const panel = await screen.findByTestId("design-history");
    expect(panel.textContent).toContain("AI 画的");
    expect(panel.textContent).toContain("你改的");
    expect(panel.textContent).not.toContain("手改");
    fireEvent.click(screen.getByTestId("design-history-preview-1"));
    expect((await screen.findByTestId("design-history-restore-safe-1")).textContent).toContain("随时能再回来");
  });

  it("版本历史的时间：刚才的说「刚刚」，几天前的才落到日期", () => {
    // ⭐ 反证锚点：把 when() 改回固定的 `M/D HH:mm` ⇒ 这条红。
    const now = new Date("2026-09-22T14:00:00").getTime();
    expect(when(new Date(now - 10_000).toISOString(), now)).toBe("刚刚");
    expect(when(new Date(now - 12 * 60_000).toISOString(), now)).toBe("12 分钟前");
    expect(when(new Date("2026-09-22T09:05:00").toISOString(), now)).toBe("今天 09:05");
    expect(when(new Date("2026-09-21T09:05:00").toISOString(), now)).toBe("昨天 09:05");
    expect(when(new Date("2026-09-10T09:05:00").toISOString(), now)).toBe("9/10 09:05");
  });
});

describe("迭代 29：导出失败不再是静默的", () => {
  beforeEach(() => { apiRequest.mockReset(); });

  const tree = { type: "text" as const, id: "n1", props: { content: "你好" } };
  const openExport = async () => {
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/pm-designs") return { items: [project({ frames: ["聊天"], prototype: [tree] })] };
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    await clickMore("design-detail-export");
    return screen.findByTestId("design-detail-export-menu");
  };

  it("打印窗口被浏览器拦下 ⇒ 说清怎么办，绝不闪一下「完成」", async () => {
    /*
     * ⭐ 反证锚点：把 pdf() 改回「window.open 返回 null 也照样 flash("pdf")」⇒ 这条红。
     * 一个字都没打印出来却报成功，是本仓最不能留的那种假绿：用户合上电脑，
     * 以为 PDF 已经在手里了。
     */
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    try {
      await openExport();
      fireEvent.click(screen.getByTestId("design-detail-export-pdf"));
      const err = await screen.findByTestId("design-detail-export-error");
      expect(err.textContent).toContain("允许本站弹出窗口");
      // 菜单没关：话说完就跑等于没说
      expect(screen.getByTestId("design-detail-export-menu")).toBeTruthy();
      expect(open).toHaveBeenCalled();
    } finally {
      open.mockRestore();
    }
  });

  it("剪贴板被拒 ⇒ 指一条走得通的路（下载成文件），不是无事发生", async () => {
    // ⭐ 反证锚点：把 copy() 的 catch 去掉 ⇒ 这条红（未处理的 rejection，屏上什么都没有）。
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn(async () => { throw new Error("NotAllowedError"); }) },
      configurable: true,
    });
    await openExport();
    fireEvent.click(screen.getByTestId("design-detail-export-copy"));
    const err = await screen.findByTestId("design-detail-export-error");
    expect(err.textContent).toContain("没能复制到剪贴板");
    expect(err.textContent).toContain("原型规格");
  });

  it("html2canvas 抛了 ⇒ 说一句人话，而不是转圈停下什么都没有", async () => {
    // ⭐ 反证锚点：把 png() 的 catch 去掉 ⇒ 这条红。
    html2canvasMock.mockImplementation(async () => { throw new Error("tainted canvas"); });
    await openExport();
    fireEvent.click(screen.getByTestId("design-detail-export-png"));
    const err = await screen.findByTestId("design-detail-export-error");
    expect(err.textContent).toContain("没能截这一页的图");
    expect(err.textContent).not.toContain("tainted canvas"); // 内部异常不端给用户
  });
});

describe("迭代 30：对话那一侧——普通人说得出、看得懂、再说一遍", () => {
  beforeEach(() => { apiRequest.mockReset(); });

  it("用户打的换行在气泡里留着——placeholder 教了 Shift+Enter，就不能把结果吞掉", async () => {
    // ⭐ 反证锚点：去掉气泡上的 whitespace-pre-wrap ⇒ 这条红。
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/pm-designs") {
        return { items: [project({ chat: [{ role: "user", text: "第一行\n第二行", at: new Date().toISOString() }] })] };
      }
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    const bubble = screen.getAllByTestId("design-detail-turn-user")[0]!;
    expect(bubble.className).toContain("whitespace-pre-wrap");
    expect(bubble.textContent).toContain("第一行");
    expect(bubble.textContent).toContain("第二行");
  });

  it("说过一句话之后，只要还没画出东西，起手模板就还在", async () => {
    /*
     * ⭐ 反证锚点：把起手模板挪回 `chat.length === 0` 里 ⇒ 这条红。
     * 第一次来的人最可能先随便说一句；按旧写法，那一句就把三条示例永久关掉了。
     */
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/pm-designs") {
        return { items: [project({ prototype: [], frames: [], chat: [
          { role: "user", text: "你好", at: new Date().toISOString() },
          { role: "ai", text: "你想做个什么？", at: new Date().toISOString() },
        ] })] };
      }
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    expect(screen.getByTestId("design-detail-starters")).toBeTruthy();
    expect(screen.getByTestId("design-detail-starters-again").textContent).toContain("还没画出东西");
  });

  it("每条气泡说一句「什么时候」，并且用户那句可以「再发一次」", async () => {
    /*
     * ⭐ 反证锚点：去掉时间或去掉「再发一次」⇒ 这条红。
     * 「这轮画得不对，用同一句话再要一次」是普通人最常想做的事，而此前唯一的重试
     * 只挂在模型退路那一类上——其余时候只能把那句话手打一遍。
     */
    const posted: unknown[] = [];
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string; body?: unknown }) => {
      if (path === "/pm-designs") {
        return { items: [project({ chat: [{ role: "user", text: "画一个记账 App", at: new Date().toISOString() }] })] };
      }
      if (path === "/pm-designs/p1/chat" && opts?.method === "POST") {
        posted.push(opts.body);
        return { project: project({ chat: [] }), reply: { text: "好", applied: [], suggestions: [], source: "model" } };
      }
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    expect(screen.getByTestId("design-detail-turn-at-0").textContent).toContain("刚刚");
    fireEvent.click(screen.getByTestId("design-detail-resend-0"));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect((posted[0] as { text: string }).text).toBe("画一个记账 App");
  });

  it("超过字数上限在**发送之前**就说，并且按钮发不出去", async () => {
    /*
     * ⭐ 反证锚点：去掉计数那段、或不禁用发送 ⇒ 这条红。
     * 上限在契约里（`DESIGN_TEXT_MAX_CHARS`），此前界面上一次都没出现过：
     * 粘一段长需求进来，按下发送才被服务端拒掉，而那时已经等了一次往返。
     */
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/pm-designs") return { items: [project()] };
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    const max = designWorkbench.DESIGN_TEXT_MAX_CHARS;
    expect(screen.queryByTestId("design-detail-input-count")).toBeNull(); // 平时不占地方
    fireEvent.change(screen.getByTestId("design-detail-input"), { target: { value: "字".repeat(max + 5) } });
    const count = screen.getByTestId("design-detail-input-count");
    expect(count.textContent).toContain("超了 5 个字");
    expect((screen.getByTestId("design-detail-send") as HTMLButtonElement).disabled).toBe(true);
  });

  it("画布还空着时，输入框问的是「你想做个什么」而不是「你要改什么」", async () => {
    // ⭐ 反证锚点：把 placeholder 改回单一文案 ⇒ 这条红。
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/pm-designs") return { items: [project({ prototype: [], frames: [] })] };
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    expect(screen.getByTestId("design-detail-input").getAttribute("placeholder")).toContain("你想做个什么");
  });
});

describe("迭代 31：拖进来的图，收没收下要说清楚", () => {
  beforeEach(() => {
    apiRequest.mockReset();
    // jsdom 没有 object URL；缩略图只要一个占位字符串就够，这条测的不是图本身。
    Object.defineProperty(URL, "createObjectURL", { value: () => "blob:x", configurable: true });
    Object.defineProperty(URL, "revokeObjectURL", { value: () => undefined, configurable: true });
  });

  const img = (name: string) => new File([new Uint8Array([1, 2, 3])], name, { type: "image/png" });
  const pdf = () => new File([new Uint8Array([1])], "需求.pdf", { type: "application/pdf" });

  const openNewDialog = async () => {
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/pm-designs") return { items: [] };
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignWorkbenchHome state="default" />);
    await screen.findByTestId("empty");
    fireEvent.click(screen.getByTestId("workbench-new"));
    return screen.findByTestId("ref-image-dropzone");
  };

  const drop = (el: HTMLElement, files: File[]) => {
    fireEvent.drop(el, { dataTransfer: { files, items: [], types: ["Files"] } });
  };

  it("一次拖进来超过上限 ⇒ 说清只收下了几张，而不是悄悄丢掉", async () => {
    /*
     * ⭐ 反证锚点：把 add() 改回 `incoming.slice(0, room)` 且不提示 ⇒ 这条红。
     * 用户手里那张图正是他这次最想让 AI 看的东西，丢了却不说，他不会发现。
     */
    const picker = await openNewDialog();
    drop(picker, [img("a.png"), img("b.png"), img("c.png"), img("d.png"), img("e.png")]);
    const note = await screen.findByTestId("ref-image-picker-note");
    expect(note.textContent).toContain("只收下了");
    expect(note.textContent).toContain("没加进来");
  });

  it("拖进来的不是图片 ⇒ 说一句，而不是「拖了一下什么也没发生」", async () => {
    // ⭐ 反证锚点：把非图片过滤放回调用点静默 filter ⇒ 这条红。
    const picker = await openNewDialog();
    drop(picker, [pdf()]);
    expect((await screen.findByTestId("ref-image-picker-note")).textContent).toContain("只收图片");
  });

  it("去掉一张之后，上一条提示跟着消失——不留一句已经不成立的话在屏上", async () => {
    /*
     * ⭐ 反证锚点：删掉移除按钮里的 `setNote(null)` ⇒ 这条红。
     * 「只收下了 3 张，另外 2 张没加进来」在用户删掉一张之后就不再成立；
     * 留着它，下一次他会以为刚才那两张又被收进来了。静态痕迹不能当现状用。
     */
    const picker = await openNewDialog();
    drop(picker, [img("a.png"), img("b.png"), img("c.png"), img("d.png"), img("e.png")]);
    expect((await screen.findByTestId("ref-image-picker-note")).textContent).toContain("只收下了");
    fireEvent.click(screen.getByTestId("ref-image-remove-0"));
    await waitFor(() =>
      expect(screen.getByTestId("ref-image-picker-note").textContent).not.toContain("只收下了"),
    );
  });

  it("上传失败时，不是图的问题就别怪图——断网说断网，不说「换一张试试」", () => {
    /*
     * ⭐ 反证锚点：把兜底改回「这张图没能上传，换一张试试。」⇒ 这条红。
     * 用户会照着那句话换十张图，而每一张都会以同样的方式失败。
     */
    expect(refImageRejectText(new ApiError(400, "REF_IMAGE_REJECTED", { rejectReason: "SIZE" }))).toContain("太大");
    const offline = refImageRejectText(new TypeError("Failed to fetch"));
    expect(offline).toContain("网络");
    expect(offline).not.toContain("换一张");
  });

  it("单张大小上限是契约常量算出来的，不是手打在文案里的 4MB", () => {
    // ⭐ 反证锚点：把文案改回写死的 "4MB" 而常量改成别的值 ⇒ 这条红。
    const mb = Math.round(designWorkbench.PROTOTYPE_REF_IMAGE_MAX_BYTES / (1024 * 1024));
    expect(refImageRejectText(new ApiError(400, "REF_IMAGE_REJECTED", { rejectReason: "SIZE" }))).toContain(`${mb}MB`);
  });
});

describe("迭代 32：画板上的手感——别把用户调好的视图冲掉，别让图标自己猜", () => {
  beforeEach(() => { apiRequest.mockReset(); });

  const tree = (t: string) => ({ type: "text" as const, id: `n-${t}`, props: { content: t } });

  const openBoard = async (frames: readonly string[]) => {
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/pm-designs") {
        return { items: [project({ frames: [...frames], prototype: frames.map(tree) })] };
      }
      throw new Error(`unexpected ${path}`);
    });
    const view = render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    fireEvent.click(screen.getByTestId("design-detail-view-board"));
    await screen.findByTestId("design-detail-board");
    return view;
  };

  it("用户手动缩放过之后，AI 又画出一页 ⇒ 视图不被冲回「适应」", () => {
    /*
     * ⭐ 反证锚点：把 `if (!touched.current)` 从页数那条 effect 上去掉 ⇒ 这条红。
     * 迭代 26 已经给窗口尺寸变化立过这条规矩（他自己挑的比例不能被冲掉），
     * 而页数变化这条路一直没跟上：放大盯着改，第 3 页画出来的那一刻比例全没了。
     * 这条直接测 `PrototypeBoard`——页数变化要在**同一个实例**上发生，
     * 套在详情页上重渲染会连组件一起换掉，`touched` 跟着归零，就测不到这件事了。
     */
    // `links` / `prototype` 必须是稳定引用：组件里 `measure` 依赖它们，
    // 每次渲染新建一个数组会让布局 effect 每帧重跑（真实调用点传的都是稳定值）。
    const noLinks: readonly (readonly never[])[] = [];
    const trees = [tree("一"), tree("二"), tree("三")];
    const board = (n: number) => (
      <PrototypeBoard
        links={noLinks}
        frames={["一", "二", "三"].slice(0, n)}
        prototype={trees.slice(0, n)}
        activeFrame={0}
        onFocusFrame={() => undefined}
        selectedId={null}
        onSelect={() => undefined}
        device={DEVICE_PRESETS[0]!}
      />
    );
    const { rerender } = render(board(2));
    fireEvent.click(screen.getByTestId("design-detail-zoom-in"));
    const after = screen.getByTestId("design-detail-zoom-level").textContent;
    rerender(board(3));
    expect(screen.getByTestId("design-detail-zoom-level").textContent).toBe(after);
  });

  it("缩放到头就把按钮禁用，而不是让人一直点一个不动的东西", async () => {
    // ⭐ 反证锚点：去掉 disabled ⇒ 这条红。
    await openBoard(["一"]);
    const zin = () => screen.getByTestId("design-detail-zoom-in") as HTMLButtonElement;
    for (let i = 0; i < 30 && !zin().disabled; i += 1) fireEvent.click(zin());
    expect(zin().disabled).toBe(true);
    expect(screen.getByTestId("design-detail-zoom-level").textContent).toBe("250%"); // 上限 MAX
    const zout = () => screen.getByTestId("design-detail-zoom-out") as HTMLButtonElement;
    for (let i = 0; i < 30 && !zout().disabled; i += 1) fireEvent.click(zout());
    expect(zout().disabled).toBe(true);
  });

  it("工具条每颗按钮都说得出自己是什么、快捷键是哪个", async () => {
    // ⭐ 反证锚点：去掉 title ⇒ 这条红。图标按钮只有 aria-label，用鼠标的人一个字都看不到。
    await openBoard(["一"]);
    expect(screen.getByTestId("design-detail-zoom-in").getAttribute("title")).toContain("＝");
    expect(screen.getByTestId("design-detail-zoom-out").getAttribute("title")).toContain("−");
    expect(screen.getByTestId("design-detail-zoom-fit").getAttribute("title")).toContain("方向键");
  });

  it("点百分比回到 100%——所有人都会先去点那个数字", async () => {
    // ⭐ 反证锚点：把百分比改回 <span> ⇒ 这条红。
    await openBoard(["一"]);
    fireEvent.click(screen.getByTestId("design-detail-zoom-in"));
    expect(screen.getByTestId("design-detail-zoom-level").textContent).not.toBe("100%");
    fireEvent.click(screen.getByTestId("design-detail-zoom-level"));
    expect(screen.getByTestId("design-detail-zoom-level").textContent).toBe("100%");
  });

  it("方向键能平移画板——聚焦之后不必回去摸鼠标", async () => {
    // ⭐ 反证锚点：去掉方向键分支 ⇒ 这条红。
    await openBoard(["一", "二"]);
    const board = screen.getByTestId("design-detail-board");
    const before = screen.getByTestId("design-detail-board-stage").getAttribute("style");
    fireEvent.keyDown(board, { key: "ArrowRight" });
    expect(screen.getByTestId("design-detail-board-stage").getAttribute("style")).not.toBe(before);
  });

  it("图层那一栏说的是「页面结构」和有几块，不是行话", async () => {
    // ⭐ 反证锚点：改回「图层」⇒ 这条红。
    await openBoard(["一"]);
    fireEvent.click(screen.getByTestId("design-detail-view-single"));
    fireEvent.click(screen.getByTestId("design-detail-side-toggle"));
    const title = await screen.findByTestId("design-layers-title");
    expect(title.textContent).toContain("页面结构");
    expect(title.textContent).toMatch(/\d+ 块/);
  });
});

describe("迭代 33：同一件事，在这几屏上不许说四种话", () => {
  beforeEach(() => { apiRequest.mockReset(); });

  it("工作台首页加载失败 ⇒ 说人话，不端 reasonCode，也不把异常对象倒到屏上", async () => {
    /*
     * ⭐ 反证锚点：把 `workbench-screen.tsx` 里那份本地 describeFailure 放回去 ⇒ 这条红。
     * 迭代 27 只把**详情页**那一份换成了人话表，而首页、草稿、收件箱各抄着一份旧的——
     * 偏偏这三屏才是第一眼看到的地方。
     */
    apiRequest.mockImplementation(async () => { throw new ApiError(500, "PROJECT_NOT_FOUND", {}); });
    render(<DesignWorkbenchHome state="default" />);
    const box = await screen.findByTestId("dep-failed");
    expect(box.textContent).not.toContain("PROJECT_NOT_FOUND");
    expect(box.textContent).not.toContain("http_500");
    expect(box.textContent).toContain("这个设计项目找不到了"); // 走的是单源那张「码 → 人话」表
  });

  it("首页遇到不认识的异常也不把 String(err) 倒上屏", async () => {
    // ⭐ 反证锚点：把兜底改回 `return String(err)` ⇒ 这条红（屏上会出现一段英文栈）。
    apiRequest.mockImplementation(async () => { throw new Error("boom at Object.<anonymous> (/app/x.js:1:1)"); });
    render(<DesignWorkbenchHome state="default" />);
    const box = await screen.findByTestId("dep-failed");
    expect(box.textContent).not.toContain("boom");
    expect(box.textContent).toContain("稍后再试");
  });

  it("三种模板的中文名只有一份——首页下拉与详情页状态栏读的是同一张表", () => {
    /*
     * ⭐ 反证锚点：在任一屏里另写一份 `{ mobile: …, ui: …, wireframe: … }` ⇒
     * 这条测不到，但 `lint-user-facing-error-text` 之外还有这条断言钉住"两边一致"：
     * 改其中一处而不改另一处，下面的相等就不成立。
     */
    // 键集合恰好是契约闭集：多一个少一个都说明有人在别处又攒了一份。
    expect(Object.keys(PROJECT_TEMPLATE_LABEL).sort()).toEqual([...designWorkbench.ProjectTemplate.options].sort());
    for (const t of designWorkbench.ProjectTemplate.options) {
      expect(PROJECT_TEMPLATE_LABEL[t], `模板 ${t} 没有中文名`).toBeTruthy();
    }
  });
});

describe("迭代 35：反馈束的错误码也有人话（闭集穷举）", () => {
  it("每一个 FeedbackError 都说得出一句话，且那句话不是码本身", () => {
    /*
     * ⭐ 反证锚点：契约新增一个 FeedbackError 而这张表没跟上 ⇒ TS 当场编译不过
     * （Record 穷举）；真绕过去让它落到运行期，这条也会红。
     *
     * 为什么要单独穷举一张：把提反馈那个框并进单源时才发现，并进来只挡住了「码上屏」，
     * 反馈自己的那些码一律落到泛泛的兜底（「出了点问题」）——而提反馈的人最需要知道的
     * 恰恰是具体那件事（草稿还在不在、该重试还是该找人）。
     */
    /*
     * ⚠ 判据是「**不等于同一个 HTTP 状态的兜底句**」——不是"非空"也不是"不含码"。
     *   第一版这条断言写成了 `not.toBe("出了点问题…")`，而 `ApiError(400, …)` 的兜底
     *   其实是 httpText(400) 的那句，于是把表整张删掉它照样绿：**一条没有判别力的断言**。
     *   实测发现后改成下面这样（把表删掉当场红）。
     */
    const fallback400 = describeFailure(new ApiError(400, "一个根本不存在的码", {}));
    for (const code of feedbackLoop.FeedbackError.options) {
      const text = describeFailure(new ApiError(400, code, {}));
      expect(text, `${code} 的"人话"就是那个码本身`).not.toContain(code);
      expect(text, `${code} 落回了 400 的泛泛兜底，等于没有自己的话`).not.toBe(fallback400);
    }
  });
});

describe("迭代 36：收件箱列表——键盘走不到的按钮、同一列两种时间", () => {
  it("快捷动作那一格不再是键盘的死结：行被聚焦时它就显示出来", async () => {
    /*
     * ⭐ 反证锚点：去掉 `group-focus:visible` ⇒ 这条红。
     *
     * 容器是 `invisible`（`visibility: hidden`），而 CSS 规定 visibility:hidden 的子树
     * **不可聚焦**——于是 `group-focus-within:visible` 是个死结：要先聚焦进去才显示，
     * 不显示又聚焦不进去。结果是转入开发 / 不做 / 归档这几个分诊台的主要动作，
     * 对只用键盘的人完全不存在。行自己是 tabIndex=0，所以用 `group-focus`。
     */
    mockInbox([feedbackItem()]);
    render(<DesignLoopInboxScreen state="default" />);
    await screen.findByTestId("inbox-card-B-1");
    fireEvent.click(screen.getByTestId("inbox-view-list"));
    const menuBox = (await screen.findByTestId("inbox-row-menu-B-1")).parentElement!;
    expect(menuBox.className).toContain("group-focus:visible");
    expect(menuBox.className).toContain("invisible"); // 鼠标用户那一侧的行为没变
  });

  it("同一列里不再是两种时间——普通反馈也说「多久以前」", async () => {
    /*
     * ⭐ 反证锚点：把普通条目改回 `toLocaleDateString("zh-CN")` ⇒ 这条红。
     * 异常条目走 formatRelative（「3 分钟前」），普通反馈却是「2026/9/4」，并排放着，
     * 后者既读不出新旧、也和前者对不上。
     */
    mockInbox([feedbackItem({ createdAt: new Date().toISOString() })]);
    render(<DesignLoopInboxScreen state="default" />);
    await screen.findByTestId("inbox-card-B-1");
    fireEvent.click(screen.getByTestId("inbox-view-list"));
    const row = await screen.findByTestId("inbox-row-B-1");
    expect(row.textContent).toContain("刚刚");
  });

  it("状态档筛空 ⇒ 说清是哪一档筛的，并给一个能点的「看全部」", async () => {
    // ⭐ 反证锚点：把空态改回「没有符合当前筛选的条目。」⇒ 这条红。
    mockInbox([feedbackItem({ stage: "backlog" })]);
    render(<DesignLoopInboxScreen state="default" />);
    await screen.findByTestId("inbox-card-B-1");
    fireEvent.click(screen.getByTestId("inbox-view-list"));
    fireEvent.click(screen.getByTestId("inbox-status-done"));
    const box = await screen.findByTestId("inbox-list-empty-box");
    expect(box.textContent).toContain("这一档里没有条目");
    fireEvent.click(screen.getByTestId("inbox-list-empty-clear"));
    expect(await screen.findByTestId("inbox-row-B-1")).toBeTruthy();
  });
});

/* ────── UIUX 第 16 轮：「从对话导入」——等待要说出来，改过的字不许静默丢 ────── */

/**
 * 这一组断的都是**这个弹窗自己**的行为，所以直接渲染它，不经过详情页：
 * 上面 V58 那一组已经断过「不确认不写」，这里断的是他在这三步里会不会被弄丢。
 *
 *   ① 列表读失败 ≠ 你一条对话都没有
 *   ② 点下去到摘要回来的那几秒，要在他点的那一行上说话
 *   ③ 改过的那段背景，关窗/换一条之前先问一声
 *   ④ 换一条对话不该是「整个关掉重开」
 *   ⑤ 行上的时间是人话，不是 `2026-09-08`
 */
describe("UIUX 16：从对话导入的三步里，别把人弄丢", () => {
  const card = (over: Partial<{ id: string; title: string; lastActivityAt: string }> = {}) => ({
    id: over.id ?? "th-1",
    title: over.title ?? "会员下单那条线",
    subtitle: "",
    badges: [],
    status: "done" as const,
    artifactCount: 0,
    lastActivityAt: over.lastActivityAt ?? new Date(Date.now() - 5 * 60_000).toISOString(),
    visibilityScope: "plenary" as const,
    pinned: false,
  });

  const imported = {
    threadId: "th-1", title: "会员下单那条线", messageCount: 3, at: "2026-09-08T03:00:00.000Z",
  };

  const renderDialog = (onClose = vi.fn(), reactStrictMode = false) => {
    const onImported = vi.fn();
    render(<ImportThreadDialog projectId="p1" onClose={onClose} onImported={onImported} />, { reactStrictMode });
    return { onClose, onImported };
  };

  it("列表读失败 ⇒ 说的是「没读到」而不是「你没有对话」，重试真的再读一次", async () => {
    let attempt = 0;
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/chat/threads") {
        attempt += 1;
        if (attempt === 1) throw new ApiError(500, "boom", {});
        return { groups: [{ label: "今天", cards: [card()] }], capabilities: [], nextCursor: null };
      }
      throw new Error(`unexpected ${path}`);
    });
    renderDialog();

    // ⭐ 反证锚点：把 catch 里改回只 `setThreads([])`（失败与空合流）⇒ 这两条红。
    await screen.findByTestId("import-thread-load-failed");
    expect(screen.queryByTestId("import-thread-empty")).toBeNull();

    fireEvent.click(screen.getByTestId("import-thread-retry"));
    expect(await screen.findByTestId("import-thread-item-th-1")).toBeTruthy();
    expect(attempt).toBe(2);
    expect(screen.queryByTestId("import-thread-load-failed")).toBeNull();
  });

  it("行上的时间是人话（5 分钟前的对话说「5 分钟前」，不是一串日期）", async () => {
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/chat/threads") return { groups: [{ label: "今天", cards: [card()] }], capabilities: [], nextCursor: null };
      throw new Error(`unexpected ${path}`);
    });
    renderDialog();
    const row = await screen.findByTestId("import-thread-item-th-1");
    // ⭐ 反证锚点：改回 `t.lastActivityAt.slice(0, 10)` ⇒ 这两条红。
    expect(row.textContent).toContain("5 分钟前");
    expect(row.textContent).not.toContain(new Date().toISOString().slice(0, 10));
  });

  it("点下去到摘要回来的那几秒，在他点的那一行上说「正在读」", async () => {
    let release: ((v: unknown) => void) | null = null;
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/chat/threads") return { groups: [{ label: "今天", cards: [card()] }], capabilities: [], nextCursor: null };
      if (path === "/pm-designs/p1/import-thread") {
        return new Promise((res) => {
          release = res;
        });
      }
      throw new Error(`unexpected ${path}`);
    });
    renderDialog(undefined, true);
    fireEvent.click(await screen.findByTestId("import-thread-item-th-1"));

    // ⭐ 反证锚点：去掉 `pendingId` 那两个分支（只剩整列变灰）⇒ 这两条红。
    const note = await screen.findByTestId("import-thread-picking");
    expect(note.textContent).toContain("正在读这条对话");
    expect(screen.getByTestId("import-thread-item-th-1").getAttribute("aria-busy")).toBe("true");

    await act(async () => {
      release?.({ project: { id: "p1" }, imported, summary: "服务端摘出来的背景", criteria: [], truncated: false });
    });
    await screen.findByTestId("import-thread-preview");
    expect(screen.queryByTestId("import-thread-picking")).toBeNull();
  });

  const stubPreview = (criteria: readonly string[] = []) => {
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string; body?: Record<string, unknown> }) => {
      if (path === "/chat/threads") return { groups: [{ label: "今天", cards: [card()] }], capabilities: [], nextCursor: null };
      if (path === "/pm-designs/p1/import-thread" && opts?.method === "POST") {
        const problem = opts.body?.problem;
        return {
          project: { id: "p1" },
          imported,
          summary: problem === undefined ? "服务端摘出来的背景" : String(problem),
          criteria,
          truncated: false,
        };
      }
      throw new Error(`unexpected ${path}`);
    });
  };

  const intoPreview = async () => {
    fireEvent.click(await screen.findByTestId("import-thread-item-th-1"));
    return (await screen.findByTestId("import-thread-preview")) as HTMLTextAreaElement;
  };

  it("改过之后点取消 ⇒ 不直接关，先问；「继续编辑」之后改的字还在", async () => {
    stubPreview();
    const { onClose } = renderDialog();
    const preview = await intoPreview();
    fireEvent.change(preview, { target: { value: "我自己敲的那一整段背景" } });

    fireEvent.click(screen.getByTestId("import-thread-cancel"));
    // ⭐ 反证锚点：把「取消」接回裸 `onClose` ⇒ 这两条红（弹窗当场关掉，那段字没了）。
    expect(onClose).not.toHaveBeenCalled();
    await screen.findByTestId("import-thread-discard-confirm");

    fireEvent.click(screen.getByTestId("import-thread-discard-keep"));
    expect((screen.getByTestId("import-thread-preview") as HTMLTextAreaElement).value).toBe("我自己敲的那一整段背景");

    fireEvent.click(screen.getByTestId("import-thread-cancel"));
    fireEvent.click(await screen.findByTestId("import-thread-discard-confirm-yes"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("没改过点取消 ⇒ 直接关，不多问一句", async () => {
    stubPreview();
    const { onClose } = renderDialog();
    await intoPreview();
    fireEvent.click(screen.getByTestId("import-thread-cancel"));
    // ⭐ 反证锚点：把拦截写成「预览阶段一律问」⇒ 这两条红。
    expect(screen.queryByTestId("import-thread-discard-confirm")).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("选错一条 ⇒ 「重新选一条」回到列表，不用整个关掉重开（列表也不重读）", async () => {
    stubPreview();
    renderDialog();
    await intoPreview();
    fireEvent.click(screen.getByTestId("import-thread-back"));

    // ⭐ 反证锚点：去掉「重新选一条」这个出口 ⇒ 这条红。
    expect(await screen.findByTestId("import-thread-item-th-1")).toBeTruthy();
    expect(screen.queryByTestId("import-thread-preview")).toBeNull();
    // 回上一步不是重开：列表只读过一次。
    expect(apiRequest.mock.calls.filter((c) => c[0] === "/chat/threads")).toHaveLength(1);
  });

  it("改过之后点「重新选一条」 ⇒ 也先问；确认后回到列表而不是关掉弹窗", async () => {
    stubPreview();
    const { onClose } = renderDialog();
    const preview = await intoPreview();
    fireEvent.change(preview, { target: { value: "改过的背景" } });
    fireEvent.click(screen.getByTestId("import-thread-back"));

    const box = await screen.findByTestId("import-thread-discard-confirm");
    // ⭐ 反证锚点：把确认框的出口写死成 `onClose` ⇒ 后两条红（点完弹窗没了，回不到列表）。
    expect(box.textContent).toContain("换一条对话");
    fireEvent.click(screen.getByTestId("import-thread-discard-confirm-yes"));
    expect(await screen.findByTestId("import-thread-item-th-1")).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("把预览清空 ⇒ 说清为什么「导入为背景」点不动", async () => {
    stubPreview();
    renderDialog();
    const preview = await intoPreview();
    fireEvent.change(preview, { target: { value: "   " } });

    // ⭐ 反证锚点：去掉这句提示（只留一个灰按钮）⇒ 这条红。
    expect((await screen.findByTestId("import-thread-blank-hint")).textContent).toContain("这段是空的");
    expect((screen.getByTestId("import-thread-confirm") as HTMLButtonElement).disabled).toBe(true);
  });

  it("翻页失败之后再翻成功 ⇒ 上一次那句报错不再压在结果上面", async () => {
    let page = 0;
    apiRequest.mockImplementation(async (path: string, opts?: { query?: Record<string, unknown> }) => {
      if (path !== "/chat/threads") throw new Error(`unexpected ${path}`);
      if (opts?.query?.cursor === undefined) {
        return { groups: [{ label: "今天", cards: [card()] }], capabilities: [], nextCursor: "c1" };
      }
      page += 1;
      if (page === 1) throw new ApiError(500, "boom", {});
      return { groups: [{ label: "更早", cards: [card({ id: "th-2", title: "第二页那条" })] }], capabilities: [], nextCursor: null };
    });
    renderDialog();
    fireEvent.click(await screen.findByTestId("import-thread-load-more"));
    await screen.findByTestId("import-thread-error");

    fireEvent.click(screen.getByTestId("import-thread-load-more"));
    expect(await screen.findByTestId("import-thread-item-th-2")).toBeTruthy();
    // ⭐ 反证锚点：去掉 `loadMore` 开头那句 `setError(null)` ⇒ 这条红。
    expect(screen.queryByTestId("import-thread-error")).toBeNull();
  });

  it("走到「确认」这一步 ⇒ 读屏念的也是「确认要导入的背景」", async () => {
    stubPreview();
    renderDialog();
    // 第一步：屏上写什么，读屏就念什么。
    expect(screen.getByRole("dialog").getAttribute("aria-label")).toBeNull();
    await waitFor(() => expect(screen.getByRole("dialog", { name: "从对话导入" })).toBeTruthy());

    await intoPreview();
    // ⭐ 反证锚点：把 `aria-labelledby` 改回写死的 `aria-label="从对话导入"` ⇒ 这条红。
    expect(screen.getByRole("dialog", { name: "确认要导入的背景" })).toBeTruthy();
  });
});

/* ────── UIUX 第 17 轮：导出菜单——两条静默的路、一句没人解释的灰、一个走不了的键盘 ────── */

describe("UIUX 17：导出菜单剩下的那几处", () => {
  beforeEach(() => { apiRequest.mockReset(); });

  const tree = { type: "text" as const, id: "n1", props: { content: "你好" } };
  const openMenu = async (over: Partial<{ frames: string[]; prototype: unknown[] }> = {}) => {
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/pm-designs") {
        return { items: [project({ frames: over.frames ?? ["聊天"], prototype: (over.prototype ?? [tree]) as never })] };
      }
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    await screen.findByTestId("design-detail");
    await clickMore("design-detail-export");
    return screen.findByTestId("design-detail-export-menu");
  };

  it("下载设计文档时抛了 ⇒ 说一句人话，菜单不关（迭代 29 只补了四条路，这两条留在原地）", async () => {
    Object.defineProperty(URL, "createObjectURL", {
      value: () => { throw new Error("createObjectURL is not available"); },
      configurable: true,
    });
    await openMenu();
    fireEvent.click(screen.getByTestId("design-detail-export-doc"));
    // ⭐ 反证锚点：去掉 doc() 的 try/catch ⇒ 这条红（异常直接抛出，屏上什么都没有）。
    const err = await screen.findByTestId("design-detail-export-error");
    expect(err.textContent).toContain("没能导出设计文档");
    expect(err.textContent).not.toContain("createObjectURL is not available");
    expect(screen.getByTestId("design-detail-export-menu")).toBeTruthy();
  });

  it("下载原型规格时抛了 ⇒ 同样说话", async () => {
    Object.defineProperty(URL, "createObjectURL", {
      value: () => { throw new Error("boom"); },
      configurable: true,
    });
    await openMenu();
    fireEvent.click(screen.getByTestId("design-detail-export-json"));
    // ⭐ 反证锚点：去掉 json() 的 try/catch ⇒ 这条红。
    expect((await screen.findByTestId("design-detail-export-error")).textContent).toContain("没能导出原型规格");
  });

  it("还没画出来时，三项一起灰掉要说明为什么", async () => {
    await openMenu({ prototype: [] });
    // ⭐ 反证锚点：去掉那句说明 ⇒ 这条红（三个灰按钮，没有一个字解释）。
    const why = await screen.findByTestId("design-detail-export-nothing");
    expect(why.textContent).toContain("还没有画出来的页");
    expect((screen.getByTestId("design-detail-export-png") as HTMLButtonElement).disabled).toBe(true);
    // 画出来之后这句话不该还在
    cleanup();
    await openMenu();
    expect(screen.queryByTestId("design-detail-export-nothing")).toBeNull();
  });

  it("role=menu 就得能用上下键走——原来只有 Esc，Tab 会走出这个浮层", async () => {
    await openMenu();
    const items = () => Array.from(document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])'));
    fireEvent.keyDown(document, { key: "ArrowDown" });
    // ⭐ 反证锚点：把 onKey 改回只认 Escape ⇒ 下面四条红。
    expect(document.activeElement).toBe(items()[0]);
    fireEvent.keyDown(document, { key: "ArrowDown" });
    expect(document.activeElement).toBe(items()[1]);
    fireEvent.keyDown(document, { key: "ArrowUp" });
    expect(document.activeElement).toBe(items()[0]);
    // 上边界回环到最后一项，不是卡住
    fireEvent.keyDown(document, { key: "ArrowUp" });
    expect(document.activeElement).toBe(items()[items().length - 1]);
    fireEvent.keyDown(document, { key: "Home" });
    expect(document.activeElement).toBe(items()[0]);
  });

  it("禁用项被跳过——停在一个点不动的项上等于卡住", async () => {
    // 还没画出来时菜单里是：文档、规格、[截图]、[原型]、[打印]、复制——中间三项是灰的。
    await openMenu({ prototype: [] });
    fireEvent.keyDown(document, { key: "ArrowDown" });
    fireEvent.keyDown(document, { key: "ArrowDown" });
    fireEvent.keyDown(document, { key: "ArrowDown" });
    const at = document.activeElement as HTMLButtonElement;
    // ⭐ 反证锚点：把选择器里的 `:not([disabled])` 去掉 ⇒ 这两条红（焦点停在灰掉的「截图」上，
    // 再按一下还在灰的里面打转——键盘走到这里等于卡住）。
    expect(at.disabled).toBe(false);
    expect(at.getAttribute("data-testid")).toBe("design-detail-export-copy");
  });

  it("导出的 PNG 文件名浏览器留得住，而且中文页名转成拼音（以前退成 `download`）", async () => {
    const create = vi.fn(() => "blob:png");
    Object.defineProperty(URL, "createObjectURL", { value: create, configurable: true });
    Object.defineProperty(URL, "revokeObjectURL", { value: vi.fn(), configurable: true });
    const names: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      names.push(this.download);
    });
    html2canvasMock.mockImplementation(async () => ({ toBlob: (cb) => cb(new Blob(["png"], { type: "image/png" })) }));
    try {
      await openMenu({ frames: ["首页"] });
      fireEvent.click(screen.getByTestId("design-detail-export-png"));
      await waitFor(() => expect(names).toHaveLength(1));
      // ⭐ 反证锚点：把文件名改回 `${project.name}-${frames[frame]}.png` ⇒ 这条红。
      expect(names[0]).toMatch(/^[\x20-\x7e]+$/);
      // 2026-09-23 人类裁决：中文名转拼音，不再整名退成兜底——「深化 B-3」/「首页」都留得住。
      expect(names[0]).toBe("shen-hua-B-3-shou-ye.png");
    } finally {
      click.mockRestore();
    }
  });
});

/* ────── UIUX 第 18 轮：工作台首页——删之前问一句，填过的字别丢 ────── */

describe("UIUX 18：工作台首页与新建弹窗", () => {
  beforeEach(() => { apiRequest.mockReset(); });

  const listOnly = (items: unknown[] = [project()]) => {
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string }) => {
      if (path === "/pm-designs" && (opts?.method ?? "GET") === "GET") return { items };
      throw new Error(`unexpected ${path} ${String(opts?.method)}`);
    });
  };

  it("删除项目先问一句：不点确认，一个 DELETE 都不发", async () => {
    listOnly();
    render(<DesignWorkbenchHome state="default" />);
    await screen.findByTestId("project-card-p1");
    await clickCardMenu("p1", "project-delete-p1");

    // ⭐ 反证锚点：把卡片的 onDelete 接回裸 handleDelete ⇒ 这三条红（一次误点，项目就没了）。
    const box = await screen.findByTestId("workbench-delete-confirm");
    expect(box.textContent).toContain("删了找不回来");
    expect(apiRequest.mock.calls.filter((c) => (c[1] as { method?: string } | undefined)?.method === "DELETE")).toHaveLength(0);
    expect(screen.getByTestId("project-card-p1")).toBeTruthy();

    fireEvent.click(screen.getByTestId("workbench-delete-cancel"));
    await waitFor(() => expect(screen.queryByTestId("workbench-delete-confirm")).toBeNull());
    expect(screen.getByTestId("project-card-p1")).toBeTruthy();
  });

  it("卡片上的时间是人话，不是 2026/9/23", async () => {
    listOnly([project({ updatedAt: new Date(Date.now() - 3 * 60_000).toISOString() })]);
    render(<DesignWorkbenchHome state="default" />);
    const card = await screen.findByTestId("project-card-p1");
    // ⭐ 反证锚点：改回 `toLocaleDateString("zh-CN")` ⇒ 这两条红。
    expect(card.textContent).toContain("3 分钟前");
    expect(card.textContent).not.toContain(new Date().toLocaleDateString("zh-CN"));
  });

  it("删除失败的提示不再 3 秒自己消失，由用户点掉", async () => {
    vi.useFakeTimers();
    try {
      apiRequest.mockImplementation(async (path: string, opts?: { method?: string }) => {
        if (path === "/pm-designs" && (opts?.method ?? "GET") === "GET") return { items: [project()] };
        if (opts?.method === "DELETE") throw new ApiError(500, "boom", {});
        throw new Error(`unexpected ${path}`);
      });
      render(<DesignWorkbenchHome state="default" />);
      await act(async () => { await vi.advanceTimersByTimeAsync(10); });
      await clickCardMenu("p1", "project-delete-p1");
      fireEvent.click(screen.getByTestId("workbench-delete-yes"));
      await act(async () => { await vi.advanceTimersByTimeAsync(10); });
      expect(screen.getByTestId("workbench-action-error").textContent).toContain("没能删除这个项目");

      // ⭐ 反证锚点：把三处 `setTimeout(() => setActionError(null), 3000)` 加回来 ⇒ 这条红。
      await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
      expect(screen.getByTestId("workbench-action-error")).toBeTruthy();

      fireEvent.click(screen.getByTestId("workbench-action-error-dismiss"));
      expect(screen.queryByTestId("workbench-action-error")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("搜索时列表不整屏换成骨架——已有结果留在屏上，只说一句「正在筛」", async () => {
    let release: (() => void) | null = null;
    let calls = 0;
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string; query?: Record<string, unknown> }) => {
      if (path === "/pm-designs" && (opts?.method ?? "GET") === "GET") {
        calls += 1;
        if (calls === 1) return { items: [project()] };
        await new Promise<void>((res) => { release = res; });
        return { items: [] };
      }
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignWorkbenchHome state="default" />);
    await screen.findByTestId("project-card-p1");
    fireEvent.change(screen.getByTestId("workbench-search"), { target: { value: "会员" } });
    await waitFor(() => expect(calls).toBe(2));

    // ⭐ 反证锚点：把 reload 开头改回无条件 `setLoad({ kind: "loading" })` ⇒ 这三条红
    //   （打字的人看到自己的项目一闪没了又回来）。
    expect(screen.getByTestId("project-card-p1")).toBeTruthy();
    expect(screen.queryByTestId("loading")).toBeNull();
    expect(screen.getByTestId("workbench-refreshing")).toBeTruthy();
    await act(async () => { release?.(); });
  });

  it("搜索框有一个清空的入口", async () => {
    listOnly();
    render(<DesignWorkbenchHome state="default" />);
    await screen.findByTestId("project-card-p1");
    expect(screen.queryByTestId("workbench-search-clear")).toBeNull(); // 空的时候不占地方
    fireEvent.change(screen.getByTestId("workbench-search"), { target: { value: "会员" } });
    // ⭐ 反证锚点：去掉那个清空按钮 ⇒ 这两条红。
    fireEvent.click(await screen.findByTestId("workbench-search-clear"));
    expect((screen.getByTestId("workbench-search") as HTMLInputElement).value).toBe("");
  });

  it("删除/编辑按钮的读屏名字带上是哪个项目", async () => {
    listOnly([project({ name: "会员下单" })]);
    render(<DesignWorkbenchHome state="default" />);
    await screen.findByTestId("project-card-p1");
    // ⭐ 反证锚点：改回写死的「更多操作」⇒ 这条红（读屏听到的每一张卡都一样）。
    // design-delta `novice-workbench-list`：编辑 / 删除收进了「⋯」，项目名由这颗按钮带上。
    expect(screen.getByTestId("project-more-p1").getAttribute("aria-label")).toBe("「会员下单」的更多操作");
    fireEvent.pointerDown(screen.getByTestId("project-more-p1"), { button: 0, ctrlKey: false });
    expect(screen.getByTestId("project-delete-p1")).toHaveTextContent("删除这个设计");
    expect(screen.getByTestId("project-edit-p1")).toHaveTextContent("改名字和标签");
  });

  it("AI 出题失败 ⇒ 说一句话并指一条走得通的路，而不是转圈停下什么都没有", async () => {
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string }) => {
      if (path === "/pm-designs" && (opts?.method ?? "GET") === "GET") return { items: [] };
      if (path === "/pm-designs/intake-questions") throw new ApiError(503, "model down", {});
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignWorkbenchHome state="default" />);
    await screen.findByTestId("empty");
    fireEvent.click(screen.getByTestId("workbench-new"));
    fireEvent.change(await screen.findByTestId("project-dialog-name"), { target: { value: "会员下单" } });
    fireEvent.click(screen.getByTestId("intake-ask"));

    // ⭐ 反证锚点：去掉 ask() 的 catch（只留 finally）⇒ 这两条红。
    const err = await screen.findByTestId("project-dialog-ask-error");
    expect(err.textContent).toContain("没能让 AI 出题");
    expect(err.textContent).toContain("跳过，直接创建");
    expect(screen.getByTestId("project-dialog")).toBeTruthy();
  });

  it("填到一半点遮罩/取消 ⇒ 先问一句，不把填过的字丢掉", async () => {
    listOnly([]);
    render(<DesignWorkbenchHome state="default" />);
    await screen.findByTestId("empty");
    fireEvent.click(screen.getByTestId("workbench-new"));
    const name = await screen.findByTestId("project-dialog-name");
    fireEvent.change(name, { target: { value: "会员下单" } });
    fireEvent.change(screen.getByTestId("project-dialog-problem"), { target: { value: "首屏就能下单" } });

    fireEvent.keyDown(document, { key: "Escape" });
    // ⭐ 反证锚点：把 useDialogFocus / 遮罩接回裸 onClose ⇒ 这三条红。
    expect(await screen.findByTestId("project-dialog-discard")).toBeTruthy();
    expect(screen.getByTestId("project-dialog")).toBeTruthy();
    fireEvent.click(screen.getByTestId("project-dialog-discard-keep"));
    expect((screen.getByTestId("project-dialog-name") as HTMLInputElement).value).toBe("会员下单");

    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(await screen.findByTestId("project-dialog-discard-yes"));
    await waitFor(() => expect(screen.queryByTestId("project-dialog")).toBeNull());
  });

  it("没填任何东西就关 ⇒ 不多问一句", async () => {
    listOnly([]);
    render(<DesignWorkbenchHome state="default" />);
    await screen.findByTestId("empty");
    fireEvent.click(screen.getByTestId("workbench-new"));
    await screen.findByTestId("project-dialog");
    fireEvent.keyDown(document, { key: "Escape" });
    // ⭐ 反证锚点：把 dirty 写成「只要开着就算改过」⇒ 这两条红。
    expect(screen.queryByTestId("project-dialog-discard")).toBeNull();
    await waitFor(() => expect(screen.queryByTestId("project-dialog")).toBeNull());
  });

  it("问答这一步回得去，而且来回走两趟指导原则不会被拼两遍", async () => {
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string }) => {
      if (path === "/pm-designs" && (opts?.method ?? "GET") === "GET") return { items: [] };
      if (path === "/pm-designs/intake-questions") {
        return { questions: [{ text: "谁会用这个？", dimension: "who", hint: null }], fallback: false };
      }
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignWorkbenchHome state="default" />);
    await screen.findByTestId("empty");
    fireEvent.click(screen.getByTestId("workbench-new"));
    fireEvent.change(await screen.findByTestId("project-dialog-name"), { target: { value: "会员下单" } });
    fireEvent.change(screen.getByTestId("project-dialog-problem"), { target: { value: "首屏就能下单" } });
    fireEvent.click(screen.getByTestId("intake-ask"));

    fireEvent.change(await screen.findByTestId("intake-answer-who"), { target: { value: "老会员" } });
    fireEvent.click(screen.getByTestId("intake-next"));
    const once = (await screen.findByTestId("intake-guideline") as HTMLTextAreaElement).value;
    expect(once).toContain("首屏就能下单");
    expect(once).toContain("谁会用这个？：老会员");

    // ⭐ 反证锚点：去掉「上一步」⇒ 这条红（名字打错一个字只能取消重来）。
    fireEvent.click(screen.getByTestId("intake-back"));
    expect(await screen.findByTestId("intake-answer-who")).toBeTruthy();
    fireEvent.click(screen.getByTestId("intake-next"));
    // ⭐ 反证锚点：把 toReview 改回在 `problem` 上追加 ⇒ 这条红（走一个来回就拼两遍）。
    expect((await screen.findByTestId("intake-guideline") as HTMLTextAreaElement).value).toBe(once);
  });
});

/* ────── UIUX 第 19 轮：属性面板——改完顺手点下一个，那段字不许消失 ────── */

describe("UIUX 19：属性面板", () => {
  beforeEach(() => { apiRequest.mockReset(); });

  /** 两个文本节点：改第一个、点第二个——这就是本轮最主要的那条路。 */
  const twoTexts = (frames: string[] = ["首页", "详情"]) => project({
    id: "p1",
    frames,
    prototype: [{
      id: "root", type: "stack",
      children: [
        { id: "t1", type: "text", props: { content: "原来的文案" } },
        { id: "t2", type: "text", props: { content: "另一个" } },
      ],
    }, ...(frames.length > 1 ? [{ id: "root2", type: "stack" as const, children: [] }] : [])],
    frameLinks: frames.map(() => []),
  });

  /** 给「写回还在路上」那条用例：设了它，patch 就等它 resolve 才回。 */
  let pending: { promise: Promise<void>; release: () => void } | null = null;
  const hold = () => { let release = () => {}; const promise = new Promise<void>((r) => { release = r; }); pending = { promise, release }; };
  afterEach(() => { pending?.release(); pending = null; });

  const mount = async (p = twoTexts(), patchFails = false) => {
    const posted: unknown[] = [];
    apiRequest.mockImplementation(async (path: string, opts?: { method?: string; body?: unknown }) => {
      if (path === "/pm-designs" && (opts?.method ?? "GET") === "GET") return { items: [p] };
      if (path === "/pm-designs/p1/prototype/patch" && opts?.method === "POST") {
        if (patchFails) throw new ApiError(500, "boom", {});
        posted.push(opts.body);
        /*
         * 像真服务端那样回一份**新的**项目对象，并且把 setProps 真的应用上去。
         * 2026-09-23 之前这里回的是同一个 `p`——节点身份从不变化，于是
         * 「服务端刷新会把『已经帮你应用了』当场清掉」这个 bug 在单测里永远看不见
         * （本地真栈实测才抓到，见 `scripts/local-session/design-loop-session.mjs` S08）。
         */
        const next = structuredClone(p);
        const ops = (opts.body as { ops: { op: string; id: string; props: Record<string, unknown> }[] }).ops;
        const visit = (n: { id?: string; props?: Record<string, unknown>; children?: unknown[] } | null): void => {
          if (n === null) return;
          for (const o of ops) if (o.op === "setProps" && o.id === n.id) n.props = { ...n.props, ...o.props };
          for (const c of n.children ?? []) visit(c as never);
        };
        for (const root of next.prototype) visit(root as never);
        await pending?.promise;
        return { project: next };
      }
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    // 画板视图下每一页各有一棵树——先切到单页视图，再按 id 选节点。
    await screen.findAllByTestId("design-detail-phone-tree");
    fireEvent.click(screen.getByTestId("design-detail-view-single"));
    return posted;
  };

  const select = async (nodeId: string) => {
    fireEvent.click(screen.getByTestId("design-detail-phone-tree").querySelector(`[data-node-id="${nodeId}"]`) as HTMLElement);
    return screen.findByTestId("design-inspector");
  };

  it("改了没按「应用」就去点另一个节点 ⇒ 那几处自动应用，并且说出来", async () => {
    const posted = await mount();
    await select("t1");
    fireEvent.change(screen.getByTestId("design-inspector-content"), { target: { value: "我改过的文案" } });
    await select("t2");

    // ⭐ 反证锚点：去掉切节点时的自动应用（只剩 setDraft 重置）⇒ 这两条红——
    //   用户改完一段文案、顺手点下一个要改的，那段字在两次点击之间消失。
    await waitFor(() => expect(posted).toHaveLength(1));
    expect((posted[0] as { ops: { id: string; props: unknown }[] }).ops[0]).toMatchObject({ id: "t1", props: { content: "我改过的文案" } });
    expect((await screen.findByTestId("design-inspector-auto-applied")).textContent).toContain("已经帮你应用了");
  });

  it("没改过就切节点 ⇒ 一个请求都不发，也不说「帮你应用了」", async () => {
    const posted = await mount();
    await select("t1");
    await select("t2");
    // ⭐ 反证锚点：把自动应用写成「切走就发一次」⇒ 这两条红。
    expect(posted).toHaveLength(0);
    expect(screen.queryByTestId("design-inspector-auto-applied")).toBeNull();
  });

  it("自动应用失败 ⇒ 老实说没保住，而不是当作已经保存", async () => {
    await mount(twoTexts(), true);
    await select("t1");
    fireEvent.change(screen.getByTestId("design-inspector-content"), { target: { value: "我改过的文案" } });
    await select("t2");
    // ⭐ 反证锚点：把 catch 里改成照样 setAutoApplied ⇒ 这两条红（没保住却说保住了）。
    const err = await screen.findByTestId("design-inspector-error");
    expect(err.textContent).toContain("没能保存");
    expect(screen.queryByTestId("design-inspector-auto-applied")).toBeNull();
  });

  it("单行输入框里按回车就是「应用」（多行的「文案」不算——那里回车是换行）", async () => {
    const withButton = project({
      id: "p1", frames: ["首页"],
      prototype: [{ id: "root", type: "stack", children: [{ id: "b1", type: "button", props: { label: "下单" } }] }],
      frameLinks: [[]],
    });
    const posted = await mount(withButton);
    await select("b1");
    const box = screen.getByTestId("design-inspector-label");
    fireEvent.change(box, { target: { value: "立即下单" } });
    fireEvent.keyDown(box, { key: "Enter" });
    // ⭐ 反证锚点：去掉 onKeyDown ⇒ 这条红（回车什么也不发生，人只能去找那个按钮）。
    await waitFor(() => expect(posted).toHaveLength(1));
    expect((posted[0] as { ops: { props: { label?: string } }[] }).ops[0]!.props.label).toBe("立即下单");
  });

  it("改错了能一键还原，不用一个字段一个字段改回去", async () => {
    const posted = await mount();
    await select("t1");
    fireEvent.change(screen.getByTestId("design-inspector-content"), { target: { value: "改错了" } });
    expect(screen.getByTestId("design-inspector-dirty")).toBeTruthy();
    // ⭐ 反证锚点：去掉「还原这几处」⇒ 这两条红。
    fireEvent.click(screen.getByTestId("design-inspector-revert"));
    expect((screen.getByTestId("design-inspector-content") as HTMLInputElement).value).toBe("原来的文案");
    expect(screen.queryByTestId("design-inspector-dirty")).toBeNull();
    expect(posted).toHaveLength(0);
  });

  it("标题栏右边那格是中文类型名，不是 `text` / `bottomnav`", async () => {
    await mount();
    await select("t1");
    // ⭐ 反证锚点：改回 `{node.type}` ⇒ 这条红。
    expect(screen.getByTestId("design-inspector-node-id").textContent).toBe("文本");
  });

  it("只有一页时说清为什么跳不了，而不是给一个只有「无」的下拉", async () => {
    await mount(twoTexts(["首页"]));
    await select("t1");
    // ⭐ 反证锚点：去掉那句提示 ⇒ 这条红（下拉里只有「无」，人会以为是坏的）。
    expect((await screen.findByTestId("design-inspector-link-need-pages")).textContent).toContain("只有一页");
  });

  it("灰掉的上移/下移按钮说得出为什么按不动", async () => {
    await mount();
    await select("t1");
    const up = screen.getByTestId("design-inspector-move-up") as HTMLButtonElement;
    expect(up.disabled).toBe(true);
    // ⭐ 反证锚点：把 title / aria-label 改回写死的「上移一格」⇒ 这两条红。
    expect(up.getAttribute("title")).toContain("已经是同一层里的第一个");
    expect(up.getAttribute("aria-label")).toContain("已经是同一层里的第一个");
  });

  it("服务端写回的是新对象 ⇒「已经帮你应用了」不能被当场清掉（本地真栈 S08 抓到的）", async () => {
    await mount();
    await select("t1");
    fireEvent.change(screen.getByTestId("design-inspector-content"), { target: { value: "我改过的文案" } });
    await select("t2");
    // ⭐ 反证锚点：把 effect 改回「依赖 node 对象、一律清提示」⇒ 这条红——服务端回的新项目
    //   让当前节点换了对象，effect 再跑一遍，刚设上的提示随即消失，自动应用又成了静默的。
    const note = await screen.findByTestId("design-inspector-auto-applied");
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(note.isConnected).toBe(true);
    expect(screen.getByTestId("design-inspector-auto-applied").textContent).toContain("已经帮你应用了");
  });

  it("上一个节点的写回还在路上时，在这个节点上打的字不会被它覆盖", async () => {
    hold();
    const posted = await mount();
    await select("t1");
    fireEvent.change(screen.getByTestId("design-inspector-content"), { target: { value: "第一处改动" } });
    await select("t2");
    await waitFor(() => expect(posted).toHaveLength(1));
    fireEvent.change(screen.getByTestId("design-inspector-content"), { target: { value: "第二处，写回回来之前打的" } });
    await act(async () => { pending?.release(); await new Promise((r) => setTimeout(r, 20)); });
    // ⭐ 反证锚点：同一节点对象换新时无条件 `setDraft(toDraft(node))` ⇒ 这条红——
    //   用户刚打的这句被服务端那份（还是「另一个」）覆盖掉，一声不响。
    expect((screen.getByTestId("design-inspector-content") as HTMLTextAreaElement).value).toBe("第二处，写回回来之前打的");
  });
});

/* ────── 本地真栈实测（2026-09-23）抓到的：详情页底栏还是机器日期 ────── */

describe("详情页底栏的「更新于」", () => {
  beforeEach(() => { apiRequest.mockReset(); });

  it("说人话（「3 分钟前」），不是「2026/9/23」——改完看一眼就知道存上了没有", async () => {
    apiRequest.mockImplementation(async (path: string) => {
      if (path === "/pm-designs") return { items: [project({ updatedAt: new Date(Date.now() - 3 * 60_000).toISOString() })] };
      throw new Error(`unexpected ${path}`);
    });
    render(<DesignDetailScreen projectId="p1" />);
    const bar = await screen.findByTestId("design-detail-statusbar-updated");
    // ⭐ 反证锚点：改回 `toLocaleDateString("zh-CN")` ⇒ 这两条红。
    expect(bar.textContent).toContain("更新于 3 分钟前");
    expect(bar.textContent).not.toMatch(/\d{4}\/\d{1,2}\/\d{1,2}/);
  });
});


describe("explicit triage entry scope and saved recovery", () => {
  it.each(["org-local", "org-yuanyang"])("entry follows existing projected org role in %s", async (orgId) => {
    mockInbox([]);
    render(<PreviewSessionProvider orgId={orgId}><FeedbackProvider><DesignLoopInboxAdminScreen state="default" /></FeedbackProvider></PreviewSessionProvider>);
    await screen.findByTestId("design-loop-inbox");
    if (orgId === "org-local") expect(screen.getByTestId("inbox-new-feedback")).toHaveTextContent("新建反馈并分诊");
    else expect(screen.queryByTestId("inbox-new-feedback")).toBeNull();
  });
  it.each(["default", "dep-failed", "denied"] as const)("saved target missing in %s retains actual ID and read-only retry link", async (state) => {
    mockInbox([]);
    render(<DesignLoopInboxScreen state={state} openId="saved-id" savedFeedbackId="saved-id" />);
    const notice = await screen.findByTestId("inbox-saved-open-failed");
    expect(notice).toHaveTextContent("已保存，无法打开收件箱");
    expect(notice).toHaveTextContent("saved-id");
    expect(within(notice).getByRole("link")).toHaveAttribute("href", "/platform-admin/inbox?open=saved-id");
    expect(apiRequest.mock.calls.some(([, opts]) => opts?.method === "POST")).toBe(false);
  });
  it("arbitrary open query is not evidence of a successful save", async () => {
    mockInbox([]);
    render(<DesignLoopInboxScreen openId="not-saved" />);
    await screen.findByTestId("design-loop-inbox");
    expect(screen.queryByTestId("inbox-saved-open-failed")).toBeNull();
  });
});


describe("inbox URL changes preserve linked pagination", () => {
  it("production linked URL update keeps page two, search and list view without refetch", async () => {
    mockInbox(linkedPair());
    const fallback = apiRequest.getMockImplementation()!;
    apiRequest.mockImplementation(async (path: string, opts?: { query?: Record<string, string> }) => {
      if (path === "/inbox") return { items: opts?.query?.cursor ? [designItem()] : [feedbackItem({ resolvedByDesignId: "d1" })], nextCursor: opts?.query?.cursor ? null : "page-two", sources: { exception: "included" } };
      return fallback(path, opts);
    });
    const app = <PreviewSessionProvider><FeedbackProvider><DesignLoopInboxAdminScreen state="default" /></FeedbackProvider></PreviewSessionProvider>;
    const { rerender } = render(app);
    await screen.findByTestId("inbox-card-B-1");
    fireEvent.click(screen.getByTestId("inbox-view-list"));
    fireEvent.change(screen.getByTestId("inbox-search"), { target: { value: "needle" } });
    await waitFor(() => expect(callsTo("/inbox").at(-1)?.[1]?.query?.q).toBe("needle"));
    fireEvent.click(await screen.findByTestId("inbox-load-more"));
    await screen.findByTestId("inbox-row-D-1");
    const reads = callsTo("/inbox").length;
    fireEvent.click(within(screen.getByTestId("inbox-row-B-1")).getByTestId("link-generated-B-1"));
    navQuery.value = new URL(window.location.href).search;
    // Mimic Next's useSearchParams update after history.replaceState.
    rerender(<PreviewSessionProvider><FeedbackProvider><DesignLoopInboxAdminScreen state="default" /></FeedbackProvider></PreviewSessionProvider>);
    expect(await screen.findByTestId("inbox-drawer")).toHaveTextContent("方案一");
    expect(screen.getByTestId("inbox-row-D-1")).toBeVisible();
    expect(screen.getByTestId("inbox-view-list")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("inbox-search")).toHaveValue("needle");
    expect(callsTo("/inbox")).toHaveLength(reads);
  });
  it("new saved feedback refreshes the current route once and opens the server ID", async () => {
    mockInbox([feedbackItem()]);
    const { rerender } = render(<DesignLoopInboxScreen />);
    await screen.findByTestId("inbox-card-B-1");
    const reads = callsTo("/inbox").length;
    mockInbox([feedbackItem({ id: "saved-new", code: "B-NEW", title: "刚保存" }), feedbackItem()]);
    rerender(<DesignLoopInboxScreen openId="saved-new" savedFeedbackId="saved-new" />);
    expect(await screen.findByTestId("inbox-drawer")).toHaveTextContent("刚保存");
    expect(callsTo("/inbox")).toHaveLength(reads + 1);
    rerender(<DesignLoopInboxScreen openId="saved-new" savedFeedbackId="saved-new" />);
    expect(callsTo("/inbox")).toHaveLength(reads + 1);
  });
});
