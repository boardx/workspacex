import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

/**
 * issue #2259 —— rev-e2e 真栈实测过一次：点击侧栏已有对话，`router.push()` 发出的
 * 软导航预取请求确实打了出去，但 `location.href` 之后仍停在旧路由，主面板不切换。
 *
 * ## 为什么这条用例故意让 `router.push` 变成一个"什么都不做"的桩
 *
 * 反复用真栈 e2e（`copilotkit-v2-thread-persistence.spec.ts` 的「裸路由 /chat 落地」
 * 用例）与浏览器工具原样复刻 rev-e2e 的 read_page+left_click 路径，均未能复现软导航
 * 本身失灵——当前代码路径下 `router.push` 工作正常。这条单元测试因此**不是**去复现
 * 那次真栈失败本身（做不到：失败原因是一次性的软导航卡顿，不是确定性代码路径），
 * 而是反证 `copilotkit-v2-shell.tsx` 新增的兜底逻辑——「万一 `router.push` 再卡一次，
 * 用户点了确实还是会有反应」——是否真的按预期工作。`push` 这里刻意 mock 成
 * `vi.fn()`（不触碰 `location`），逼真地模拟"发出了但没生效"这种此前无法被任何
 * 断言捕捉的失败模式。
 *
 * ⚠ issue #2402 —— 兜底动作本身从"整页硬导航 `window.location.assign`"改成
 * "重试一次软导航 `router.push`"：#2259 当时的兜底会把 `app/chat/(v2)/layout.tsx`
 * 挂的整棵树（含左栏会话列表）一起卸载重装，人类实测确认这正是"点会话就整栏
 * 刷新"的根因（`selectedThreadIdRef`/`location.pathname` 判据再准，只要软导航真的
 * 慢过 4 秒，兜底依然会触发）。改成重试软导航后，`assign` 断言全部替换成"`push`
 * 被再次调用"——兜底不再触碰 `window.location`，左栏因此不会重新挂载。
 */
const { push, replace, listPersonalThreads, listThreads, getThread, deleteThread, listThreadArtifacts, listThreadAttachments, listCapabilities, createPersonalThread, createThread, sessionState } = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  listPersonalThreads: vi.fn(),
  listThreads: vi.fn(),
  getThread: vi.fn(),
  deleteThread: vi.fn(),
  listThreadArtifacts: vi.fn(),
  listThreadAttachments: vi.fn(),
  listCapabilities: vi.fn(),
  createPersonalThread: vi.fn(),
  createThread: vi.fn(),
  sessionState: {
    sessionToken: "provider-bearer",
    currentOrgId: "org-current",
    userId: "user-current",
    orgIds: ["org-current"],
    expiresAt: "2099-01-01T00:00:00.000Z",
  },
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace }) }));
vi.mock("@/components/session/session-provider", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/session/session-provider")>()),
  useSession: () => ({ status: "authenticated", session: sessionState, identity: null, error: null }),
}));
vi.mock("@/lib/live-chat", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/live-chat")>()),
  listPersonalThreads, listThreads, getThread, deleteThread, listThreadArtifacts, listThreadAttachments, createPersonalThread, createThread,
}));
vi.mock("@/lib/live-capabilities", () => ({ listCapabilities }));
vi.mock("@/components/chat/copilotkit-v2-panel", () => ({
  CopilotKitV2Panel: vi.fn(({ canWrite, canDecide, chatThreadId, onLeaveUnavailableThread }: {
    canWrite: boolean; canDecide: boolean; chatThreadId: string | null; onLeaveUnavailableThread: () => void;
  }) => <div data-testid="stub-copilotkit-v2-panel" data-thread-id={chatThreadId} data-can-write={String(canWrite)} data-can-decide={String(canDecide)}>
    <textarea data-chat-input aria-label="Draft" />
    {chatThreadId && <button onClick={onLeaveUnavailableThread}>Leave unavailable conversation</button>}
  </div>),
}));
vi.mock("@/components/chat/chat-roster-panel", () => ({ RosterPanel: () => null }));
vi.mock("@/components/chat/chat-task-inspector", () => ({ ChatTaskInspector: () => null }));
vi.mock("@/components/chat/chat-artifact-preview-dialog", () => ({ ChatArtifactPreviewDialog: () => null }));

import { I18nProvider } from "@/lib/i18n/provider";
import * as guestStore from "@/lib/guest-chat-store";
import { CopilotKitV2Panel } from "@/components/chat/copilotkit-v2-panel";
import { CopilotKitV2Shell } from "@/components/chat/copilotkit-v2-shell";
import { CHAT_SESSION_WIDTH, panelWidthStorageKey } from "@/lib/chat-workbench/panel-width";

const THREAD_A = { id: "thr-a", title: "对话 A", subtitle: "", badges: [], status: "done" as const, artifactCount: 0, lastActivityAt: "2026-08-27T00:00:00.000Z", visibilityScope: "private" as const };
const THREAD_B = { id: "thr-b", title: "对话 B", subtitle: "", badges: [], status: "done" as const, artifactCount: 0, lastActivityAt: "2026-08-27T00:00:00.000Z", visibilityScope: "private" as const };
const TWO_THREADS = { groups: [{ label: "今天", cards: [THREAD_A, THREAD_B] }], capabilities: ["thread.mutate"] };

const EMPTY_TOP = { id: "thr-empty-top", title: "新对话", subtitle: "", badges: [], status: "not-started" as const, artifactCount: 0, lastActivityAt: "2026-08-30T12:00:00.000Z", visibilityScope: "private" as const };

