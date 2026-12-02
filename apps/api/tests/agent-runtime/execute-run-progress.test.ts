/**
 * #742 -- the `completeWithProgress` branch in `execute-run.ts`'s `executeClaimed`.
 *
 * Same philosophy as the (now-retired) `tool-calling-loop.test.ts` had for #725:
 * `execute-run.ts` is pure application code over `ExecuteAgentRunDeps`'s ports, so a fully
 * in-memory fake `AgentRunStore`/`ModelCallPort` is the right level to prove "a provider
 * that reports progress events gets each one recorded as a real `tool_call` step, in
 * order, before the final answer" -- none of which is a SQL/RLS behaviour.
 *
 * ⚠ This proves the PLUMBING (`execute-run.ts` ↔ `ModelCallPort.completeWithProgress`),
 * against a FAKE provider -- it does not and cannot prove that a real `DeepAgentModelProvider`
 * (issue #740/#747, not yet landed) maps a real `deepagents` run's actual state into
 * `ModelCallProgressEvent` correctly. See `ModelCallProgressEvent`'s own doc comment in
 * `ports.ts` and issue #742's comment thread for that unverified half.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { toOrgId } from "../../src/domain/org-id";
import { executeQueuedRuns, type ExecuteAgentRunDeps } from "../../src/application/agent-run/execute-run";
import type {
  AgentRunStore, AppendedRunDelta, AppendedRunStep, ClaimOutcome, ClaimedAgentRun,
  ModelCallInput, ModelCallPort, ModelCallProgressEvent, PinnedSkillContent, RunDelta,
  RunFailureCode, RunLocator, RunProjection, ThreadHistoryMessage,
} from "../../src/application/agent-run/ports";
import { ModelCallError } from "../../src/application/agent-run/ports";
import { isContextIndependentRequest, isReadOnlyRoleIntroduction } from "../../src/application/agent-run/role-introduction-context";
import { ROLE_CONTEXT_GUIDANCE } from "../../src/application/agent-run/role-context-guidance";
import { classifyModelCallFailureReason } from "../../src/domain/agent-run/model-call-failure-reason";
import type { Guarded } from "../../src/application/security/permission-filter";
import type { ExecutionEventInput } from "@repo/contracts/execution-journal";

const ORG = toOrgId("org-i742-progress");

const SKILL: PinnedSkillContent = {
  versionId: "skill-version-1", content: "# 画一张流程图", stableName: "diagram-maker", name: "画图技能",
};

function baseRun(overrides: Partial<ClaimedAgentRun> = {}): ClaimedAgentRun {
  return {
    runId: "run-1", threadId: "thread-1", projectId: "proj-1", inputMessageId: "msg-1", requesterUserId: "user-1",
    inputText: "帮我画一张架构图", inputAttachments: [], agentId: "agent-1", agentVersionId: "agent-version-1",
    instructions: "你是通用助手", skillVersionIds: [SKILL.versionId],
    modelProvider: "deep-agent-fake", modelId: "deep-agent", pendingDecision: null,
    ...overrides,
  };
}

function fakeStore(
  run: ClaimedAgentRun,
  pinnedSkills: readonly PinnedSkillContent[] = [SKILL],
): AgentRunStore & {
  readonly steps: AppendedRunStep[];
  readonly executionEvents: ExecutionEventInput[];
  readonly output: { text: string; finalStepSeq: number } | null;
  readonly failedWith: RunFailureCode | null;
  readonly failedReason: string | null;
} {
  const state = {
    steps: [] as AppendedRunStep[],
    executionEvents: [] as ExecutionEventInput[],
    output: null as { text: string; finalStepSeq: number } | null,
    failedWith: null as RunFailureCode | null,
    failedReason: null as string | null,
  };
  const unused = (name: string) => async (): Promise<never> => {
    throw new Error(`fakeStore.${name} not expected to be called by this test`);
  };
  return {
    get steps() { return state.steps; },
    get executionEvents() { return state.executionEvents; },
    appendExecutionEvent: async (_orgId, _runId, event: ExecutionEventInput) => {
      state.executionEvents.push(event);
    },
    get output() { return state.output; },
    get failedWith() { return state.failedWith; },
    get failedReason() { return state.failedReason; },
    claimQueued: async (): Promise<readonly ClaimOutcome[]> => [{ kind: "executable", run }],
    reclaimStaleRunning: unused("reclaimStaleRunning"),
    readPinnedSkills: async (): Promise<readonly PinnedSkillContent[]> => pinnedSkills,
    appendStep: async (_orgId, step: AppendedRunStep) => { state.steps.push(step); },
    appendModelDelta: async (_orgId, _delta: AppendedRunDelta) => {
      throw new Error("no delta append expected on the completeWithProgress path");
    },
    readModelDeltas: async (): Promise<readonly RunDelta[]> => [],
    storeOutputAwaitingWriteback: async (
      _orgId, _runId, output: { text: string; finalStepSeq: number },
    ) => { state.output = output; },
    failRun: async (_orgId, _runId, code: RunFailureCode, reason?: string | null) => {
      state.failedWith = code;
      state.failedReason = reason ?? null;
    },
    async markAwaitingToolPermission() { throw new Error('unexpected markAwaitingToolPermission in this test'); },
    async approveAndRequeue() { throw new Error('unexpected approveAndRequeue in this test'); return false; },
    async denyAndRequeue() { throw new Error('unexpected denyAndRequeue in this test'); return false; },
    async editAndRequeue() { throw new Error('unexpected editAndRequeue in this test'); return false; },
    claimWritebackPending: unused("claimWritebackPending"),
    commitWriteback: unused("commitWriteback"),
    recordWritebackAttempt: unused("recordWritebackAttempt"),
    reopenForWritebackRetry: unused("reopenForWritebackRetry"),
    appendWritebackFailure: unused("appendWritebackFailure"),
    findLocator: async (): Promise<RunLocator | null> => null,
    findAwaitingToolPermissionRunId: async (): Promise<string | null> => null,
    readRun: async (): Promise<Guarded<RunProjection> | null> => null,
    readThreadHistory: async (): Promise<readonly ThreadHistoryMessage[]> => [],
    readThreadContextState: async () => null,
    upsertThreadContextState: async () => true,
    // Phase 14 F15 -- audit-only read this executor-focused fake never exercises.
    readRunTranscriptSteps: async () => null,
  };
}

function deps(runs: AgentRunStore, model: ModelCallPort): ExecuteAgentRunDeps {
  let clock = 0;
  return {
    runs, model,
    clock: { now: () => new Date(clock++).toISOString(), newStepId: () => `step-${clock}` },
    log: vi.fn(),
  };
}

/** A fake provider that reports a fixed sequence of progress events, then the final text. */
function progressProvider(
  events: readonly ModelCallProgressEvent[],
  finalText: string,
): ModelCallPort & { readonly seenInputs: ModelCallInput[] } {
  const seenInputs: ModelCallInput[] = [];
  return {
    seenInputs,
    complete: async () => { throw new Error("complete() not expected when completeWithProgress exists"); },
    completeWithProgress: async (input, onProgress) => {
      seenInputs.push(input);
      for (const event of events) await onProgress(event);
      return { text: finalText };
    },
  };
}

