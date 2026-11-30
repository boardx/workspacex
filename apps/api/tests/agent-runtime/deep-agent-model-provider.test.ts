import { canonicalSkillPackageManifest } from "@repo/contracts/skill-package-manifest";
/**
 * #740 -- `DeepAgentModelProvider`. Same philosophy as
 * `configured-model-provider-stream.test.ts` and `deep-research-agent-bootstrap-chat.test.ts`:
 * a real loopback HTTP server implementing the four endpoint shapes this adapter depends on
 * (create thread / create run / poll status / read state), not a mocked `fetch` -- the thing
 * that can actually be wrong here is how this file talks HTTP, not business logic.
 */
import { createHash, randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  DEEP_AGENT_PROVIDER_NAME, DeepAgentModelProvider,
} from "../../src/infrastructure/agent-run/deep-agent-model-provider";
import { ModelCallError } from "../../src/application/agent-run/ports";

let server: Server;
let base = "";
let threadId = "";
let runId = "";
let capturedRunBodies: unknown[] = [];
let statusSequence: string[] = ["success"];
let statusCallCount = 0;
let stateResponse: unknown = { values: { messages: [] } };
let threadCreateStatus = 200;
/** #783 -- when set, `/state` returns the entry at index `min(stateCallCount, len-1)`
 * instead of the static `stateResponse`, simulating a run whose `values.messages` grows
 * across successive polls while `running`. */
let stateSequence: unknown[] | null = null;
let stateCallCount = 0;

function respond(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

async function startServer(): Promise<void> {
  server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const url = req.url ?? "";
    if (req.method === "POST" && url === "/threads") {
      if (threadCreateStatus !== 200) return respond(res, threadCreateStatus, { error: "boom" });
      return respond(res, 200, { thread_id: threadId });
    }
    if (req.method === "POST" && url === `/threads/${threadId}/runs`) {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        try { capturedRunBodies.push(JSON.parse(Buffer.concat(chunks).toString("utf8"))); }
        catch { capturedRunBodies.push({}); }
        respond(res, 200, { run_id: runId });
      });
      return;
    }
    if (req.method === "GET" && url === `/threads/${threadId}/runs/${runId}`) {
      const status = statusSequence[Math.min(statusCallCount, statusSequence.length - 1)];
      statusCallCount += 1;
      return respond(res, 200, { status });
    }
    if (req.method === "GET" && url === `/threads/${threadId}/state`) {
      if (stateSequence !== null) {
        const body = stateSequence[Math.min(stateCallCount, stateSequence.length - 1)];
        stateCallCount += 1;
        return respond(res, 200, body);
      }
      return respond(res, 200, stateResponse);
    }
    respond(res, 404, { error: "not_found" });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address() as AddressInfo;
  base = `http://127.0.0.1:${addr.port}`;
}

function provider(overrides: Partial<{ timeoutMs: number; pollIntervalMs: number }> = {}): DeepAgentModelProvider {
  return new DeepAgentModelProvider({
    baseUrl: base, timeoutMs: overrides.timeoutMs ?? 5_000, pollIntervalMs: overrides.pollIntervalMs ?? 10,
  });
}

beforeAll(async () => { await startServer(); });
afterEach(() => {
  threadId = `thread-${randomUUID()}`;
  runId = `run-${randomUUID()}`;
  capturedRunBodies = [];
  statusSequence = ["success"];
  statusCallCount = 0;
  stateResponse = { values: { messages: [{ type: "ai", content: "默认回复" }] } };
  stateSequence = null;
  stateCallCount = 0;
  threadCreateStatus = 200;
});
afterAll(async () => { await new Promise<void>((resolve) => server.close(() => resolve())); });

