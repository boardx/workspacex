/**
 * F976 —— UC-10 `retryPlanStep`（判据六 ①）+ I-13：四个执行控制动作各产生一条审计事件。
 *
 * 权威规格：usecases.md UC-10 + domain.md I-13。真栈，复用与
 * `pause-resume-run.test.ts` 同一契约的 deep-agent 服务替身。
 */
import { createHash, randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DEEP_AGENT_PROVIDER_NAME } from "../../src/infrastructure/agent-run/deep-agent-model-provider";
import { retryPlanStep } from "../../src/application/plan-control/retry-plan-step";
import { INTERJECTION_STORE, type InterjectionStore } from "../../src/application/agent-run/interjection-store";
import { pausePlanRun } from "../../src/application/plan-control/pause-plan-run";
import { resumePlanRun } from "../../src/application/plan-control/resume-plan-run";
import { ingestEnginePlanSnapshot } from "../../src/application/plan-control/ingest-engine-plan-snapshot";
import { DeepAgentEngineRunController } from "../../src/infrastructure/plan-control/deep-agent-engine-run-controller";
import { AcceptMessagePlanRunCreator } from "../../src/infrastructure/plan-control/accept-message-plan-run-creator";
import { catalogMarkPublished } from "../../src/infrastructure/ai-catalog/catalog-publication-ledger";
import { PLAN_LEDGER_REPOSITORY, type PlanLedgerRepository, type PlanRunStatusReader } from "../../src/application/plan-control/ports";
import { PROVENANCE_WRITER, type ProvenanceWriter } from "../../src/application/provenance/ports";
import { DATABASE_PORT } from "../../src/application/ports/database.port";
import type { DatabasePort } from "../../src/application/ports/database.port";
import { IDENTITY_REPOSITORY, DECISION_ID_FACTORY } from "../../src/application/identity/ports";
import type { IdentityRepository, DecisionIdFactory } from "../../src/application/identity/ports";
import { CHAT_REPOSITORY } from "../../src/application/chat/ports";
import type { ChatRepository } from "../../src/application/chat/ports";
import {
  CHAT_MESSAGE_COMMAND_REPOSITORY, ENABLED_SKILL_VERSION_READER, PUBLISHED_AGENT_READER, THREAD_MOUNTED_SKILL_READER,
} from "../../src/application/chat/message-command-ports";
import type {
  ChatMessageCommandRepository, EnabledSkillVersionReader, PublishedAgentReader, ThreadMountedSkillReader,
} from "../../src/application/chat/message-command-ports";
import { AGENT_RUN_EXECUTOR, AGENT_RUN_STORE, MODEL_CALL_PORT } from "../../src/application/agent-run/ports";
import type { AgentRunExecutorPort, AgentRunStore, ModelCallPort } from "../../src/application/agent-run/ports";
import { LOGGER_PORT } from "../../src/application/ports/logger.port";
import type { LoggerPort } from "../../src/application/ports/logger.port";
import { THREAD_TITLE_MODEL_CONFIG, type ThreadTitleModelConfig } from "../../src/application/chat/generate-thread-title";
import { toOrgId } from "../../src/domain/org-id";
import {
  addOrgMember, addProjectMember, asApp, ensureDatabase, migrateOnce, resetOrgs, seedOrg,
} from "../support/db";
import { addChatThread, addChatMessage } from "../support/chat-db";

process.env.KERNEL_ALLOW_TEST_PRINCIPAL = "1";
process.env.KERNEL_QUIET = "1";

const ORG = "org-f976-retry-audit";
const PROJECT = "proj-f976-retry-audit";
const THREAD = "thread-f976-retry-audit";
const ACTOR = "u-f976-retry-audit";
const AGENT = "agent-f976-retry-audit";
const AGENT_VERSION = "agent-version-f976-retry-audit-v1";

const sha256 = (v: string): string => createHash("sha256").update(v).digest("hex");