beforeEach(() => {
  push.mockReset();
  replace.mockReset();
  listCapabilities.mockReset();
  listCapabilities.mockResolvedValue([]);
  listThreadArtifacts.mockReset();
  listThreadArtifacts.mockResolvedValue({ items: [] });
  listThreadAttachments.mockReset();
  listThreadAttachments.mockResolvedValue({ items: [] });
  getThread.mockReset();
  getThread.mockResolvedValue({
    thread: { id: "thr-a", projectId: null, groupId: null, visibilityScope: "private", phase: "onsite", archived: false, createdBy: "user-current", lastActivityAt: "2026-08-27T00:00:00.000Z", version: 0 },
    messages: [], rightTabs: [], capabilities: ["composer.send", "thread.mutate"],
  });
  deleteThread.mockReset();
  deleteThread.mockResolvedValue(undefined);
  listPersonalThreads.mockReset();
  listPersonalThreads.mockResolvedValue(TWO_THREADS);
  listThreads.mockReset().mockResolvedValue(TWO_THREADS);
  createThread.mockReset();
  createPersonalThread.mockReset();
  sessionState.sessionToken = "provider-bearer";
  sessionState.userId = "user-current";
  sessionState.currentOrgId = "org-current";
  sessionState.orgIds = [sessionState.currentOrgId];
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("CopilotKitV2Shell — issue #2402 重新挂载时线程列表的模块级缓存", () => {
  /**
   * issue #2402 —— #2403 只堵住了"软导航超过 4 秒退化成整页硬导航"这一条路径，
   * 但真栈浏览器验证（`asideSameNode` 断言：切换前后 `<aside
   * data-testid="copilotkit-v2-thread-sidebar">` 是两个不同的 DOM 节点）确认了
   * 更根本的一层：Next App Router 在 `/chat/[threadId]` 的两个不同 `threadId`
   * 之间导航时，`ChatThreadPage` 直接渲染的这个 page 级组件本身就会被整体卸载
   * 重装——即使软导航全程正常、从未触发 `window.location.assign`。`threads`
   * state 因此每次都从 `null` 重新开始，侧栏骨架屏随之重新出现。
   *
   * 这条用例反证 `copilotkit-v2-shell.tsx` 顶部的模块级 `threadListCache`：
   * 重新挂载时用它做 `threads` 的**初始值**，不必等一次新的网络往返。用"这次挂载的
   * `listPersonalThreads` 永远不 resolve"来确保断言的是"初始渲染就已经有数据"，
   * 不是"最终等到了数据"——如果初始值真的用上了缓存，卡片必须在第一帧就在 DOM
   * 里，不需要 `findBy` 那种带重试轮询的异步等待。
   */
  it("上一次挂载已经拿到线程列表 ⇒ 重新挂载时用缓存初始化，不经过骨架帧", async () => {
    const { unmount } = render(<CopilotKitV2Shell initialThreadId={null} />);
    await screen.findByTestId(`chat-thread-${THREAD_A.id}`);
    unmount();

    listPersonalThreads.mockReset();
    listPersonalThreads.mockImplementation(() => new Promise(() => {})); // 永远不 resolve

    render(<CopilotKitV2Shell initialThreadId={THREAD_A.id} />);
    expect(screen.getByTestId(`chat-thread-${THREAD_A.id}`)).toBeInTheDocument();
    expect(screen.getByTestId(`chat-thread-${THREAD_B.id}`)).toBeInTheDocument();
    expect(screen.queryByTestId("loading")).not.toBeInTheDocument();
  });

  /**
   * 独立 review（exact-SHA，PR #2419）阻断项 ①——`handleDelete` 此前绕开
   * `reloadThreads` 自己调 `listPersonalThreads`，只 `setThreads`，没有回写
   * `threadListCache`。删除**当前选中**的线程会紧跟着 `router.replace` 到下一条
   * ——正是会触发本组件重挂载的那条路径（见上一条用例的头注）——新实例若用没更新
   * 过的旧缓存初始化，被删的卡片会"复活"。这条用例反证已经修好：删除后重新挂载，
   * 逼初始渲染只能靠缓存（`listPersonalThreads` 换成永不 resolve），断言被删的卡片
   * 不会出现。
   */
  it("删除线程后重新挂载 ⇒ 缓存已经同步，被删的卡片不会复活", async () => {
    const { unmount } = render(<CopilotKitV2Shell initialThreadId={THREAD_A.id} />);
    await screen.findByTestId(`chat-thread-${THREAD_A.id}`);
    await screen.findByTestId(`chat-thread-${THREAD_B.id}`);

    const AFTER_DELETE = { groups: [{ label: "今天", cards: [THREAD_A] }], capabilities: ["thread.mutate"] };
    listPersonalThreads.mockResolvedValueOnce(AFTER_DELETE);

    const cardBWrapper = screen.getByTestId(`chat-thread-${THREAD_B.id}`).closest('[data-testid="chat-thread-selection-actions"]');
    if (!cardBWrapper) throw new Error("thread B card wrapper not found");
    fireEvent.pointerDown(within(cardBWrapper as HTMLElement).getByTestId("chat-thread-card-menu-trigger"), { button: 0 });
    fireEvent.click(screen.getByTestId("chat-thread-delete"));
    fireEvent.click(screen.getByTestId("chat-thread-delete-submit"));

    await waitFor(() => expect(deleteThread).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByTestId(`chat-thread-${THREAD_B.id}`)).not.toBeInTheDocument());
    unmount();

    listPersonalThreads.mockReset();
    listPersonalThreads.mockImplementation(() => new Promise(() => {})); // 逼初始渲染只能靠缓存

    render(<CopilotKitV2Shell initialThreadId={THREAD_A.id} />);
    expect(screen.getByTestId(`chat-thread-${THREAD_A.id}`)).toBeInTheDocument();
    expect(screen.queryByTestId(`chat-thread-${THREAD_B.id}`)).not.toBeInTheDocument();
  });

  /**
   * 独立 review 阻断项 ②——缓存是模块级的，但 `listGeneration` 是每个组件实例
   * 自己的 `useRef`，重新挂载会清零重数。旧实例发出的请求晚于新实例发出的请求
   * resolve 时，旧实例的"实例内 generation 判据"挡不住它覆盖新实例已经写好的
   * 共享缓存——除非缓存写入按"谁发出得更晚"（跨实例的模块级单调序号）排序，而不是
   * 按"谁先 resolve"。这条用例直接构造这个交错：先挂载一个实例发出请求 A（挂起，
   * 不立即 resolve），卸载后挂载第二个实例发出请求 B（同样挂起），B 先 resolve、
   * A 后 resolve——断言 A 的（更早发出、更晚 resolve 的）陈旧数据不会覆盖 B 已经
   * 写好的缓存：卸载第二个实例、逼第三次挂载只能读缓存，看到的必须是 B 的数据。
   */
  it("旧实例的请求比新实例的请求更晚 resolve ⇒ 陈旧响应不会覆盖缓存里更新的数据", async () => {
    let resolveA!: (value: typeof TWO_THREADS) => void;
    let resolveB!: (value: typeof TWO_THREADS) => void;
    const AFTER_DELETE = { groups: [{ label: "今天", cards: [THREAD_A] }], capabilities: ["thread.mutate"] };

    listPersonalThreads.mockImplementationOnce(() => new Promise((resolve) => { resolveA = resolve; }));
    const { unmount: unmountA } = render(<CopilotKitV2Shell initialThreadId={null} />);
    await waitFor(() => expect(listPersonalThreads).toHaveBeenCalledTimes(1)); // 请求 A 已发出（挂起）
    unmountA();

    listPersonalThreads.mockImplementationOnce(() => new Promise((resolve) => { resolveB = resolve; }));
    const { unmount: unmountB } = render(<CopilotKitV2Shell initialThreadId={null} />);
    await waitFor(() => expect(listPersonalThreads).toHaveBeenCalledTimes(2)); // 请求 B 已发出（挂起）

    // B（更晚发出）先 resolve，写进缓存；A（更早发出）后 resolve，理应被丢弃。
    resolveB(AFTER_DELETE);
    await screen.findByTestId(`chat-thread-${THREAD_A.id}`);
    resolveA(TWO_THREADS);
    await new Promise((resolve) => setTimeout(resolve, 0)); // 让 A 的 resolve 有机会（错误地）跑一轮
    unmountB();

    listPersonalThreads.mockReset();
    listPersonalThreads.mockImplementation(() => new Promise(() => {})); // 逼第三次挂载只能读缓存
    render(<CopilotKitV2Shell initialThreadId={null} />);
    expect(screen.getByTestId(`chat-thread-${THREAD_A.id}`)).toBeInTheDocument();
    // 缓存必须停在 B 的数据（只有 A）——如果 A 的陈旧响应覆盖了它，B 会重新出现。
    expect(screen.queryByTestId(`chat-thread-${THREAD_B.id}`)).not.toBeInTheDocument();
  });

  /** 独立 review 阻断项 ③（数据隔离）——换一个人登录（不同 `bearer`）不得看见
   *  上一位用户缓存的线程列表；`threadListCache` 按 `bearer` 分 key 的判据要有
   *  一条测试钉住，不能只停在头注里说说。 */
  it("bearer 换了人 ⇒ 不使用上一个 bearer 缓存的线程列表，退回骨架帧", async () => {
    const { unmount } = render(<CopilotKitV2Shell initialThreadId={null} />);
    await screen.findByTestId(`chat-thread-${THREAD_A.id}`);
    unmount();

    sessionState.sessionToken = "another-bearer"; // 换了个人登录
    listPersonalThreads.mockReset();
    listPersonalThreads.mockImplementation(() => new Promise(() => {})); // 永远不 resolve

    render(<CopilotKitV2Shell initialThreadId={null} />);
    // 上一个 bearer 缓存的卡片不该出现；只能停在骨架帧,因为这个 bearer 还没有缓存。
    expect(screen.queryByTestId(`chat-thread-${THREAD_A.id}`)).not.toBeInTheDocument();
    expect(screen.getByTestId("loading")).toBeInTheDocument();
  });

  /**
   * 独立 review 第二轮阻断项 ③——`handleDelete` 提交成功后此前唯一的收尾动作是
   * 再发一次网络请求拿最新列表；那次请求失败不该让"已经在服务端生效的删除"在
   * 本地看起来像没发生过。这条用例让删除本身成功、但删除之后的**所有**
   * `listPersonalThreads` 调用（含后台补的那一次）都失败，断言：① UI 立刻摘掉
   * 被删的卡片（乐观修补，不等网络）；② 不会把"后台刷新失败"误当成"删除失败"
   * 显示出来；③ 卸载重新挂载后，缓存里已经不再有这张卡片。
   */
  it("删除成功但后台刷新失败 ⇒ 乐观修补仍然生效，重新挂载不会复活", async () => {
    const { unmount } = render(<CopilotKitV2Shell initialThreadId={THREAD_A.id} />);
    await screen.findByTestId(`chat-thread-${THREAD_A.id}`);
    await screen.findByTestId(`chat-thread-${THREAD_B.id}`);

    listPersonalThreads.mockReset();
    listPersonalThreads.mockRejectedValue(new Error("网络抖动"));

    const cardBWrapper = screen.getByTestId(`chat-thread-${THREAD_B.id}`).closest('[data-testid="chat-thread-selection-actions"]');
    if (!cardBWrapper) throw new Error("thread B card wrapper not found");
    fireEvent.pointerDown(within(cardBWrapper as HTMLElement).getByTestId("chat-thread-card-menu-trigger"), { button: 0 });
    fireEvent.click(screen.getByTestId("chat-thread-delete"));
    fireEvent.click(screen.getByTestId("chat-thread-delete-submit"));

    await waitFor(() => expect(deleteThread).toHaveBeenCalledTimes(1));
    // 乐观修补同步生效：即使后台刷新注定失败，UI 也已经把 B 摘掉了。
    await waitFor(() => expect(screen.queryByTestId(`chat-thread-${THREAD_B.id}`)).not.toBeInTheDocument());
    expect(screen.queryByTestId("chat-thread-mutate-error")).not.toBeInTheDocument(); // 后台刷新失败不该冒充"删除失败"

    unmount();
    listPersonalThreads.mockImplementation(() => new Promise(() => {})); // 逼第二次挂载只能读缓存
    render(<CopilotKitV2Shell initialThreadId={THREAD_A.id} />);
    expect(screen.getByTestId(`chat-thread-${THREAD_A.id}`)).toBeInTheDocument();
    expect(screen.queryByTestId(`chat-thread-${THREAD_B.id}`)).not.toBeInTheDocument();
  });

  /**
   * 独立 review 第二轮阻断项 ②——`threadListCache` 是模块级的，模块级单调序号只
   * 保证"更晚发出的请求赢"，不保证"发出请求的那个实例还活着"。一个已经卸载的
   * 实例发出的请求，如果在卸载**之后**才 resolve，此前会照样把结果写进共享缓存
   * （对下一次全新挂载而言，那是一份不该存在的"幽灵"数据）。这条用例直接构造
   * 这个时序：挂载 → 请求发出（挂起）→ 卸载 → 请求才 resolve——断言这份迟到的
   * 响应没有写进缓存：紧接着第一次全新挂载理应还是空缓存，只能停在骨架帧。
   */
  it("卸载后才 resolve 的请求 ⇒ 不写共享缓存", async () => {
    // 用独立 bearer——`threadListCache` 是模块级变量，同一个 bearer 可能已经被
    // 本文件前面的用例写过缓存；换一个没人用过的 bearer 才能保证"这是从零开始的
    // 第一次挂载，缓存本该仍是空的"这个前提成立。
    sessionState.sessionToken = "stale-resolve-bearer";
    let resolveStale!: (value: typeof TWO_THREADS) => void;
    listPersonalThreads.mockImplementationOnce(() => new Promise((resolve) => { resolveStale = resolve; }));
    const { unmount } = render(<CopilotKitV2Shell initialThreadId={null} />);
    await waitFor(() => expect(listPersonalThreads).toHaveBeenCalledTimes(1));
    unmount();

    resolveStale(TWO_THREADS); // 卸载之后才 resolve
    await new Promise((resolve) => setTimeout(resolve, 0)); // 给它一个机会（错误地）写缓存

    listPersonalThreads.mockReset();
    listPersonalThreads.mockImplementation(() => new Promise(() => {})); // 逼这次挂载只能读缓存
    render(<CopilotKitV2Shell initialThreadId={null} />);
    // 这是从零开始的第一次挂载，缓存本该仍是空的——如果卸载后的迟到响应写进去了，
    // 这里就会（错误地）直接看到 A/B 两张卡片，而不是骨架帧。
    expect(screen.queryByTestId(`chat-thread-${THREAD_A.id}`)).not.toBeInTheDocument();
    expect(screen.getByTestId("loading")).toBeInTheDocument();
  });

  /**
   * 独立 review 第三轮阻断项——`mountedRef` 只挡了"卸载后的响应能不能写缓存"，
   * 没有证明请求本身真的被取消了（而不是"结果被忽略，网络仍在后台跑完"）。这条
   * 用例直接抓 `listPersonalThreads` 收到的 `AbortSignal`，断言组件卸载时它
   * 真的被 `abort()`——不是间接推断，是读这个信号自己的 `aborted` 属性。
   */
  it("组件卸载 ⇒ 仍在飞的列表请求收到真实的 AbortSignal（不只是结果被忽略）", async () => {
    sessionState.sessionToken = "abort-signal-bearer"; // 独立 bearer，避免读到别的用例留下的缓存
    let capturedSignal: AbortSignal | undefined;
    listPersonalThreads.mockImplementationOnce((_opts, _token, signal) => {
      capturedSignal = signal;
      return new Promise(() => {}); // 挂起——只有真的被 abort，这个 promise 才会有动静
    });

    const { unmount } = render(<CopilotKitV2Shell initialThreadId={null} />);
    await waitFor(() => expect(listPersonalThreads).toHaveBeenCalledTimes(1));
    expect(capturedSignal).toBeInstanceOf(AbortSignal);
    expect(capturedSignal?.aborted).toBe(false);

    unmount();
    expect(capturedSignal?.aborted).toBe(true);
  });
});

describe("CopilotKitV2Shell — issue #2259 侧栏点击线程切换兜底", () => {
  it("裸路由（未选中任何线程）落地时点击侧栏已有对话 ⇒ 正常情形只走软导航，不触发硬导航兜底", async () => {
    render(<CopilotKitV2Shell initialThreadId={null} />);
    await screen.findByTestId(`chat-thread-${THREAD_A.id}`);

    const assignSpy = vi.fn();
    Object.defineProperty(window, "location", {
      value: { ...window.location, pathname: "/chat", assign: assignSpy },
      writable: true,
    });

    vi.useFakeTimers();
    fireEvent.click(screen.getByTestId(`chat-thread-${THREAD_A.id}`));
    // 2026-09-03（round 4）—— `selectThread` 不再防抖，点击立刻真发 `pushThreadRoute`。
    expect(push).toHaveBeenCalledWith(`/chat/${THREAD_A.id}`);

    // 软导航"正常"生效：兜底窗口到点前把 `location.pathname` 改成目标路径
    // （模拟 App Router 完成导航后地址栏会变成什么）。
    window.location.pathname = `/chat/${THREAD_A.id}`;
    await vi.advanceTimersByTimeAsync(4_100);
    expect(assignSpy).not.toHaveBeenCalled();
  });

  it("router.push 发出后 location 迟迟不变（真栈实测过的失败模式）⇒ 兜底窗口到点后重试软导航，不触碰 location", async () => {
    render(<CopilotKitV2Shell initialThreadId={null} />);
    await screen.findByTestId(`chat-thread-${THREAD_B.id}`);

    const assignSpy = vi.fn();
    Object.defineProperty(window, "location", {
      value: { ...window.location, pathname: "/chat", assign: assignSpy },
      writable: true,
    });

    vi.useFakeTimers();
    fireEvent.click(screen.getByTestId(`chat-thread-${THREAD_B.id}`));
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith(`/chat/${THREAD_B.id}`);
    // `push` 是一个什么都不做的桩——软导航"发出了但没生效"，`location.pathname`
    // 原地不动，正是 rev-e2e 网络面板抓到的那种失败模式。
    expect(assignSpy).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(4_100);
    // 兜底重试软导航（再一次 `push`），而不是 `window.location.assign` 整页硬刷新——
    // 硬导航会把左栏会话列表一起打掉重挂载，这正是 issue #2402 要堵住的洞。
    expect(push).toHaveBeenCalledTimes(2);
    expect(push).toHaveBeenLastCalledWith(`/chat/${THREAD_B.id}`);
    expect(assignSpy).not.toHaveBeenCalled();
  });

  it("兜底窗口到点前用户又点了另一条线程 ⇒ 不会被上一次点击的检查错误地打断", async () => {
    render(<CopilotKitV2Shell initialThreadId={null} />);
    await screen.findByTestId(`chat-thread-${THREAD_A.id}`);
    await screen.findByTestId(`chat-thread-${THREAD_B.id}`);

    const assignSpy = vi.fn();
    Object.defineProperty(window, "location", {
      value: { ...window.location, pathname: "/chat", assign: assignSpy },
      writable: true,
    });

    vi.useFakeTimers();
    fireEvent.click(screen.getByTestId(`chat-thread-${THREAD_A.id}`)); // 立刻真发一次导航
    await vi.advanceTimersByTimeAsync(1_000); // A 还没结算，用户已经又点了 B
    fireEvent.click(screen.getByTestId(`chat-thread-${THREAD_B.id}`)); // 同样立刻真发一次导航

    expect(push).toHaveBeenCalledTimes(2); // A 一次 + B 一次
    // 第一次点击（A）的 4s 窗口到点：不该因为 A 还没导航成功就强制重试导航去 A——
    // 用户此刻真正想去的是 B，B 自己的窗口还没到点。
    await vi.advanceTimersByTimeAsync(3_100);
    expect(push).toHaveBeenCalledTimes(2); // A 那次已过期的兜底不该再补一次调用

    // B 自己的窗口到点，才轮到 B 的兜底生效——重试一次软导航去 B。
    await vi.advanceTimersByTimeAsync(1_000);
    expect(push).toHaveBeenCalledTimes(3);
    expect(push).toHaveBeenLastCalledWith(`/chat/${THREAD_B.id}`);
    expect(assignSpy).not.toHaveBeenCalled();
  });
});

/**
 * 2026-09-03 人类实测反馈第三、四轮——round 2（150ms 防抖）、round 3
 * （`latestIntentRef` + `popstate` 时间窗）都是在"显示状态要等 Next Router
 * 软导航结算"这个前提下打补丁，独立 review（PR #2494、#2501 两次 exact-SHA
 * BLOCK）持续指出这个前提本身就是漏洞的来源。人类原话给了最终判据——"去掉
 * 任何的 timeout 等操作，点击 session 进入 session 的 route，不可以再有跳动"。
 * round 4 把显示状态（`selectedThreadId`/`panelMountKey`）改成完全不读
 * `initialThreadId` 的后续变化（只在挂载时当初始值），真正的切换只来自组件
 * 自己同步发起的动作——点击、新建/复用、删除后跳转、`popstate`。下面两条用例
 * 直接反证这一点：① 快速连续点击不再有任何防抖，每次点击立刻真发一次导航、
 * 立刻更新高亮，且此后 `initialThreadId` prop 无论怎么变化（模拟软导航乱序
 * 结算）都不会覆盖已经生效的选择——不是"猜得更准的纠错"，是压根不读，没有
 * "过期回声"这个概念；② 浏览器前进/后退直接从 `popstate` 触发时刻的
 * `window.location.pathname` 同步取值更新，不经过任何计时器。
 */
describe("CopilotKitV2Shell — round 4：显示状态不再读 initialThreadId 的后续变化", () => {
  it("快速连续点击 A→B ⇒ 每次点击立刻真发导航、立刻更新高亮，此后 initialThreadId 的任何变化都不会覆盖已经生效的选择", async () => {
    const { rerender } = render(<CopilotKitV2Shell initialThreadId={null} />);
    await screen.findByTestId(`chat-thread-${THREAD_A.id}`);
    await screen.findByTestId(`chat-thread-${THREAD_B.id}`);

    // 点 A：没有防抖窗口要等，立刻真发一次导航、立刻高亮。
    fireEvent.click(screen.getByTestId(`chat-thread-${THREAD_A.id}`));
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenLastCalledWith(`/chat/${THREAD_A.id}`);
    expect(screen.getByTestId(`chat-thread-${THREAD_A.id}`)).toHaveAttribute("data-selected", "true");

    // 紧接着点 B（模拟"A 的软导航还没结算，用户已经又点了别的"）：同样立刻
    // 真发导航、立刻高亮，不必等待、不必合并。
    fireEvent.click(screen.getByTestId(`chat-thread-${THREAD_B.id}`));
    expect(push).toHaveBeenCalledTimes(2);
    expect(push).toHaveBeenLastCalledWith(`/chat/${THREAD_B.id}`);
    expect(screen.getByTestId(`chat-thread-${THREAD_B.id}`)).toHaveAttribute("data-selected", "true");
    expect(screen.getByTestId(`chat-thread-${THREAD_A.id}`)).toHaveAttribute("data-selected", "false");

    // A 那次更早点击对应的软导航，无论以什么顺序/什么时候结算（这里模拟
    // Next Router 把 initialThreadId prop 改成 A——一次姗姗来迟的、已经被
    // 超越的结算），都不该影响已经生效的选择：不产生任何新的 push（没有
    // "纠正"这回事，因为压根不读这次变化）。
    rerender(<CopilotKitV2Shell initialThreadId={THREAD_A.id} />);
    expect(screen.getByTestId(`chat-thread-${THREAD_B.id}`)).toHaveAttribute("data-selected", "true");
    expect(screen.getByTestId(`chat-thread-${THREAD_A.id}`)).toHaveAttribute("data-selected", "false");
    expect(push).toHaveBeenCalledTimes(2);

    // B 自己的结算随后抵达，同样不改变任何东西（已经在正确的状态上）。
    rerender(<CopilotKitV2Shell initialThreadId={THREAD_B.id} />);
    expect(screen.getByTestId(`chat-thread-${THREAD_B.id}`)).toHaveAttribute("data-selected", "true");
    expect(push).toHaveBeenCalledTimes(2);
  });

  it("浏览器前进/后退 ⇒ popstate 触发的同一刻直接从 location.pathname 同步取值切换，不经过任何计时器", async () => {
    render(<CopilotKitV2Shell initialThreadId={null} />);
    await screen.findByTestId(`chat-thread-${THREAD_A.id}`);
    await screen.findByTestId(`chat-thread-${THREAD_B.id}`);

    fireEvent.click(screen.getByTestId(`chat-thread-${THREAD_A.id}`));
    expect(push).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId(`chat-thread-${THREAD_A.id}`)).toHaveAttribute("data-selected", "true");

    // 真实浏览器的前进/后退会先把 `window.location` 换成目标路径，再派发
    // `popstate`；这里手动模拟这个顺序——落到 B，一个跟"刚点击的 A"不同的值，
    // 确保确实是这次外部导航在生效，不是巧合碰上了原来就相等的旧值。
    Object.defineProperty(window, "location", {
      value: { ...window.location, pathname: `/chat/${THREAD_B.id}` },
      writable: true,
    });
    // `window.dispatchEvent` 不像 `fireEvent` 那样被 RTL 自动包进 `act()`——
    // 我们的 `popstate` 监听器同步调用 `setState`，不手动包一层，React 更新
    // 可能还没在下面的断言之前刷新完。
    act(() => { window.dispatchEvent(new Event("popstate")); });

    // 不等待任何 timer——`popstate` 的处理是同步的，事件一分发完，DOM 立刻
    // 反映新的选择。
    expect(screen.getByTestId(`chat-thread-${THREAD_B.id}`)).toHaveAttribute("data-selected", "true");
    expect(screen.getByTestId(`chat-thread-${THREAD_A.id}`)).toHaveAttribute("data-selected", "false");
    // popstate 本身不该触发新的 `push`——浏览器自己已经在管这条历史记录了，
    // 再 push 一次等于把同一条记录重复写两遍。
    expect(push).toHaveBeenCalledTimes(1);
  });
});