describe("DeepAgentModelProvider.complete", () => {
  it("整个协议：建线程 → 提交 run（system/history/user + org_skills）→ 轮询到终态 → 读最终 AI 消息", async () => {
    threadId = `thread-${randomUUID()}`;
    runId = `run-${randomUUID()}`;
    statusSequence = ["running", "running", "success"];
    stateResponse = {
      values: {
        messages: [
          { type: "human", content: "你好" },
          { type: "ai", content: "你好，我能帮你做什么？" },
        ],
      },
    };

    const result = await provider().complete({
      modelProvider: DEEP_AGENT_PROVIDER_NAME,
      modelId: "qwen3.8-max",
      system: "你是通用助手。技能A：画图。",
      user: "画一个流程图",
      history: [{ role: "user", content: "上一轮消息" }],
      skills: [{ versionId: "v1", stableName: "diagram-maker", name: "画图技能", content: "You draw diagrams." }],
    });

    expect(result.text).toBe("你好，我能帮你做什么？");
    expect(statusCallCount).toBeGreaterThanOrEqual(3); // 轮询循环真的被走过

    expect(capturedRunBodies).toHaveLength(1);
    const body = capturedRunBodies[0] as {
      assistant_id: string;
      input: { messages: { role: string; content: string; id: string }[] };
      config: { configurable: { model_id: string; org_skills: { stable_name: string; name: string; content: string }[] } };
    };
    expect(body.assistant_id).toBe("Deep Agent");
    expect(body.config.configurable.model_id).toBe("qwen3.8-max");
    // issue #2836：每条消息带 `wsx-turn:<runId>:<slot>` id，远端 TurnWindowMiddleware
    // 靠它识别"本轮"并删掉上一轮以前的累积。前缀字面量与 harness.py 逐字相同。
    expect(body.input.messages).toEqual([
      { role: "system", content: "你是通用助手。技能A：画图。", id: expect.stringMatching(/^wsx-turn:[^:]+:system$/) },
      { role: "user", content: "上一轮消息", id: expect.stringMatching(/^wsx-turn:[^:]+:h0$/) },
      { role: "user", content: "画一个流程图", id: expect.stringMatching(/^wsx-turn:[^:]+:user$/) },
    ]);
    const prefixes = new Set(body.input.messages.map((m) => m.id.split(":").slice(0, 2).join(":")));
    expect(prefixes.size).toBe(1); // 同一轮的三条消息共享同一个 runId 前缀
    expect(body.config.configurable.org_skills).toEqual([
      { stable_name: "diagram-maker", name: "画图技能", content: "You draw diagrams.", version_id: "v1" },
    ]);
  });

  it("run 状态转 error 时失败，不是悬挂或伪装成功", async () => {
    threadId = `thread-${randomUUID()}`;
    runId = `run-${randomUUID()}`;
    statusSequence = ["error"];

    await expect(provider().complete({
      modelProvider: DEEP_AGENT_PROVIDER_NAME, modelId: "m1", system: "s", user: "u",
    })).rejects.toMatchObject({ code: "MODEL_CALL_FAILED" });
  });

  it("超过超时预算仍未到终态时失败", async () => {
    threadId = `thread-${randomUUID()}`;
    runId = `run-${randomUUID()}`;
    statusSequence = ["running"]; // 永远 running

    await expect(provider({ timeoutMs: 30, pollIntervalMs: 10 }).complete({
      modelProvider: DEEP_AGENT_PROVIDER_NAME, modelId: "m1", system: "s", user: "u",
    })).rejects.toMatchObject({ code: "MODEL_CALL_FAILED" });
  });

  it("最终 state 里没有非空 AI 消息时失败，不是返回空字符串当成功", async () => {
    threadId = `thread-${randomUUID()}`;
    runId = `run-${randomUUID()}`;
    statusSequence = ["success"];
    stateResponse = { values: { messages: [{ type: "human", content: "你好" }] } };

    await expect(provider().complete({
      modelProvider: DEEP_AGENT_PROVIDER_NAME, modelId: "m1", system: "s", user: "u",
    })).rejects.toMatchObject({ code: "MODEL_CALL_FAILED" });
  });

  it("baseUrl 未配置时拒绝，不悄悄用一个猜测的地址", async () => {
    const unconfigured = new DeepAgentModelProvider({ baseUrl: "", timeoutMs: 1000, pollIntervalMs: 10 });
    await expect(unconfigured.complete({
      modelProvider: DEEP_AGENT_PROVIDER_NAME, modelId: "m1", system: "s", user: "u",
    })).rejects.toMatchObject({ code: "MODEL_PROVIDER_NOT_CONFIGURED" });
  });

  it("pin 的 provider 不是 deep-agent 时拒绝，没有 fallback", async () => {
    threadId = `thread-${randomUUID()}`;
    runId = `run-${randomUUID()}`;
    await expect(provider().complete({
      modelProvider: "some-other-provider", modelId: "m1", system: "s", user: "u",
    })).rejects.toMatchObject({ code: "MODEL_PROVIDER_NOT_CONFIGURED" });
  });

  it("空 system 不会发出一条空系统消息", async () => {
    threadId = `thread-${randomUUID()}`;
    runId = `run-${randomUUID()}`;
    await provider().complete({ modelProvider: DEEP_AGENT_PROVIDER_NAME, modelId: "m1", system: "  ", user: "u" });
    const body = capturedRunBodies[0] as { input: { messages: { role: string }[] } };
    expect(body.input.messages.map((m) => m.role)).toEqual(["user"]);
  });

  it("未 pin skills 时 org_skills 是空数组，不是 undefined", async () => {
    threadId = `thread-${randomUUID()}`;
    runId = `run-${randomUUID()}`;
    await provider().complete({ modelProvider: DEEP_AGENT_PROVIDER_NAME, modelId: "m1", system: "s", user: "u" });
    const body = capturedRunBodies[0] as { config: { configurable: { org_skills: unknown[] } } };
    expect(body.config.configurable.org_skills).toEqual([]);
  });

  it("传输层错误不泄露 host/port 细节", async () => {
    const unreachable = new DeepAgentModelProvider({
      baseUrl: "http://127.0.0.1:1", timeoutMs: 1000, pollIntervalMs: 10,
    });
    let threw = false;
    try {
      await unreachable.complete({ modelProvider: DEEP_AGENT_PROVIDER_NAME, modelId: "m1", system: "s", user: "u" });
    } catch (e) {
      threw = true;
      expect(e).toBeInstanceOf(ModelCallError);
      expect((e as ModelCallError).detail).not.toContain("127.0.0.1");
    }
    expect(threw).toBe(true);
  });
});