describe("#742 executeClaimed: completeWithProgress branch", () => {
  it("preserves already archived image provider attachments through script processing and writeback", async () => {
    const store = fakeStore(baseRun({ modelProvider: "bailian-image", skillVersionIds: [] }), []);
    const files = [{ name: "generated-image.png", mime: "image/png", sizeBytes: 123, objectKey: "agent-run-outputs/test/image.png" }];
    await executeQueuedRuns(deps(store, { complete: async () => ({ text: "图片已生成", files }) }), { orgId: ORG });
    expect(store.failedWith).toBeNull();
    expect(store.output).toMatchObject({ text: "图片已生成", files });
  });

  it("records each progress event as a real tool_call step, in order, before the terminal model_called step", async () => {
    const run = baseRun();
    const store = fakeStore(run);
    const events: ModelCallProgressEvent[] = [
      { toolName: "list_org_skills", toolArgsSummary: null, toolResultSummary: "- diagram-maker：画图技能", planningNote: null },
      {
        toolName: "call_skill", toolArgsSummary: '{"skill_stable_name":"diagram-maker","task":"画一张架构图"}',
        toolResultSummary: "已生成流程图：...", planningNote: "我需要调用画图技能来完成这个任务",
      },
    ];
    const model = progressProvider(events, "已经帮你画好架构图了。");

    const executed = await executeQueuedRuns(deps(store, model), { orgId: ORG });

    expect(executed).toBe(1);
    expect(store.failedWith).toBeNull();
    expect(store.output).toEqual({ text: "已经帮你画好架构图了。", finalStepSeq: 5, files: [] });

    // step seq 0/1 are the run's own acceptance steps (not appended by this file); seq 2 is
    // context_built (appended by executeClaimed itself, not asserted here); seq 3/4 are the
    // two tool_call steps this test cares about; seq 5 is the terminal model_called step.
    const toolCallSteps = store.steps.filter((s) => s.kind === "tool_call");
    expect(toolCallSteps).toHaveLength(2);
    expect(toolCallSteps[0]).toMatchObject({
      seq: 3, status: "succeeded", toolName: "list_org_skills",
      toolArgsSummary: null, toolResultSummary: "- diagram-maker：画图技能", planningNote: null,
    });
    expect(toolCallSteps[1]).toMatchObject({
      seq: 4, status: "succeeded", toolName: "call_skill",
      toolResultSummary: "已生成流程图：...", planningNote: "我需要调用画图技能来完成这个任务",
    });

    const modelCalledStep = store.steps.find((s) => s.kind === "model_called");
    expect(modelCalledStep).toMatchObject({ seq: 5, status: "succeeded" });
  });

  /**
   * #3063 反证 —— #3058 之后 `stable_name` 是合规 slug（中文展示名 ⇒ `skill-<8 位 hex>`），
   * 线上唯一带身份的字符串再也不能直接给人看。run 侧本来就把这批 skill 读进来了
   * （`readPinnedSkills` 的 `name`），这里证明它把展示名快照进了 `tool_start` 事件。
   * 撤掉 `execute-run.ts` 里的 `skillDisplayNameField(...)` 展开，本用例立刻红。
   */
  it("#3063 call_skill 的 tool_start 事件带上展示名快照（中文名 + skill-xxxxxxxx 身份）", async () => {
    const chineseSkill: PinnedSkillContent = {
      versionId: "skill-version-zh", content: "# 会议纪要", stableName: "skill-9f3a1b7c", name: "会议纪要整理",
    };
    const run = baseRun({ skillVersionIds: [chineseSkill.versionId] });
    const store = fakeStore(run, [chineseSkill]);
    // `tool_start` 执行事件只由 `phase: "in_progress"` 那一帧产生（工具刚被宣布调用），
    // 所以按真实 provider 的两帧节奏来：宣布 → 结果。
    const model = progressProvider([
      {
        toolName: "call_skill", phase: "in_progress", toolCallId: "call-1",
        toolArgsSummary: '{"skill_stable_name":"skill-9f3a1b7c","task":"整理会议纪要"}',
        toolResultSummary: null, planningNote: null,
      },
      {
        toolName: "call_skill", phase: "complete", toolCallId: "call-1",
        toolArgsSummary: '{"skill_stable_name":"skill-9f3a1b7c","task":"整理会议纪要"}',
        toolResultSummary: "已整理", planningNote: null,
      },
      // 非 call_skill 的一跳：绝不能被塞进一个它根本没有的技能名。
      {
        toolName: "read_file", phase: "in_progress", toolCallId: "call-2",
        toolArgsSummary: '{"path":"/a.md"}', toolResultSummary: null, planningNote: null,
      },
    ], "已经帮你整理好会议纪要了。");

    await executeQueuedRuns(deps(store, model), { orgId: ORG });

    const starts = store.executionEvents.filter((e) => e.kind === "tool_start");
    expect(starts).toHaveLength(2);
    expect(starts[0]).toMatchObject({ toolName: "call_skill", skillDisplayName: "会议纪要整理" });
    expect(starts[1]).not.toHaveProperty("skillDisplayName");
  });

  it("#3063 挂的 skill 里找不到这个 stable_name ⇒ 不猜名字，键缺席（展示层退回原样回显）", async () => {
    const run = baseRun();
    const store = fakeStore(run, [SKILL]);
    const model = progressProvider([
      {
        toolName: "call_skill", phase: "in_progress", toolCallId: "call-1",
        toolArgsSummary: '{"skill_stable_name":"skill-deadbeef","task":"x"}',
        toolResultSummary: null, planningNote: null,
      },
    ], "好了。");

    await executeQueuedRuns(deps(store, model), { orgId: ORG });

    const start = store.executionEvents.find((e) => e.kind === "tool_start");
    expect(start).toMatchObject({ toolName: "call_skill" });
    expect(start).not.toHaveProperty("skillDisplayName");
  });

  it("zero progress events is a valid run -- the final answer alone is enough", async () => {
    const run = baseRun();
    const store = fakeStore(run);
    const model = progressProvider([], "不需要调用任何技能，直接回答。");

    await executeQueuedRuns(deps(store, model), { orgId: ORG });

    expect(store.failedWith).toBeNull();
    expect(store.steps.filter((s) => s.kind === "tool_call")).toHaveLength(0);
    expect(store.output).toEqual({ text: "不需要调用任何技能，直接回答。", finalStepSeq: 3, files: [] });
  });

  it("empty final text is a failure, not a fabricated empty reply -- even with progress events recorded", async () => {
    const run = baseRun();
    const store = fakeStore(run);
    const model = progressProvider(
      [{ toolName: "call_skill", toolArgsSummary: "{}", toolResultSummary: "结果", planningNote: null }],
      "   ", // whitespace-only -- same discipline as the plain-call branch's empty-content check
    );

    await executeQueuedRuns(deps(store, model), { orgId: ORG });

    expect(store.failedWith).toBe("MODEL_CALL_FAILED");
    // The progress event it DID manage to report before failing stays recorded -- a failed
    // run's steps are not retroactively erased, same discipline the retired TS tool loop had.
    expect(store.steps.filter((s) => s.kind === "tool_call")).toHaveLength(1);
    expect(store.output).toBeNull();
  });

  it("a provider error mid-stream of progress events fails the run with that error's code", async () => {
    const run = baseRun();
    const store = fakeStore(run);
    const model: ModelCallPort = {
      complete: async () => { throw new Error("not expected"); },
      completeWithProgress: async (_input, onProgress) => {
        await onProgress({ toolName: "call_skill", toolArgsSummary: "{}", toolResultSummary: "部分结果", planningNote: null });
        throw new ModelCallError("MODEL_CALL_FAILED", "deep agent run ended with status \"error\"");
      },
    };

    await executeQueuedRuns(deps(store, model), { orgId: ORG });

    expect(store.failedWith).toBe("MODEL_CALL_FAILED");
    expect(store.steps.filter((s) => s.kind === "tool_call")).toHaveLength(1);
    expect(store.output).toBeNull();
  });

  it("#3033 a non-ModelCallError from the provider path is logged with its name and message, not swallowed", async () => {
    // PgNativeSessionOwner throws bare `Error('native_session_*')` before the Deep Agent is ever
    // reached; before #3033 the log said only "unexpected model call failure" and production
    // triage had nothing to go on. The response-side invariant is untouched: still the enum code.
    const run = baseRun();
    const store = fakeStore(run);
    const model: ModelCallPort = {
      complete: async () => { throw new Error("not expected"); },
      completeWithProgress: async () => { throw new Error("native_session_provision_failed_no_replay"); },
    };
    const d = deps(store, model);

    await executeQueuedRuns(d, { orgId: ORG });

    expect(store.failedWith).toBe("MODEL_CALL_FAILED");
    const entry = (d.log as ReturnType<typeof vi.fn>).mock.calls.find(([msg]) => msg === "agent run model call failed");
    expect(entry).toBeDefined();
    expect((entry![1] as { detail: string }).detail).toBe(
      "unexpected model call failure: Error: native_session_provision_failed_no_replay",
    );
    // 反证：ModelCallError 的 detail 仍原样透传，没有被新前缀污染
    const model2: ModelCallPort = {
      complete: async () => { throw new Error("not expected"); },
      completeWithProgress: async () => { throw new ModelCallError("MODEL_CALL_FAILED", "deep agent run ended with status \"error\""); },
    };
    const store2 = fakeStore(baseRun());
    const d2 = deps(store2, model2);
    await executeQueuedRuns(d2, { orgId: ORG });
    const entry2 = (d2.log as ReturnType<typeof vi.fn>).mock.calls.find(([msg]) => msg === "agent run model call failed");
    expect((entry2![1] as { detail: string }).detail).toBe("deep agent run ended with status \"error\"");
  });

  it("completeWithProgress takes priority over completeStream when a provider (hypothetically) had both", async () => {
    const run = baseRun();
    const store = fakeStore(run);
    let streamCalled = false;
    const model: ModelCallPort = {
      complete: async () => { throw new Error("not expected"); },
      completeStream: async () => { streamCalled = true; return { text: "should not be used" }; },
      completeWithProgress: async (_input, onProgress) => {
        await onProgress({ toolName: "call_skill", toolArgsSummary: "{}", toolResultSummary: "r", planningNote: null });
        return { text: "progress path used" };
      },
    };

    await executeQueuedRuns(deps(store, model), { orgId: ORG });

    expect(streamCalled).toBe(false);
    expect(store.output?.text).toBe("progress path used");
  });
});

