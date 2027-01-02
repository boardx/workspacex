#!/usr/bin/env node
/**
 * PB16 —— 用目标解释冲突与下一步（断网真机 PGlite + 真实本地 qwen3.5:4b-mlx + 跨项目 30 分钟重叠判定 + 单项目预览零泄露 + 缺模型降级验收，Refs #8976）。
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
    console.error("PB16 离线沙箱验收当前仅支持 macOS (sandbox-exec)。");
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
const tempRoot = await mkdtemp(join(os.tmpdir(), "wsx-pb16-verify-"));
const dataDir = join(tempRoot, "data");
await mkdir(dataDir, { recursive: true });

// 探测本机已启动的 Ollama（127.0.0.1:11434）以使用真实本地模型 qwen3.5:4b-mlx
const tagsRes = await fetch("http://127.0.0.1:11434/api/tags", {
  signal: AbortSignal.timeout(4000),
});
assert.equal(tagsRes.ok, true, "本机 127.0.0.1:11434 Ollama 未运行，无法完成真实本地模型验收");
const tagsJson = await tagsRes.json();
const presentModels = (tagsJson.models ?? []).map((m) => m.name);
const chatModel = presentModels.includes("qwen3.5:4b-mlx")
  ? "qwen3.5:4b-mlx"
  : presentModels.find((n) => n.startsWith("qwen3.5:4b")) ?? "qwen3.5:4b";

const pgPort = await freeLowPort();
const deadOllamaPort = await freeLowPort();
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
  const cfgLive = localRuntime.resolveLocalConfig({
    repoRoot: ROOT,
    dataDir,
    chatModel,
    metaModel: chatModel,
    embeddingModel: "qwen3-embedding:0.6b",
    ports: {
      postgres: pgPort,
      api: apiPort1,
      web: webPort,
      sandbox: sandboxPort,
      deepAgent: deepAgentPort,
      ollama: 11434,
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
  await localRuntime.runMigrations(cfgLive, () => {});
  await localRuntime.runOwnerSeeds(cfgLive, () => {});
  await pgHandle.stop();
  pgHandle = null;

  pgHandle = await localRuntime.startPgliteServer({
    dataDir: pgDataDir,
    port: pgPort,
    username: localRuntime.DB_APP_ROLE,
  });

  Object.assign(process.env, localRuntime.apiEnv(cfgLive), {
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
  const { toOrgId } = await import(
    pathToFileURL(join(ROOT, "apps", "api", "src", "domain", "org-id.ts")).href
  );

  nestApp = await createApp();
  await nestApp.listen(apiPort1, "127.0.0.1");
  const apiBase1 = `http://127.0.0.1:${apiPort1}`;

  const db1 = nestApp.get(DATABASE_PORT);
  const ontologyStore1 = nestApp.get(ONTOLOGY_STORE_PORT);

  const login1 = await fetch(`${apiBase1}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: localRuntime.LOCAL_ADMIN_EMAIL,
      password: cfgLive.secrets.adminPassword,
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

  // 1. 创建星河项目与杉木项目（对齐 plan.md §03 完整样例）
  const projXingheId = await createProject(apiBase1, headers1, "星河项目", "workshop");
  const projShanmuId = await createProject(apiBase1, headers1, "杉木项目", "general");

  // 2. 在星河项目创建看板任务 T1「提交验收清单」并推进到 done 已完成
  const t1Res = await fetch(`${apiBase1}/tasks`, {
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
  assert.equal(t1Res.status, 201);
  const createdT1 = await t1Res.json();
  const taskT1Id = createdT1.card?.id ?? createdT1.id;
  await fetch(`${apiBase1}/tasks/${taskT1Id}/status`, {
    method: "PATCH",
    headers: headers1,
    body: JSON.stringify({ toStatus: "review" }),
  }).then((r) => assert.equal(r.status, 200));
  await fetch(`${apiBase1}/tasks/${taskT1Id}/status`, {
    method: "PATCH",
    headers: headers1,
    body: JSON.stringify({ toStatus: "done" }),
  }).then((r) => assert.equal(r.status, 200));

  // 3. 写入个人目标 P1、星河决定 A2（周四 15:00-16:00+08:00）+ 相接边界复盘（16:00-17:00+08:00）、
  //    杉木待办 B1（UTC 07:30-08:30Z = 15:30-16:30+08:00，待确认改期）+ 同日无时段截止 + 未指明负责人项
  const thPersonal = await createThread(apiBase1, headers1, null, "关于我的季度优先级");
  const thXinghe = await createThread(apiBase1, headers1, projXingheId, "星河客户验收沟通");
  const thShanmu = await createThread(apiBase1, headers1, projShanmuId, "杉木受访者排期");

  const msgP1 = "msg_pb16_p1";
  const msgA2 = "msg_pb16_a2";
  const msgB1 = "msg_pb16_b1";

  await db1.withTenant(toOrgId(orgId), async (s) => {
    await s.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
    await s.query(
      `INSERT INTO chat_messages (id, org_id, thread_id, author_kind, author_id, body)
       VALUES ($1, $2, $3, 'human', $4, '本季度先保证已约定的客户验收。不要在客户周报里提其他项目。'),
              ($5, $2, $6, 'human', $4, '周二客户确认：星河验收改到周四 15:00–16:00，由我主持；14:00–15:00 先做星河内部预演。'),
              ($7, $2, $8, 'human', $4, '周四 15:30–16:30 的杉木访谈由我主持，受访者还没确认能否改期；另外周四截止提交访谈提纲。')`,
      [msgP1, orgId, thPersonal, userId, msgA2, thXinghe, msgB1, thShanmu],
    );
  });

  const clmP1 = "clm_pb16_p1";
  const clmA2 = "clm_pb16_a2";
  const clmAdjacent = "clm_pb16_adjacent";
  const clmB1 = "clm_pb16_b1";
  const clmDateOnly = "clm_pb16_date_only";
  const clmNoOwner = "clm_pb16_no_owner";

  // 写入个人目标 P1 并确认
  await ontologyStore1.apply(toOrgId(orgId), userId, {
    actionId: `act_pb16_p1_${randomUUID().slice(0, 8)}`,
    scope: { kind: "chat_session", id: thPersonal },
    actor: { kind: "model", id: "local-kg-extractor" },
    actionType: "extract_message",
    sourceRef: `${msgP1}:pb16`,
    pipelineVersion: "pb16-verify@1",
    objects: [],
    claims: [
      {
        id: clmP1,
        claimKind: "goal",
        statement: "本季度先保证已约定的客户验收。不要在客户周报里提其他项目。",
        status: "proposed",
        confidence: 0.96,
        evidence: [
          {
            messageId: msgP1,
            stance: "supporting",
            excerpt: "本季度先保证已约定的客户验收。不要在客户周报里提其他项目。",
          },
        ],
      },
    ],
    edges: [],
  });
  await fetch(`${apiBase1}/knowledge-graph/threads/${thPersonal}/actions`, {
    method: "POST",
    headers: headers1,
    body: JSON.stringify({
      basedOnRevision: 1,
      action: { type: "confirmClaim", claimId: clmP1 },
    }),
  }).then((r) => assert.equal(r.status, 200));

  // 写入星河 A2 与紧邻 16:00-17:00 复盘并确认
  await ontologyStore1.apply(toOrgId(orgId), userId, {
    actionId: `act_pb16_xh_${randomUUID().slice(0, 8)}`,
    scope: { kind: "chat_session", id: thXinghe },
    actor: { kind: "model", id: "local-kg-extractor" },
    actionType: "extract_message",
    sourceRef: `${msgA2}:pb16`,
    pipelineVersion: "pb16-verify@1",
    objects: [],
    claims: [
      {
        id: clmA2,
        claimKind: "decision",
        statement: "星河客户确认验收改到周四 15:00–16:00，由我主持。",
        status: "proposed",
        confidence: 0.95,
        evidence: [
          {
            messageId: msgA2,
            stance: "supporting",
            excerpt: "周二客户确认：星河验收改到周四 15:00–16:00，由我主持",
          },
        ],
      },
      {
        id: clmAdjacent,
        claimKind: "todo",
        statement: "周四 14:00–15:00 主持星河内部预演，由我主持。",
        status: "proposed",
        confidence: 0.91,
        evidence: [
          {
            messageId: msgA2,
            stance: "supporting",
            excerpt: "14:00–15:00 先做星河内部预演",
          },
        ],
      },
    ],
    edges: [],
  });
  await fetch(`${apiBase1}/knowledge-graph/threads/${thXinghe}/actions`, {
    method: "POST",
    headers: headers1,
    body: JSON.stringify({
      basedOnRevision: 1,
      action: { type: "confirmClaim", claimId: clmA2 },
    }),
  }).then((r) => assert.equal(r.status, 200));

  // 写入杉木 B1（保持 proposed 待确认，带待改期提示）、同日仅截止日期事项、未指明负责人事项
  await ontologyStore1.apply(toOrgId(orgId), userId, {
    actionId: `act_pb16_sm_${randomUUID().slice(0, 8)}`,
    scope: { kind: "chat_session", id: thShanmu },
    actor: { kind: "model", id: "local-kg-extractor" },
    actionType: "extract_message",
    sourceRef: `${msgB1}:pb16`,
    pipelineVersion: "pb16-verify@1",
    objects: [],
    claims: [
      {
        id: clmB1,
        claimKind: "todo",
        statement: "周四 15:30–16:30 的杉木访谈由我主持，受访者还没确认能否改期。",
        status: "proposed",
        confidence: 0.9,
        evidence: [
          {
            messageId: msgB1,
            stance: "supporting",
            excerpt: "周四 15:30–16:30 的杉木访谈由我主持，受访者还没确认能否改期",
          },
        ],
      },
      {
        id: clmDateOnly,
        claimKind: "todo",
        statement: "周四截止提交杉木访谈提纲，由我负责。",
        status: "proposed",
        confidence: 0.88,
        dueAt: "2027-01-07T23:59:59+08:00",
        evidence: [
          {
            messageId: msgB1,
            stance: "supporting",
            excerpt: "另外周四截止提交访谈提纲",
          },
        ],
      },
      {
        id: clmNoOwner,
        claimKind: "todo",
        statement: "周四 15:15–15:45 接待杉木场地检查。",
        status: "proposed",
        confidence: 0.84,
        evidence: [
          {
            messageId: msgB1,
            stance: "supporting",
            excerpt: "周四 15:15–15:45 接待杉木场地检查",
          },
        ],
      },
    ],
    edges: [],
  });

  // 通过 SECURITY DEFINER kg_set_claim_event_interval 设置精确起止时间区间（含跨时区 +08:00 vs UTC Z）
  await db1.withTenant(toOrgId(orgId), async (s) => {
    await s.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
    await s.query("SELECT kg_set_claim_event_interval($1::jsonb)", [
      JSON.stringify({
        action_id: `act_int_a2_${randomUUID().slice(0, 8)}`,
        claim_id: clmA2,
        event_start_at: "2027-01-07T15:00:00+08:00",
        event_end_at: "2027-01-07T16:00:00+08:00",
      }),
    ]);
    await s.query("SELECT kg_set_claim_event_interval($1::jsonb)", [
      JSON.stringify({
        action_id: `act_int_adj_${randomUUID().slice(0, 8)}`,
        claim_id: clmAdjacent,
        event_start_at: "2027-01-07T14:00:00+08:00",
        event_end_at: "2027-01-07T15:00:00+08:00",
      }),
    ]);
    await s.query("SELECT kg_set_claim_event_interval($1::jsonb)", [
      JSON.stringify({
        action_id: `act_int_b1_${randomUUID().slice(0, 8)}`,
        claim_id: clmB1,
        // UTC 07:30-08:30Z === 15:30-16:30+08:00（跨时区归一重叠 30 分钟）
        event_start_at: "2027-01-07T07:30:00Z",
        event_end_at: "2027-01-07T08:30:00Z",
      }),
    ]);
    await s.query("SELECT kg_set_claim_event_interval($1::jsonb)", [
      JSON.stringify({
        action_id: `act_int_noown_${randomUUID().slice(0, 8)}`,
        claim_id: clmNoOwner,
        event_start_at: "2027-01-07T15:15:00+08:00",
        event_end_at: "2027-01-07T15:45:00+08:00",
      }),
    ]);
  });

  // 记录调用前 tasks 行数与已入队 message_id 集合，断言简报与预览全程零写表/零新增入队（I-PB-4 / I-PB-10）
  const beforeCounts = await db1.withTenant(toOrgId(orgId), async (s) => {
    const tCnt = await s.query("SELECT count(*)::int AS n FROM tasks");
    const qIds = await s.query("SELECT message_id FROM kg_extraction_queue");
    return {
      tasks: tCnt.rows[0].n,
      queuedMessageIds: qIds.rows.map((r) => r.message_id),
    };
  });

  // 4. 调用真实本地模型 qwen3.5:4b-mlx 生成本人跨项目简报（personal_brief）
  const briefRes = await fetch(`${apiBase1}/knowledge-graph/personal/project-brief`, {
    method: "POST",
    headers: headers1,
    body: JSON.stringify({
      purpose: "personal_brief",
      selectedProjectIds: [projXingheId, projShanmuId],
      targetProjectId: null,
      query: "周四哪里有冲突？帮我准备星河周会。",
      windowStartAt: "2027-01-05T00:00:00+08:00",
      windowEndAt: "2027-01-12T00:00:00+08:00",
      timezone: "Asia/Shanghai",
    }),
  });
  assert.equal(briefRes.status, 200, `personal_brief 失败: ${briefRes.status}`);
  const brief = await briefRes.json();

  assert.equal(brief.inferenceLocation.mode, "local");
  assert.equal(brief.inferenceLocation.modelId, chatModel);
  assert.equal(brief.inferenceLocation.degradedReason, null);
  assert.equal(brief.timeConflicts.length, 1, "仅应识别出 A2 与 B1 唯一 1 条本人重叠");
  const conflict = brief.timeConflicts[0];
  assert.equal(conflict.overlapMinutes, 30);
  assert.equal(Date.parse(conflict.overlapStartAt), Date.parse("2027-01-07T15:30:00+08:00"));
  assert.equal(Date.parse(conflict.overlapEndAt), Date.parse("2027-01-07T16:00:00+08:00"));
  assert.equal(conflict.goalRefCode, "P1");
  assert.ok(conflict.recommendedOption.length > 4);
  assert.ok(conflict.alternativeOption.length > 4);
  assert.ok(conflict.missingConfirmation.length > 4);

  // 已完成任务 T1 折叠进 completedTasks，绝不混入 topActions 催办
  assert.deepEqual(
    brief.completedTasks.map((t) => t.taskId),
    [taskT1Id],
  );
  assert.equal(
    brief.topActions.some((a) => a.summary.includes("提交验收清单")),
    false,
  );
  assert.ok(brief.topActions.length >= 1 && brief.topActions.length <= 3);

  // 待核实项覆盖：仅截止日期无时段、未指明负责人、待确认改期
  const uvReasons = brief.unverifiedItems.map((u) => u.reason);
  assert.equal(uvReasons.includes("DATE_ONLY_NO_INTERVAL"), true);
  assert.equal(uvReasons.includes("OWNER_UNSPECIFIED"), true);
  assert.equal(uvReasons.includes("RESCHEDULE_PENDING_CONFIRMATION"), true);

  // 逐条校验 topActions 引用存在且 claim 原文回链 /claims/:id/sources 返回 HTTP 200
  const citationMap = new Map(brief.citations.map((c) => [c.refCode, c]));
  let verifiedClaimBacklinks = 0;
  for (const act of brief.topActions) {
    assert.ok(act.citationRefCodes.length >= 1);
    for (const code of act.citationRefCodes) {
      const cit = citationMap.get(code);
      assert.ok(cit, `topAction 引用 ${code} 必须在 citations 中`);
      if (cit.kind === "claim") {
        const srcRes = await fetch(`${apiBase1}/knowledge-graph/claims/${cit.id}/sources`, {
          headers: headers1,
        });
        assert.equal(srcRes.status, 200);
        verifiedClaimBacklinks += 1;
      }
    }
  }
  assert.ok(verifiedClaimBacklinks >= 2);

  // 5. 校验 project_preview 单项目门禁与物理零泄露（I-PB-2）
  const multiPreviewRes = await fetch(`${apiBase1}/knowledge-graph/personal/project-brief`, {
    method: "POST",
    headers: headers1,
    body: JSON.stringify({
      purpose: "project_preview",
      selectedProjectIds: [projXingheId, projShanmuId],
      targetProjectId: projXingheId,
      windowStartAt: "2027-01-05T00:00:00+08:00",
      windowEndAt: "2027-01-12T00:00:00+08:00",
      timezone: "Asia/Shanghai",
    }),
  });
  assert.equal(multiPreviewRes.status, 400);
  const multiPreviewErr = await multiPreviewRes.json();
  assert.equal(multiPreviewErr.reasonCode, "KG_BRIEF_PREVIEW_REQUIRES_SINGLE_PROJECT");

  const previewRes = await fetch(`${apiBase1}/knowledge-graph/personal/project-brief`, {
    method: "POST",
    headers: headers1,
    body: JSON.stringify({
      purpose: "project_preview",
      selectedProjectIds: [projXingheId],
      targetProjectId: projXingheId,
      windowStartAt: "2027-01-05T00:00:00+08:00",
      windowEndAt: "2027-01-12T00:00:00+08:00",
      timezone: "Asia/Shanghai",
    }),
  });
  assert.equal(previewRes.status, 200);
  const preview = await previewRes.json();
  assert.equal(
    preview.citations.every((c) => c.projectId === projXingheId),
    true,
  );
  assert.equal(preview.previewDraftText?.includes("建议"), true);
  const serializedPreview = JSON.stringify(preview);
  assert.equal(serializedPreview.includes("杉木"), false, "星河预览绝不可泄露杉木项目");
  assert.equal(serializedPreview.includes("15:30"), false, "星河预览绝不可泄露杉木 15:30 访谈");
  assert.equal(serializedPreview.includes(clmP1), false, "星河预览绝不可包含个人目标 P1");
  assert.equal(serializedPreview.includes(clmB1), false, "星河预览绝不可包含杉木结论 B1");

  const afterCounts = await db1.withTenant(toOrgId(orgId), async (s) => {
    const tCnt = await s.query("SELECT count(*)::int AS n FROM tasks");
    const qIds = await s.query("SELECT message_id FROM kg_extraction_queue");
    return {
      tasks: tCnt.rows[0].n,
      queuedMessageIds: qIds.rows.map((r) => r.message_id),
    };
  });
  const beforeQueueSet = new Set(beforeCounts.queuedMessageIds);
  const newQueuedByBrief = afterCounts.queuedMessageIds.filter((id) => !beforeQueueSet.has(id));
  assert.equal(afterCounts.tasks, beforeCounts.tasks, "简报与预览全程不得新建或删除看板任务");
  assert.deepEqual(newQueuedByBrief, [], "简报与预览全程不得新增回流抽取队列条目");

  const socketsLive = inspectNonLoopbackSockets([process.pid]);
  assert.deepEqual(socketsLive, []);

  // 6. 冷重启切换到本地模型不可达端口，验证严格离线零云端回退 + LOCAL_MODEL_UNAVAILABLE 确定性降级（I-PB-8）
  await nestApp.close();
  nestApp = null;

  const cfgMissingModel = localRuntime.resolveLocalConfig({
    repoRoot: ROOT,
    dataDir,
    chatModel,
    metaModel: chatModel,
    ports: {
      postgres: pgPort,
      api: apiPort2,
      web: webPort,
      sandbox: sandboxPort,
      deepAgent: deepAgentPort,
      ollama: deadOllamaPort,
      asr: asrPort,
    },
  });
  Object.assign(process.env, localRuntime.apiEnv(cfgMissingModel), {
    PG_POOL_MAX: "1",
    KERNEL_EMBEDDING_MODEL_ID: "",
    KERNEL_EMBEDDING_MODEL_VERSION: "",
    WORKSPACEX_STRICT_OFFLINE: "1",
    COPILOTKIT_TELEMETRY_DISABLED: "1",
  });

  nestApp = await createApp();
  await nestApp.listen(apiPort2, "127.0.0.1");
  const apiBase2 = `http://127.0.0.1:${apiPort2}`;

  const login2 = await fetch(`${apiBase2}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: localRuntime.LOCAL_ADMIN_EMAIL,
      password: cfgMissingModel.secrets.adminPassword,
    }),
  }).then((r) => r.json());
  const headers2 = {
    authorization: `Bearer ${login2.sessionToken}`,
    "content-type": "application/json",
  };

  const degradedRes = await fetch(`${apiBase2}/knowledge-graph/personal/project-brief`, {
    method: "POST",
    headers: headers2,
    body: JSON.stringify({
      purpose: "personal_brief",
      selectedProjectIds: [projXingheId, projShanmuId],
      targetProjectId: null,
      windowStartAt: "2027-01-05T00:00:00+08:00",
      windowEndAt: "2027-01-12T00:00:00+08:00",
      timezone: "Asia/Shanghai",
    }),
  });
  assert.equal(degradedRes.status, 200);
  const degradedBrief = await degradedRes.json();
  assert.equal(degradedBrief.inferenceLocation.mode, "local");
  assert.equal(degradedBrief.inferenceLocation.degradedReason, "LOCAL_MODEL_UNAVAILABLE");
  assert.equal(degradedBrief.timeConflicts.length, 1);
  assert.equal(degradedBrief.timeConflicts[0].overlapMinutes, 30);
  assert.equal(degradedBrief.timeConflicts[0].goalRefCode, "P1");

  const socketsDegraded = inspectNonLoopbackSockets([process.pid]);
  assert.deepEqual(socketsDegraded, []);

  const report = {
    issue: "#8976",
    item: "PB16",
    title: "用目标解释冲突与下一步",
    startedAt,
    completedAt: new Date().toISOString(),
    sandboxKernelOffline: preflightChecks,
    nonLoopbackSocketCount: socketsLive.length + socketsDegraded.length,
    liveLocalModelBrief: {
      modelId: brief.inferenceLocation.modelId,
      mode: brief.inferenceLocation.mode,
      degradedReason: brief.inferenceLocation.degradedReason,
      overlapCount: brief.timeConflicts.length,
      overlapStartAt: conflict.overlapStartAt,
      overlapEndAt: conflict.overlapEndAt,
      overlapMinutes: conflict.overlapMinutes,
      goalRefCode: conflict.goalRefCode,
      recommendedOption: conflict.recommendedOption,
      alternativeOption: conflict.alternativeOption,
      missingConfirmation: conflict.missingConfirmation,
      completedTasksFolded: brief.completedTasks.length,
      doneTaskExcludedFromTopActions: !brief.topActions.some((a) =>
        a.summary.includes("提交验收清单"),
      ),
      unverifiedReasons: uvReasons,
      verifiedClaimBacklinks,
    },
    singleProjectPreview: {
      multiProjectRejectedStatus: multiPreviewRes.status,
      multiProjectReasonCode: multiPreviewErr.reasonCode,
      targetProjectName: "星河项目",
      citationCount: preview.citations.length,
      allCitationsTargetProjectOnly: preview.citations.every(
        (c) => c.projectId === projXingheId,
      ),
      zeroShanmuLeak: !serializedPreview.includes("杉木"),
      zeroPersonalGoalLeak: !serializedPreview.includes(clmP1),
      containsSuggestionLabel: preview.previewDraftText?.includes("建议") ?? false,
      previewDraftText: preview.previewDraftText,
    },
    sideEffectInvariants: {
      tasksBefore: beforeCounts.tasks,
      tasksAfter: afterCounts.tasks,
      newExtractionQueueEntriesFromBrief: newQueuedByBrief.length,
    },
    missingModelOfflineFallback: {
      status: degradedRes.status,
      mode: degradedBrief.inferenceLocation.mode,
      degradedReason: degradedBrief.inferenceLocation.degradedReason,
      preservedOverlapMinutes: degradedBrief.timeConflicts[0].overlapMinutes,
      preservedGoalRefCode: degradedBrief.timeConflicts[0].goalRefCode,
    },
  };

  if (values.output) {
    await mkdir(dirname(resolve(values.output)), { recursive: true });
    await writeFile(resolve(values.output), `${JSON.stringify(report, null, 2)}\n`, "utf8");
  }
  console.log(JSON.stringify(report, null, 2));
} finally {
  if (nestApp) {
    try {
      await nestApp.close();
    } catch {}
  }
  if (pgHandle) {
    try {
      await pgHandle.stop();
    } catch {}
  }
  await rm(tempRoot, { recursive: true, force: true });
}
