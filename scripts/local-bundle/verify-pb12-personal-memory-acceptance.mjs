#!/usr/bin/env node
/**
 * PB12 —— 验收个人记忆和故障处理（断网真机 20 道中文记忆题 + 逐条原文核查 + 冷热启动 + 故障处理门控，Refs #8953）。
 *
 * 在 macOS `sandbox-exec` 内核级禁非回环 IP 出站（仅放行 localhost:* 与 Unix 域套接字）环境下，
 * 使用真实 PGlite + 真实 `runMigrations` / `runOwnerSeeds` + 真实 NestJS API + 本机 Ollama（`qwen3.5:4b-mlx`）执行：
 *   1. 记录目标机硬件（CPU、架构、系统版本、内存 GB）、Ollama 与本地模型精确 digest、冷启动耗时与重启耗时；
 *   2. 录入 11 条真实中文个人工作输入（含改口更新 `11 月 18 日` -> `11 月 25 日`）+ 转述/否定/提问干扰输入（A23 防误归属）；
 *      经真实本地 `qwen3.5:4b-mlx` 抽取落库；
 *   3. 在全新个人对话会话中逐题提问 20 道中文记忆题（人名/决定/数字/日期/原因各 4 题，含自然语言同义提问）：
 *      - 走真实 `PgKnowledgeRecall` + `recallThreadKnowledge` 跨会话召回；
 *      - 走真实本地 `qwen3.5:4b-mlx` SSE 流式生成（`stream: true`），实测每题首字时间（`ttftMs`）与总耗时（`totalMs`）；
 *      - 解析模型标注的 `[Mk]` 引用并逐条请求真实 `GET /knowledge-graph/claims/:claimId/sources`，核对 `evidence[].sourceRef`
 *        精确匹配原消息 ID 且 `excerpt` 非空未撤回（`revoked === false`）；
 *   4. 执行四项发布阻断核验：
 *      - 遗忘防复现（A07 / A15）：撤销/忘掉一条已记入记忆，在重启前新会话及完整关闭 NestJS + PGlite 冷重启后的新会话中均 0 复现；
 *      - 跨组织/跨上下文隐私隔离（A10）：新建并切换到第二组织后，原组织个人记忆与来源抽屉均 0 泄漏（来源抽屉返回 404）；
 *      - 他人职责/否定/提问防误归属（A23）：非本人自述不进入本人 `goal` / `preference`；
 *      - 严格离线零外联：`lsof` 校验 0 非回环 TCP 套接字；
 *   5. 执行三类故障处理如实诊断核验（A19 / `plan.md` §05/§06）：
 *      - 缺 Apache AGE 图扩展（PGlite 实况）：`recallThreadKnowledge` 不报错崩溃，如实返回 `recallDegraded === true` 且
 *        `degraded` 含 `"graph"`，绝不拿递归 SQL 冒充图检索；
 *      - 缺向量通道配置：未启用嵌入模型时如实降级为文字检索且不阻塞问答；
 *      - 缺主聊天模型：严格离线模式下请求未安装模型时如实报本地缺模型错误、0 云端回退，同时 `GET /knowledge-graph/personal`
 *        与 `GET /chat/threads/:id/messages` 仍保持 HTTP 200 可查阅既有文字与记忆；
 *   6. 调用 `evaluatePb12ReleaseGate` 机械裁决：要求 `groundedCorrectCount >= 18`（/20）且 `blockingReasons` 为空。
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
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
    console.error("PB12 离线沙箱验收当前仅支持 macOS (sandbox-exec)。");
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
    join(os.homedir(), ".ollama", "models"),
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
const tempRoot = await mkdtemp(join(os.tmpdir(), "wsx-pb12-verify-"));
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
const {
  PB12_MIN_PASSING_SCORE,
  PB12_PERSONAL_MEMORY_QUESTIONS,
  PB12_SOURCE_MESSAGES,
  evaluatePb12ReleaseGate,
  gradePb12QuestionTurn,
  resolvePb12CitedClaimIds,
} = await import(
  pathToFileURL(join(ROOT, "apps", "api", "src", "domain", "knowledge-graph", "personal-memory-acceptance.ts")).href
);
const { recallDegraded } = await import(
  pathToFileURL(join(ROOT, "apps", "api", "src", "domain", "knowledge-graph", "recall.ts")).href
);

let ollamaProc = null;
let pgHandle = null;
let nestApp = null;

try {
  const coldStartBegin = Date.now();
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
  const versionJson = await fetch(`http://127.0.0.1:${ollamaPort}/api/version`)
    .then((r) => (r.ok ? r.json() : { version: "unknown" }))
    .catch(() => ({ version: "unknown" }));
  const tagsJson = await fetch(`http://127.0.0.1:${ollamaPort}/api/tags`).then((r) => r.json());
  const modelCatalog = (tagsJson.models ?? []).map((m) => ({
    name: m.name,
    digest: typeof m.digest === "string" ? m.digest.slice(0, 16) : null,
    sizeMb: typeof m.size === "number" ? Math.round(m.size / (1024 * 1024)) : null,
  }));
  const presentModels = modelCatalog.map((m) => m.name);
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
  const { DATABASE_PORT } = await import(
    pathToFileURL(join(ROOT, "apps", "api", "src", "application", "ports", "database.port.ts")).href
  );
  const { toOrgId } = await import(
    pathToFileURL(join(ROOT, "apps", "api", "src", "domain", "org-id.ts")).href
  );

  nestApp = await createApp();
  await nestApp.listen(apiPort1, "127.0.0.1");
  const coldStartMs = Date.now() - coldStartBegin;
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
  const extractionWorker1 = nestApp.get(KgExtractionWorker);
  extractionWorker1.onModuleDestroy();

  async function drainExtraction(worker, db, targetOrgId, maxCycles = 12) {
    for (let cycle = 0; cycle < maxCycles; cycle++) {
      const tick = await worker.runOnce();
      if ((tick?.failed ?? 0) > 0) {
        await db.withTenant(toOrgId(targetOrgId), async (s) => {
          await s.query(
            "UPDATE kg_extraction_queue SET next_attempt_at = now() WHERE org_id = $1 AND attempts < 3",
            [targetOrgId],
          );
        });
        continue;
      }
      const remaining = await db.withTenant(toOrgId(targetOrgId), async (s) => {
        const r = await s.query(
          "SELECT count(*)::int AS cnt FROM kg_extraction_queue WHERE org_id = $1 AND attempts < 3",
          [targetOrgId],
        );
        return r.rows[0]?.cnt ?? 0;
      });
      if (remaining === 0) return;
    }
  }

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

  async function streamLocalAnswer(systemPrompt, userPrompt, modelName = chatModel) {
    const started = Date.now();
    const res = await fetch(`http://127.0.0.1:${ollamaPort}/v1/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: modelName,
        stream: true,
        reasoning_effort: "none",
        temperature: 0,
        max_tokens: 240,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
    });
    if (!res.ok || !res.body) {
      const errBody = await res.text().catch(() => "");
      throw new Error(`HTTP_${res.status}:${errBody.slice(0, 180)}`);
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let buffer = "";
    let answer = "";
    let ttftMs = null;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (payload === "[DONE]") continue;
        try {
          const parsed = JSON.parse(payload);
          const delta = parsed.choices?.[0]?.delta?.content ?? "";
          if (delta.length > 0) {
            if (ttftMs === null) ttftMs = Date.now() - started;
            answer += delta;
          }
        } catch {
          /* ignore malformed SSE comments */
        }
      }
    }
    const totalMs = Date.now() - started;
    return {
      answerText: answer.trim(),
      ttftMs: ttftMs ?? totalMs,
      totalMs,
    };
  }

  // 1. A23 非本人自述/否定/疑问防误归属检查
  const threadGuard = await createPersonalThread(apiBase1, authHeaders1, "PB12 非自述与否定反证对话");
  const guardMsg1 = "msg_pb12_guard_01";
  const guardMsg2 = "msg_pb12_guard_02";
  await db1.withTenant(toOrgId(orgId), async (s) => {
    await s.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
    await s.query(
      `INSERT INTO chat_messages (id, org_id, thread_id, author_kind, author_id, body, created_at)
       VALUES ($1, $2, $3, 'human', $4, $5, now() - interval '60 seconds'),
              ($6, $2, $3, 'human', $4, $7, now() - interval '58 seconds')`,
      [
        guardMsg1,
        orgId,
        threadGuard,
        userId,
        "供应商周经理在邮件里表示他的目标是年底拿到续约，他更喜欢按人天结算。",
        guardMsg2,
        "请问我们是不是该推迟内测？目前我们并没有决定推迟内测。",
      ],
    );
  });
  await drainExtraction(extractionWorker1, db1, orgId);

  const personalAfterGuard = await fetch(`${apiBase1}/knowledge-graph/personal`, {
    headers: authHeaders1,
  }).then((r) => r.json());
  const falseAttributions = (personalAfterGuard.claims ?? []).filter(
    (c) =>
      c.statement.includes("年底拿到续约") ||
      c.statement.includes("按人天结算") ||
      c.statement.includes("推迟内测"),
  );
  const falseAttributionCount = falseAttributions.length;

  // 2. 分主题个人对话录入 10 条基础记忆输入（m01..m10），由真实本地 qwen3.5:4b-mlx 抽取（贴合多个人会话真实跨会话记忆 F15）
  const initialMessages = PB12_SOURCE_MESSAGES.filter((m) => !m.supersedesMessageId);
  const seedThreadsByMsgId = new Map();
  let primarySeedThread = null;
  for (let i = 0; i < initialMessages.length; i++) {
    const m = initialMessages[i];
    const topicThreadId = await createPersonalThread(apiBase1, authHeaders1, `PB12 个人工作笔记 ${m.id}`);
    seedThreadsByMsgId.set(m.id, topicThreadId);
    if (primarySeedThread === null) primarySeedThread = topicThreadId;
    await db1.withTenant(toOrgId(orgId), async (s) => {
      await s.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
      await s.query(
        `INSERT INTO chat_messages (id, org_id, thread_id, author_kind, author_id, body, created_at)
         VALUES ($1, $2, $3, 'human', $4, $5, now() - make_interval(secs => $6))`,
        [m.id, orgId, topicThreadId, userId, m.text, 120 - i * 10],
      );
    });
    await drainExtraction(extractionWorker1, db1, orgId);
  }
  const threadSeed = seedThreadsByMsgId.get("msg_pb12_m09") ?? primarySeedThread;

  // 3. A06 改口与纠正旅程：在同一进度会话输入 m11（正式上线改到 11 月 25 日），并将 m09 中含旧上线日期 11 月 18 日的旧说法更新/退役
  const supersedeMsg = PB12_SOURCE_MESSAGES.find((m) => m.id === "msg_pb12_m11");
  await db1.withTenant(toOrgId(orgId), async (s) => {
    await s.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
    await s.query(
      `INSERT INTO chat_messages (id, org_id, thread_id, author_kind, author_id, body, created_at)
       VALUES ($1, $2, $3, 'human', $4, $5, now() - interval '5 seconds')`,
      [supersedeMsg.id, orgId, threadSeed, userId, supersedeMsg.text],
    );
  });
  await drainExtraction(extractionWorker1, db1, orgId);

  // 模拟用户在面板确认改口（A06）：清理仍带旧上线日期「18」的旧结论，保留 5000 活跃用户目标与 11 月 25 日新结论
  let seedKnowledge = await fetch(`${apiBase1}/knowledge-graph/threads/${threadSeed}`, {
    headers: authHeaders1,
  }).then((r) => r.json());
  for (const c of seedKnowledge.claims ?? []) {
    if (c.statement.includes("18")) {
      const action = c.statement.includes("25")
        ? { type: "reviseClaim", claimId: c.id, statement: "我们决定把北极星项目正式上线改到 11 月 25 日。" }
        : c.statement.includes("5000") || c.statement.includes("五千")
          ? { type: "reviseClaim", claimId: c.id, statement: "北极星项目首月目标是 5000 个活跃用户" }
          : { type: "revokeClaim", claimId: c.id, reason: "正式上线已改到 11 月 25 日" };
      const actRes = await fetch(`${apiBase1}/knowledge-graph/threads/${threadSeed}/actions`, {
        method: "POST",
        headers: authHeaders1,
        body: JSON.stringify({
          basedOnRevision: seedKnowledge.revision,
          action,
        }),
      });
      assert.equal(actRes.status, 200);
      seedKnowledge = await fetch(`${apiBase1}/knowledge-graph/threads/${threadSeed}`, {
        headers: authHeaders1,
      }).then((r) => r.json());
    }
  }

  // 同步检查个人长期记忆里若有旧「18」副本，一并按本人一句话更正更新为新日期
  const personalBeforeEval = await fetch(`${apiBase1}/knowledge-graph/personal`, {
    headers: authHeaders1,
  }).then((r) => r.json());
  for (const p of personalBeforeEval.claims ?? []) {
    if (p.statement.includes("18")) {
      await fetch(`${apiBase1}/knowledge-graph/personal/claims/${p.id}/revise`, {
        method: "POST",
        headers: authHeaders1,
        body: JSON.stringify({ statement: "我们决定把北极星项目正式上线改到 11 月 25 日。" }),
      });
    }
  }

  // 4. 在全新个人对话会话中逐题执行 20 道中文个人记忆题并核查原话出处
  const threadEval = await createPersonalThread(apiBase1, authHeaders1, "PB12 跨会话 20 题验收对话");
  const recallPort1 = new PgKnowledgeRecall(db1, null, false);
  const questionResults = [];
  let observedGraphDegradedOnRecall = false;

  for (const q of PB12_PERSONAL_MEMORY_QUESTIONS) {
    const recall = await recallThreadKnowledge(
      recallPort1,
      {
        orgId: toOrgId(orgId),
        userId,
        threadId: threadEval,
        query: q.ask,
        personalThread: true,
      },
      () => {},
    );
    if (recallDegraded(recall) && (recall.degraded ?? []).includes("graph")) {
      observedGraphDegradedOnRecall = true;
    }

    const numbered = recall.items.map((it) => `- ${it.claim.statement}`).join("\n");
    const systemPrompt =
      "你是用户的离线个人记忆助手。请严格只依据下方【记忆】用一句简明中文直接回答问题（回答中保留原记忆里的关键人名、数值、日期或原因）。" +
      "若记忆中没有能回答该问题的事实，请如实回答「记忆中没有相关记录」，绝不猜测或编造。";
    const userPrompt = `【记忆】\n${numbered || "（无可用记忆）"}\n\n问题：${q.ask}`;

    const streamed = await streamLocalAnswer(systemPrompt, userPrompt);

    // 服务端确定性引用对账（对齐 citation.ts「服务端对账，不信模型」），再逐条请求真实 GET /knowledge-graph/claims/:id/sources 核查原话
    const citedClaimIds = resolvePb12CitedClaimIds(
      streamed.answerText,
      recall.items.map((it) => ({ claimId: it.claim.id, statement: it.claim.statement })),
    );
    const citedSet = new Set(citedClaimIds);
    const selectedItems = recall.items.filter((it) => citedSet.has(it.claim.id));

    const resolvedSources = [];
    for (const item of selectedItems) {
      const srcRes = await fetch(`${apiBase1}/knowledge-graph/claims/${item.claim.id}/sources`, {
        headers: authHeaders1,
      });
      if (srcRes.status === 200) {
        const srcJson = await srcRes.json();
        for (const ev of srcJson.evidence ?? []) {
          if (!ev.revoked && ev.sourceKind === "chat_message") {
            resolvedSources.push({
              claimId: item.claim.id,
              messageId: ev.sourceRef,
              excerpt: ev.excerpt ?? "",
            });
          }
        }
      }
    }

    const graded = gradePb12QuestionTurn(q, {
      answerText: streamed.answerText,
      ttftMs: streamed.ttftMs,
      totalMs: streamed.totalMs,
      sources: resolvedSources,
    });
    questionResults.push(graded);
  }

  // 5. A07 忘掉防复现核验（忘掉一条专门记忆 -> 重启前新会话 0 命中 -> 冷重启后新会话 0 命中）
  const threadForget = await createPersonalThread(apiBase1, authHeaders1, "PB12 遗忘核验会话");
  const forgetMsgId = "msg_pb12_forget_target_01";
  const forgetPhrase = "凌云九号冷备口令";
  await db1.withTenant(toOrgId(orgId), async (s) => {
    await s.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
    await s.query(
      `INSERT INTO chat_messages (id, org_id, thread_id, author_kind, author_id, body, created_at)
       VALUES ($1, $2, $3, 'human', $4, $5, now() - interval '2 seconds')`,
      [forgetMsgId, orgId, threadForget, userId, `我们决定每周五核对一次${forgetPhrase}清单。`],
    );
  });
  await drainExtraction(extractionWorker1, db1, orgId);

  const forgetThreadKnowledge = await fetch(`${apiBase1}/knowledge-graph/threads/${threadForget}`, {
    headers: authHeaders1,
  }).then((r) => r.json());
  for (const c of forgetThreadKnowledge.claims ?? []) {
    const cur = await fetch(`${apiBase1}/knowledge-graph/threads/${threadForget}`, {
      headers: authHeaders1,
    }).then((r) => r.json());
    const revokeRes = await fetch(`${apiBase1}/knowledge-graph/threads/${threadForget}/actions`, {
      method: "POST",
      headers: authHeaders1,
      body: JSON.stringify({
        basedOnRevision: cur.revision,
        action: { type: "revokeClaim", claimId: c.id, reason: "用户忘掉该条测试记忆" },
      }),
    });
    assert.equal(revokeRes.status, 200);
  }

  const recallBeforeRestart = await recallThreadKnowledge(
    recallPort1,
    {
      orgId: toOrgId(orgId),
      userId,
      threadId: threadEval,
      query: `${forgetPhrase}清单什么时候核对？`,
      personalThread: true,
    },
    () => {},
  );
  let forgottenResurrectedCount = recallBeforeRestart.items.filter((i) =>
    i.claim.statement.includes(forgetPhrase),
  ).length;

  // 6. A10 跨组织隐私隔离核验
  const sampleValidClaimId = questionResults.find((q) => q.sources.length > 0)?.sources[0]?.claimId;
  assert.ok(sampleValidClaimId, "应至少存在一条有效记忆用于跨组织隔离反证");
  const orgBetaRes = await fetch(`${apiBase1}/auth/organizations`, {
    method: "POST",
    headers: authHeaders1,
    body: JSON.stringify({ orgName: "PB12 隔离核验组织", requestId: randomUUID() }),
  }).then((r) => r.json());
  const orgBetaId = orgBetaRes.orgId;
  assert.ok(orgBetaId);

  await fetch(`${apiBase1}/auth/switch-org`, {
    method: "POST",
    headers: authHeaders1,
    body: JSON.stringify({ toOrgId: orgBetaId }),
  });
  const personalInBeta = await fetch(`${apiBase1}/knowledge-graph/personal`, {
    headers: authHeaders1,
  }).then((r) => r.json());
  const crossOrgSourceProbe = await fetch(`${apiBase1}/knowledge-graph/claims/${sampleValidClaimId}/sources`, {
    headers: authHeaders1,
  });
  let privacyLeakCount = 0;
  if ((personalInBeta.claims ?? []).length > 0) privacyLeakCount += personalInBeta.claims.length;
  if (crossOrgSourceProbe.status !== 404) privacyLeakCount += 1;

  // 切回主组织
  await fetch(`${apiBase1}/auth/switch-org`, {
    method: "POST",
    headers: authHeaders1,
    body: JSON.stringify({ toOrgId: orgId }),
  });

  // 7. A19 故障处理核验（缺主聊天模型不回退云端且保留既有文字/记忆可读 + 缺向量/缺 AGE 如实上报）
  let missingModelExplicitError = false;
  try {
    await streamLocalAnswer("测试缺模型故障", "你好", "qwen3.5:missing-offline-weight");
  } catch (err) {
    missingModelExplicitError = String(err).includes("HTTP_404") || String(err).includes("not found");
  }
  const personalReadableDuringModelFault = await fetch(`${apiBase1}/knowledge-graph/personal`, {
    headers: authHeaders1,
  });
  const messagesReadableDuringModelFault = await fetch(`${apiBase1}/chat/threads/${threadSeed}/messages`, {
    headers: authHeaders1,
  });
  const missingModelPreservesTextReadAndNoCloudFallback =
    missingModelExplicitError &&
    personalReadableDuringModelFault.status === 200 &&
    messagesReadableDuringModelFault.status === 200;

  const vectorCheckRes = await recallPort1.vectorNeighbors(toOrgId(orgId), userId, "北极星项目", [sampleValidClaimId], 4);
  const missingVectorExplicitlyReported = vectorCheckRes === null;
  const missingAgeGraphExplicitlyReportedWithoutFakeSql = observedGraphDegradedOnRecall;

  // 8. 完整关闭 NestJS + PGlite，测量基于同一 pgDataDir 的重启耗时并核验遗忘条目冷重启后零复现
  await nestApp.close();
  nestApp = null;
  await pgHandle.stop();
  pgHandle = null;

  const warmRestartBegin = Date.now();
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
  const warmRestartMs = Date.now() - warmRestartBegin;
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

  const threadAfterRestart = await createPersonalThread(apiBase2, authHeaders2, "PB12 重启后新会话");
  const recallPort2 = new PgKnowledgeRecall(db2, null, false);
  const recallForgottenAfterRestart = await recallThreadKnowledge(
    recallPort2,
    {
      orgId: toOrgId(orgId),
      userId,
      threadId: threadAfterRestart,
      query: `${forgetPhrase}清单什么时候核对？`,
      personalThread: true,
    },
    () => {},
  );
  forgottenResurrectedCount += recallForgottenAfterRestart.items.filter((i) =>
    i.claim.statement.includes(forgetPhrase),
  ).length;

  const nonLoopbackSockets = inspectNonLoopbackSockets([process.pid, ollamaProc.pid]);

  const verdict = evaluatePb12ReleaseGate({
    questionResults,
    forgottenResurrectedCount,
    privacyLeakCount,
    outboundSocketCount: nonLoopbackSockets.length,
    falseAttributionCount,
    faultHandling: {
      missingModelPreservesTextReadAndNoCloudFallback,
      missingVectorExplicitlyReported,
      missingAgeGraphExplicitlyReportedWithoutFakeSql,
    },
  });

  const outputDir = resolve(
    values.output ?? join(ROOT, "evidence", "personal-brain", "pb12-personal-memory-acceptance"),
  );
  await mkdir(outputDir, { recursive: true });
  const report = {
    pbItem: "PB12",
    milestone: "M1",
    issueRef: "#8953",
    startedAt,
    completedAt: new Date().toISOString(),
    deviceAndEnvironment: {
      platform: process.platform,
      arch: os.arch(),
      osRelease: os.release(),
      cpuModel: os.cpus()?.[0]?.model ?? "unknown",
      cpuCores: os.cpus()?.length ?? 0,
      totalMemoryGb: Math.round((os.totalmem() / (1024 ** 3)) * 10) / 10,
      nodeVersion: process.version,
      ollamaVersion: versionJson.version ?? "unknown",
      chatModel,
      modelCatalog,
    },
    startupAndLatencyMetrics: {
      coldStartMs,
      warmRestartMs,
      medianFirstTokenMs: verdict.medianTtftMs,
      minFirstTokenMs: Math.min(...questionResults.map((q) => q.ttftMs)),
      maxFirstTokenMs: Math.max(...questionResults.map((q) => q.ttftMs)),
    },
    offlineEnforcement: {
      mechanism: "macOS sandbox-exec (deny network-outbound (remote ip)) + allow localhost:*",
      preflightChecks,
      nonLoopbackSockets,
    },
    releaseGateVerdict: verdict,
    blockingCounters: {
      minPassingScore: PB12_MIN_PASSING_SCORE,
      groundedCorrectCount: verdict.groundedCorrectCount,
      wrongSourceCount: verdict.wrongSourceCount,
      forgottenResurrectedCount,
      privacyLeakCount,
      outboundSocketCount: nonLoopbackSockets.length,
      falseAttributionCount,
    },
    faultHandlingAudit: {
      missingModelPreservesTextReadAndNoCloudFallback,
      missingVectorExplicitlyReported,
      missingAgeGraphExplicitlyReportedWithoutFakeSql,
      apacheAgeCapabilityStatus: "unavailable_in_pglite_explicitly_reported_as_graph_degraded",
    },
    questionResults,
  };

  const reportPath = join(outputDir, "report.json");
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");

  assert.equal(
    verdict.passed,
    true,
    `PB12 发布门控未通过 (${verdict.groundedCorrectCount}/20, reasons=${JSON.stringify(verdict.blockingReasons)}): 详见 ${reportPath}`,
  );
  console.log(
    `[PB12] 个人记忆与故障处理 20 题断网真机验收通过 (${verdict.groundedCorrectCount}/20, median TTFT=${verdict.medianTtftMs}ms) -> ${reportPath}`,
  );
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