/**
 * issue #3403 ② —— 「工具卡永远停在『正在执行』，而整轮已报失败」。
 *
 * 判据刻意**落在「这次工具调用最终有没有终态」**上，不是「有没有 spinner」、也不是
 * 「有没有错误信息」——现状已经满足后两者（#3316 让图标不再转、横幅照旧写着失败），
 * 缺的是账本里那条 `tool_end`。前端 `traceEntries` 只认 `tool_end` 才会把一行从
 * `running` 翻成终态，所以**只要产生端不写，展示层再改也变不出来**，刷新后照旧卡住。
 */
describe("#3403 ② every started tool call reaches a terminal state when the run terminates", () => {
  const openedButNeverReturned = async (
    _input: ModelCallInput,
    onProgress: (e: ModelCallProgressEvent) => Promise<void>,
  ): Promise<never> => {
    // 人类 2026-09-11 实测的形状：第 5 次 execute 开始了，模型再也没有交回 ToolMessage。
    await onProgress({
      toolName: "execute", phase: "in_progress", toolCallId: "call-render-office",
      toolArgsSummary: JSON.stringify({ command: "python3 /skills/pptx-create/scripts/render-office.py /workspace/a.pptx /workspace/p", timeout: 60 }),
      toolResultSummary: null, planningNote: null,
    });
    throw new ModelCallError("MODEL_CALL_FAILED", "deep agent run did not reach a terminal state within 300000ms");
  };

  it("a failed run closes the tool call that never returned", async () => {
    const run = baseRun();
    const store = fakeStore(run);
    const model: ModelCallPort = {
      complete: async () => { throw new Error("not expected"); },
      completeWithProgress: openedButNeverReturned,
    };

    await executeQueuedRuns(deps(store, model), { orgId: ORG });

    expect(store.failedWith).toBe("MODEL_CALL_FAILED");
    const starts = store.executionEvents.filter((e) => e.kind === "tool_start");
    expect(starts).toHaveLength(1);
    const ends = store.executionEvents.filter((e) => e.kind === "tool_end");
    // 不变量：每一条 `tool_start` 都必须有同 `toolCallId` 的 `tool_end`。
    expect(ends.map((e) => (e as { toolCallId: string }).toolCallId).sort())
      .toEqual(starts.map((e) => (e as { toolCallId: string }).toolCallId).sort());
    const closed = ends[0] as { ok: boolean; result: unknown; toolName: string };
    expect(closed.ok).toBe(false);
    expect(closed.toolName).toBe("execute");
    // 不伪造结果：这句话说的是「没有收到结果」，不是宣称工具自己失败了。
    expect(String(closed.result)).toContain("没有收到这次工具调用的结果");
    // 补出来的终态必须排在 tool_start 之后（前端按顺序折叠）。
    expect(store.executionEvents.findIndex((e) => e.kind === "tool_end"))
      .toBeGreaterThan(store.executionEvents.findIndex((e) => e.kind === "tool_start"));
  });

  it("a tool call that DID return is closed exactly once -- the terminal sweep does not double-close", async () => {
    const run = baseRun();
    const store = fakeStore(run);
    const model: ModelCallPort = {
      complete: async () => { throw new Error("not expected"); },
      completeWithProgress: async (_input, onProgress) => {
        await onProgress({ toolName: "write_file", phase: "in_progress", toolCallId: "call-write", toolArgsSummary: "{}", toolResultSummary: null, planningNote: null });
        await onProgress({ toolName: "write_file", toolCallId: "call-write", toolArgsSummary: "{}", toolResultSummary: "ok", planningNote: null });
        throw new ModelCallError("MODEL_CALL_FAILED", "deep agent run ended with status \"error\"");
      },
    };

    await executeQueuedRuns(deps(store, model), { orgId: ORG });

    const ends = store.executionEvents.filter((e) => e.kind === "tool_end");
    expect(ends).toHaveLength(1);
    // 真实结果没有被「本轮已终止」那句话覆盖掉。
    expect((ends[0] as { ok: boolean }).ok).toBe(true);
  });
});