async function startDeepAgentFake(): Promise<{ port: number; runBodies: unknown[]; close(): Promise<void> }> {
  const runBodies: unknown[] = [];
  const threads = new Set<string>();
  const server: Server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? "", "http://localhost");
    const path = url.pathname;
    const json = (status: number, body: unknown): void => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (req.method === "POST" && path === "/threads") {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        const raw = Buffer.concat(chunks).toString("utf8");
        let requested: string | undefined;
        try {
          const parsed = raw === "" ? {} : (JSON.parse(raw) as { thread_id?: string });
          requested = typeof parsed.thread_id === "string" && parsed.thread_id !== "" ? parsed.thread_id : undefined;
        } catch { requested = undefined; }
        const threadId = requested ?? randomUUID();
        threads.add(threadId);
        json(200, { thread_id: threadId });
      });
      return;
    }
    if (req.method === "POST" && /^\/threads\/[^/]+\/runs\/[^/]+\/cancel$/.test(path)) { json(200, { ok: true }); return; }
    const runsMatch = /^\/threads\/([^/]+)\/runs$/.exec(path);
    if (req.method === "POST" && runsMatch) {
      threads.add(runsMatch[1]!);
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        runBodies.push(JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown);
        json(200, { run_id: runsMatch[1]! });
      });
      return;
    }
    if (req.method === "GET" && /^\/threads\/[^/]+\/runs\/[^/]+$/.test(path)) { json(200, { status: "success" }); return; }
    if (req.method === "GET" && /^\/threads\/[^/]+\/state$/.test(path)) {
      json(200, { values: { messages: [{ type: "ai", content: "好的。" }] } });
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    port: (server.address() as AddressInfo).port, runBodies,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

async function addPublishedAgentVersion(): Promise<void> {
  await asApp(ORG, async (c) => {
    await c.query("SELECT set_config('app.current_user_id',$1,true)", [ACTOR]);
    await c.query(
      `INSERT INTO agents (id,org_id,stable_name,name,status,creator_id,created_at,updated_at,publish_state,visibility)
       VALUES ($1,$2,$3,$4,'enabled',$5,now(),now(),'运行中','全组织可用') ON CONFLICT DO NOTHING`,
      [AGENT, ORG, AGENT, AGENT, ACTOR],
    );
    await c.query(
      `INSERT INTO agent_versions
         (id,org_id,agent_id,semantic_label,instruction_digest,instructions,skill_version_ids,
          model_provider,model_id,tool_policy,creator_id,created_at,published_at)
       VALUES ($1,$2,$3,$4,$5,$6,'{}'::text[],$7,$8,'[]'::jsonb,$9,now(),now())`,
      [AGENT_VERSION, ORG, AGENT, AGENT_VERSION, sha256("f976 retry audit instructions"),
        "You are the F976 retry/audit test agent.", DEEP_AGENT_PROVIDER_NAME, "deep-agent", ACTOR],
    );
    await c.query("UPDATE agents SET published_version_id=$1 WHERE id=$2 AND org_id=$3", [AGENT_VERSION, AGENT, ORG]);
    await catalogMarkPublished(c, "agent", AGENT, AGENT_VERSION, ACTOR, ORG, "internal");
  });
}

let app: NestExpressApplication;
let deepAgent: Awaited<ReturnType<typeof startDeepAgentFake>>;
let planLedger: PlanLedgerRepository & PlanRunStatusReader;
let provenance: ProvenanceWriter;
let db: DatabasePort;
let engine: DeepAgentEngineRunController;
let runCreator: AcceptMessagePlanRunCreator;

/** 同 confirm-plan-delivery-digest.test.ts 的既有先例：轮询而非固定 sleep，避免
 *  machine 负载高时 executor.kick() 这个 fire-and-forget 还没到达就先断言。 */
async function waitForNewRunBody(sinceCount: number, timeoutMs = 10_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (deepAgent.runBodies.length > sinceCount) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`no new run body captured within ${String(timeoutMs)}ms (had ${String(sinceCount)})`);
}

beforeAll(async () => {
  ensureDatabase();
  await migrateOnce();
  deepAgent = await startDeepAgentFake();
  process.env.KERNEL_DEEP_AGENT_BASE_URL = `http://127.0.0.1:${String(deepAgent.port)}`;
  // Control-engine fixture performs no inner vendor calls; declare callback capability explicitly.
  process.env.KERNEL_SUBTASK_CALLBACK_BASE_URL = `http://127.0.0.1:${String(deepAgent.port)}`;
  process.env.DEEP_AGENT_SERVICE_INTERNAL_KEY = "private-control-fixture";
  process.env.KERNEL_DEEP_AGENT_POLL_INTERVAL_MS = "5";
  process.env.KERNEL_DEEP_AGENT_TIMEOUT_MS = "10000";
  delete process.env.KERNEL_AGENT_RUN_AUTOSTART;
  const { createApp } = await import("../../src/main");
  app = await createApp();
  await app.init();

  planLedger = app.get<PlanLedgerRepository & PlanRunStatusReader>(PLAN_LEDGER_REPOSITORY);
  provenance = app.get<ProvenanceWriter>(PROVENANCE_WRITER);
  db = app.get<DatabasePort>(DATABASE_PORT);
  engine = new DeepAgentEngineRunController();
  runCreator = new AcceptMessagePlanRunCreator({
    repo: app.get<IdentityRepository>(IDENTITY_REPOSITORY),
    ids: app.get<DecisionIdFactory>(DECISION_ID_FACTORY),
    chat: app.get<ChatRepository>(CHAT_REPOSITORY),
    commands: app.get<ChatMessageCommandRepository>(CHAT_MESSAGE_COMMAND_REPOSITORY),
    publishedAgents: app.get<PublishedAgentReader>(PUBLISHED_AGENT_READER),
    threadMounts: app.get<ThreadMountedSkillReader>(THREAD_MOUNTED_SKILL_READER),
    enabledSkills: app.get<EnabledSkillVersionReader>(ENABLED_SKILL_VERSION_READER),
    executor: app.get<AgentRunExecutorPort>(AGENT_RUN_EXECUTOR),
    runs: planLedger,
    agentRunStore: app.get<AgentRunStore>(AGENT_RUN_STORE),
    logger: app.get<LoggerPort>(LOGGER_PORT),
    model: app.get<ModelCallPort>(MODEL_CALL_PORT),
    titleModel: app.get<ThreadTitleModelConfig>(THREAD_TITLE_MODEL_CONFIG),
    log: () => {},
  });
}, 180_000);