/*
 * 2026-09-22 devapp 实测：深度研究请求秒失败、界面只给"服务暂时不可用，请稍后重试"，
 * 服务端日志里没有任何可据以行动的信息——因为这两个 `unavailable` 分支此前一个是裸
 * `return`、一个是 `catch {}`。下面三条锁住「判定不变、但原因必须交出来」。
 */
describe("DeepAgentModelProvider.checkKernelHealth 的失败诊断（onDiagnosis）", () => {
  it("baseUrl 未配置：报 unavailable，并说明是哪个环境变量没设", async () => {
    const unconfigured = new DeepAgentModelProvider({ baseUrl: "", timeoutMs: 1000, pollIntervalMs: 10 });
    const seen: string[] = [];

    expect(await unconfigured.checkKernelHealth(DEEP_AGENT_PROVIDER_NAME, (d) => { seen.push(d); })).toBe("unavailable");
    expect(seen).toHaveLength(1);
    expect(seen[0]).toContain("KERNEL_DEEP_AGENT_BASE_URL");
  });

  it("配了地址但连不上：报 unavailable，并带上被探测的地址与底层异常文案", async () => {
    const unreachable = new DeepAgentModelProvider({
      baseUrl: "http://127.0.0.1:1", timeoutMs: 1000, pollIntervalMs: 10,
    });
    const seen: string[] = [];

    expect(await unreachable.checkKernelHealth(DEEP_AGENT_PROVIDER_NAME, (d) => { seen.push(d); })).toBe("unavailable");
    expect(seen).toHaveLength(1);
    expect(seen[0]).toContain("http://127.0.0.1:1/healthz");
  });

  it("探测拿到任何 HTTP 响应就是 healthy，且一次诊断都不报（判据逐字不变）", async () => {
    const seen: string[] = [];

    expect(await provider().checkKernelHealth(DEEP_AGENT_PROVIDER_NAME, (d) => { seen.push(d); })).toBe("healthy");
    expect(seen).toEqual([]);
  });
});