/**
 * issue #3403 ④ —— 「失败原因说错了」。
 *
 * 判据刻意**落在「用户看见的那句话说出了真实成因」**，不是「有没有错误信息」——
 * 现状已经有错误信息，问题是它把一次卡住的**工具调用**说成了「模型没能返回可用结果」，
 * 而 #3211 那六条按措辞匹配的规则把这一幕归进 `provider_timeout`（「智能体服务没跑完」），
 * 仍然指向模型侧。真正的判据只有一条：成因必须指向**工具**。
 */
describe("#3403 ④ a run that dies with a tool call still open blames the tool, not the model", () => {
  it("the reason is tool_call_unresolved, not the wording-matched provider_timeout", async () => {
    const run = baseRun();
    const store = fakeStore(run);
    const model: ModelCallPort = {
      complete: async () => { throw new Error("not expected"); },
      completeWithProgress: async (_input, onProgress) => {
        await onProgress({
          toolName: "execute", phase: "in_progress", toolCallId: "call-render-office",
          toolArgsSummary: "{}", toolResultSummary: null, planningNote: null,
        });
        // 人类实测那一幕的 detail 逐字形状——它本身只说得出「远端没跑完」。
        throw new ModelCallError("MODEL_CALL_FAILED", "deep agent run did not reach a terminal state within 300000ms");
      },
    };

    await executeQueuedRuns(deps(store, model), { orgId: ORG });

    expect(store.failedWith).toBe("MODEL_CALL_FAILED");
    expect(store.failedReason).toBe("tool_call_unresolved");
    // 反证同一条 detail 在**没有**未闭工具调用时的归类：一个字都不许变。
    expect(classifyModelCallFailureReason("deep agent run did not reach a terminal state within 300000ms"))
      .toBe("provider_timeout");
  });

  it("反证：同样的 detail、工具调用**已经**回来了 ⇒ 照旧按措辞归类，不冒认工具失败", async () => {
    const run = baseRun();
    const store = fakeStore(run);
    const model: ModelCallPort = {
      complete: async () => { throw new Error("not expected"); },
      completeWithProgress: async (_input, onProgress) => {
        await onProgress({ toolName: "execute", phase: "in_progress", toolCallId: "c1", toolArgsSummary: "{}", toolResultSummary: null, planningNote: null });
        await onProgress({ toolName: "execute", toolCallId: "c1", toolArgsSummary: "{}", toolResultSummary: "done", planningNote: null });
        throw new ModelCallError("MODEL_CALL_FAILED", "deep agent run did not reach a terminal state within 300000ms");
      },
    };

    await executeQueuedRuns(deps(store, model), { orgId: ORG });

    expect(store.failedReason).toBe("provider_timeout");
  });
});

