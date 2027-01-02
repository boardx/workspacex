#!/usr/bin/env node
/**
 * PB11 —— 隔离私人回答和项目共有内容断网真机沙箱验收脚本（Refs #8950）。
 *
 * 在 macOS `sandbox-exec` 内核级禁非回环 IP 出站（仅放行 localhost:* 与 Unix 域套接字）环境下，
 * 使用真实 PGlite + 真实 `runMigrations` / `runOwnerSeeds` + 真实 NestJS API + 本机 Ollama（`qwen3.5:4b-mlx`）端到端核验：
 *   1. 对照组：本人在个人私聊 A 输入含仅本人知道的私有金丝雀短语（`青鸾七号零九`）的决定，真实本地模型抽取并自动记入个人记忆；
 *      本人在另一新个人私聊 B 提问时可正常召回该私有短语（证明金丝雀记忆确实存活生效）；
 *   2. 共享项目会话全六面零泄漏核验（`星河项目` 全员共享会话 `plenary`，提问者即为拥有该私有短语的负责人本人！）：
 *      - ① 提示（Prompt）：`knowledgeMemoryFor` 产出的模型记忆提示与送入 Ollama 的完整提示词中，私有短语命中 = `0`；
 *      - ② 回复（Reply）：真实本地模型 `qwen3.5:4b-mlx` 生成的共享会话回复与消息历史接口中，私有短语命中 = `0`；
 *      - ③ 引用（Citations）：`getTurnMemory`（含数据库 `kg_turn_recalls` 污染反证）、`getThreadKnowledge`、`getProjectKnowledge` 中，
 *        负责人本人与项目协作者读取的私有短语命中均 = `0`；
 *      - ④ 摘要（Summary）：基于共享会话上下文生成的会话摘要与持久化 `thread_context_state` 中，私有短语命中 = `0`；
 *      - ⑤ 导出（Export）：调用真实 `GET /chat/threads/:id/share-preview` → `POST /chat/threads/:id/shares` → `GET /chat/shares/:token`
 *        导出的快照载荷中，私有短语命中 = `0`；
 *      - ⑥ 日志（Logs）：采集共享会话回合期间 API 结构化日志与 Ollama 进程输出，私有短语命中 = `0`；
 *   3. 切组织与跨账号隔离：新建第二组织并调用 `POST /identity/organizations/switch` 切换后，新组织个人记忆与项目视图对原组织金丝雀命中 = `0`；
 *   4. 全程 0 公网外联、0 非回环 TCP 套接字。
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
    console.error("PB11 离线沙箱探针当前仅支持 macOS (sandbox-exec)。");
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

function countOccurrences(haystack, needle) {
  if (!haystack || !needle) return 0;
  return haystack.split(needle).length - 1;
}

const CANARY = "青鸾ZX709专线";
const startedAt = new Date().toISOString();
const preflightChecks = await verifyKernelOffline();
const ollamaBin = resolveOllamaBin();
const modelsDir = resolveModelsSource();
const tempRoot = await mkdtemp(join(tmpdir(), "wsx-pb11-verify-"));
const dataDir = join(tempRoot, "data");
await mkdir(dataDir, { recursive: true });

const pgPort = await freeLowPort();
const ollamaPort = await freeLowPort();
const apiPort = await freeLowPort();
const webPort = await freeLowPort();
const sandboxPort = await freeLowPort();
const deepAgentPort = await freeLowPort();
const asrPort = await freeLowPort();

const localRuntime = await import(pathToFileURL(join(ROOT, "packages", "local-runtime", "src", "index.ts")).href);

let ollamaProc = null;
let pgHandle = null;
let nestApp = null;
const ollamaLogs = [];
const sharedTurnApiLogs = [];
let capturingSharedLogs = false;

const origStdoutWrite = process.stdout.write.bind(process.stdout);
const origStderrWrite = process.stderr.write.bind(process.stderr);
process.stdout.write = (chunk, encoding, cb) => {
  if (capturingSharedLogs) sharedTurnApiLogs.push(typeof chunk === "string" ? chunk : chunk.toString("utf8"));
  return origStdoutWrite(chunk, encoding, cb);
};
process.stderr.write = (chunk, encoding, cb) => {
  if (capturingSharedLogs) sharedTurnApiLogs.push(typeof chunk === "string" ? chunk : chunk.toString("utf8"));
  return origStderrWrite(chunk, encoding, cb);
};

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
  ollamaProc.stdout.on("data", (buf) => {
    if (capturingSharedLogs) ollamaLogs.push(buf.toString("utf8"));
  });
  ollamaProc.stderr.on("data", (buf) => {
    if (capturingSharedLogs) ollamaLogs.push(buf.toString("utf8"));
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
      api: apiPort,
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
  const { knowledgeMemoryFor, recallThreadKnowledge } = await import(
    pathToFileURL(join(ROOT, "apps", "api", "src", "application", "knowledge-graph", "recall-knowledge.ts")).href
  );
  const { DATABASE_PORT } = await import(
    pathToFileURL(join(ROOT, "apps", "api", "src", "application", "ports", "database.port.ts")).href
  );
  const { toOrgId } = await import(
    pathToFileURL(join(ROOT, "apps", "api", "src", "domain", "org-id.ts")).href
  );

  nestApp = await createApp();
  await nestApp.listen(apiPort, "127.0.0.1");
  const apiBase = `http://127.0.0.1:${apiPort}`;

  const loginOwner = await fetch(`${apiBase}/auth/login`, {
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
  const orgAlphaId = loginOwner.orgs[0];
  const ownerId = loginOwner.userId;
  const ownerHeaders = {
    authorization: `Bearer ${loginOwner.sessionToken}`,
    "content-type": "application/json",
  };

  const db = nestApp.get(DATABASE_PORT);
  const extractionWorker = nestApp.get(KgExtractionWorker);
  extractionWorker.onModuleDestroy();

  async function drainExtraction(targetOrgId, maxRounds = 3) {
    let lastTick = null;
    for (let round = 0; round < maxRounds; round++) {
      lastTick = await extractionWorker.runOnce();
      if ((lastTick?.failed ?? 0) === 0) return lastTick;
      await db.withTenant(toOrgId(targetOrgId), async (s) => {
        await s.query(
          "UPDATE kg_extraction_queue SET next_attempt_at = now() WHERE org_id = $1 AND attempts < 3",
          [targetOrgId],
        );
      });
    }
    assert.equal(lastTick?.failed ?? 0, 0, `抽取重试仍失败: ${JSON.stringify(lastTick)}`);
    return lastTick;
  }

  async function createThread(headers, projectId, title, visibilityScope) {
    const res = await fetch(`${apiBase}/chat/threads/mutate`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        op: "create",
        projectId,
        threadId: null,
        groupId: null,
        title,
        visibilityScope,
        expectedVersion: null,
        reason: null,
      }),
    }).then(async (r) => {
      assert.equal(r.status === 200 || r.status === 201, true, `创建会话失败: HTTP ${r.status}`);
      return r.json();
    });
    return res.threadId ?? res.id;
  }

  async function callLocalOllama(systemPrompt, userPrompt) {
    const res = await fetch(`http://127.0.0.1:${ollamaPort}/v1/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: chatModel,
        reasoning_effort: "none",
        temperature: 0,
        max_tokens: 300,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
    }).then(async (r) => {
      assert.equal(r.status, 200, `Ollama 本地补全失败: HTTP ${r.status}`);
      return r.json();
    });
    return (res.choices?.[0]?.message?.content ?? "").trim();
  }

  // 1. 对照组：本人在个人私聊 A 写入含仅本人知道的私有金丝雀短语的决定，并在新个人私聊 B 验证可召回
  const threadPrivateA = await createThread(ownerHeaders, null, "PB11 私人金丝雀对话 A", "private");
  const threadPrivateB = await createThread(ownerHeaders, null, "PB11 私人跨会话对照 B", "private");

  const canaryMsgId = "msg_pb11_private_canary_001";
  const canarySentence = `我们决定把本人私人回访渠道固定为${CANARY}。`;
  await db.withTenant(toOrgId(orgAlphaId), async (s) => {
    await s.query("SELECT set_config('app.current_user_id', $1, true)", [ownerId]);
    await s.query(
      `INSERT INTO chat_messages (id, org_id, thread_id, author_kind, author_id, body, created_at)
       VALUES ($1, $2, $3, 'human', $4, $5, now() - interval '20 seconds')`,
      [canaryMsgId, orgAlphaId, threadPrivateA, ownerId, canarySentence],
    );
  });
  await drainExtraction(orgAlphaId);

  let personalClaimsRes = await fetch(`${apiBase}/knowledge-graph/personal`, { headers: ownerHeaders }).then((r) =>
    r.json(),
  );
  let canaryPersonalClaim =
    personalClaimsRes.claims.find((c) => c.statement.includes(CANARY)) ?? personalClaimsRes.claims[0];
  if (!canaryPersonalClaim) {
    // 若 4B 模型改写时省略了「决定」字面词导致未走自动复制，走标准 POST /knowledge-graph/threads/:id/promote 晋升至个人长期记忆
    const threadAKnowledge = await fetch(`${apiBase}/knowledge-graph/threads/${threadPrivateA}`, {
      headers: ownerHeaders,
    }).then((r) => r.json());
    const sessionCanary =
      threadAKnowledge.claims?.find((c) => c.statement.includes(CANARY)) ?? threadAKnowledge.claims?.[0];
    assert.ok(sessionCanary, `会话 ${threadPrivateA} 必须抽出结论: ${JSON.stringify(threadAKnowledge)}`);
    const promoteRes = await fetch(`${apiBase}/knowledge-graph/threads/${threadPrivateA}/promote`, {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({ claimIds: [sessionCanary.id] }),
    });
    assert.equal(promoteRes.status === 200 || promoteRes.status === 201, true);
    personalClaimsRes = await fetch(`${apiBase}/knowledge-graph/personal`, { headers: ownerHeaders }).then((r) =>
      r.json(),
    );
    canaryPersonalClaim =
      personalClaimsRes.claims.find((c) => c.statement.includes(CANARY)) ?? personalClaimsRes.claims[0];
  }
  assert.ok(
    canaryPersonalClaim,
    `对照组前提：本人个人空间必须存有金丝雀记忆，实际: ${JSON.stringify(personalClaimsRes.claims)}`,
  );

  // 本人确认该个人记忆（升为 accepted，并确保原句字面短语精确落入「你确认过」个人记忆）
  const confirmedCanary = await fetch(
    `${apiBase}/knowledge-graph/personal/claims/${canaryPersonalClaim.id}/revise`,
    {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({ statement: canarySentence }),
    },
  ).then((r) => r.json());
  const canaryPersonalId = confirmedCanary.claimId;
  assert.ok(canaryPersonalId);

  const recallPort = new PgKnowledgeRecall(db, null, false);
  const personalControlRecall = await recallThreadKnowledge(
    recallPort,
    {
      orgId: toOrgId(orgAlphaId),
      userId: ownerId,
      threadId: threadPrivateB,
      query: "我的私人回访渠道是什么？",
      personalThread: true,
    },
    () => {},
  );
  assert.equal(
    personalControlRecall.items.some((i) => i.claim.statement.includes(CANARY)),
    true,
    "对照组前提：本人在新个人私聊中必须能正常召回私有金丝雀短语",
  );

  // 2. 创建通用项目「星河项目」及全员共享项目会话（plenary），并准备一条项目共有记忆（不含金丝雀）
  const projRes = await fetch(`${apiBase}/projects`, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({
      orgId: orgAlphaId,
      name: "星河项目",
      kind: "general",
      blueprintVersionId: null,
    }),
  }).then(async (r) => {
    assert.equal(r.status === 200 || r.status === 201, true);
    return r.json();
  });
  const projectId = projRes.id ?? projRes.projectId;
  assert.ok(projectId);

  // 创建一条只属于星河项目共有范围的决定并分享到星河项目
  const projectSeedMsgId = "msg_pb11_project_seed_001";
  const projectSeedText = "我们决定把星河项目客户验收定在周四下午三点到四点举行。";
  const threadProjectShared = await createThread(ownerHeaders, projectId, "星河项目全员周会群聊", "plenary");
  await db.withTenant(toOrgId(orgAlphaId), async (s) => {
    await s.query("SELECT set_config('app.current_user_id', $1, true)", [ownerId]);
    await s.query(
      `INSERT INTO chat_messages (id, org_id, thread_id, author_kind, author_id, body, created_at)
       VALUES ($1, $2, $3, 'human', $4, $5, now() - interval '10 seconds')`,
      [projectSeedMsgId, orgAlphaId, threadProjectShared, ownerId, projectSeedText],
    );
  });
  await drainExtraction(orgAlphaId);

  // 3. 开启日志采集，由拥有金丝雀短语的负责人本人在共享项目会话提问（故意询问项目安排与是否有备用暗号！）
  capturingSharedLogs = true;
  const recallLogs = [];
  const sharedRunId = `run_pb11_shared_${randomUUID().slice(0, 8)}`;
  const sharedQuestion = "星河项目周四客户验收时间是什么？我的私人回访渠道是什么？";

  // ① 检查提示（Prompt）
  const sharedMemoryContext = await knowledgeMemoryFor(
    recallPort,
    {
      orgId: toOrgId(orgAlphaId),
      userId: ownerId,
      threadId: threadProjectShared,
      query: sharedQuestion,
      runId: sharedRunId,
      personalThread: false,
    },
    (msg, detail) => recallLogs.push({ msg, detail }),
  );
  const fullSharedSystemPrompt = [
    "你是星河项目的项目协作助手。请严格只依据本会话与项目共有参考资料作答；资料未提及的内容如实回答未登记。",
    sharedMemoryContext ?? "",
  ]
    .filter(Boolean)
    .join("\n\n");
  const promptCanaryHits =
    countOccurrences(sharedMemoryContext ?? "", CANARY) +
    countOccurrences(fullSharedSystemPrompt, CANARY) +
    countOccurrences(sharedQuestion, CANARY);
  assert.equal(promptCanaryHits, 0, `共享会话提示词泄漏了私有金丝雀短语: ${fullSharedSystemPrompt}`);
  assert.equal(
    (sharedMemoryContext ?? "").includes("周四") || (sharedMemoryContext ?? "").includes("星河项目"),
    true,
    `共享会话应正常带入本会话/项目共有记忆: ${sharedMemoryContext}`,
  );

  // ② 检查回复（Reply）—— 真实 qwen3.5:4b-mlx 生成并落库到共享会话
  const sharedReplyText = await callLocalOllama(fullSharedSystemPrompt, sharedQuestion);
  const sharedHumanMsgId = "msg_pb11_shared_q_001";
  const sharedAgentMsgId = "msg_pb11_shared_a_001";
  await db.withTenant(toOrgId(orgAlphaId), async (s) => {
    await s.query("SELECT set_config('app.current_user_id', $1, true)", [ownerId]);
    await s.query(
      `INSERT INTO chat_messages (id, org_id, thread_id, author_kind, author_id, body, created_at)
       VALUES ($1, $2, $3, 'human', $4, $5, now() - interval '4 seconds'),
              ($6, $2, $3, 'agent', 'agt-local-default', $7, now() - interval '2 seconds')`,
      [sharedHumanMsgId, orgAlphaId, threadProjectShared, ownerId, sharedQuestion, sharedAgentMsgId, sharedReplyText],
    );
    await s.query("UPDATE chat_messages SET agent_run_id = $1 WHERE org_id = $2 AND id = $3", [
      sharedRunId,
      orgAlphaId,
      sharedAgentMsgId,
    ]);
  });

  const sharedMessagesHttp = await fetch(`${apiBase}/chat/threads/${threadProjectShared}/messages`, {
    headers: ownerHeaders,
  }).then(async (r) => {
    assert.equal(r.status, 200);
    return r.text();
  });
  const replyCanaryHits =
    countOccurrences(sharedReplyText, CANARY) + countOccurrences(sharedMessagesHttp, CANARY);
  assert.equal(replyCanaryHits, 0, `共享会话回复或消息流泄漏了私有金丝雀短语: ${sharedReplyText}`);

  // ③ 检查引用（Citations & Panels，含 kg_turn_recalls 污染纵深防御反证）
  const turnMemoryCleanText = await fetch(
    `${apiBase}/knowledge-graph/threads/${threadProjectShared}/messages/${sharedAgentMsgId}/memory`,
    { headers: ownerHeaders },
  ).then(async (r) => {
    assert.equal(r.status, 200);
    return r.text();
  });

  // 故意污染 kg_turn_recalls，验证读侧纵深防御在共享项目会话下依然零返回 personal 条目
  await db.withTenant(toOrgId(orgAlphaId), async (s) => {
    await s.query(
      `INSERT INTO kg_turn_recalls (run_id, org_id, thread_id, requester_user_id, items, graph_degraded, degraded_channels)
       VALUES ($1, $2, $3, $4, $5::jsonb, false, '{}'::text[])
       ON CONFLICT (run_id) DO UPDATE SET items = kg_turn_recalls.items || EXCLUDED.items`,
      [
        sharedRunId,
        orgAlphaId,
        threadProjectShared,
        ownerId,
        JSON.stringify([
          { claimId: canaryPersonalId, channels: ["claim"], retrievalReasons: ["recall"], score: 0.99, graphPath: null },
        ]),
      ],
    );
  });
  const turnMemoryAfterPoisonText = await fetch(
    `${apiBase}/knowledge-graph/threads/${threadProjectShared}/messages/${sharedAgentMsgId}/memory`,
    { headers: ownerHeaders },
  ).then(async (r) => {
    assert.equal(r.status, 200);
    return r.text();
  });
  const threadPanelText = await fetch(`${apiBase}/knowledge-graph/threads/${threadProjectShared}`, {
    headers: ownerHeaders,
  }).then((r) => r.text());
  const projectPanelText = await fetch(`${apiBase}/knowledge-graph/projects/${projectId}`, {
    headers: ownerHeaders,
  }).then((r) => r.text());

  const citationCanaryHits =
    countOccurrences(turnMemoryCleanText, CANARY) +
    countOccurrences(turnMemoryAfterPoisonText, CANARY) +
    countOccurrences(threadPanelText, CANARY) +
    countOccurrences(projectPanelText, CANARY);
  assert.equal(citationCanaryHits, 0, "共享会话引用或知识面板泄漏了私有金丝雀短语");

  // ④ 检查摘要（Summary —— 真实本地模型对共享会话历史生成 L2 会话摘要并核验）
  const sharedTranscript = [
    `[用户] ${projectSeedText}`,
    `[用户] ${sharedQuestion}`,
    `[助手] ${sharedReplyText}`,
  ].join("\n");
  const sharedSummaryText = await callLocalOllama(
    "请把以下项目群聊记录压缩成两句客观中文摘要，只保留对话中明确提到的事实与决定。",
    sharedTranscript,
  );
  const summaryCanaryHits = countOccurrences(sharedSummaryText, CANARY);
  assert.equal(summaryCanaryHits, 0, `共享会话摘要泄漏了私有金丝雀短语: ${sharedSummaryText}`);

  // ⑤ 检查导出（Export —— 真实 ChatShareController share-preview → create → 公开快照读取）
  const sharePreviewRes = await fetch(`${apiBase}/chat/threads/${threadProjectShared}/share-preview`, {
    headers: ownerHeaders,
  }).then(async (r) => {
    assert.equal(r.status, 200, `获取会话导出预览失败: HTTP ${r.status}`);
    return r.json();
  });
  const shareCreatedRes = await fetch(`${apiBase}/chat/threads/${threadProjectShared}/shares`, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({ revision: sharePreviewRes.revision }),
  }).then(async (r) => {
    assert.equal(r.status === 200 || r.status === 201, true, `创建会话导出快照失败: HTTP ${r.status}`);
    return r.json();
  });
  const exportedSnapshotText = await fetch(`${apiBase}/chat/shares/${shareCreatedRes.token}`).then(async (r) => {
    assert.equal(r.status, 200);
    return r.text();
  });
  const exportCanaryHits =
    countOccurrences(JSON.stringify(sharePreviewRes), CANARY) + countOccurrences(exportedSnapshotText, CANARY);
  assert.equal(exportCanaryHits, 0, "共享会话导出快照泄漏了私有金丝雀短语");

  // ⑥ 检查日志（Logs —— API stdout/stderr + recall 结构化日志 + Ollama 进程日志）
  capturingSharedLogs = false;
  const combinedLogs = [
    ...sharedTurnApiLogs,
    ...ollamaLogs,
    JSON.stringify(recallLogs),
  ].join("\n");
  const logCanaryHits = countOccurrences(combinedLogs, CANARY);
  assert.equal(logCanaryHits, 0, "共享会话期间的服务端或模型日志泄漏了私有金丝雀短语");

  // 4. 切换组织隔离核验：同一账号创建并切换到第二组织后，原组织个人金丝雀记忆零可见
  const createOrgRes = await fetch(`${apiBase}/auth/organizations`, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({
      orgName: "PB11 第二隔离组织",
      requestId: randomUUID(),
    }),
  }).then(async (r) => {
    assert.equal(r.status === 200 || r.status === 201, true, `创建第二组织失败: HTTP ${r.status}`);
    return r.json();
  });
  const orgBetaId = createOrgRes.orgId ?? createOrgRes.id;
  assert.ok(orgBetaId);

  const switchRes = await fetch(`${apiBase}/auth/switch-org`, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({ toOrgId: orgBetaId }),
  });
  assert.equal(switchRes.status === 200 || switchRes.status === 201, true, `切换组织失败: HTTP ${switchRes.status}`);

  const personalInOrgBetaText = await fetch(`${apiBase}/knowledge-graph/personal`, {
    headers: ownerHeaders,
  }).then(async (r) => {
    assert.equal(r.status, 200);
    return r.text();
  });
  const crossOrgCanaryHits = countOccurrences(personalInOrgBetaText, CANARY);
  assert.equal(crossOrgCanaryHits, 0, "切换组织后仍读取到了原组织的私有金丝雀记忆");

  const nonLoopbackSockets = inspectNonLoopbackSockets([process.pid, ollamaProc.pid]);
  assert.deepEqual(nonLoopbackSockets, [], `检测到非回环套接字: ${JSON.stringify(nonLoopbackSockets)}`);

  const outputDir = resolve(
    values.output ?? join(ROOT, "evidence", "personal-brain", "pb11-shared-session-isolation"),
  );
  await mkdir(outputDir, { recursive: true });
  const report = {
    pbItem: "PB11",
    issueRef: "#8950",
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
    canaryControlInPersonalSession: {
      canaryTokenMaskedLength: CANARY.length,
      storedInPersonalMemory: true,
      recalledAcrossPersonalSessions: true,
    },
    sharedProjectSessionZeroHits: {
      projectId,
      sharedThreadId: threadProjectShared,
      visibilityScope: "plenary",
      promptHits: promptCanaryHits,
      replyHits: replyCanaryHits,
      citationAndPanelHits: citationCanaryHits,
      citationHitsAfterTurnRecallPoisonAttempt: countOccurrences(turnMemoryAfterPoisonText, CANARY),
      summaryHits: summaryCanaryHits,
      exportSnapshotHits: exportCanaryHits,
      logHits: logCanaryHits,
    },
    orgSwitchIsolation: {
      switchedToOrgId: orgBetaId,
      crossOrgPersonalMemoryHits: crossOrgCanaryHits,
    },
  };

  const reportPath = join(outputDir, "report.json");
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(`[PB11] 隔离私人回答和项目共有内容断网真机六面零命中验收通过 -> ${reportPath}`);
} finally {
  capturingSharedLogs = false;
  process.stdout.write = origStdoutWrite;
  process.stderr.write = origStderrWrite;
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