describe("DeepAgentModelProvider.completeWithProgress (#783, #742 Gap 1 in_progress)", () => {
  it("每次调用宣布时先报一个 in_progress，结果到达时再报一个 complete，两者共享 toolCallId，按序、终态答案不变", async () => {
    threadId = `thread-${randomUUID()}`;
    runId = `run-${randomUUID()}`;
    statusSequence = ["running", "running", "success"];
    stateSequence = [
      // poll #1: run just announced it will call list_org_skills, no result yet.
      {
        values: {
          messages: [
            { type: "human", content: "画一个架构图" },
            {
              type: "ai", content: "我先看看有哪些技能可用",
              tool_calls: [{ id: "call-1", name: "list_org_skills", args: {} }],
            },
          ],
        },
      },
      // poll #2: that call's result landed, AND a second call was announced.
      {
        values: {
          messages: [
            { type: "human", content: "画一个架构图" },
            {
              type: "ai", content: "我先看看有哪些技能可用",
              tool_calls: [{ id: "call-1", name: "list_org_skills", args: {} }],
            },
            { type: "tool", tool_call_id: "call-1", content: "- diagram-maker：画图技能" },
            {
              type: "ai", content: "调用画图技能",
              tool_calls: [{ id: "call-2", name: "call_skill", args: { skill_stable_name: "diagram-maker", task: "画架构图" } }],
            },
          ],
        },
      },
      // poll #3 (terminal): the second call's result landed too.
      {
        values: {
          messages: [
            { type: "human", content: "画一个架构图" },
            { type: "ai", content: "我先看看有哪些技能可用", tool_calls: [{ id: "call-1", name: "list_org_skills", args: {} }] },
            { type: "tool", tool_call_id: "call-1", content: "- diagram-maker：画图技能" },
            { type: "ai", content: "调用画图技能", tool_calls: [{ id: "call-2", name: "call_skill", args: { skill_stable_name: "diagram-maker", task: "画架构图" } }] },
            { type: "tool", tool_call_id: "call-2", content: "已生成架构图。" },
            { type: "ai", content: "已经帮你画好架构图了。" },
          ],
        },
      },
    ];

    const events: unknown[] = [];
    const result = await provider().completeWithProgress(
      { modelProvider: DEEP_AGENT_PROVIDER_NAME, modelId: "m1", system: "s", user: "u" },
      async (event) => { events.push(event); },
    );

    expect(result.text).toBe("已经帮你画好架构图了。");
    expect(events).toEqual([
      {
        toolName: "list_org_skills", toolArgsSummary: "{}",
        toolResultSummary: null, planningNote: "我先看看有哪些技能可用",
        phase: "in_progress", toolCallId: "call-1", toolArgsFull: {},
      },
      {
        toolName: "list_org_skills", toolArgsSummary: "{}",
        toolResultSummary: "- diagram-maker：画图技能", planningNote: "我先看看有哪些技能可用",
        phase: "complete", ok: true, toolCallId: "call-1",
        toolArgsFull: {}, toolResultFull: "- diagram-maker：画图技能",
      },
      {
        toolName: "call_skill", toolArgsSummary: '{"skill_stable_name":"diagram-maker","task":"画架构图"}',
        toolResultSummary: null, planningNote: "调用画图技能",
        phase: "in_progress", toolCallId: "call-2",
        toolArgsFull: { skill_stable_name: "diagram-maker", task: "画架构图" },
      },
      {
        toolName: "call_skill", toolArgsSummary: '{"skill_stable_name":"diagram-maker","task":"画架构图"}',
        toolResultSummary: "已生成架构图。", planningNote: "调用画图技能",
        phase: "complete", ok: true, toolCallId: "call-2",
        toolArgsFull: { skill_stable_name: "diagram-maker", task: "画架构图" },
        toolResultFull: "已生成架构图。",
      },
    ]);
  });

  it("一个宣布了但从未收到结果的调用只报一次 in_progress，不会伪造一个 complete", async () => {
    threadId = `thread-${randomUUID()}`;
    runId = `run-${randomUUID()}`;
    statusSequence = ["success"];
    stateSequence = [
      {
        values: {
          messages: [
            { type: "ai", content: "", tool_calls: [{ id: "call-orphan", name: "call_skill", args: {} }] },
            { type: "ai", content: "算了，直接回答你。" },
          ],
        },
      },
    ];

    const events: unknown[] = [];
    const result = await provider().completeWithProgress(
      { modelProvider: DEEP_AGENT_PROVIDER_NAME, modelId: "m1", system: "s", user: "u" },
      async (event) => { events.push(event); },
    );

    expect(events).toEqual([
      {
        toolName: "call_skill", toolArgsSummary: "{}", toolResultSummary: null,
        planningNote: null, phase: "in_progress", toolCallId: "call-orphan", toolArgsFull: {},
      },
    ]);
    expect(result.text).toBe("算了，直接回答你。");
  });

  it("同一个事件不会因为跨多次轮询重复读到而被上报两次（in_progress 与 complete 各自恰好一次）", async () => {
    threadId = `thread-${randomUUID()}`;
    runId = `run-${randomUUID()}`;
    statusSequence = ["running", "running", "success"];
    const completedPairState = {
      values: {
        messages: [
          { type: "ai", content: "", tool_calls: [{ id: "call-1", name: "call_skill", args: {} }] },
          { type: "tool", tool_call_id: "call-1", content: "结果" },
          { type: "ai", content: "完成了。" },
        ],
      },
    };
    // The SAME completed pair is visible on every poll from the first one onward -- a
    // provider whose state read simply lags status by one poll would still hit this.
    stateSequence = [completedPairState, completedPairState, completedPairState];

    const events: unknown[] = [];
    await provider().completeWithProgress(
      { modelProvider: DEEP_AGENT_PROVIDER_NAME, modelId: "m1", system: "s", user: "u" },
      async (event) => { events.push(event); },
    );

    // The first poll already sees BOTH halves at once (announcement and answer in the same
    // read), so it reports in_progress THEN complete in that one poll -- exactly 2 events,
    // never re-reported on the two later polls that see the identical state again.
    expect(events).toHaveLength(2);
    expect((events as { phase: string }[]).map((e) => e.phase)).toEqual(["in_progress", "complete"]);
  });

  it("run 转 error 之前已经完成的调用仍然被上报（补读一次，不因为终态而丢失）", async () => {
    threadId = `thread-${randomUUID()}`;
    runId = `run-${randomUUID()}`;
    statusSequence = ["error"];
    stateSequence = [
      {
        values: {
          messages: [
            { type: "ai", content: "", tool_calls: [{ id: "call-1", name: "call_skill", args: {} }] },
            { type: "tool", tool_call_id: "call-1", content: "部分结果" },
          ],
        },
      },
    ];

    const events: unknown[] = [];
    await expect(provider().completeWithProgress(
      { modelProvider: DEEP_AGENT_PROVIDER_NAME, modelId: "m1", system: "s", user: "u" },
      async (event) => { events.push(event); },
    )).rejects.toMatchObject({ code: "MODEL_CALL_FAILED" });

    expect(events).toHaveLength(2);
    expect((events[0] as { phase: string }).phase).toBe("in_progress");
    expect((events[1] as { toolResultSummary: string; phase: string }).toolResultSummary).toBe("部分结果");
    expect((events[1] as { toolResultSummary: string; phase: string }).phase).toBe("complete");
  });

  it("onProgress 拒绝会让整个调用失败，不是被吞掉——不是 best effort", async () => {
    threadId = `thread-${randomUUID()}`;
    runId = `run-${randomUUID()}`;
    statusSequence = ["success"];
    stateSequence = [
      {
        values: {
          messages: [
            { type: "ai", content: "", tool_calls: [{ id: "call-1", name: "call_skill", args: {} }] },
            { type: "tool", tool_call_id: "call-1", content: "结果" },
            { type: "ai", content: "完成了。" },
          ],
        },
      },
    ];

    await expect(provider().completeWithProgress(
      { modelProvider: DEEP_AGENT_PROVIDER_NAME, modelId: "m1", system: "s", user: "u" },
      async () => { throw new Error("run store append failed"); },
    )).rejects.toThrow("run store append failed");
  });

  // DA-16 -- write_todos's toolArgsSummary sources real `state.values.todos`, not a
  // re-serialization of the call's own args (see `realTodosSummary`'s own doc).
  it("write_todos 完成时 toolArgsSummary 取自真实 values.todos（账本 ground truth），与工具调用参数本身不同也不受影响", async () => {
    threadId = `thread-${randomUUID()}`;
    runId = `run-${randomUUID()}`;
    statusSequence = ["success"];
    stateSequence = [
      {
        values: {
          messages: [
            {
              type: "ai", content: "",
              // The call's OWN args ask for only two todos, both pending.
              tool_calls: [{ id: "call-1", name: "write_todos", args: { todos: [{ content: "画架构图", status: "pending" }] } }],
            },
            { type: "tool", tool_call_id: "call-1", content: "已更新 todo 列表" },
            { type: "ai", content: "计划已更新。" },
          ],
          // But the REAL post-write state has a different (ground-truth) snapshot -- e.g.
          // TodoListMiddleware already advanced a prior item to completed in this same
          // write. If the event's toolArgsSummary still echoed the args above, a client
          // would render a stale/wrong plan.
          todos: [
            { content: "分析需求", status: "completed" },
            { content: "画架构图", status: "in_progress" },
          ],
        },
      },
    ];

    const events: { toolName: string; toolArgsSummary: string | null; phase?: string }[] = [];
    await provider().completeWithProgress(
      { modelProvider: DEEP_AGENT_PROVIDER_NAME, modelId: "m1", system: "s", user: "u" },
      async (event) => { events.push(event); },
    );

    const complete = events.find((e) => e.phase === "complete");
    expect(complete?.toolArgsSummary).toBe(JSON.stringify({
      todos: [
        { content: "分析需求", status: "completed" },
        { content: "画架构图", status: "in_progress" },
      ],
    }));
    // The in_progress event (announced before the tool result exists, hence before
    // `values.todos` could reflect it) is untouched -- ground truth only overrides the
    // COMPLETED event, never a still-pending announcement.
    const inProgress = events.find((e) => e.phase === "in_progress");
    expect(inProgress?.toolArgsSummary).toBe('{"todos":[{"content":"画架构图","status":"pending"}]}');
  });

  it("values.todos 缺失或校验不过时，write_todos 的 toolArgsSummary 回落到调用参数本身，不是零值也不是崩溃", async () => {
    threadId = `thread-${randomUUID()}`;
    runId = `run-${randomUUID()}`;
    statusSequence = ["success"];
    stateSequence = [
      {
        values: {
          messages: [
            {
              type: "ai", content: "",
              tool_calls: [{ id: "call-1", name: "write_todos", args: { todos: [{ content: "画架构图", status: "pending" }] } }],
            },
            { type: "tool", tool_call_id: "call-1", content: "已更新 todo 列表" },
            { type: "ai", content: "计划已更新。" },
          ],
          // Real state present but fails `AguiTodosSnapshot` validation (empty content) --
          // `realTodosSummary` must return null, not a fabricated/empty snapshot.
          todos: [{ content: "", status: "pending" }],
        },
      },
    ];

    const events: { toolName: string; toolArgsSummary: string | null; phase?: string }[] = [];
    await provider().completeWithProgress(
      { modelProvider: DEEP_AGENT_PROVIDER_NAME, modelId: "m1", system: "s", user: "u" },
      async (event) => { events.push(event); },
    );

    const complete = events.find((e) => e.phase === "complete");
    expect(complete?.toolArgsSummary).toBe('{"todos":[{"content":"画架构图","status":"pending"}]}');
  });
});