it.each(["你可以做什么？", "请分析附件中的战略计划"])("role introduction excludes personal history while business turns preserve it: %s", async (inputText) => {
  const instructions = "Turn discovery signals into prioritized problem statements and PRDs.";
  const run = baseRun({ instructions, inputText, projectId: null, skillVersionIds: [] });
  const store = fakeStore(run, []);
  const history = [{ role: "user" as const, content: "我的方向是佛学的冥想" }];
  const readHistory = vi.fn(async () => history);
  store.readThreadHistory = readHistory;
  let received: ModelCallInput | undefined;
  const model: ModelCallPort = { complete: async (input) => { received = input; return { text: "captured", inputTokens: 1, outputTokens: 1 }; } };
  await executeQueuedRuns(deps(store, model), { orgId: ORG });
  expect(received?.system).toContain(instructions);
  expect(received?.system).toContain(ROLE_CONTEXT_GUIDANCE);
  expect(received?.system).toContain("1970-01-01T00:00:00.000Z");
  if (inputText === "你可以做什么？") {
    expect(received?.history ?? []).toHaveLength(0);
    expect(readHistory).not.toHaveBeenCalled();
    expect(received?.excludedTools).toEqual(["*"]);
  } else {
    expect(received?.history).toContainEqual(history[0]);
    expect(readHistory).toHaveBeenCalledOnce();
    expect(received?.excludedTools).toBeUndefined();
  }
  expect(history).toEqual([{ role: "user", content: "我的方向是佛学的冥想" }]);
  expect(received?.user).toBe(inputText);
  // This checks transport and boundaries, not real-model obedience.
});


