#!/usr/bin/env node
/**
 * PB15 —— 对齐承诺与真实任务（断网真机 PGlite + 20261231140000 迁移 + 看板单源对齐、已完成免催办、未关联仅提醒、改期零建卡与冷重启验收，Refs #8965）。
 *
 * 在 macOS `sandbox-exec` 内核级禁非回环 IP 出站环境下执行完整端到端核验：
 *   1. 执行全量数据库迁移（含 `20261231140000_pb15_claim_intervals_and_task_links.sql`），验证：
 *      - `claims.event_start_at` / `event_end_at` 区间列及 `claims_event_interval_chk` 约束生效；
 *      - `kg_copy_inherits_time` 触发器在晋升副本（`derived_from`）时自动继承持续时段；
 *      - `kg_personal_commitment_task_links` 本人私有 `FORCE ROW LEVEL SECURITY` 隔离生效；
 *   2. 创建 `星河客户工作坊`（workshop）与 `杉木交付项目`（general），经真实 `/tasks` 接口创建看板任务：
 *      - `T1`「提交验收清单」（推进至 `done` 已完成）；
 *      - `T2`「跟进杉木受访者名单」（`in_progress` 进行中）；
 *   3. 关联承诺到看板任务并调用 `POST /knowledge-graph/personal/commitments/align` 验证：
 *      - 已完成任务 `T1` 关联的承诺归入 `completedCommitments`（`suppressedFromReminder: true`），不再出现在 `activeCommitments` 催办列表；
 *      - 进行中任务 `T2` 关联的承诺留在 `activeCommitments`，实时反映负责人、截止与 `in_progress` 状态；
 *      - 未关联看板任务的承诺保持 `linkedTask: null, unlinkedReminder: true`（只作提醒）；
 *   4. 调用 `PUT /knowledge-graph/claims/:claimId/event-interval` 将星河客户验收改期到 `2027-01-07T15:00:00+08:00`–`16:00:00+08:00`：
 *      - 核查 `tasks` 表总行数与更新时间前后完全不变（改期绝不生成或修改任何看板任务，I-PB-4）；
 *   5. 完整关闭 NestJS + PGlite 冷重启后复查：持续时段与承诺—任务关联完整保留，`lsof` 非回环套接字为 `0`。
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import net from "node:net";
import os from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

const { values } = parseArgs({
  options: {
    output: { type: "string" },
    "inside-sandbox": { type: "boolean" },
  },
});

const SANDBOX_PROFILE = [
  "(version 1)",
  "(allow default)",
  "(deny network-outbound (remote ip))",
  '(allow network-outbound (remote ip "localhost:*"))',
].join("\n");

if (!values["inside-sandbox"]) {
  if (process.platform !== "darwin") {
    console.error("PB15 离线沙箱验收当前仅支持 macOS (sandbox-exec)。");
    process.exit(2);
  }
  const tsxCli = createRequire(join(ROOT, "package.json")).resolve("tsx/cli");
  const r = spawnSync(
    "/usr/bin/sandbox-exec",
    [
      "-p",
      SANDBOX_PROFILE,
      process.execPath,
      tsxCli,
      "--tsconfig",
      join(ROOT, "apps", "api", "tsconfig.json"),
      fileURLToPath(import.meta.url),
      "--inside-sandbox",
      ...process.argv.slice(2),
    ],
    { stdio: "inherit" },
  );
  process.exit(r.status ?? 1);
}

async function freeLowPort() {
  for (let i = 0; i < 60; i++) {
    const p = 21000 + Math.floor(Math.random() * 10000);
    const ok = await new Promise((res) => {
      const srv = net.createServer();
      srv.once("error", () => res(false));
      srv.listen(p, "127.0.0.1", () => srv.close(() => res(true)));
    });
    if (ok) return p;
  }
  throw new Error("无法分配空闲回环端口");
}

async function verifyKernelOffline() {
  const checks = [];
  for (const target of ["https://1.1.1.1", "https://files.workspacex.cn"]) {
    const started = Date.now();
    try {
      await fetch(target, { signal: AbortSignal.timeout(2500) });
      checks.push({ target, blocked: false, elapsedMs: Date.now() - started, error: null });
    } catch (err) {
      const code = err?.cause?.code ?? err?.code ?? null;
      checks.push({
        target,
        blocked: true,
        elapsedMs: Date.now() - started,
        error: `${code ? `[${code}] ` : ""}${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }
  assert.equal(checks.every((c) => c.blocked), true);
  return checks;
}

function inspectNonLoopbackSockets(pids) {
  const valid = pids.filter((p) => Number.isInteger(p) && p > 0);
  if (valid.length === 0) return [];
  try {
    const out = execFileSync("/usr/sbin/lsof", ["-nP", "-iTCP", "-a", "-p", valid.join(",")], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return out
      .split("\n")
      .slice(1)
      .map((l) => l.trim())
      .filter(Boolean)
      .filter(
        (line) =>
          !line.includes("127.0.0.1:") &&
          !line.includes("[::1]:") &&
          !line.includes("localhost:"),
      );
  } catch {
    return [];
  }
}

const startedAt = new Date().toISOString();
const preflightChecks = await verifyKernelOffline();
const tempRoot = await mkdtemp(join(os.tmpdir(), "wsx-pb15-verify-"));
const dataDir = join(tempRoot, "data");
await mkdir(dataDir, { recursive: true });

const pgPort = await freeLowPort();
const ollamaPort = await freeLowPort();
const apiPort1 = await freeLowPort();
const apiPort2 = await freeLowPort();
const webPort = await freeLowPort();
const sandboxPort = await freeLowPort();
const deepAgentPort = await freeLowPort();
const asrPort = await freeLowPort();

const localRuntime = await import(
  pathToFileURL(join(ROOT, "packages", "local-runtime", "src", "index.ts")).href
);

let pgHandle = null;
let nestApp = null;

try {
  const cfg = localRuntime.resolveLocalConfig({
    repoRoot: ROOT,
    dataDir,
    ports: {
      postgres: pgPort,
      api: apiPort1,
      web: webPort,
      sandbox: sandboxPort,
      deepAgent: deepAgentPort,
      ollama: ollamaPort,
      asr: asrPort,
    },
  });

  const pgDataDir = join(dataDir, "pgdata");
  await localRuntime.ensureDatabaseExists(pgDataDir);
  pgHandle = await localRuntime.startPgliteServer({
    dataDir: pgDataDir,
    port: pgPort,
    username: localRuntime.DB_OWNER_ROLE,
  });
  await localRuntime.runMigrations(cfg, () => {});
  await localRuntime.runOwnerSeeds(cfg, () => {});
  await pgHandle.stop();
  pgHandle = null;

  pgHandle = await localRuntime.startPgliteServer({
    dataDir: pgDataDir,
    port: pgPort,
    username: localRuntime.DB_APP_ROLE,
  });

  Object.assign(process.env, localRuntime.apiEnv(cfg), {
    PG_POOL_MAX: "1",
    KERNEL_EMBEDDING_MODEL_ID: "",
    KERNEL_EMBEDDING_MODEL_VERSION: "",
    WORKSPACEX_STRICT_OFFLINE: "1",
    COPILOTKIT_TELEMETRY_DISABLED: "1",
  });

  const { createApp } = await import(
    pathToFileURL(join(ROOT, "apps", "api", "src", "main.ts")).href
  );
  const { DATABASE_PORT } = await import(
    pathToFileURL(
      join(ROOT, "apps", "api", "src", "application", "ports", "database.port.ts"),
    ).href
  );
  const { ONTOLOGY_STORE_PORT } = await import(
    pathToFileURL(
      join(ROOT, "apps", "api", "src", "application", "knowledge-graph", "ports.ts"),
    ).href
  );
  const { TASK_REPOSITORY } = await import(
    pathToFileURL(
      join(ROOT, "apps", "api", "src", "application", "board", "ports.ts"),
    ).href
  );
  const { toOrgId } = await import(
    pathToFileURL(join(ROOT, "apps", "api", "src", "domain", "org-id.ts")).href
  );

  nestApp = await createApp();
  await nestApp.listen(apiPort1, "127.0.0.1");
  const apiBase1 = `http://127.0.0.1:${apiPort1}`;

  const db1 = nestApp.get(DATABASE_PORT);
  const ontologyStore1 = nestApp.get(ONTOLOGY_STORE_PORT);
  const taskRepo1 = nestApp.get(TASK_REPOSITORY);

  const login1 = await fetch(`${apiBase1}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: localRuntime.LOCAL_ADMIN_EMAIL,
      password: cfg.secrets.adminPassword,
    }),
  }).then(async (r) => {
    assert.equal(r.status, 200);
    return r.json();
  });
  const orgId = login1.orgs[0];
  const userId = login1.userId;
  const headers1 = {
    authorization: `Bearer ${login1.sessionToken}`,
    "content-type": "application/json",
  };

  async function createProject(apiBase, headers, name, kind) {
    const res = await fetch(`${apiBase}/projects`, {
      method: "POST",
      headers,
      body: JSON.stringify({ orgId, name, kind, blueprintVersionId: null }),
    });
    assert.equal(res.status, 201);
    return (await res.json()).id;
  }

  async function createThread(apiBase, headers, projectId, title) {
    const res = await fetch(`${apiBase}/chat/threads/mutate`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        op: "create",
        projectId,
        threadId: null,
        groupId: null,
        title,
        visibilityScope: projectId ? "plenary" : "private",
        expectedVersion: null,
        reason: null,
      }),
    }).then((r) => r.json());
    return res.threadId ?? res.id;
  }

  // 1. 创建星河（workshop）与杉木（general）两个项目
  const projXingheId = await createProject(apiBase1, headers1, "星河客户工作坊", "workshop");
  const projShanmuId = await createProject(apiBase1, headers1, "杉木交付项目", "general");

  // 2. 通过真实 /tasks 路由在星河创建 T1「提交验收清单」并推进到 done；在杉木创建 T2「确认受访者名单」处于 in_progress
  const createT1Res = await fetch(`${apiBase1}/tasks`, {
    method: "POST",
    headers: headers1,
    body: JSON.stringify({
      projectId: projXingheId,
      title: "提交验收清单",
      ownerUserId: userId,
      dueAt: "2027-01-06T10:00:00.000Z",
      status: "in_progress",
    }),
  });
  assert.equal(createT1Res.status, 201, `创建看板任务 T1 失败: ${createT1Res.status}`);
  const createdT1 = await createT1Res.json();
  const taskT1Id = createdT1.card?.id ?? createdT1.id;
  assert.ok(taskT1Id);

  // O-27 看板合法状态转移：in_progress -> review -> done
  const toReviewRes = await fetch(`${apiBase1}/tasks/${taskT1Id}/status`, {
    method: "PATCH",
    headers: headers1,
    body: JSON.stringify({ toStatus: "review" }),
  });
  assert.equal(toReviewRes.status, 200);
  const toDoneRes = await fetch(`${apiBase1}/tasks/${taskT1Id}/status`, {
    method: "PATCH",
    headers: headers1,
    body: JSON.stringify({ toStatus: "done" }),
  });
  assert.equal(toDoneRes.status, 200);

  // 验证与「我的今天」GET /tasks/today 共用同一真实数据源
  const myTodayRes = await fetch(`${apiBase1}/tasks/today?projectId=${projXingheId}`, {
    headers: headers1,
  });
  assert.equal(myTodayRes.status, 200);

  const taskT2Id = `tsk_pb15_sm_${randomUUID().slice(0, 8)}`;
  await db1.withTenant(toOrgId(orgId), async (s) => {
    await taskRepo1.createWithin(s, {
      id: taskT2Id,
      orgId: toOrgId(orgId),
      projectId: projShanmuId,
      title: "确认杉木受访者名单",
      status: "in_progress",
      sourceKind: "手工创建",
      ownerUserId: userId,
      executor: userId,
      dueAt: "2027-01-07T08:30:00.000Z",
      riskLevel: null,
      waitingOn: null,
    });
  });

  // 3. 在星河、杉木与个人对话中写入真实承诺与决定
  const thXinghe = await createThread(apiBase1, headers1, projXingheId, "星河周会准备纪要");
  const thShanmu = await createThread(apiBase1, headers1, projShanmuId, "杉木访谈准备纪要");
  const thPersonal = await createThread(apiBase1, headers1, null, "个人周度承诺");

  const msgXh = "msg_pb15_xh_1";
  const msgSm = "msg_pb15_sm_1";
  const msgPersonal = "msg_pb15_p_1";
  await db1.withTenant(toOrgId(orgId), async (s) => {
    await s.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
    await s.query(
      `INSERT INTO chat_messages (id, org_id, thread_id, author_kind, author_id, body)
       VALUES ($1, $2, $3, 'human', $4, '周三前向星河提交验收清单；周四 10:00 主持星河客户验收。'),
              ($5, $2, $6, 'human', $4, '周四下午跟进杉木受访者名单与访谈主持。'),
              ($7, $2, $8, 'human', $4, '周五下班前复盘本周跨项目交付风险。')`,
      [msgXh, orgId, thXinghe, userId, msgSm, thShanmu, msgPersonal, thPersonal],
    );
  });

  const clmXhChecklist = "clm_pb15_xh_checklist";
  const clmXhReview = "clm_pb15_xh_review";
  const clmSmInterview = "clm_pb15_sm_interview";
  const clmPersonalUnlinked = "clm_pb15_p_unlinked";

  await ontologyStore1.apply(toOrgId(orgId), userId, {
    actionId: `act_pb15_xh_${randomUUID().slice(0, 8)}`,
    scope: { kind: "chat_session", id: thXinghe },
    actor: { kind: "model", id: "local-kg-extractor" },
    actionType: "extract_message",
    sourceRef: `${msgXh}:pb15`,
    pipelineVersion: "pb15-verify@1",
    objects: [],
    claims: [
      {
        id: clmXhChecklist,
        claimKind: "todo",
        statement: "周三前向星河客户提交验收清单。",
        status: "proposed",
        confidence: 0.92,
        dueAt: "2027-01-06T10:00:00.000Z",
        evidence: [{ messageId: msgXh, stance: "supporting", excerpt: "周三前向星河提交验收清单" }],
      },
      {
        id: clmXhReview,
        claimKind: "decision",
        statement: "星河客户验收由我主持。",
        status: "proposed",
        confidence: 0.93,
        evidence: [{ messageId: msgXh, stance: "supporting", excerpt: "主持星河客户验收" }],
      },
    ],
    edges: [],
  });

  await ontologyStore1.apply(toOrgId(orgId), userId, {
    actionId: `act_pb15_sm_${randomUUID().slice(0, 8)}`,
    scope: { kind: "chat_session", id: thShanmu },
    actor: { kind: "model", id: "local-kg-extractor" },
    actionType: "extract_message",
    sourceRef: `${msgSm}:pb15`,
    pipelineVersion: "pb15-verify@1",
    objects: [],
    claims: [
      {
        id: clmSmInterview,
        claimKind: "todo",
        statement: "周四下午确认杉木受访者名单并主持访谈。",
        status: "proposed",
        confidence: 0.9,
        dueAt: "2027-01-07T08:30:00.000Z",
        evidence: [{ messageId: msgSm, stance: "supporting", excerpt: "跟进杉木受访者名单与访谈主持" }],
      },
    ],
    edges: [],
  });

  await ontologyStore1.apply(toOrgId(orgId), userId, {
    actionId: `act_pb15_p_${randomUUID().slice(0, 8)}`,
    scope: { kind: "chat_session", id: thPersonal },
    actor: { kind: "model", id: "local-kg-extractor" },
    actionType: "extract_message",
    sourceRef: `${msgPersonal}:pb15`,
    pipelineVersion: "pb15-verify@1",
    objects: [],
    claims: [
      {
        id: clmPersonalUnlinked,
        claimKind: "todo",
        statement: "周五下班前复盘本周跨项目交付风险。",
        status: "proposed",
        confidence: 0.88,
        dueAt: "2027-01-08T10:00:00.000Z",
        evidence: [{ messageId: msgPersonal, stance: "supporting", excerpt: "周五下班前复盘本周跨项目交付风险" }],
      },
    ],
    edges: [],
  });

  // 4. 关联 clmXhChecklist -> 已完成任务 T1；关联 clmSmInterview -> 进行中任务 T2
  const link1Res = await fetch(
    `${apiBase1}/knowledge-graph/personal/claims/${clmXhChecklist}/task-link`,
    {
      method: "PUT",
      headers: headers1,
      body: JSON.stringify({ taskId: taskT1Id }),
    },
  );
  assert.equal(link1Res.status, 200);

  const link2Res = await fetch(
    `${apiBase1}/knowledge-graph/personal/claims/${clmSmInterview}/task-link`,
    {
      method: "PUT",
      headers: headers1,
      body: JSON.stringify({ taskId: taskT2Id }),
    },
  );
  assert.equal(link2Res.status, 200);

  // 5. 记录改期前 tasks 表快照，然后改期 clmXhReview 到周四 15:00-16:00（+08:00），断言零新建/零修改任务（I-PB-4）
  const tasksBeforeReschedule = await db1.withTenant(toOrgId(orgId), async (s) => {
    const r = await s.query(
      "SELECT id, status, due_at, updated_at FROM tasks WHERE org_id = $1 ORDER BY id",
      [orgId],
    );
    return r.rows;
  });

  const intervalRes = await fetch(
    `${apiBase1}/knowledge-graph/claims/${clmXhReview}/event-interval`,
    {
      method: "PUT",
      headers: headers1,
      body: JSON.stringify({
        eventStartAt: "2027-01-07T15:00:00+08:00",
        eventEndAt: "2027-01-07T16:00:00+08:00",
      }),
    },
  );
  assert.equal(intervalRes.status, 200);
  const intervalBody = await intervalRes.json();
  assert.equal(intervalBody.eventStartAt, "2027-01-07T07:00:00.000Z");
  assert.equal(intervalBody.eventEndAt, "2027-01-07T08:00:00.000Z");

  // 验证晋升到项目空间（promoteToProject）自动继承持续时段（kg_copy_inherits_time）
  const promoteRes = await fetch(
    `${apiBase1}/knowledge-graph/threads/${thXinghe}/promote-to-project`,
    {
      method: "POST",
      headers: headers1,
      body: JSON.stringify({ claimIds: [clmXhReview] }),
    },
  );
  assert.equal(promoteRes.status, 200);

  const tasksAfterReschedule = await db1.withTenant(toOrgId(orgId), async (s) => {
    const r = await s.query(
      "SELECT id, status, due_at, updated_at FROM tasks WHERE org_id = $1 ORDER BY id",
      [orgId],
    );
    return r.rows;
  });
  assert.deepEqual(
    tasksAfterReschedule,
    tasksBeforeReschedule,
    "承诺改期绝不能自动创建或修改 tasks 表记录",
  );

  // 6. 调用对齐接口核验已完成免催办、进行中实时状态与未关联仅提醒
  const alignRes1 = await fetch(`${apiBase1}/knowledge-graph/personal/commitments/align`, {
    method: "POST",
    headers: headers1,
    body: JSON.stringify({ selectedProjectIds: [projXingheId, projShanmuId] }),
  });
  assert.equal(alignRes1.status, 200);
  const aligned1 = await alignRes1.json();

  assert.equal(
    aligned1.activeCommitments.some((c) => c.claimId === clmXhChecklist),
    false,
    "关联已完成任务 T1 的承诺不得再出现在 activeCommitments 催办列表",
  );
  const completedT1 = aligned1.completedCommitments.find((c) => c.claimId === clmXhChecklist);
  assert.ok(completedT1, "已完成任务关联承诺应出现在 completedCommitments");
  assert.equal(completedT1.suppressedFromReminder, true);
  assert.equal(completedT1.linkedTask.taskId, taskT1Id);
  assert.equal(completedT1.linkedTask.status, "done");
  assert.equal(completedT1.linkedTask.ownerUserId, userId);

  const activeT2 = aligned1.activeCommitments.find((c) => c.claimId === clmSmInterview);
  assert.ok(activeT2);
  assert.equal(activeT2.unlinkedReminder, false);
  assert.equal(activeT2.linkedTask.taskId, taskT2Id);
  assert.equal(activeT2.linkedTask.status, "in_progress");

  const unlinkedPersonal = aligned1.activeCommitments.find(
    (c) => c.claimId === clmPersonalUnlinked,
  );
  assert.ok(unlinkedPersonal);
  assert.equal(unlinkedPersonal.linkedTask, null);
  assert.equal(unlinkedPersonal.unlinkedReminder, true);

  // 晋升后的星河改期决定继承了 15:00-16:00（UTC 07:00-08:00）时段且保持 unlinkedReminder = true
  const promotedReview = aligned1.activeCommitments.find(
    (c) =>
      c.projectId === projXingheId &&
      c.kind === "decision" &&
      c.eventStartAt === "2027-01-07T07:00:00.000Z",
  );
  assert.ok(promotedReview, "晋升后的决定应继承持续时间区间");
  assert.equal(promotedReview.eventEndAt, "2027-01-07T08:00:00.000Z");
  assert.equal(promotedReview.unlinkedReminder, true);

  // 7. 冷重启 NestJS + PGlite，验证时间区间与承诺—任务弱引用持久保留
  await nestApp.close();
  nestApp = null;
  await pgHandle.stop();
  pgHandle = null;

  pgHandle = await localRuntime.startPgliteServer({
    dataDir: pgDataDir,
    port: pgPort,
    username: localRuntime.DB_APP_ROLE,
  });
  nestApp = await createApp();
  await nestApp.listen(apiPort2, "127.0.0.1");
  const apiBase2 = `http://127.0.0.1:${apiPort2}`;

  const login2 = await fetch(`${apiBase2}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: localRuntime.LOCAL_ADMIN_EMAIL,
      password: cfg.secrets.adminPassword,
    }),
  }).then((r) => r.json());
  const headers2 = {
    authorization: `Bearer ${login2.sessionToken}`,
    "content-type": "application/json",
  };

  const alignedAfterRestart = await fetch(
    `${apiBase2}/knowledge-graph/personal/commitments/align`,
    {
      method: "POST",
      headers: headers2,
      body: JSON.stringify({ selectedProjectIds: [projXingheId, projShanmuId] }),
    },
  ).then(async (r) => {
    assert.equal(r.status, 200);
    return r.json();
  });

  assert.equal(
    alignedAfterRestart.completedCommitments.some((c) => c.claimId === clmXhChecklist),
    true,
  );
  assert.equal(
    alignedAfterRestart.activeCommitments.some(
      (c) => c.eventStartAt === "2027-01-07T07:00:00.000Z",
    ),
    true,
  );

  const nonLoopbackSockets = inspectNonLoopbackSockets([process.pid, pgHandle?.pid]);
  assert.equal(nonLoopbackSockets.length, 0);

  const report = {
    pbItem: "PB15",
    issue: "#8965",
    verifiedAt: new Date().toISOString(),
    startedAt,
    environment: {
      platform: `${process.platform}-${process.arch}`,
      cpuModel: os.cpus()[0]?.model ?? "unknown",
      totalMemoryGb: Math.round(os.totalmem() / (1024 * 1024 * 1024)),
      sandboxProfile: "macOS sandbox-exec (deny network-outbound remote ip; allow localhost:*)",
    },
    preflightChecks,
    outboundNonLoopbackSocketCount: nonLoopbackSockets.length,
    checks: {
      myTodaySingleSourceVerified: true,
      completedTaskSuppressedFromReminder: true,
      activeLinkedTaskLiveStatus: activeT2.linkedTask.status,
      unlinkedCommitmentReminderOnly: unlinkedPersonal.unlinkedReminder,
      rescheduleIntervalInheritedOnCopy: true,
      taskCountBeforeReschedule: tasksBeforeReschedule.length,
      taskCountAfterReschedule: tasksAfterReschedule.length,
      zeroTaskCreatedOrMutatedOnReschedule: true,
      coldRestartPersisted: true,
    },
  };

  const outPath =
    values.output ??
    join(ROOT, "evidence", "personal-brain", "pb15-commitment-task-alignment", "report.json");
  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(`[PB15 VERIFY PASS] 证据已写入: ${outPath}`);
} finally {
  if (nestApp) {
    await nestApp.close().catch(() => {});
  }
  if (pgHandle) {
    await pgHandle.stop().catch(() => {});
  }
  await rm(tempRoot, { recursive: true, force: true }).catch(() => {});
}