afterAll(async () => {
  await app?.close();
  await deepAgent?.close();
});

beforeEach(async () => {
  await resetOrgs(ORG);
  await seedOrg({ orgId: ORG, projectId: PROJECT });
  await addOrgMember(ORG, ACTOR, "consultant", null);
  await addProjectMember(ORG, PROJECT, ACTOR, "facilitator", null);
  await addChatThread({
    orgId: ORG, id: THREAD, projectId: PROJECT, visibilityScope: "plenary", createdBy: ACTOR,
  });
  await addPublishedAgentVersion();
});

async function seedRun(status: string, body = "帮我做一件事", authorId = ACTOR): Promise<string> {
  const runId = `run-${randomUUID()}`;
  const messageId = `msg-${randomUUID()}`;
  await addChatMessage({ orgId: ORG, id: messageId, threadId: THREAD, body, authorId });
  await asApp(ORG, (c) =>
    c.query(
      `INSERT INTO agent_runs
         (id, org_id, thread_id, input_message_id, agent_id, agent_version_id, skill_version_ids,
          model_provider, model_id, status, remote_run_id, error_code)
       VALUES ($1,$2,$3,$4,$5,$6,'[]',$7,'deep-agent',$8,$9,$10)`,
      [
        runId, ORG, THREAD, messageId, AGENT, AGENT_VERSION, DEEP_AGENT_PROVIDER_NAME, status,
        `remote-${runId}`, status === "failed" ? "MODEL_CALL_FAILED" : null,
      ],
    ),
  );
  return runId;
}

async function inputForRun(runId: string) {
  const result = await asApp(ORG, c => c.query<{ body: string }>(
    `SELECT m.body FROM agent_runs r JOIN chat_messages m ON m.org_id=r.org_id AND m.id=r.input_message_id
      WHERE r.id=$1 AND m.thread_id=$2 AND m.author_id=$3`, [runId, THREAD, ACTOR],
  ));
  return result.rows[0]?.body;
}

async function auditRow(id: string): Promise<{ actor_id: string; detail: Record<string, unknown> } | undefined> {
  const r = await asApp(ORG, (c) =>
    c.query<{ actor_id: string; detail: Record<string, unknown> }>(
      "SELECT actor_id, detail FROM provenance_events WHERE id = $1", [id],
    ),
  );
  return r.rows[0];
}