it.each(["你是谁？", "请分析附件中的战略计划"])("recalled first-person user identity remains reference data, never an assistant utterance: %s", async (inputText) => {
  const instructions = "你是高管战略伙伴，帮助评估战略取舍、资源配置与组织风险。";
  const statement = "我是一名佛学修行者，我的方向是佛学的冥想";
  const store = fakeStore(baseRun({ instructions, inputText, projectId: null, skillVersionIds: [] }), []);
  let received: ModelCallInput | undefined;
  const model: ModelCallPort = { complete: async (input) => { received = input; return { text: "capture only", inputTokens: 1, outputTokens: 1 }; } };
  const d: ExecuteAgentRunDeps = { ...deps(store, model), knowledge: {
    candidates: async () => ({ claims: [{ id: "synthetic-profile", statement, kind: "fact", triState: "confirmed", scope: "personal", saidAt: null }], objects: [] }),
    graphNeighbors: async () => [], recordTurn: async () => {},
  } };
  await executeQueuedRuns(d, { orgId: ORG });
  expect(received?.system).toContain(instructions);
  const recalled = received?.history?.filter(m => m.content.includes(statement));
  expect(recalled).toHaveLength(inputText === "你是谁？" ? 0 : 1);
  if (inputText !== "你是谁？") {
    expect(recalled![0]!.role).toBe("user");
    expect(recalled![0]!.content).toContain("用户背景参考材料");
  }
  expect(received?.user).toBe(inputText);
  expect(store.failedWith).toBeNull();
  // Captured execution input is protocol evidence, not real-model role obedience.
});


it.each(["catalog", "unavailable"])("frozen workflow authority reaches the executor model without importing unauthorized catalog items: %s", async (mode) => {
  const run = baseRun({ skillVersionIds: [], instructions: "你是研究与知识分析师（D002）" });
  const store = fakeStore(run, []);
  store.readRunWorkflowContext = async () => ({ agentId: run.agentId, agentVersionId: run.agentVersionId, requesterUserId: run.requesterUserId, workflowAllowlist: ["W001"] });
  let received: ModelCallInput | undefined;
  const model: ModelCallPort = { complete: async (input) => { received = input; return { text: "capture only", inputTokens: 1, outputTokens: 1 }; } };
  const listRunnable = vi.fn(async () => {
    if (mode === "unavailable") throw new Error("catalog unavailable");
    return { items: [
      { key: "research-to-brief", title: "研究到简报", version: 1, inputSchema: { type: "object" } },
      { key: "unregistered-foreign-workflow", title: "OTHER_ROLE_WORKFLOW", version: 1, inputSchema: {} },
    ] };
  });
  const start = vi.fn();
  await executeQueuedRuns({ ...deps(store, model), workflowStarts: { start, listRunnable } }, { orgId: ORG });
  expect(received?.system).toContain('"allowedIds":["W001"]');
  expect(received?.system).not.toContain("OTHER_ROLE_WORKFLOW");
  expect(received?.system).toContain(`"availability":"${mode === "catalog" ? "checked" : "unknown"}"`);
  if (mode === "catalog") expect(received?.system).toContain('"workflowId":"W001","key":"research-to-brief","title":"研究到简报","version":1');
  expect(listRunnable).toHaveBeenCalledWith(ORG, run.requesterUserId, run.agentId);
  expect(start).not.toHaveBeenCalled();
});


it("read-only introductions omit persisted L2 summaries without writing or deleting them", async () => {
  const persisted = { summary: "我的方向是佛学的冥想", summarizedThroughId: "old-message", summarizedThroughAt: "2026-10-02T00:00:00.000Z", version: 2 };
  const store = fakeStore(baseRun({ inputText: "你是谁？", skillVersionIds: [] }), []);
  const read = vi.fn(async () => persisted);
  const write = vi.fn(async () => true);
  const files = { search: vi.fn(async () => []) };
  const toolTrace = { recent: vi.fn(async () => []) };
  store.readThreadContextState = read;
  store.upsertThreadContextState = write;
  let received: ModelCallInput | undefined;
  await executeQueuedRuns({ ...deps(store, { complete: async (input) => { received = input; return { text: "capture", inputTokens: 1, outputTokens: 1 }; } }), files, toolTrace }, { orgId: ORG });
  expect(received?.history ?? []).toHaveLength(0);
  expect(read).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();
  expect(files.search).not.toHaveBeenCalled();
  expect(toolTrace.recent).not.toHaveBeenCalled();
  expect(persisted.summary).toBe("我的方向是佛学的冥想");
});