describe("CopilotKitV2Shell — 第五轮（issue #2511）：兜底计时器与同帧连点", () => {
  it("点击后 4s 内浏览器后退（popstate）⇒ 该次点击的兜底作废，不会再把地址栏推回去", async () => {
    render(<CopilotKitV2Shell initialThreadId={null} />);
    await screen.findByTestId(`chat-thread-${THREAD_A.id}`);
    await screen.findByTestId(`chat-thread-${THREAD_B.id}`);

    Object.defineProperty(window, "location", {
      value: { ...window.location, pathname: "/chat", assign: vi.fn() },
      writable: true,
    });
    vi.useFakeTimers();
    fireEvent.click(screen.getByTestId(`chat-thread-${THREAD_A.id}`));
    expect(push).toHaveBeenCalledTimes(1);

    // 1.5s 后用户按了后退，浏览器把 location 换成 B 并派发 popstate。
    await vi.advanceTimersByTimeAsync(1_500);
    Object.defineProperty(window, "location", {
      value: { ...window.location, pathname: `/chat/${THREAD_B.id}`, assign: vi.fn() },
      writable: true,
    });
    act(() => { window.dispatchEvent(new Event("popstate")); });
    expect(screen.getByTestId(`chat-thread-${THREAD_B.id}`)).toHaveAttribute("data-selected", "true");

    // A 的 4s 窗口到点：location 是 B、initialThreadId 也没变成 A，旧判据会判"没成功"
    // 再 push(A)——把用户刚退回来的地址栏又推回 A。本地真浏览器复现过：高亮停在 A、
    // 地址栏却是 C、前进键失效。现在 popstate 作废挂起的兜底，push 次数不再增加。
    await vi.advanceTimersByTimeAsync(3_000);
    expect(push).toHaveBeenCalledTimes(1);
    // 反空转：同样的窗口若没有 popstate，兜底本身仍然有效（上面 #2259 那组用例钉住）。
  });

  it("点击后 4s 内组件卸载 ⇒ 兜底作废，不会替一个已经不存在的实例推路由", async () => {
    const view = render(<CopilotKitV2Shell initialThreadId={null} />);
    await screen.findByTestId(`chat-thread-${THREAD_A.id}`);
    Object.defineProperty(window, "location", {
      value: { ...window.location, pathname: "/chat", assign: vi.fn() },
      writable: true,
    });
    vi.useFakeTimers();
    fireEvent.click(screen.getByTestId(`chat-thread-${THREAD_A.id}`));
    expect(push).toHaveBeenCalledTimes(1);
    view.unmount();
    await vi.advanceTimersByTimeAsync(4_100);
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("同一帧内连点 B→A（React 还没重渲染）⇒ 落在最后点的 A，第二次点击不会被旧闭包里的初始值 A 误判成重复点击", async () => {
    render(<CopilotKitV2Shell initialThreadId={THREAD_A.id} />);
    await screen.findByTestId(`chat-thread-${THREAD_A.id}`);
    await screen.findByTestId(`chat-thread-${THREAD_B.id}`);

    // 两次 click 在同一个 act 里派发：中间没有重渲染，`selectThread` 两次拿到的是同一个
    // 闭包——旧判据读 state（仍是初始值 A），第二次点 A 会被当成"点的就是当前这条"吞掉，
    // 本地真浏览器复现过 C→B→A 三连点落在 B。现在判据读同步更新的 ref。
    act(() => {
      fireEvent.click(screen.getByTestId(`chat-thread-${THREAD_B.id}`));
      fireEvent.click(screen.getByTestId(`chat-thread-${THREAD_A.id}`));
    });
    expect(screen.getByTestId(`chat-thread-${THREAD_A.id}`)).toHaveAttribute("data-selected", "true");
    expect(screen.getByTestId(`chat-thread-${THREAD_B.id}`)).toHaveAttribute("data-selected", "false");
    expect(push).toHaveBeenCalledTimes(2);
    expect(push).toHaveBeenLastCalledWith(`/chat/${THREAD_A.id}`);
  });
});

describe("新建对话只打开草稿", () => {
  const panel = () => screen.getByTestId("stub-copilotkit-v2-panel");
  const newChat = () => fireEvent.click(screen.getByTestId("chat-thread-create"));
  // 模拟面板收到 chat_thread_id；保留旧实例的回调以复现慢请求晚到。
  function firstResponse() {
    const resolve = vi.mocked(CopilotKitV2Panel).mock.lastCall?.[0]?.onThreadResolved;
    if (!resolve) throw new Error("Missing onThreadResolved");
    return resolve;
  }

  it("个人对话在空白页连续点新建不复用历史空会话、不建档，也能关掉移动端列表", async () => {
    listPersonalThreads.mockResolvedValue({ ...TWO_THREADS, groups: [{ label: "今天", cards: [EMPTY_TOP] }] });
    render(<CopilotKitV2Shell initialThreadId={null} />);
    const oldCard = await screen.findByTestId(`chat-thread-${EMPTY_TOP.id}`);
    const toggle = screen.getByTestId("copilotkit-v2-mobile-list-toggle");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByTestId("chat-task-workbench-thread-search").parentElement?.querySelector("kbd")).toHaveTextContent(/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘ K" : "Ctrl K");
    const draft = panel();
    const input = within(draft).getByRole("textbox", { name: "Draft" });
    fireEvent.change(input, { target: { value: "还没写完" } });
    newChat();
    newChat();
    await waitFor(() => expect(input).toHaveFocus());
    expect(input).toHaveValue("还没写完");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(oldCard).toHaveAttribute("data-selected", "false");
    expect(panel()).toBe(draft);
    expect(panel()).not.toHaveAttribute("data-thread-id");
    expect(listPersonalThreads).toHaveBeenCalledTimes(1);
    expect(getThread).not.toHaveBeenCalled();
    expect(createPersonalThread).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it("已有会话切回草稿后只导航一次，首发不卸载流式面板，再次新建清掉已解析的线程", async () => {
    const writeUrl = vi.spyOn(window.history, "replaceState").mockImplementation(() => {});
    render(<CopilotKitV2Shell initialThreadId={THREAD_A.id} />);
    const a = await screen.findByTestId(`chat-thread-${THREAD_A.id}`);
    const previous = panel();
    newChat();
    const draft = panel();
    expect(draft).not.toBe(previous);
    expect(draft).not.toHaveAttribute("data-thread-id");
    expect(a).toHaveAttribute("data-selected", "false");
    newChat();
    expect(panel()).toBe(draft);
    expect(push.mock.calls).toEqual([["/chat"]]);
    expect(createPersonalThread).not.toHaveBeenCalled();

    const sent = { ...THREAD_B, id: "thr-first-send" };
    listPersonalThreads.mockResolvedValue({ ...TWO_THREADS, groups: [{ label: "今天", cards: [sent, THREAD_A] }] });
    await act(async () => firstResponse()(sent.id));
    expect(writeUrl.mock.lastCall?.[2]).toBe(`/chat/${sent.id}`);
    expect(panel()).toBe(draft);
    expect(panel()).toHaveAttribute("data-thread-id", sent.id);
    const sentCard = await screen.findByTestId(`chat-thread-${sent.id}`);
    expect(sentCard).toHaveAttribute("data-selected", "true");

    newChat();
    expect(panel()).not.toBe(draft);
    expect(panel()).not.toHaveAttribute("data-thread-id");
    expect(sentCard).toHaveAttribute("data-selected", "false");
    expect(push.mock.calls).toEqual([["/chat"], ["/chat"]]);
    expect(createPersonalThread).not.toHaveBeenCalled();
  });

  it("首发已提交但还没收到线程 ID 时点新建，旧回执不能抢走第二份草稿", async () => {
    const writeUrl = vi.spyOn(window.history, "replaceState").mockImplementation(() => {});
    render(<CopilotKitV2Shell initialThreadId={null} />);
    await screen.findByTestId(`chat-thread-${THREAD_A.id}`);
    const sending = panel();
    const late = firstResponse();
    const submit = vi.mocked(CopilotKitV2Panel).mock.lastCall?.[0]?.onDraftSubmitted;
    if (!submit) throw new Error("Missing onDraftSubmitted");
    act(() => submit());
    newChat();
    const next = panel();
    expect(next).not.toBe(sending);
    const input = within(next).getByRole("textbox", { name: "Draft" });
    fireEvent.change(input, { target: { value: "第二份草稿" } });
    newChat();
    await act(async () => late("thr-first-request"));
    expect(panel()).toBe(next);
    expect(panel()).not.toHaveAttribute("data-thread-id");
    expect(input).toHaveValue("第二份草稿");
    expect(writeUrl).not.toHaveBeenCalled();
    expect(createPersonalThread).not.toHaveBeenCalled();
    await act(async () => firstResponse()("thr-second-request"));
    expect(panel()).toHaveAttribute("data-thread-id", "thr-second-request");
    expect(writeUrl.mock.lastCall?.[2]).toBe("/chat/thr-second-request");
  });

  it("删除当前会话的请求晚于新建操作完成，移除旧卡片且不跳转到其他会话", async () => {
    let finishDelete!: () => void;
    deleteThread.mockImplementationOnce(() => new Promise<void>((resolve) => { finishDelete = resolve; }));
    render(<CopilotKitV2Shell initialThreadId={THREAD_A.id} />);
    const a = await screen.findByTestId(`chat-thread-${THREAD_A.id}`);
    const wrapper = a.closest<HTMLElement>('[data-testid="chat-thread-selection-actions"]');
    if (!wrapper) throw new Error("thread A card wrapper not found");
    fireEvent.pointerDown(within(wrapper).getByTestId("chat-thread-card-menu-trigger"), { button: 0 });
    fireEvent.click(screen.getByTestId("chat-thread-delete"));
    fireEvent.click(screen.getByTestId("chat-thread-delete-submit"));
    await waitFor(() => expect(deleteThread).toHaveBeenCalledTimes(1));
    newChat();
    const draft = panel();
    listPersonalThreads.mockResolvedValue({ ...TWO_THREADS, groups: [{ label: "今天", cards: [THREAD_B] }] });
    await act(async () => finishDelete());
    expect(screen.queryByTestId("chat-thread-delete-confirm")).not.toBeInTheDocument();
    expect(screen.queryByTestId(`chat-thread-${THREAD_A.id}`)).not.toBeInTheDocument();
    expect(screen.getByTestId(`chat-thread-${THREAD_B.id}`)).toHaveAttribute("data-selected", "false");
    expect(panel()).toBe(draft);
    expect(panel()).not.toHaveAttribute("data-thread-id");
    expect(push.mock.calls).toEqual([["/chat"]]);
    expect(replace).not.toHaveBeenCalled();
  });

  it("旧草稿的首发回调不能抢回后选的会话或新的空白面板", async () => {
    const writeUrl = vi.spyOn(window.history, "replaceState").mockImplementation(() => {});
    render(<CopilotKitV2Shell initialThreadId={null} />);
    const card = await screen.findByTestId(`chat-thread-${THREAD_A.id}`);
    const late = firstResponse();
    fireEvent.click(card);
    await act(async () => late("thr-too-late"));
    expect(panel()).toHaveAttribute("data-thread-id", THREAD_A.id);
    expect(card).toHaveAttribute("data-selected", "true");
    newChat();
    await act(async () => late("thr-too-late"));
    expect(panel()).not.toHaveAttribute("data-thread-id");
    expect(writeUrl).not.toHaveBeenCalled();
    expect(push.mock.calls).toEqual([[`/chat/${THREAD_A.id}`], ["/chat"]]);
  });

  it.each([
    ["provider-bearer", "second-bearer"],
    ["guest-local-offline", "provider-bearer"],
    ["provider-bearer", "guest-local-offline"],
  ])("从 %s 切换到 %s 后拒收上一账号的首发回执", async (before, after) => {
    const writeUrl = vi.spyOn(window.history, "replaceState").mockImplementation(() => {});
    vi.spyOn(guestStore, "hydrateGuestThreadsFromCore").mockResolvedValue(false);
    vi.spyOn(guestStore, "hydrateGuestThreadDetailFromCore").mockResolvedValue(null);
    sessionState.sessionToken = before;
    const view = render(<CopilotKitV2Shell initialThreadId={null} />);
    const late = firstResponse();
    sessionState.sessionToken = after;
    sessionState.userId = "user-after-switch";
    sessionState.currentOrgId = "org-after-switch";
    sessionState.orgIds = [sessionState.currentOrgId];
    view.rerender(<CopilotKitV2Shell initialThreadId={null} />);
    await act(async () => late("thr-other-account"));
    expect(panel()).not.toHaveAttribute("data-thread-id");
    expect(writeUrl).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(getThread).not.toHaveBeenCalled();
    expect(screen.getByTestId("chat-thread-create")).toBeEnabled();
    await act(async () => firstResponse()("thr-current-account"));
    expect(panel()).toHaveAttribute("data-thread-id", "thr-current-account");
  });

  it("项目对话首发前不创建，导航和首发地址保留项目，旧导航计时器不会推回空白页", async () => {
    const writeUrl = vi.spyOn(window.history, "replaceState").mockImplementation(() => {});
    render(<CopilotKitV2Shell initialThreadId={THREAD_A.id} projectId="p-1" />);
    await screen.findByTestId(`chat-thread-${THREAD_A.id}`);
    vi.useFakeTimers();
    newChat();
    newChat();
    expect(panel()).not.toHaveAttribute("data-thread-id");
    expect(createThread).not.toHaveBeenCalled();
    expect(createPersonalThread).not.toHaveBeenCalled();
    expect(listThreads).toHaveBeenCalledTimes(1);
    await act(async () => firstResponse()(THREAD_B.id));
    expect(writeUrl.mock.lastCall?.[2]).toBe(`/chat/${THREAD_B.id}?projectId=p-1`);
    await act(async () => { await vi.advanceTimersByTimeAsync(4_100); });
    expect(push.mock.calls).toEqual([["/chat?projectId=p-1"]]);
    expect(panel()).toHaveAttribute("data-thread-id", THREAD_B.id);
  });

  it("本地离线连续点新建不改历史，保留 guest 路由，首发才选中新会话", async () => {
    sessionState.sessionToken = "guest-local-offline";
    const writeUrl = vi.spyOn(window.history, "replaceState").mockImplementation(() => {});
    vi.spyOn(guestStore, "hydrateGuestThreadsFromCore").mockResolvedValue(false);
    vi.spyOn(guestStore, "hydrateGuestThreadDetailFromCore").mockResolvedValue(null);
    const { threadId } = guestStore.createGuestThread("已有本地对话");
    const history = window.localStorage.getItem(guestStore.GUEST_CHAT_THREADS_STORAGE_KEY);
    const create = vi.spyOn(guestStore, "createGuestThread");
    try {
      render(<CopilotKitV2Shell initialThreadId={threadId} />);
      const card = await screen.findByTestId(`chat-thread-${threadId}`);
      newChat();
      const draft = panel();
      newChat();
      newChat();
      expect(card).toHaveAttribute("data-selected", "false");
      expect(panel()).toBe(draft);
      expect(panel()).not.toHaveAttribute("data-thread-id");
      expect(push.mock.calls).toEqual([["/chat?guest=1"]]);
      expect(create).not.toHaveBeenCalled();
      expect(window.localStorage.getItem(guestStore.GUEST_CHAT_THREADS_STORAGE_KEY)).toBe(history);
      expect(createPersonalThread).not.toHaveBeenCalled();
      guestStore.syncGuestThreadMessages("local-thr-first", [{ id: "m1", role: "user", content: "整理报告" }]);
      await act(async () => firstResponse()("local-thr-first"));
      expect(writeUrl.mock.lastCall?.[2]).toBe("/chat/local-thr-first?guest=1");
      expect(panel()).toBe(draft);
      expect(panel()).toHaveAttribute("data-thread-id", "local-thr-first");
      const sent = await screen.findByTestId("chat-thread-local-thr-first");
      expect(sent).toHaveAttribute("data-selected", "true");
      expect(sent).toHaveTextContent("整理报告");
    } finally {
      window.localStorage.removeItem(guestStore.GUEST_CHAT_THREADS_STORAGE_KEY);
    }
  });

  it("新建清除搜索词和已提交的筛选条件，让首发会话可见", async () => {
    vi.spyOn(window.history, "replaceState").mockImplementation(() => {});
    const unfiltered = [THREAD_A];
    listPersonalThreads.mockImplementation(({ q }) => Promise.resolve({
      ...TWO_THREADS, groups: q ? [] : [{ label: "今天", cards: [...unfiltered] }],
    }));
    render(<CopilotKitV2Shell initialThreadId={null} />);
    await screen.findByTestId(`chat-thread-${THREAD_A.id}`);
    const search = screen.getByTestId("chat-task-workbench-thread-search");
    fireEvent.change(search, { target: { value: "不匹配" } });
    await screen.findByTestId("chat-task-workbench-thread-search-empty");
    newChat();
    expect(search).toHaveValue("");
    await screen.findByTestId(`chat-thread-${THREAD_A.id}`);
    expect(listPersonalThreads.mock.lastCall?.[0].q).toBeNull();
    expect(createPersonalThread).not.toHaveBeenCalled();
    unfiltered.unshift(THREAD_B);
    await act(async () => firstResponse()(THREAD_B.id));
    expect(await screen.findByTestId(`chat-thread-${THREAD_B.id}`)).toHaveAttribute("data-selected", "true");
  });

  it("英文历史中的空对话保留默认标题，新建不会选中或覆盖它", async () => {
    listPersonalThreads.mockResolvedValue({ ...TWO_THREADS, groups: [{ label: "Today", cards: [EMPTY_TOP] }] });
    render(<I18nProvider initialLocale="en"><CopilotKitV2Shell initialThreadId={null} /></I18nProvider>);
    const oldCard = await screen.findByTestId(`chat-thread-${EMPTY_TOP.id}`);
    expect(oldCard).toHaveTextContent("New conversation");
    fireEvent.click(screen.getByRole("button", { name: "New conversation" }));
    expect(oldCard).toHaveAttribute("data-selected", "false");
    expect(createPersonalThread).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it("首次列表仍在加载时连续点新建也不触发创建或重复拉取", async () => {
    sessionState.sessionToken = "create-while-loading-bearer";
    let resolveList!: (value: typeof TWO_THREADS) => void;
    listPersonalThreads.mockImplementationOnce(() => new Promise((resolve) => { resolveList = resolve; }));
    render(<CopilotKitV2Shell initialThreadId={null} />);
    await screen.findByTestId("loading");
    newChat();
    newChat();
    resolveList(TWO_THREADS);
    await screen.findByTestId(`chat-thread-${THREAD_A.id}`);
    expect(listPersonalThreads).toHaveBeenCalledTimes(1);
    expect(createPersonalThread).not.toHaveBeenCalled();
    expect(panel()).not.toHaveAttribute("data-thread-id");
    expect(push).not.toHaveBeenCalled();
  });
});


describe("composer permissions are independent of side-panel resources", () => {
  it("lets a personal-thread owner confirm HITL requests without a project approval capability", async () => {
    render(<CopilotKitV2Shell initialThreadId={THREAD_A.id} />);
    await waitFor(() => expect(screen.getByTestId("stub-copilotkit-v2-panel")).toHaveAttribute("data-can-decide", "true"));
  });
  it("keeps a project observer unable to confirm HITL requests", async () => {
    getThread.mockResolvedValue({
      thread: { id: "thr-a", projectId: "project-observed", groupId: null, visibilityScope: "private", phase: "onsite", archived: false, createdBy: "user-other", lastActivityAt: "2026-08-27T00:00:00.000Z", version: 0 },
      messages: [], rightTabs: [], capabilities: ["thread.read", "artifact.readonly"],
    });
    render(<CopilotKitV2Shell initialThreadId={THREAD_A.id} projectId="project-observed" />);
    await waitFor(() => expect(screen.getByTestId("stub-copilotkit-v2-panel")).toHaveAttribute("data-can-decide", "false"));
  });
  it("enables an authorized composer even if artifacts and attachments never settle", async () => {
    listThreadArtifacts.mockImplementation(() => new Promise(() => {}));
    listThreadAttachments.mockImplementation(() => new Promise(() => {}));
    render(<CopilotKitV2Shell initialThreadId={THREAD_A.id} />);
    await waitFor(() => expect(screen.getByTestId("stub-copilotkit-v2-panel")).toHaveAttribute("data-can-write", "true"));
  });
  it("does not infer write permission when the authoritative detail read fails", async () => {
    getThread.mockRejectedValue(new Error("unavailable"));
    render(<CopilotKitV2Shell initialThreadId={THREAD_A.id} />);
    await waitFor(() => expect(getThread).toHaveBeenCalled());
    expect(screen.getByTestId("stub-copilotkit-v2-panel")).toHaveAttribute("data-can-write", "false");
  });
});


describe("native host navigation adapter", () => {
  it("uses the host route for selection and reads query thread on browser back", async () => {
    const hostPath = (id: string | null) => `/projects/p1?tab=content&sub=aidt-2&thread=${id ?? ""}`;
    render(<CopilotKitV2Shell initialThreadId={THREAD_A.id} threadPath={hostPath} threadFromLocation={() => THREAD_A.id} />);
    await screen.findByTestId(`chat-thread-${THREAD_B.id}`);
    fireEvent.click(screen.getByTestId(`chat-thread-${THREAD_B.id}`));
    expect(push).toHaveBeenCalledWith(hostPath(THREAD_B.id));
    act(() => window.dispatchEvent(new PopStateEvent("popstate")));
    await waitFor(() => expect(screen.getByTestId(`chat-thread-${THREAD_A.id}`)).toHaveAttribute("data-selected", "true"));
  });
});

it("places the existing owner-only share button in the host header", async () => {
  function Host() {
    const [target, setTarget] = React.useState<HTMLDivElement | null>(null);
    return <I18nProvider initialLocale="zh-CN">
      <div ref={setTarget} data-testid="outer-header" />
      <CopilotKitV2Shell initialThreadId={THREAD_A.id} threadShareTarget={target} singleConversation />
    </I18nProvider>;
  }
  render(<Host />);
  expect(await within(screen.getByTestId("outer-header")).findByRole("button", { name: "分享" })).toBeVisible();
  expect(screen.queryByTestId("copilotkit-v2-thread-topbar")).toBeNull();
});

it("clears the unavailable conversation before the route finishes navigating", () => {
  render(<CopilotKitV2Shell initialThreadId={THREAD_A.id} />);
  const panel = screen.getByTestId("stub-copilotkit-v2-panel");
  fireEvent.click(screen.getByRole("button", { name: "Leave unavailable conversation" }));
  expect(push).toHaveBeenLastCalledWith("/chat");
  expect(screen.queryByRole("button", { name: "Leave unavailable conversation" })).toBeNull();
  expect(screen.getByTestId("stub-copilotkit-v2-panel")).not.toBe(panel);
});

it("restores the adjusted session width and collapsed state after remounting", async () => {
  const widthKey = panelWidthStorageKey(CHAT_SESSION_WIDTH.id);
  const collapsedKey = "chat.sessionListCollapsed";
  const first = render(<CopilotKitV2Shell initialThreadId={null} />);
  try {
    await screen.findByTestId("chat-thread-thr-a");
    const splitter = screen.getByTestId("chat-session-resize");
    fireEvent.keyDown(splitter, { key: "ArrowLeft", shiftKey: true });
    const adjusted = CHAT_SESSION_WIDTH.reset - 5;
    expect(splitter).toHaveAttribute("aria-valuenow", String(adjusted));
    expect(window.localStorage.getItem(widthKey)).toBe(String(adjusted));
    fireEvent.click(screen.getByTestId("chat-session-list-toggle"));
    expect(screen.getByTestId("copilotkit-v2-thread-sidebar")).toHaveClass("md:hidden");
    first.unmount();

    render(<CopilotKitV2Shell initialThreadId={null} />);
    await screen.findByTestId("chat-thread-thr-a");
    const toggle = screen.getByTestId("chat-session-list-toggle");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    const restoredToggle = screen.getByTestId("chat-session-list-toggle");
    expect(restoredToggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByTestId("chat-sidebar-brand-header")).toContainElement(restoredToggle);
    expect(screen.getByTestId("chat-session-resize")).toHaveAttribute("aria-valuenow", String(adjusted));
  } finally {
    window.localStorage.removeItem(widthKey);
    window.localStorage.removeItem(collapsedKey);
  }
});
