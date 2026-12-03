/**
 * issue #2860 —— 恢复路径不再只等一个可能永远不来的事件：权威读读到"还在跑"后有界复读。
 * 幽灵 run 场景（API 重启，run 卡 running、WS 连得上但零事件）此前会让「正在恢复上次
 * 未完成的任务…」永远不动。这里把事件流 mock 成"connected 但静默"，只靠复读收敛。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";

const { getAgentRun, connection } = vi.hoisted(() => ({ getAgentRun: vi.fn(), connection: { state: "connected" } }));
vi.mock("@/lib/agent-run", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/agent-run")>()),
  getAgentRun,
}));
vi.mock("@/lib/agent-kernel-stream", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/agent-kernel-stream")>()),
  // WS 连上了、但永远不来事件——重启后回放缓冲为空的真实形状。
  useAgentKernelRunStream: () => ({ reconnectState: connection.state, attempts: 0 }),
}));

import { useCopilotKitV2RunRestore, type RunRestoreOutcome } from "@/lib/copilotkit-v2-run-restore";

const running = { runId: "run-1", status: "running", error: null } as never;
const interrupted = { runId: "run-1", status: "failed", error: "RUN_INTERRUPTED" } as never;

beforeEach(() => { vi.useFakeTimers(); getAgentRun.mockReset(); connection.state = "connected"; });
afterEach(() => { vi.useRealTimers(); });

async function flush(ms: number): Promise<void> {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}

describe("useCopilotKitV2RunRestore —— 有界复读（issue #2860）", () => {
  it("服务端回收器把幽灵 run 收敛成 failed(RUN_INTERRUPTED) 后，复读读到终态 ⇒ settled，不必等事件", async () => {
    getAgentRun.mockResolvedValueOnce(running).mockResolvedValueOnce(running).mockResolvedValue(interrupted);
    const outcomes: RunRestoreOutcome[] = [];
    const { result } = renderHook(() => useCopilotKitV2RunRestore("run-1", "bearer", (o) => void outcomes.push(o)));
    await flush(0);
    expect(result.current.isRestoring).toBe(false);
    expect(result.current.status).toBe("running");
    await flush(5_000 * 2 + 100);
    expect(outcomes).toEqual([{ kind: "settled", view: interrupted }]);
    expect(result.current.isRestoring).toBe(false);
    expect(getAgentRun).toHaveBeenCalledTimes(3);
  });

  it("authoritatively running beyond the old budget remains attached without requesting a new run", async () => {
    getAgentRun.mockResolvedValue(running);
    const outcomes: RunRestoreOutcome[] = [];
    const { result, unmount } = renderHook(() => useCopilotKitV2RunRestore("run-1", "bearer", o => void outcomes.push(o)));
    await flush(0);
    expect(result.current.isRestoring).toBe(false);
    await flush(240_000);
    expect(outcomes).toEqual([]);
    expect(result.current).toMatchObject({ runId: "run-1", status: "running", isRestoring: false });
    unmount();
  });

  it.each(["paused", "awaiting_tool_permission"])("restores %s immediately and follows the same run to completion", async status => {
    getAgentRun.mockResolvedValueOnce({ ...running as object, status }).mockResolvedValue(interrupted);
    const outcomes: RunRestoreOutcome[] = [];
    const { result } = renderHook(() => useCopilotKitV2RunRestore("run-1", "bearer", o => void outcomes.push(o)));
    await flush(0);
    expect(result.current).toMatchObject({ runId: "run-1", status, isRestoring: false });
    await flush(5000);
    expect(outcomes).toEqual([{ kind: "settled", view: interrupted }]);
  });

  it("首次权威读就是终态 ⇒ 立即 settled，一次复读都不发（#2825 行为不变）", async () => {
    getAgentRun.mockResolvedValue(interrupted);
    const outcomes: RunRestoreOutcome[] = [];
    renderHook(() => useCopilotKitV2RunRestore("run-1", "bearer", (o) => void outcomes.push(o)));
    await flush(0);
    expect(outcomes).toEqual([{ kind: "settled", view: interrupted }]);
    await flush(30_000);
    expect(getAgentRun).toHaveBeenCalledTimes(1);
  });
});

it("failed WS final-read cannot stop polling while a slow authoritative read still says running", async () => {
  let resolveRead!: (value: unknown) => void;
  getAgentRun.mockResolvedValue(running);
  const outcomes: RunRestoreOutcome[] = [];
  const { result, rerender } = renderHook(() => useCopilotKitV2RunRestore("run-1", "bearer", o => void outcomes.push(o)));
  await flush(0);
  getAgentRun.mockImplementationOnce(() => new Promise(resolve => { resolveRead = resolve; }));
  connection.state = "failed";
  rerender();
  await flush(6000); // Cross a poll tick while the WS fallback read is pending.
  await act(async () => { resolveRead(running); });
  expect(result.current).toMatchObject({ runId: "run-1", status: "running", isRestoring: false });
  getAgentRun.mockResolvedValue(interrupted);
  await flush(5000);
  expect(outcomes).toEqual([{ kind: "settled", view: interrupted }]);
});

it.each(['failure','unauthorized'] as const)('#6456 old restore %s cannot settle or clear restoring for a new owner',async(kind)=>{
 let finishA!:(v:unknown)=>void,rejectA!:(e:unknown)=>void,finishB!:(v:unknown)=>void;
 getAgentRun.mockImplementationOnce(()=>new Promise((resolve,reject)=>{finishA=resolve;rejectA=reject})).mockImplementationOnce(()=>new Promise(resolve=>{finishB=resolve}));
 const outcomes:RunRestoreOutcome[]=[];
 const {result,rerender}=renderHook(({run,owner})=>useCopilotKitV2RunRestore(run,'bearer',o=>outcomes.push(o),owner),{initialProps:{run:'old-run',owner:'old-attempt'}});
 rerender({run:'new-run',owner:'new-attempt'});
 await act(async()=>{if(kind==='failure')finishA({runId:'old-run',status:'failed',error:'CREDIT_REQUIRED'});else{const {ApiError}=await import('@/lib/api-client');rejectA(new ApiError(401,'expired',{}));}});
 expect(outcomes).toEqual([]);expect(result.current).toMatchObject({runId:'new-run',isRestoring:true});
 await act(async()=>{finishB({runId:'new-run',status:'succeeded',error:null});});
 expect(outcomes).toEqual([{kind:'settled',view:{runId:'new-run',status:'succeeded',error:null}}]);
});

it("keeps the original run through an offline outage longer than the retry budget", async () => {
  const network = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  try {
    getAgentRun.mockResolvedValue(running);
    const settled = vi.fn();
    const { result, rerender } = renderHook(() => useCopilotKitV2RunRestore("run-1", "bearer", settled));
    await flush(0);
    network.mockReturnValue(false);
    getAgentRun.mockRejectedValue(new TypeError("Failed to fetch"));
    connection.state = "failed";
    rerender();
    await flush(240_000);
    expect(settled).not.toHaveBeenCalled();
    expect(result.current.runId).toBe("run-1");

    network.mockReturnValue(true);
    const succeeded = { runId: "run-1", status: "succeeded" };
    getAgentRun.mockResolvedValue(succeeded);
    await flush(5000);
    expect(getAgentRun.mock.lastCall?.slice(0, 2)).toEqual(["run-1", "bearer"]);
    expect(settled.mock.calls).toEqual([[{ kind: "settled", view: succeeded }]]);
  } finally {
    network.mockRestore();
  }
});