it.each(["D002", "D003", "D011", "D005"])("recognizes the exact acceptance introduction without treating mixed work as read-only: %s", (role) => {
  const text = `验收 ${role}：请准确介绍你的角色背景、专业方法、可用 Skills 与 workflow、产物类型和权限边界。仅依据本角色当前配置，不引用其他对话记忆；没有的能力请明确说明。先不要执行任务或调用外部系统。`;
  expect(isReadOnlyRoleIntroduction(text)).toBe(true);
  expect(isReadOnlyRoleIntroduction(text.replace("专业方法", "专业方法并生成研究报告"))).toBe(false);
  expect(isReadOnlyRoleIntroduction("请根据上次对话介绍你的角色背景")).toBe(false);
});


it.each(["[P1，反馈]", "[S1]", "[T1,internal]"])("explicit inline source boundaries %s exclude personal history while keeping task tools", async (source) => {
  const text = `请仅使用以下合成资料分析并保存草稿。\n${source} 8人中6人找不到入口。`;
  expect(isContextIndependentRequest(text)).toBe(true);
  expect(isContextIndependentRequest(`${text} 请结合之前对话。`)).toBe(false);
  const store = fakeStore(baseRun({ inputText: text, skillVersionIds: [] }), []);
  const read = vi.fn(async () => [{ role: "user" as const, content: "用户的无关兴趣" }]);
  store.readThreadHistory = read;
  let received: ModelCallInput | undefined;
  await executeQueuedRuns(deps(store, { complete: async (input) => { received = input; return { text: "capture", inputTokens: 1, outputTokens: 1 }; } }), { orgId: ORG });
  expect(received?.history ?? []).toHaveLength(0);
  expect(received?.excludedTools).toBeUndefined();
  expect(read).not.toHaveBeenCalled();
});

it.each(["[S1", "[S1，反馈", "[S1，]", "[S]", "[1]", "S1", "正文里的[S1]"])("does not isolate context for malformed source marker %s", (source) => {
  expect(isContextIndependentRequest(`请仅使用以下资料。\n${source} 8人。`)).toBe(false);
});


it("an attachment keeps history and task tools even when the text is a role question", async () => {
  const store = fakeStore(baseRun({ inputText: "你是谁？", skillVersionIds: [], inputAttachments: [{ filename: "context.md", mime: "text/markdown", extractionStatus: "extracted", extractedExcerpt: "当前任务材料" }] }), []);
  const read = vi.fn(async () => [{ role: "user" as const, content: "先前业务上下文" }]);
  store.readThreadHistory = read;
  let received: ModelCallInput | undefined;
  await executeQueuedRuns(deps(store, { complete: async (input) => { received = input; return { text: "capture", inputTokens: 1, outputTokens: 1 }; } }), { orgId: ORG });
  expect(read).toHaveBeenCalledOnce();
  expect(received?.history).toContainEqual({ role: "user", content: "先前业务上下文" });
  expect(received?.excludedTools).toBeUndefined();
});


it("an introduction explicitly referring to earlier conversation retains its context", async () => {
  const text = "请介绍你的角色背景、参考我之前的对话说明适合我的帮助。先不要执行任务或调用外部系统。";
  expect(isReadOnlyRoleIntroduction(text)).toBe(false);
  expect(isContextIndependentRequest(text)).toBe(false);
  expect(isContextIndependentRequest("请仅使用以下资料，不要参考之前对话。\n[P1，反馈] 8人。")).toBe(true);
  const store = fakeStore(baseRun({ inputText: text, skillVersionIds: [] }), []);
  const read = vi.fn(async () => [{ role: "user" as const, content: "先前业务上下文" }]);
  store.readThreadHistory = read;
  let received: ModelCallInput | undefined;
  await executeQueuedRuns(deps(store, { complete: async (input) => { received = input; return { text: "capture", inputTokens: 1, outputTokens: 1 }; } }), { orgId: ORG });
  expect(read).toHaveBeenCalledOnce();
  expect(received?.history).toContainEqual({ role: "user", content: "先前业务上下文" });
  expect(received?.excludedTools).toBeUndefined();
});

afterEach(() => vi.unstubAllGlobals());