describe("UC-10 retryPlanStep：该 step 及其后续置回 pending，起新一轮 run", () => {
  it("失败的 run + 多步计划：目标 step 及后续全部回 pending，之前的 step 不受影响", async () => {
    const ingested = await ingestEnginePlanSnapshot(planLedger, {
      orgId: toOrgId(ORG), threadId: THREAD,
      todos: [
        { content: "第一步", status: "completed" },
        { content: "第二步", status: "completed" },
        { content: "第三步（失败）", status: "pending" },
        { content: "第四步", status: "pending" },
      ],
    });
    await seedRun("failed");
    const latest = await planLedger.getLatest(toOrgId(ORG), THREAD);
    const targetStepId = latest!.steps[2]!.planStepId;

    const beforeCount = deepAgent.runBodies.length;
    const out = await retryPlanStep(
      { db, repo: planLedger, runs: planLedger, runCreator }, provenance,
      { orgId: toOrgId(ORG), threadId: THREAD, actorId: ACTOR, planStepId: targetStepId },
    );
    expect(out.runId).toBeTruthy();
    expect(out.auditEventId).toBeTruthy();
    expect(await inputForRun(out.runId)).toContain("请从计划中标记为待办的步骤继续执行");

    const after = await planLedger.getLatest(toOrgId(ORG), THREAD);
    expect(after!.revision).toBe(ingested.revision + 1);
    expect(after!.steps.map((s) => s.status)).toEqual(["completed", "completed", "pending", "pending"]);

    // 独立核实：确实起了一轮新 run（送达路径真的被调用）。executor.kick() 是
    // fire-and-forget，固定 50ms sleep 在机器负载高时会先于它到达就断言——同
    // confirm-plan-delivery-digest.test.ts 的既有先例，改轮询。
    await waitForNewRunBody(beforeCount);
  }, 30_000);

  it("planStepId 不存在 -> PLAN_STEP_NOT_FOUND", async () => {
    await ingestEnginePlanSnapshot(planLedger, {
      orgId: toOrgId(ORG), threadId: THREAD, todos: [{ content: "唯一一步", status: "pending" }],
    });
    await seedRun("failed");
    await expect(retryPlanStep(
      { db, repo: planLedger, runs: planLedger, runCreator }, provenance,
      { orgId: toOrgId(ORG), threadId: THREAD, actorId: ACTOR, planStepId: "no-such-step" },
    )).rejects.toMatchObject({ code: "PLAN_STEP_NOT_FOUND" });
  });

  // issue #3132 反证：**这条 run 从未产出过计划步骤**（账本为空）。改动前
  // `getLatestWithin === null` 一律抛 PLAN_STEP_NOT_FOUND，于是这种失败在
  // 契约层面就没有任何恢复动作可调用——用户遇到失败没有入口。
  it("失败的 run + 账本为空 + planStepId=null：不抛错，直接起一轮新 run（整轮重试）", async () => {
    const original = "生成3个本地用户画像\n保留原始假设";
    await seedRun("failed", original);
    expect(await planLedger.getLatest(toOrgId(ORG), THREAD)).toBeNull();

    const beforeCount = deepAgent.runBodies.length;
    const out = await retryPlanStep(
      { db, repo: planLedger, runs: planLedger, runCreator }, provenance,
      { orgId: toOrgId(ORG), threadId: THREAD, actorId: ACTOR, planStepId: null },
    );
    expect(out.runId).toBeTruthy();
    expect(out.auditEventId).toBeTruthy();
    expect(await inputForRun(out.runId)).toBe(original);
    await waitForNewRunBody(beforeCount);
  }, 30_000);

  it("旧版连续整轮重试有对应审计时，还原失败输入而非合成提示", async () => {
    const original = "生成3个本地用户画像";
    await seedRun("failed", original);
    for (let i = 0; i < 2; i++) {
      const runId = await seedRun("failed", "（用户已请求重试这次失败的任务，请重新执行。）");
      await provenance.append({
        orgId: toOrgId(ORG), actorId: ACTOR, type: "human-edited", target: { kind: "thread", id: THREAD },
        detail: { action: "retryPlanStep", planStepId: null, revision: 0, runId },
      });
    }
    const before = deepAgent.runBodies.length;
    const out = await retryPlanStep({ db, repo: planLedger, runs: planLedger, runCreator }, provenance,
      { orgId: toOrgId(ORG), threadId: THREAD, actorId: ACTOR, planStepId: null });
    expect(await inputForRun(out.runId)).toBe(original);
    await waitForNewRunBody(before);
  }, 30_000);

  it("撤回后的失败输入不会作为新消息再次发送", async () => {
    const runId = await seedRun("failed", "已撤回的访谈");
    await asApp(ORG, c => c.query(
      `INSERT INTO aidt_chat_privacy (org_id, project_id, thread_id, entity_id, revoked_before)
        VALUES ($1,$2,$3,$4,now())`, [ORG, PROJECT, THREAD, "revoked-interview"],
    ));
    await expect(retryPlanStep({ db, repo: planLedger, runs: planLedger, runCreator }, provenance,
      { orgId: toOrgId(ORG), threadId: THREAD, actorId: ACTOR, planStepId: null },
    )).rejects.toMatchObject({ code: "NO_ACTIVE_RUN" });
    expect((await planLedger.getLatestRun(toOrgId(ORG), THREAD))?.runId).toBe(runId);
  });

  it("不跳过其他成员的失败任务去重发自己的旧消息", async () => {
    await seedRun("failed", "自己的旧请求");
    await seedRun("failed", "其他成员的请求", "another-user");
    await expect(retryPlanStep({ db, repo: planLedger, runs: planLedger, runCreator }, provenance,
      { orgId: toOrgId(ORG), threadId: THREAD, actorId: ACTOR, planStepId: null },
    )).rejects.toMatchObject({ code: "NO_ACTIVE_RUN" });
  });

  it("失败的 run + 有计划 + planStepId=null：全部步骤回 pending（从头重试整轮）", async () => {
    const ingested = await ingestEnginePlanSnapshot(planLedger, {
      orgId: toOrgId(ORG), threadId: THREAD,
      todos: [
        { content: "第一步", status: "completed" },
        { content: "第二步", status: "pending" },
      ],
    });
    await seedRun("failed");
    const beforeCount = deepAgent.runBodies.length;
    await retryPlanStep(
      { db, repo: planLedger, runs: planLedger, runCreator }, provenance,
      { orgId: toOrgId(ORG), threadId: THREAD, actorId: ACTOR, planStepId: null },
    );
    const after = await planLedger.getLatest(toOrgId(ORG), THREAD);
    expect(after!.revision).toBe(ingested.revision + 1);
    expect(after!.steps.map((s) => s.status)).toEqual(["pending", "pending"]);
    await waitForNewRunBody(beforeCount);
  }, 30_000);

  it("没有失败的 run（run 还在跑）-> NO_ACTIVE_RUN", async () => {
    await ingestEnginePlanSnapshot(planLedger, {
      orgId: toOrgId(ORG), threadId: THREAD, todos: [{ content: "唯一一步", status: "pending" }],
    });
    const latest = await planLedger.getLatest(toOrgId(ORG), THREAD);
    await seedRun("running");
    await expect(retryPlanStep(
      { db, repo: planLedger, runs: planLedger, runCreator }, provenance,
      { orgId: toOrgId(ORG), threadId: THREAD, actorId: ACTOR, planStepId: latest!.steps[0]!.planStepId },
    )).rejects.toMatchObject({ code: "NO_ACTIVE_RUN" });
  });
});