it("reports a rejected skill continuation as a failed tool, without failing the whole Chat run", async () => {
  threadId = `thread-${randomUUID()}`;
  runId = `run-${randomUUID()}`;
  statusSequence = ["success"];
  const refusal = "前置技能结果不可用，未执行后续技能。";
  stateSequence = [{
    values: { messages: [
      { type: "human", content: "核对观察值" },
      { type: "ai", content: "", tool_calls: [{ id: "rejected-continuation", name: "call_skill",
        args: { skill_stable_name: "verify", task: "核对", predecessor_tool_call_id: "stale-producer" } }] },
      { type: "tool", tool_call_id: "rejected-continuation", status: "error", content: refusal },
      { type: "ai", content: "需要重新生成当前证据。" },
    ] },
  }];
  const events: unknown[] = [];
  const result = await provider().completeWithProgress(
    { modelProvider: DEEP_AGENT_PROVIDER_NAME, modelId: "m1", system: "s", user: "u" },
    async event => { events.push(event); },
  );
  expect(result.text).toBe("需要重新生成当前证据。");
  expect(events).toContainEqual(expect.objectContaining({
    toolName: "call_skill", phase: "complete", toolCallId: "rejected-continuation", ok: false,
    toolResultSummary: refusal,
  }));
});

it("admits only the current successful tool output proven by its mounted Skill package", async () => {
  threadId = `thread-${randomUUID()}`;
  runId = `run-${randomUUID()}`;
  statusSequence = ["success"];
  const turn = "wsx-turn:current-run:user";
  const content = "# Mounted file maker";
  const digest = (value: string) => createHash("sha256").update(value).digest("hex");
  const skill = { versionId: "maker-v2", stableName: "maker", name: "Maker", content,
    package: { skillId: "maker-skill", versionId: "maker-v2", files: [
      { path: "SKILL.md", mediaType: "text/markdown", contentBase64: Buffer.from(content).toString("base64"), digest: digest(content) },
    ] } };
  const current = "```run_script\n// current file creation\n```";
  const old = "```run_script\n// historical file creation\n```";
  const offloaded = "```run_script\n// complete offloaded artifact\n```";
  const preview = (id: string, path: string) =>
    `Tool result too large, the result of this tool call ${id} was saved in the filesystem at this path: ${path}\n\nPreview only`;
  const attest = (id: string, output: string, turnId = turn) => ({ wsx_skill_output: {
    skill: skill.stableName, version_id: skill.versionId, turn_id: turnId, tool_call_id: id, content_sha256: digest(content),
    output_sha256: digest(output), package_sha256: digest(canonicalSkillPackageManifest(skill.package.files)),
  } });
  const call = (id: string, name = "call_skill") => ({
    type: "ai", content: "", tool_calls: [{ id, name, args: { skill_stable_name: "maker", task: "Create artifact." } }],
  });
  const tool = (id: string, output: string, artifact: unknown, status = "success") => ({
    type: "tool", tool_call_id: id, status, content: output, artifact,
  });
  const messages = [
    { type: "human", id: "wsx-turn:old-run:user", content: "Historical request" },
    call("old"), tool("old", old, attest("old", old, "wsx-turn:old-run:user")),
    { type: "human", id: turn, content: "Current request" },
    call("foreign", "retrieve"), tool("foreign", old, attest("foreign", old)),
    call("failed"), tool("failed", old, attest("failed", old), "error"),
    call("unproven"), tool("unproven", old, null),
    call("different-output"), tool("different-output", old, attest("different-output", current)),
    call("current"), tool("current", current, attest("current", current)),
    call("relabeled"), tool("relabeled", current, attest("current", current)),
    call("offloaded.1"), tool("offloaded.1", preview("offloaded.1", "/large_tool_results/offloaded_1"), attest("offloaded.1", offloaded)),
    call("tampered"), tool("tampered", preview("tampered", "/large_tool_results/tampered"), attest("tampered", offloaded)),
    call("wrong-slot"), tool("wrong-slot", preview("wrong-slot", "/large_tool_results/offloaded_1"), attest("wrong-slot", offloaded)),
    call("wrong-encoding"), tool("wrong-encoding", preview("wrong-encoding", "/large_tool_results/wrong-encoding"), attest("wrong-encoding", offloaded)),
    call("oversized"), tool("oversized", preview("oversized", "/large_tool_results/oversized"), attest("oversized", offloaded)),
    { type: "ai", content: "Current artifact ready." },
  ];
  const input = { modelProvider: DEEP_AGENT_PROVIDER_NAME, modelId: "m1", system: "s", user: "u", runId: "current-run", skills: [skill] };
  const files = {
    "/large_tool_results/offloaded_1": { encoding: "utf-8", content: offloaded },
    "/large_tool_results/tampered": { encoding: "utf-8", content: old },
    "/large_tool_results/wrong-encoding": { encoding: "base64", content: offloaded },
    "/large_tool_results/oversized": { encoding: "utf-8", content: " ".repeat(1024 * 1024 + 1) },
  };
  stateSequence = [{ values: { messages, files } }];
  const result = await provider().complete(input);
  expect(result.text).toBe("Current artifact ready.");
  expect(result.scriptCandidates).toEqual([offloaded, current]);
  expect(result.pinnedScriptCandidates).toEqual([
    { text: offloaded, versionId: "maker-v2", stableName: "maker", sourceToolCallId: "offloaded.1",
      packageSha256: digest(canonicalSkillPackageManifest(skill.package.files)) },
    { text: current, versionId: "maker-v2", stableName: "maker", sourceToolCallId: "current",
      packageSha256: digest(canonicalSkillPackageManifest(skill.package.files)) },
  ]);

  stateSequence = [{ values: { messages: messages.filter(message => !("id" in message && message.id === turn)) } }];
  await expect(provider().complete(input)).rejects.toMatchObject({
    code: "MODEL_CALL_FAILED", detail: "missing_current_skill_execution_turn",
  });
});