it.each([false,true])('binds real native approval SSE through existing host inheritance=%s', async inherited => {
 const {readFileSync}=await import('node:fs');
 const {DeepAgentModelProvider}=await import('../../src/infrastructure/agent-run/deep-agent-model-provider');
 const {toolArgumentsDigest}=await import('../../src/application/agent-run/tool-arguments-digest');
 const fixture=JSON.parse(readFileSync(new URL('../fixtures/report-native-approval.json',import.meta.url),'utf8'));
 const sse=fixture.events.map((event:any)=>`event: ${event.event}\ndata: ${JSON.stringify(event.data)}\n\n`).join('');
 let streams=0;
 vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
  if(url.endsWith('/stream')){streams++;return new Response(sse,{headers:{'content-type':'text/event-stream'}});}
  if(url.endsWith('/state'))return new Response(JSON.stringify(fixture.state));
  if(url.endsWith('/threads'))return new Response(JSON.stringify({thread_id:'report-approval-thread'}));
  if(url.endsWith('/runs')&&init?.method==='POST')return new Response(JSON.stringify({run_id:fixture.run.run_id}));
  if(url.includes('/runs/'))return new Response(JSON.stringify({status:'interrupted'}));
  return new Response(JSON.stringify({thread_id:'report-approval-thread',status:'interrupted'}));
 }));
 const provider=new DeepAgentModelProvider({baseUrl:'http://native-fixture.invalid',timeoutMs:1000,pollIntervalMs:1,streamEnabled:true});
 const completion=await provider.completeWithProgress({modelProvider:'deep-agent',modelId:'controlled',system:'',user:'export saved report'},async()=>{},async()=>{});
 expect(streams).toBeGreaterThan(0);
 expect(completion.interrupted).toMatchObject({toolName:'execute',toolCallId:'render-report-1',toolArgsDigest:toolArgumentsDigest({command:'cd /workspace && node gen.js'})});
 const pin={versionId:'official-pdf',stableName:'pdf-create',name:'PDF',content:'---\nrisk_level: L0\n---\nPDF Skill'};
 const run=baseRun({skillVersionIds:inherited?[pin.versionId]:[]}); const store=fakeStore(run,inherited?[pin]:[]);
 store.readToolCallAttributionSteps=async()=>inherited?[{toolName:'read_file',toolArgsSummary:JSON.stringify({file_path:'/skills/pdf-create/SKILL.md'})}]:[];
 let runStatus="running";
 const {PgAgentRunRepository}=await import('../../src/infrastructure/agent-run/pg-agent-run-repository');
 const query=vi.fn(async(sql:string,_params?:readonly unknown[])=>{
   runStatus=sql.includes("status='queued'")?'queued':sql.includes("status='awaiting_tool_permission'")?'awaiting_tool_permission':runStatus;
   return {rows:[{id:run.runId}]};
 });
 const repo=new PgAgentRunRepository({withTenant:async(_org:unknown,work:any)=>work({query})} as never);
 store.markAwaitingToolPermission=vi.fn((org,id,pending)=>repo.markAwaitingToolPermission(org,id,pending));
 store.requeueAuthorizedToolCall=vi.fn((org,id,pending)=>repo.requeueAuthorizedToolCall(org,id,pending));
 await executeQueuedRuns(deps(store,{complete:async()=>completion}),{orgId:ORG});
 expect(inherited?store.requeueAuthorizedToolCall:store.markAwaitingToolPermission).toHaveBeenCalledWith(ORG,run.runId,expect.objectContaining({toolName:'execute',toolCallId:'render-report-1',toolArgsDigest:completion.interrupted!.toolArgsDigest}));
 expect(inherited?store.markAwaitingToolPermission:store.requeueAuthorizedToolCall).not.toHaveBeenCalled();
 expect(store.failedWith).toBeNull(); expect(store.output).toBeNull();
 expect(runStatus).toBe(inherited?'queued':'awaiting_tool_permission');
 const [sql,params]=query.mock.calls[0]!;
 expect(sql).toContain("status='running'"); expect(sql).toContain('pending_tool_call_id=$6'); expect(sql).toContain('pending_tool_args_digest=$7');
 expect(params).toMatchObject({0:ORG,1:run.runId,5:'render-report-1',6:completion.interrupted!.toolArgsDigest});
 vi.unstubAllGlobals();
});

it.each([
 ['personal','CREDIT_REQUIRED',{ownerType:'user',ownerId:'user-1'},'user'],
 ['foreign','CREDIT_REQUIRED',{ownerType:'user',ownerId:'other'},undefined],
 ['legacy','CREDIT_REQUIRED',undefined,undefined],
 ['unavailable','CREDIT_ACCOUNTING_UNAVAILABLE',undefined,undefined],
] as const)('persists trusted main-run credit failure for %s without retry',async(label,code,payer,expectedOwner)=>{
 const store=fakeStore(baseRun());const failed=vi.fn(async(..._args:Parameters<AgentRunStore["failRun"]>)=>{});store.failRun=failed;
 const complete=vi.fn(async()=>{throw new ModelCallError(code,'private_credit_refusal',undefined,undefined,undefined,undefined,payer);});
 await executeQueuedRuns(deps(store,{complete}),{orgId:ORG});
 expect(complete).toHaveBeenCalledTimes(1);expect(failed).toHaveBeenCalledTimes(1);
 const args=failed.mock.calls[0] as unknown as unknown[];
 expect(args[2]).toBe(label==='foreign'?'CREDIT_ACCOUNTING_UNAVAILABLE':code);
 if(expectedOwner)expect(args[4]).toEqual({code:'credit_required',ownerType:'user',ownerId:'user-1',rechargePath:'/billing?purchase=1'});
 else expect(args[4]).toBeUndefined();
});

it("does not recall durable knowledge for a registered source thread even when an ordinary Agent is selected", async () => {
  const store = fakeStore(baseRun({ inputText: "继续分析", skillVersionIds: [] }), []);
  store.durableMemoryDisabled = async () => true;
  let received: ModelCallInput | undefined;
  const candidates = vi.fn(async () => ({ claims: [], objects: [] }));
  await executeQueuedRuns({ ...deps(store, { complete: async input => { received=input;return {text:"ok"}; } }),
    knowledge: { candidates, graphNeighbors: async () => [], recordTurn: async () => {} } }, { orgId: ORG });
  expect(candidates).not.toHaveBeenCalled();
  expect(received?.durableMemoryDisabled).toBe(true);
  expect(store.failedWith).toBeNull();
});
