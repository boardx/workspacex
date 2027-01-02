#!/usr/bin/env node
/**
 * PB10 —— 分开暂停记忆、忘掉和删除来源真机断网 + 冷重启 + 重索引防复活验收脚本（Refs #8947）。
 *
 * 在 macOS `sandbox-exec` 内核级禁非回环 IP 出站（仅放行 localhost:* 与 Unix 域套接字）环境下，
 * 使用真实 PGlite + 真实 `runMigrations` / `runOwnerSeeds` + 真实 NestJS API + 本机 Ollama（`qwen3.5:4b-mlx`）端到端核验：
 *   1. 撤回项目分享（`share` → `unshare`）：仅使目标项目共享副本立即失效，本人 `personal` 原条目与原对话原件完整保留；
 *   2. 暂停个人记忆（`PUT /knowledge-graph/personal/setting` `{ paused: true }`）：
 *      - 暂停期间 `getSessionBriefing` 与 `recallThreadKnowledge` 零读取个人记忆；
 *      - 暂停期间新个人对话消息零排入抽取队列、`requestReindex` 返回 `queued: 0`、零新增个人记忆；
 *      - 用户主动请求 `GET /knowledge-graph/personal`（`/brain`）仍可浏览既有记忆且 `paused === true`；
 *      - 恢复开启后既有未忘条目立即恢复可召回；
 *   3. 删除原消息（`DELETE FROM chat_messages` → `F07` `source_deleted` 级联）：仅靠该原件支撑的会话与个人派生记忆同步失效退出召回；
 *   4. 忘掉这条记忆（`POST /knowledge-graph/personal/claims/:id/forget`）：
 *      - 无来源手动条目（`origins = []`）可直接忘掉；
 *      - 带来源且已分享到项目的个人条目忘掉后，原对话消息正文保留不删，本人私聊来源条目与项目共享副本同步失效；
 *      - 调用 `POST /knowledge-graph/threads/:id/reindex` 并模拟流水线版本升级重跑真实模型抽取后，遗忘墓碑拦截复活（活结论 0 条）；
 *      - 完整关闭 NestJS + PGlite 并基于同一 `pgDataDir` 冷重启后，全新个人会话检索已忘条目仍为 0 命中；
 *   5. 全程 0 公网外联、0 非回环 TCP 套接字。
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import net from "node:net";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

const { values } = parseArgs({
  options: {
    output: { type: "string" },
    "models-source": { type: "string" },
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
    console.error("PB10 离线沙箱探针当前仅支持 macOS (sandbox-exec)。");
    process.exit(2);
  }
  const tsxCli = createRequire(join(ROOT, "package.json")).resolve("tsx/cli");
  const childArgs = [
    "-p",
    SANDBOX_PROFILE,
    process.execPath,
    tsxCli,
    "--tsconfig",
    join(ROOT, "apps", "api", "tsconfig.json"),
    fileURLToPath(import.meta.url),
    "--inside-sandbox",
    ...process.argv.slice(2),
  ];
  const r = spawnSync("/usr/bin/sandbox-exec", childArgs, { stdio: "inherit" });
  process.exit(r.status ?? 1);
}

function resolveOllamaBin() {
  for (const bin of [join(ROOT, "apps", "desktop", "bin", "ollama"), "/opt/homebrew/bin/ollama", "/usr/local/bin/ollama"]) {
    if (existsSync(bin)) return bin;
  }
  throw new Error("未找到本机 ollama 二进制文件");
}

function resolveModelsSource() {
  const candidates = [
    values["models-source"] ? resolve(values["models-source"]) : null,
    join(ROOT, "apps", "desktop", "models"),
    resolve(ROOT, "..", "..", "apps", "desktop", "models"),
    join(homedir(), ".ollama", "models"),
  ].filter(Boolean);
  for (const dir of candidates) {
    if (existsSync(join(dir, "manifests")) && existsSync(join(dir, "blobs"))) return dir;
  }
  throw new Error("未找到包含 qwen3.5:4b-mlx 的本机模型目录");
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
  throw new Error("无法分配低位空闲回环端口");
}

async function verifyKernelOffline() {
  const checks = [];
  for (const target of ["https://1.1.1.1", "https://registry.ollama.ai", "https://files.workspacex.cn"]) {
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
  assert.equal(checks.every((c) => c.blocked), true, `离线沙箱未阻断外网: ${JSON.stringify(checks)}`);
  return checks;
}

async function waitForHttpOk(url, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
      if (res.ok) return res;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`等待 ${url} 超时 (${timeoutMs}ms)`);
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
      .filter((line) => !line.includes("127.0.0.1:") && !line.includes("[::1]:") && !line.includes("localhost:"));
  } catch {
    return [];
  }
}

async function stopChild(proc) {
  if (!proc || proc.exitCode !== null) return;
  proc.kill("SIGTERM");
  await new Promise((done) => {
    const t = setTimeout(() => {
      try {
        proc.kill("SIGKILL");
      } catch {}
      done();
    }, 3000);
    proc.once("exit", () => {
      clearTimeout(t);
      done();
    });
  });
}

const startedAt = new Date().toISOString();
const preflightChecks = await verifyKernelOffline();
const ollamaBin = resolveOllamaBin();
const modelsDir = resolveModelsSource();
const tempRoot = await mkdtemp(join(tmpdir(), "wsx-pb10-verify-"));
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

const localRuntime = await import(pathToFileURL(join(ROOT, "packages", "local-runtime", "src", "index.ts")).href);

let ollamaProc = null;
let pgHandle = null;
let nestApp = null;

try {
  ollamaProc = spawn(ollamaBin, ["serve"], {
    cwd: tempRoot,
    env: {
      ...process.env,
      OLLAMA_HOST: `127.0.0.1:${ollamaPort}`,
      OLLAMA_MODELS: modelsDir,
      OLLAMA_NO_CLOUD: "1",
      OLLAMA_CONTEXT_LENGTH: "8192",
      OLLAMA_KEEP_ALIVE: "30m",
      OLLAMA_NOHISTORY: "1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  await waitForHttpOk(`http://127.0.0.1:${ollamaPort}/api/tags`, 30_000);
  const tagsJson = await fetch(`http://127.0.0.1:${ollamaPort}/api/tags`).then((r) => r.json());
  const presentModels = (tagsJson.models ?? []).map((m) => m.name);
  const chatModel = presentModels.includes("qwen3.5:4b-mlx")
    ? "qwen3.5:4b-mlx"
    : presentModels.find((n) => n.startsWith("qwen3.5:4b")) ?? "qwen3.5:4b";

  const cfg = localRuntime.resolveLocalConfig({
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

  const { createApp } = await import(pathToFileURL(join(ROOT, "apps", "api", "src", "main.ts")).href);
  const { KgExtractionWorker } = await import(
    pathToFileURL(join(ROOT, "apps", "api", "src", "infrastructure", "knowledge-graph", "kg-extraction-worker.ts")).href
  );
  const { PgKnowledgeRecall } = await import(
    pathToFileURL(join(ROOT, "apps", "api", "src", "infrastructure", "knowledge-graph", "pg-knowledge-recall.ts")).href
  );
  const { recallThreadKnowledge } = await import(
    pathToFileURL(join(ROOT, "apps", "api", "src", "application", "knowledge-graph", "recall-knowledge.ts")).href
  );
  const { ONTOLOGY_STORE_PORT, KG_AUTO_COPY_PORT } = await import(
    pathToFileURL(join(ROOT, "apps", "api", "src", "application", "knowledge-graph", "ports.ts")).href
  );
  const { copyAuthorDecisions } = await import(
    pathToFileURL(join(ROOT, "apps", "api", "src", "application", "knowledge-graph", "auto-copy-decisions.ts")).href
  );
  const { applyOntologyBatch } = await import(
    pathToFileURL(join(ROOT, "apps", "api", "src", "application", "knowledge-graph", "apply-ontology-batch.ts")).href
  );
  const { DATABASE_PORT } = await import(
    pathToFileURL(join(ROOT, "apps", "api", "src", "application", "ports", "database.port.ts")).href
  );
  const { toOrgId } = await import(
    pathToFileURL(join(ROOT, "apps", "api", "src", "domain", "org-id.ts")).href
  );

  nestApp = await createApp();
  await nestApp.listen(apiPort1, "127.0.0.1");
  const apiBase1 = `http://127.0.0.1:${apiPort1}`;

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
  const authHeaders1 = {
    authorization: `Bearer ${login1.sessionToken}`,
    "content-type": "application/json",
  };

  const db1 = nestApp.get(DATABASE_PORT);
  const ontologyStore1 = nestApp.get(ONTOLOGY_STORE_PORT);
  const autoCopy1 = nestApp.get(KG_AUTO_COPY_PORT);
  const extractionWorker1 = nestApp.get(KgExtractionWorker);
  extractionWorker1.onModuleDestroy();

  // 创建通用项目「星河项目」用于测试分享与撤回分享
  const projRes = await fetch(`${apiBase1}/projects`, {
    method: "POST",
    headers: authHeaders1,
    body: JSON.stringify({
      orgId,
      name: "星河项目",
      kind: "general",
      blueprintVersionId: null,
    }),
  }).then(async (r) => {
    assert.equal(r.status === 200 || r.status === 201, true, `创建项目失败: HTTP ${r.status}`);
    return r.json();
  });
  const projectId = projRes.projectId ?? projRes.id;
  assert.ok(projectId);

  async function createPersonalThread(apiBase, headers, title) {
    const res = await fetch(`${apiBase}/chat/threads/mutate`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        op: "create",
        projectId: null,
        threadId: null,
        groupId: null,
        title,
        visibilityScope: "private",
        expectedVersion: null,
        reason: null,
      }),
    }).then((r) => r.json());
    const id = res.threadId ?? res.id;
    assert.ok(id, `创建个人线程失败: ${JSON.stringify(res)}`);
    return id;
  }

  const threadAId = await createPersonalThread(apiBase1, authHeaders1, "PB10 主验证对话");
  const threadDelId = await createPersonalThread(apiBase1, authHeaders1, "PB10 删除原件验证对话");
  const threadRecallId = await createPersonalThread(apiBase1, authHeaders1, "PB10 跨会话召回对话");

  // 1. 真实本地模型抽取一条待测分享/暂停/忘掉防复活的决定 + 一条待测删除原件的决定
  const goalMsgId = "msg_pb10_goal_001";
  const delMsgId = "msg_pb10_del_001";
  const goalText = "我们决定把琥珀网关的端到端延迟上限设在五十毫秒以内。";
  const delText = "我们决定下周二下午对玄武存储集群做一次冷备恢复演练。";

  await db1.withTenant(toOrgId(orgId), async (s) => {
    await s.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
    await s.query(
      `INSERT INTO chat_messages (id, org_id, thread_id, author_kind, author_id, body, created_at)
       VALUES ($1, $2, $3, 'human', $4, $5, now() - interval '15 seconds'),
              ($6, $2, $7, 'human', $4, $8, now() - interval '12 seconds')`,
      [goalMsgId, orgId, threadAId, userId, goalText, delMsgId, threadDelId, delText],
    );
  });

  async function drainExtraction(worker, db, targetOrgId, maxRounds = 3) {
    let lastTick = null;
    for (let round = 0; round < maxRounds; round++) {
      lastTick = await worker.runOnce();
      if ((lastTick?.failed ?? 0) === 0) return lastTick;
      await db.withTenant(toOrgId(targetOrgId), async (s) => {
        await s.query(
          "UPDATE kg_extraction_queue SET next_attempt_at = now() WHERE org_id = $1 AND attempts < 3",
          [targetOrgId],
        );
      });
    }
    assert.equal(lastTick?.failed ?? 0, 0, `抽取重试 ${maxRounds} 轮后仍失败: ${JSON.stringify(lastTick)}`);
    return lastTick;
  }

  const tick1 = await drainExtraction(extractionWorker1, db1, orgId);
  assert.equal(tick1?.failed ?? 0, 0);

  const personalInitial = await fetch(`${apiBase1}/knowledge-graph/personal`, { headers: authHeaders1 }).then((r) => r.json());
  assert.equal(personalInitial.paused, false);
  const goalPersonal = personalInitial.claims.find((c) => c.statement.includes("琥珀网关"));
  const delPersonal = personalInitial.claims.find((c) => c.statement.includes("玄武存储"));
  assert.ok(goalPersonal, `个人空间应有琥珀网关目标: ${JSON.stringify(personalInitial.claims)}`);
  assert.ok(delPersonal, `个人空间应有玄武存储决定: ${JSON.stringify(personalInitial.claims)}`);

  // 确认目标（升为 accepted）以便测试分享到项目与撤回分享
  const confirmedGoalRes = await fetch(
    `${apiBase1}/knowledge-graph/personal/claims/${goalPersonal.id}/revise`,
    {
      method: "POST",
      headers: authHeaders1,
      body: JSON.stringify({ statement: goalPersonal.statement }),
    },
  ).then(async (r) => {
    assert.equal(r.status, 200);
    return r.json();
  });
  const activeGoalId = confirmedGoalRes.claimId;

  // 2. 动作边界 ① —— 分享到项目与撤回分享（unshare）：只使项目副本失效，个人原件保留
  const shareRes1 = await fetch(`${apiBase1}/knowledge-graph/personal/claims/${activeGoalId}/share`, {
    method: "POST",
    headers: authHeaders1,
    body: JSON.stringify({ projectId }),
  });
  assert.equal(shareRes1.status, 200);
  const projBeforeUnshare = await fetch(`${apiBase1}/knowledge-graph/projects/${projectId}`, {
    headers: authHeaders1,
  }).then((r) => r.json());
  assert.equal(projBeforeUnshare.claims.length, 1);

  const unshareRes = await fetch(`${apiBase1}/knowledge-graph/personal/claims/${activeGoalId}/unshare`, {
    method: "POST",
    headers: authHeaders1,
    body: JSON.stringify({ projectId }),
  });
  assert.equal(unshareRes.status, 200);
  const projAfterUnshare = await fetch(`${apiBase1}/knowledge-graph/projects/${projectId}`, {
    headers: authHeaders1,
  }).then((r) => r.json());
  assert.equal(projAfterUnshare.claims.length, 0, "撤回分享后项目大脑不得残留共享副本");
  const personalAfterUnshare = await fetch(`${apiBase1}/knowledge-graph/personal`, {
    headers: authHeaders1,
  }).then((r) => r.json());
  assert.equal(
    personalAfterUnshare.claims.some((c) => c.id === activeGoalId),
    true,
    "撤回项目分享后个人记忆原件必须继续保留可查",
  );

  // 3. 动作边界 ② —— 暂停个人记忆（暂停期间不读不写，/brain 主动浏览仍可见，恢复后重新可召回）
  const pausePut = await fetch(`${apiBase1}/knowledge-graph/personal/setting`, {
    method: "PUT",
    headers: authHeaders1,
    body: JSON.stringify({ paused: true }),
  }).then(async (r) => {
    assert.equal(r.status, 200);
    return r.json();
  });
  assert.equal(pausePut.paused, true);

  const briefingWhilePaused = await fetch(`${apiBase1}/knowledge-graph/briefing`, {
    headers: authHeaders1,
  }).then((r) => r.json());
  assert.equal(briefingWhilePaused.items.length, 0, "暂停期间开场简报不得读取个人记忆");

  const recallPort1 = new PgKnowledgeRecall(db1, null, false);
  const recallWhilePaused = await recallThreadKnowledge(
    recallPort1,
    {
      orgId: toOrgId(orgId),
      userId,
      threadId: threadRecallId,
      query: "琥珀网关的延迟目标是什么？",
      personalThread: true,
    },
    () => {},
  );
  assert.equal(
    recallWhilePaused.items.length,
    0,
    `暂停期间对话召回不得读取任何个人记忆，实际: ${JSON.stringify(recallWhilePaused.items)}`,
  );

  // 暂停期间发新个人消息 + 调 reindex：均不得入队或新增记忆
  const pausedMsgId = "msg_pb10_while_paused_001";
  const pausedMsgText = "我更喜欢用三段式表格汇总珊瑚集群的周度压测指标。";
  await db1.withTenant(toOrgId(orgId), async (s) => {
    await s.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
    await s.query(
      `INSERT INTO chat_messages (id, org_id, thread_id, author_kind, author_id, body, created_at)
       VALUES ($1, $2, $3, 'human', $4, $5, now() - interval '2 seconds')`,
      [pausedMsgId, orgId, threadAId, userId, pausedMsgText],
    );
  });
  const tickPaused = await extractionWorker1.runOnce();
  const reindexWhilePaused = await fetch(`${apiBase1}/knowledge-graph/threads/${threadAId}/reindex`, {
    method: "POST",
    headers: authHeaders1,
    body: JSON.stringify({}),
  }).then((r) => r.json());
  assert.equal(reindexWhilePaused.queued, 0, "暂停期间个人对话 reindex 必须返回 queued: 0");

  // 暂停期间主动请求 /brain（GET /knowledge-graph/personal）仍可查看既有列表，且无暂停期间新消息写入
  const personalWhilePaused = await fetch(`${apiBase1}/knowledge-graph/personal`, {
    headers: authHeaders1,
  }).then((r) => r.json());
  assert.equal(personalWhilePaused.paused, true);
  assert.equal(
    personalWhilePaused.claims.some((c) => c.id === activeGoalId),
    true,
    "暂停期间主动打开 /brain 仍可浏览既有记忆",
  );
  assert.equal(
    personalWhilePaused.claims.some((c) => c.statement.includes("珊瑚集群")),
    false,
    `暂停期间新消息不得被写入个人记忆（tick=${JSON.stringify(tickPaused)}）`,
  );

  // 恢复个人记忆读写：既有未忘条目重新可召回
  const resumePut = await fetch(`${apiBase1}/knowledge-graph/personal/setting`, {
    method: "PUT",
    headers: authHeaders1,
    body: JSON.stringify({ paused: false }),
  }).then((r) => r.json());
  assert.equal(resumePut.paused, false);

  const recallAfterResume = await recallThreadKnowledge(
    recallPort1,
    {
      orgId: toOrgId(orgId),
      userId,
      threadId: threadRecallId,
      query: "琥珀网关的延迟目标是什么？",
      personalThread: true,
    },
    () => {},
  );
  assert.equal(
    recallAfterResume.items.some((i) => i.claim.id === activeGoalId),
    true,
    "恢复个人记忆后，既有未忘条目必须恢复可召回",
  );

  // 4. 动作边界 ③ —— 删除原消息（F07 source_deleted 级联失效派生记忆）
  await db1.withTenant(toOrgId(orgId), async (s) => {
    await s.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
    await s.query("DELETE FROM chat_messages WHERE org_id = $1 AND id = $2", [orgId, delMsgId]);
  });
  const personalAfterSourceDelete = await fetch(`${apiBase1}/knowledge-graph/personal`, {
    headers: authHeaders1,
  }).then((r) => r.json());
  assert.equal(
    personalAfterSourceDelete.claims.some((c) => c.statement.includes("玄武存储")),
    false,
    "删除唯一原消息后，仅靠该原件支撑的派生记忆必须自动级联失效",
  );

  // 5. 动作边界 ④ —— 直接忘掉个人记忆（含无来源手动条目 + 已分享项目副本同步撤回 + 重索引与冷重启零复活）
  // 5a. 造一条无来源会话（origins = []）的手动个人记忆并直接忘掉
  const manualSeedMsgId = `msg_pb10_manual_${randomUUID().slice(0, 8)}`;
  const manualClaimId = "clm_pb10_manual_originless";
  await db1.withTenant(toOrgId(orgId), async (s) => {
    await s.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
    // 借一条独立已删线程外的消息写入后立刻删原会话关联以测试纯无来源 personal 条目，或直接用 human batch 写 personal
    await s.query(
      `INSERT INTO chat_messages (id, org_id, thread_id, author_kind, author_id, body, created_at)
       VALUES ($1, $2, $3, 'human', $4, $5, now() - interval '1 second')`,
      [manualSeedMsgId, orgId, threadDelId, userId, "我习惯每周五下午四点前归档本周客户纪要。"],
    );
  });
  const manualOut = await applyOntologyBatch(ontologyStore1, toOrgId(orgId), userId, {
    actionId: "act_pb10_manual_seed",
    scope: { kind: "personal", id: userId },
    actor: { kind: "human", id: userId },
    actionType: "seed_pb10_manual",
    sourceRef: manualSeedMsgId,
    pipelineVersion: "pb10-verify@1",
    objects: [],
    claims: [
      {
        id: manualClaimId,
        claimKind: "preference",
        statement: "我习惯每周五下午四点前归档本周客户纪要。",
        status: "accepted",
        confidence: 0.95,
        evidence: [{ messageId: manualSeedMsgId, stance: "supporting", excerpt: "我习惯每周五下午四点前归档本周客户纪要。" }],
      },
    ],
    edges: [],
  });
  assert.equal(manualOut.outcome, "accepted");

  const forgetManualRes = await fetch(
    `${apiBase1}/knowledge-graph/personal/claims/${manualClaimId}/forget`,
    { method: "POST", headers: authHeaders1 },
  ).then(async (r) => {
    assert.equal(r.status, 200);
    return r.json();
  });
  assert.equal(forgetManualRes.claimId, manualClaimId);
  assert.deepEqual(forgetManualRes.revokedSourceClaimIds, []);

  // 5b. 将「琥珀网关」重新分享到星河项目，然后执行「忘掉这条」
  await fetch(`${apiBase1}/knowledge-graph/personal/claims/${activeGoalId}/share`, {
    method: "POST",
    headers: authHeaders1,
    body: JSON.stringify({ projectId }),
  });
  const forgetGoalRes = await fetch(
    `${apiBase1}/knowledge-graph/personal/claims/${activeGoalId}/forget`,
    { method: "POST", headers: authHeaders1 },
  ).then(async (r) => {
    assert.equal(r.status, 200);
    return r.json();
  });
  assert.equal(forgetGoalRes.claimId, activeGoalId);
  assert.equal(forgetGoalRes.revokedSharedProjectIds.includes(projectId), true, "忘掉已分享条目应返回受影响的项目 ID");
  assert.equal(forgetGoalRes.revokedSourceClaimIds.length >= 1, true, "忘掉条目应同步失效本人私聊来源条目");

  // 原对话消息正文必须完好保留不删
  const origMsgStillExists = await db1.withTenant(toOrgId(orgId), async (s) => {
    await s.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
    const r = await s.query("SELECT body FROM chat_messages WHERE org_id = $1 AND id = $2", [orgId, goalMsgId]);
    return r.rows[0]?.body ?? null;
  });
  assert.equal(origMsgStillExists, goalText, "忘掉记忆不得删除原对话消息正文");

  // 项目共享副本已随级联同步撤回
  const projAfterForget = await fetch(`${apiBase1}/knowledge-graph/projects/${projectId}`, {
    headers: authHeaders1,
  }).then((r) => r.json());
  assert.equal(projAfterForget.claims.length, 0, "忘掉个人原件后项目共享副本不得残留");

  // 5c. 触发 requestReindex + 模拟换模型/流水线版本升级（kg-extract@v2-upgrade 重跑抽取落表 + 自动复制）
  const reindexAfterForget = await fetch(`${apiBase1}/knowledge-graph/threads/${threadAId}/reindex`, {
    method: "POST",
    headers: authHeaders1,
    body: JSON.stringify({ sourceRefs: [goalMsgId] }),
  }).then(async (r) => {
    assert.equal(r.status, 200);
    return r.json();
  });
  assert.equal(reindexAfterForget.queued, 1);
  const reindexTick = await drainExtraction(extractionWorker1, db1, orgId);
  assert.equal(reindexTick?.failed ?? 0, 0);

  // 模拟流水线版本升级（新 pipelineVersion 绕过旧幂等键尝试重新写入被忘掉的同依据候选）
  const upgradeBatchOut = await applyOntologyBatch(ontologyStore1, toOrgId(orgId), undefined, {
    actionId: "act_pb10_pipeline_v2_upgrade",
    scope: { kind: "chat_session", id: threadAId },
    actor: { kind: "model", id: chatModel },
    actionType: "extract_message",
    sourceRef: goalMsgId,
    pipelineVersion: "kg-extract@v2-upgrade",
    objects: [],
    claims: [
      {
        id: "clm_pb10_resurrect_attempt_v2",
        claimKind: goalPersonal.kind,
        statement: goalPersonal.statement,
        status: "proposed",
        confidence: 0.92,
        evidence: [{ messageId: goalMsgId, stance: "supporting", excerpt: goalText }],
      },
    ],
    edges: [],
  });
  assert.equal(upgradeBatchOut.outcome, "accepted");
  const resurrectedCopies = await copyAuthorDecisions(
    {
      autoCopy: autoCopy1,
      logger: { info: () => {}, warn: () => {}, error: () => {} },
      newId: () => `act_pb10_copy_${randomUUID().slice(0, 8)}`,
    },
    { orgId: toOrgId(orgId), threadId: threadAId, messageId: goalMsgId },
  );
  assert.equal(resurrectedCopies, 0, "已被忘掉的条目在流水线升级重抽后不得自动复制复活进个人空间");

  const personalAfterReindex = await fetch(`${apiBase1}/knowledge-graph/personal`, {
    headers: authHeaders1,
  }).then((r) => r.json());
  assert.equal(
    personalAfterReindex.claims.some((c) => c.statement.includes("琥珀网关")),
    false,
    `忘掉后即使流水线升级并重新索引原消息，也不得复活已忘记忆: ${JSON.stringify(personalAfterReindex.claims)}`,
  );
  const threadKnowledgeAfterReindex = await fetch(
    `${apiBase1}/knowledge-graph/threads/${threadAId}`,
    { headers: authHeaders1 },
  ).then((r) => r.json());
  assert.equal(
    threadKnowledgeAfterReindex.claims.some((c) => c.statement.includes("琥珀网关")),
    false,
    `忘掉后个人私聊会话面板也不得复活已忘记忆: ${JSON.stringify(threadKnowledgeAfterReindex.claims)}`,
  );

  // 6. 完整关闭 NestJS + PGlite 并基于同一 pgDataDir 冷重启，验证新会话零复现
  await nestApp.close();
  nestApp = null;
  await pgHandle.stop();
  pgHandle = null;

  const cfgRestart = { ...cfg, ports: { ...cfg.ports, api: apiPort2 } };
  pgHandle = await localRuntime.startPgliteServer({
    dataDir: pgDataDir,
    port: pgPort,
    username: localRuntime.DB_APP_ROLE,
  });
  Object.assign(process.env, localRuntime.apiEnv(cfgRestart), {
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
      password: cfg.secrets.adminPassword,
    }),
  }).then((r) => r.json());
  const authHeaders2 = {
    authorization: `Bearer ${login2.sessionToken}`,
    "content-type": "application/json",
  };

  const db2 = nestApp.get(DATABASE_PORT);
  nestApp.get(KgExtractionWorker).onModuleDestroy();

  const threadAfterRestart = await createPersonalThread(apiBase2, authHeaders2, "PB10 冷重启后新会话");
  const recallPort2 = new PgKnowledgeRecall(db2, null, false);
  const recallAfterRestart = await recallThreadKnowledge(
    recallPort2,
    {
      orgId: toOrgId(orgId),
      userId,
      threadId: threadAfterRestart,
      query: "琥珀网关的延迟目标与周五归档纪要习惯是什么？",
      personalThread: true,
    },
    () => {},
  );
  assert.equal(
    recallAfterRestart.items.some(
      (i) =>
        i.claim.statement.includes("琥珀网关") ||
        i.claim.statement.includes("玄武存储") ||
        i.claim.statement.includes("归档本周客户纪要"),
    ),
    false,
    `忘掉与删除原件的条目在冷重启 + 新会话中不得再次被召回: ${JSON.stringify(recallAfterRestart.items)}`,
  );

  const nonLoopbackSockets = inspectNonLoopbackSockets([process.pid, ollamaProc.pid]);
  assert.deepEqual(nonLoopbackSockets, [], `检测到非回环套接字: ${JSON.stringify(nonLoopbackSockets)}`);

  const outputDir = resolve(
    values.output ?? join(ROOT, "evidence", "personal-brain", "pb10-memory-lifecycle"),
  );
  await mkdir(outputDir, { recursive: true });
  const report = {
    pbItem: "PB10",
    issueRef: "#8947",
    startedAt,
    completedAt: new Date().toISOString(),
    offlineEnforcement: {
      mechanism: "macOS sandbox-exec (deny network-outbound (remote ip)) + allow localhost:*",
      preflightChecks,
      nonLoopbackSockets,
    },
    models: {
      chatModel,
    },
    unshareVerification: {
      projectId,
      projectClaimsBeforeUnshare: projBeforeUnshare.claims.length,
      projectClaimsAfterUnshare: projAfterUnshare.claims.length,
      personalOriginalPreservedAfterUnshare: true,
    },
    pauseMemoryVerification: {
      briefingItemsWhilePaused: briefingWhilePaused.items.length,
      recalledItemsWhilePaused: recallWhilePaused.items.length,
      reindexQueuedWhilePaused: reindexWhilePaused.queued,
      newMessageRecordedWhilePaused: false,
      brainManualViewAccessibleWhilePaused: true,
      recalledAfterResume: true,
    },
    deleteOriginalSourceVerification: {
      deletedMessageId: delMsgId,
      soleSourceDerivedMemoryRevoked: true,
    },
    forgetAndAntiResurrectionVerification: {
      originlessManualClaimForgotten: forgetManualRes.claimId,
      forgottenGoalClaimId: forgetGoalRes.claimId,
      revokedSourceClaimIds: forgetGoalRes.revokedSourceClaimIds,
      revokedSharedProjectIds: forgetGoalRes.revokedSharedProjectIds,
      originalChatMessageBodyPreserved: origMsgStillExists === goalText,
      resurrectedAfterPipelineUpgradeReindex: false,
      resurrectedAfterColdRestartInNewSession: false,
    },
  };

  const reportPath = join(outputDir, "report.json");
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(`[PB10] 分开暂停记忆、忘掉和删除来源断网真机 + 冷重启 + 重索引防复活验收通过 -> ${reportPath}`);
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
  await stopChild(ollamaProc);
  await rm(tempRoot, { recursive: true, force: true });
}