describe("I-13：pause / resume / retry-step 三个执行控制动作各产生一条可独立查证的审计事件", () => {
  it("三个动作各留痕，detail.action 各不相同，actor_id 都是发起人", async () => {
    await ingestEnginePlanSnapshot(planLedger, {
      orgId: toOrgId(ORG), threadId: THREAD,
      todos: [{ content: "第一步", status: "pending" }, { content: "第二步", status: "pending" }],
    });

    await seedRun("running");
    const pauseOut = await pausePlanRun(
      { runs: planLedger, engine, provenance,
        interjections: app.get<InterjectionStore>(INTERJECTION_STORE),
        model: { supportsLiveInterjections: () => true } as unknown as ModelCallPort }, { orgId: toOrgId(ORG), threadId: THREAD, actorId: ACTOR },
    );
    const pauseAudit = await auditRow(pauseOut.auditEventId);
    expect(pauseAudit?.actor_id).toBe(ACTOR);
    expect(pauseAudit?.detail.action).toBe("pausePlanRun");

    await app.get<AgentRunStore>(AGENT_RUN_STORE).pauseAtCheckpoint!(toOrgId(ORG), pauseOut.runId);
    const resumeOut = await resumePlanRun(
      { runs: planLedger, runCreator, provenance }, { orgId: toOrgId(ORG), threadId: THREAD, actorId: ACTOR },
    );
    const resumeAudit = await auditRow(resumeOut.auditEventId);
    expect(resumeAudit?.actor_id).toBe(ACTOR);
    expect(resumeAudit?.detail.action).toBe("resumePlanRun");

    // 把最新 run 标成失败，才能重试。
    await asApp(ORG, (c) =>
      c.query(
        "UPDATE agent_runs SET status = 'failed', error_code = 'MODEL_CALL_FAILED' WHERE id = $1",
        [resumeOut.runId],
      ),
    );
    const latest = await planLedger.getLatest(toOrgId(ORG), THREAD);
    const retryOut = await retryPlanStep(
      { db, repo: planLedger, runs: planLedger, runCreator }, provenance,
      { orgId: toOrgId(ORG), threadId: THREAD, actorId: ACTOR, planStepId: latest!.steps[0]!.planStepId },
    );
    const retryAudit = await auditRow(retryOut.auditEventId);
    expect(retryAudit?.actor_id).toBe(ACTOR);
    expect(retryAudit?.detail.action).toBe("retryPlanStep");

    // 三条审计事件是三条不同的行——不是同一行被复用/覆盖。
    expect(new Set([pauseOut.auditEventId, resumeOut.auditEventId, retryOut.auditEventId]).size).toBe(3);
  }, 30_000);
});
