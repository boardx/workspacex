#!/usr/bin/env node
/**
 * PB07 —— 把本地模型接到记忆处理链真机断网验收脚本（Refs #8937）。
 *
 * 在 macOS `sandbox-exec` 内核级禁非回环 IP 出站（仅放行 localhost:* 与 Unix 域套接字）环境下，
 * 使用真实 PGlite + 真实 `runMigrations` / `runOwnerSeeds` + 真实 NestJS API + 本机 Ollama
 * （`qwen3.5:4b-mlx` + `qwen3-embedding:0.6b`）端到端核验：
 *   1. `embedding_models` 幂等登记 `('qwen3-embedding:0.6b', 'local-1', 1024)` 并生成 HNSW 索引；
 *   2. `/knowledge-graph/me/overview` 返回 `pipelineStatus`（三道抽取开关、1024 维向量索引、AGE 图不可用、禁云端回退）；
 *   3. 真实本地 `qwen3.5:4b-mlx` 抽取中文决定产生带原文锚点的 `proposed` 候选，同一消息重复处理 3 次零增行，
 *      且 `author_kind = 'agent'` 助手回复零产生用户 `decision`/`goal`/`preference`/`todo`（I-PB-5）；
 *   4. 写入 >= 6 条个人长期记忆（突破 `withProfileSummary` 4 条上限），`KgEmbeddingWorker` 落库 1024 维向量，
 *      在全新个人会话中用零字面重合的纯同义中文问法经 `vector` 通道精准召回目标记忆，且仅 `graph` 通道报降级；
 *   5. 关闭组织级抽取开关后 `/knowledge-graph/me/overview` 实时反映关闭态，新消息零入队零抽取（不绕过关闭状态）；
 *   6. 全程 0 公网外联、0 非回环 TCP 套接字、0 云端回退。
 */
import assert from "node:assert/strict";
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
    console.error("PB07 离线沙箱探针当前仅支持 macOS (sandbox-exec)。");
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
  const candidates = [
    join(ROOT, "apps", "desktop", "bin", "ollama"),
    "/opt/homebrew/bin/ollama",
    "/usr/local/bin/ollama",
  ];
  for (const bin of candidates) {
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
  throw new Error("未找到包含 qwen3.5:4b-mlx 与 qwen3-embedding:0.6b 的本机模型目录");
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
      try { proc.kill("SIGKILL"); } catch {}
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
const tempRoot = await mkdtemp(join(tmpdir(), "wsx-pb07-verify-"));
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
const requireRuntime = createRequire(join(ROOT, "packages", "local-runtime", "package.json"));
const pgPkg = requireRuntime("pg");

let ollamaProc = null;
let pgHandle = null;
let nestApp = null;

try {
  // 1. Start isolated offline Ollama with bundled models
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
  assert.equal(presentModels.some((n) => n.startsWith("qwen3-embedding:0.6b")), true, `本机模型库缺少 qwen3-embedding:0.6b: ${presentModels.join(", ")}`);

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

  // 2. Owner phase: PGlite migrations + runOwnerSeeds (including register-local-embedding-model.ts)
  const pgDataDir = join(dataDir, "pgdata");
  await localRuntime.ensureDatabaseExists(pgDataDir);
  pgHandle = await localRuntime.startPgliteServer({
    dataDir: pgDataDir,
    port: pgPort,
    username: localRuntime.DB_OWNER_ROLE,
  });
  const seedLogs = [];
  await localRuntime.runMigrations(cfg, (l) => seedLogs.push(l));
  await localRuntime.runOwnerSeeds(cfg, (l) => seedLogs.push(l));
  // Run runOwnerSeeds a second time to prove idempotency when modelsSeeded is already true
  await localRuntime.runOwnerSeeds(cfg, (l) => seedLogs.push(l));

  // Verify embedding_models registration & HNSW index as owner before switching to app_rw
  const ownerClient = new pgPkg.Client({
    host: "127.0.0.1",
    port: pgPort,
    user: "postgres",
    password: "local",
    database: localRuntime.DB_NAME,
  });
  await ownerClient.connect();
  let registeredModels = [];
  let hnswIndexes = [];
  try {
    const emRes = await ownerClient.query("SELECT model, model_version, dims FROM embedding_models");
    registeredModels = emRes.rows;
    const idxRes = await ownerClient.query(
      "SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'object_embeddings' AND indexdef ILIKE '%hnsw%'",
    );
    hnswIndexes = idxRes.rows;
  } finally {
    await ownerClient.end();
  }
  assert.equal(registeredModels.length, 1);
  assert.deepEqual(registeredModels[0], {
    model: "qwen3-embedding:0.6b",
    model_version: "local-1",
    dims: 1024,
  });
  assert.equal(hnswIndexes.length >= 1, true, "期望在 object_embeddings 上自动建好 1024 维 HNSW 索引");

  await pgHandle.stop();
  pgHandle = null;

  // 3. App phase: reopen PGlite as app_rw and boot real NestJS API in-process
  pgHandle = await localRuntime.startPgliteServer({
    dataDir: pgDataDir,
    port: pgPort,
    username: localRuntime.DB_APP_ROLE,
  });

  const envForApi = localRuntime.apiEnv(cfg, { deepAgentAvailable: false });
  Object.assign(process.env, envForApi);

  const { createApp } = await import(pathToFileURL(join(ROOT, "apps", "api", "src", "main.ts")).href);
  const { KgExtractionWorker } = await import(
    pathToFileURL(join(ROOT, "apps", "api", "src", "infrastructure", "knowledge-graph", "kg-extraction-worker.ts")).href
  );
  const { KgEmbeddingWorker } = await import(
    pathToFileURL(join(ROOT, "apps", "api", "src", "infrastructure", "knowledge-graph", "kg-embedding-worker.ts")).href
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
  const { EMBEDDING_PORT } = await import(
    pathToFileURL(join(ROOT, "apps", "api", "src", "application", "retrieval", "ports.ts")).href
  );
  const { ONTOLOGY_STORE_PORT } = await import(
    pathToFileURL(join(ROOT, "apps", "api", "src", "application", "knowledge-graph", "ports.ts")).href
  );
  const { applyOntologyBatch } = await import(
    pathToFileURL(join(ROOT, "apps", "api", "src", "application", "knowledge-graph", "apply-ontology-batch.ts")).href
  );
  const { toOrgId } = await import(
    pathToFileURL(join(ROOT, "apps", "api", "src", "domain", "org-id.ts")).href
  );

  nestApp = await createApp();
  await nestApp.listen(apiPort, "127.0.0.1");
  const apiBase = `http://127.0.0.1:${apiPort}`;

  const loginRes = await fetch(`${apiBase}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: localRuntime.LOCAL_ADMIN_EMAIL,
      password: cfg.secrets.adminPassword,
    }),
  });
  assert.equal(loginRes.status, 200, `本地登录失败: HTTP ${loginRes.status}`);
  const login = await loginRes.json();
  const orgId = login.orgs[0];
  const userId = login.userId;
  const authHeaders = {
    authorization: `Bearer ${login.sessionToken}`,
    "content-type": "application/json",
  };

  // 4. Verify /knowledge-graph/me/overview pipelineStatus
  const overviewInitial = await fetch(`${apiBase}/knowledge-graph/me/overview`, { headers: authHeaders }).then((r) => r.json());
  assert.equal(overviewInitial.pipelineStatus?.extraction?.providerConfigured, true);
  assert.equal(overviewInitial.pipelineStatus?.extraction?.deploymentEnabled, true);
  assert.equal(overviewInitial.pipelineStatus?.extraction?.orgEnabled, true);
  assert.equal(overviewInitial.pipelineStatus?.extraction?.active, true);
  assert.equal(overviewInitial.pipelineStatus?.extraction?.modelId, chatModel);
  assert.equal(overviewInitial.pipelineStatus?.vector?.configured, true);
  assert.equal(overviewInitial.pipelineStatus?.vector?.model, "qwen3-embedding:0.6b");
  assert.equal(overviewInitial.pipelineStatus?.vector?.modelVersion, "local-1");
  assert.equal(overviewInitial.pipelineStatus?.vector?.dims, 1024);
  assert.equal(overviewInitial.pipelineStatus?.graph?.available, false);
  assert.equal(overviewInitial.pipelineStatus?.cloudFallbackAllowed, false);

  // 5. Real qwen3.5:4b-mlx extraction + 3x idempotent replay + I-PB-5 Agent reply non-re-extraction
  const db = nestApp.get(DATABASE_PORT);
  const extractionWorker = nestApp.get(KgExtractionWorker);
  const embeddingWorker = nestApp.get(KgEmbeddingWorker);
  // Stop background poll intervals so explicit runOnce() calls in this verification script are 100% deterministic
  extractionWorker.onModuleDestroy();
  embeddingWorker.onModuleDestroy();
  const embeddingsPort = nestApp.get(EMBEDDING_PORT);
  const ontologyStore = nestApp.get(ONTOLOGY_STORE_PORT);

  const threadRes = await fetch(`${apiBase}/chat/threads/mutate`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      op: "create",
      projectId: null,
      threadId: null,
      groupId: null,
      title: "PB07 真实本地抽取与幂等验证",
      visibilityScope: "private",
      expectedVersion: null,
      reason: null,
    }),
  }).then((r) => r.json());
  const extractThreadId = threadRes.threadId ?? threadRes.id;
  assert.ok(extractThreadId, `创建个人对话失败: ${JSON.stringify(threadRes)}`);

  const humanMsgId = "msg_pb07_human_001";
  const agentRunId = "run_pb07_agent_001";
  const agentMsgId = "msg_pb07_agent_001";
  const humanDecisionText = "我们决定把星河项目的客户验收改到周四15:00到16:00，由我主持，因为客户周四上午临时有内部评审。";
  const agentEchoText = "收到，已为您记录决定：把星河项目的客户验收改到周四15:00到16:00，并由您主持。";

  await db.withTenant(toOrgId(orgId), async (s) => {
    await s.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
    const avRes = await s.query(
      "SELECT agent_id, id AS agent_version_id FROM agent_versions WHERE org_id = $1 OR org_id IS NULL ORDER BY created_at DESC LIMIT 1",
      [orgId],
    );
    const av = avRes.rows[0];
    assert.ok(av, `当前组织 ${orgId} 缺少默认已种子化 Agent 版本`);
    await s.query(
      `INSERT INTO chat_messages (id, org_id, thread_id, author_kind, author_id, body, created_at)
       VALUES ($1, $2, $3, 'human', $4, $5, now() - interval '2 seconds')`,
      [humanMsgId, orgId, extractThreadId, userId, humanDecisionText],
    );
    await s.query(
      `INSERT INTO agent_runs (id, org_id, thread_id, input_message_id, agent_id, agent_version_id, skill_version_ids, model_provider, model_id, status)
       VALUES ($1, $2, $3, $4, $5, $6, '[]'::jsonb, 'ollama', $7, 'succeeded')`,
      [agentRunId, orgId, extractThreadId, humanMsgId, av.agent_id, av.agent_version_id, chatModel],
    );
    await s.query(
      `INSERT INTO chat_messages (id, org_id, thread_id, author_kind, author_id, agent_id, agent_run_id, body, created_at)
       VALUES ($1, $2, $3, 'agent', $4, $4, $5, $6, now() - interval '1 second')`,
      [agentMsgId, orgId, extractThreadId, av.agent_id, agentRunId, agentEchoText],
    );
  });

  const extractionStart = Date.now();
  const firstTick = await extractionWorker.runOnce();
  const extractionFirstDurationMs = Date.now() - extractionStart;
  assert.equal(firstTick?.failed ?? 0, 0, `首轮抽取不应有失败项: ${JSON.stringify(firstTick)}`);

  async function snapshotCounts() {
    return db.withTenant(toOrgId(orgId), async (s) => {
      await s.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
      const cRes = await s.query(
        `SELECT c.id, c.scope_kind, c.claim_kind, c.statement, c.status, c.created_by, e.message_id, e.excerpt
           FROM claims c
           LEFT JOIN claim_message_evidence e ON e.org_id = c.org_id AND e.claim_id = c.id
          WHERE c.org_id = $1 AND (c.scope_id = $2 OR c.scope_id = $3)
          ORDER BY c.created_at, c.id`,
        [orgId, extractThreadId, userId],
      );
      const oRes = await s.query(
        "SELECT count(*)::int AS n FROM ontology_objects WHERE org_id = $1 AND scope_id = $2",
        [orgId, extractThreadId],
      );
      const edRes = await s.query(
        "SELECT count(*)::int AS n FROM ontology_edges WHERE org_id = $1 AND (scope_id = $2 OR scope_id = $3)",
        [orgId, extractThreadId, userId],
      );
      return {
        claims: cRes.rows,
        objectCount: oRes.rows[0].n,
        edgeCount: edRes.rows[0].n,
      };
    });
  }

  const snapAfterRun1 = await snapshotCounts();
  const humanSessionClaims = snapAfterRun1.claims.filter(
    (r) => r.scope_kind === "chat_session" && r.message_id === humanMsgId,
  );
  assert.equal(humanSessionClaims.length >= 1, true, "真实本地模型应至少从人类消息抽出 1 条带原话证据的候选结论");
  assert.equal(
    humanSessionClaims.every((r) => r.status === "proposed" && r.created_by === "model" && r.excerpt && r.excerpt.length > 0),
    true,
    "抽取出的结论必须为 proposed / model 且附带非空原话摘录",
  );
  const agentCommitmentClaims = snapAfterRun1.claims.filter(
    (r) => r.message_id === agentMsgId && ["decision", "goal", "preference", "todo"].includes(r.claim_kind),
  );
  assert.equal(agentCommitmentClaims.length, 0, `Agent 回复不得被重抽为用户承诺/意图: ${JSON.stringify(agentCommitmentClaims)}`);

  // Re-enqueue the exact same human message twice more (total 3 runs) via requestReindex endpoint
  for (let pass = 2; pass <= 3; pass++) {
    const reindexRes = await fetch(`${apiBase}/knowledge-graph/threads/${extractThreadId}/reindex`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ sourceRefs: [humanMsgId] }),
    });
    assert.equal(reindexRes.status, 200);
    await extractionWorker.runOnce();
  }
  const snapAfterRun3 = await snapshotCounts();
  assert.equal(
    snapAfterRun3.claims.length,
    snapAfterRun1.claims.length,
    `同一消息重复抽取 3 次不得新增结论行（第 1 次 ${snapAfterRun1.claims.length} vs 第 3 次 ${snapAfterRun3.claims.length}）`,
  );
  assert.equal(snapAfterRun3.objectCount, snapAfterRun1.objectCount, "同一消息重复抽取 3 次不得新增实体行");
  assert.equal(snapAfterRun3.edgeCount, snapAfterRun1.edgeCount, "同一消息重复抽取 3 次不得新增关系边");

  // 6. Seed >= 6 personal claims so target claim is OUTSIDE the 4-item withProfileSummary cap,
  //    run KgEmbeddingWorker with real qwen3-embedding:0.6b (1024d), and verify synonym vector recall!
  const targetPersonalClaimId = "clm_pb07_vec_target";
  const personalSeedStatements = [
    {
      id: targetPersonalClaimId,
      kind: "decision",
      statement: "沧澜系统的代码冻结窗口定在本周五晚八点整执行。",
    },
    { id: "clm_pb07_vec_filler_1", kind: "preference", statement: "周报排版一律采用三段式摘要与风险表格。" },
    { id: "clm_pb07_vec_filler_2", kind: "goal", statement: "二季度把新成员入职文档压缩到三十页以内。" },
    { id: "clm_pb07_vec_filler_3", kind: "todo", statement: "整理华南区渠道伙伴的年度合同归档编号。" },
    { id: "clm_pb07_vec_filler_4", kind: "preference", statement: "晨会控制在十五分钟内结束，不展开技术细节。" },
    { id: "clm_pb07_vec_filler_5", kind: "goal", statement: "建立移动端离线缓存容量告警的月度巡检表。" },
  ];

  for (let i = 0; i < personalSeedStatements.length; i++) {
    const item = personalSeedStatements[i];
    const msgId = `msg_pb07_seed_${i + 1}`;
    await db.withTenant(toOrgId(orgId), async (s) => {
      await s.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
      await s.query(
        `INSERT INTO chat_messages (id, org_id, thread_id, author_kind, author_id, body, created_at)
         VALUES ($1, $2, $3, 'human', $4, $5, now() + make_interval(secs => $6))`,
        [msgId, orgId, extractThreadId, userId, item.statement, i + 1],
      );
    });
    const out = await applyOntologyBatch(ontologyStore, toOrgId(orgId), userId, {
      actionId: `act_pb07_seed_${i + 1}`,
      scope: { kind: "personal", id: userId },
      actor: { kind: "human", id: userId },
      actionType: "seed_pb07_personal",
      sourceRef: msgId,
      pipelineVersion: "pb07-verify@1",
      objects:
        i === 0
          ? [{ id: "obj_pb07_canglan", objectKind: "product", name: "沧澜系统", aliases: ["后台软件"] }]
          : [],
      claims: [
        {
          id: item.id,
          claimKind: item.kind,
          statement: item.statement,
          status: "accepted",
          confidence: 0.95,
          evidence: [{ messageId: msgId, stance: "supporting", excerpt: item.statement }],
        },
      ],
      edges: [],
    });
    assert.equal(out.outcome, "accepted");
  }

  // Drain kg_embedding_outbox via real KgEmbeddingWorker -> LocalOllamaEmbeddingClient -> qwen3-embedding:0.6b
  let embedRounds = 0;
  while (embedRounds < 10) {
    embedRounds += 1;
    const tick = await embeddingWorker.runOnce();
    assert.equal(tick?.providerUnavailable ?? false, false, `本地嵌入服务不应不可用: ${JSON.stringify(tick)}`);
    assert.equal(tick?.failed ?? 0, 0, `本地嵌入写库不应有失败项: ${JSON.stringify(tick)}`);
    if (!tick || tick.processed === 0) break;
  }

  const embStats = await db.withTenant(toOrgId(orgId), async (s) => {
    await s.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
    const r = await s.query(
      `SELECT count(*)::int AS cnt,
              min(vector_dims(oe.embedding))::int AS min_dims,
              max(vector_dims(oe.embedding))::int AS max_dims
         FROM object_embeddings oe
         JOIN claims c ON c.org_id = oe.org_id AND c.id = oe.target_id
        WHERE oe.org_id = $1 AND oe.target_kind = 'claim' AND c.scope_kind = 'personal' AND c.scope_id = $2`,
      [orgId, userId],
    );
    return r.rows[0];
  });
  assert.equal(embStats.cnt >= 6, true, `期望至少 6 条个人记忆完成向量入库，实际 ${embStats.cnt}`);
  assert.equal(embStats.min_dims, 1024);
  assert.equal(embStats.max_dims, 1024);

  const overviewIndexed = await fetch(`${apiBase}/knowledge-graph/me/overview`, { headers: authHeaders }).then((r) => r.json());
  assert.equal(overviewIndexed.pipelineStatus?.vector?.indexedClaims >= 6, true);
  assert.equal(overviewIndexed.pipelineStatus?.vector?.pendingOutbox, 0);

  // Open a brand-new personal thread and test pure synonym query with 0 CJK bigram overlap with target statement
  const recallThreadRes = await fetch(`${apiBase}/chat/threads/mutate`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      op: "create",
      projectId: null,
      threadId: null,
      groupId: null,
      title: "PB07 跨会话纯同义向量召回",
      visibilityScope: "private",
      expectedVersion: null,
      reason: null,
    }),
  }).then((r) => r.json());
  const recallThreadId = recallThreadRes.threadId ?? recallThreadRes.id;

  const recallPort = new PgKnowledgeRecall(db, embeddingsPort, true);
  const recallLogs = [];
  const synonymQuery = "哪套后台软件的发版封板时刻安排在礼拜五夜间？";
  const recallResult = await recallThreadKnowledge(
    recallPort,
    {
      orgId: toOrgId(orgId),
      userId,
      threadId: recallThreadId,
      query: synonymQuery,
      personalThread: true,
      accounting: {
        orgId,
        runId: "run-pb07-vec",
        attemptId: "run-pb07-vec:0",
        leaseEpoch: 1,
      },
    },
    (msg, detail) => recallLogs.push({ msg, detail }),
  );

  const targetHit = recallResult.items.find((it) => it.claim.id === targetPersonalClaimId);
  assert.ok(
    targetHit,
    `期望 >5 条个人记忆下同义问法命中目标 ${targetPersonalClaimId}，实际召回: ${JSON.stringify(recallResult.items.map((x) => ({ id: x.claim.id, channels: x.channels, statement: x.claim.statement })))}`,
  );
  assert.equal(
    targetHit.channels.includes("vector"),
    true,
    `目标记忆必须经由 1024 维 vector 通道命中，实际 channels=${JSON.stringify(targetHit.channels)}`,
  );
  assert.equal(
    targetHit.channels.includes("fts"),
    false,
    `同义查询与目标记忆零二字组重合，不应走 fts 字面命中，实际 channels=${JSON.stringify(targetHit.channels)}`,
  );
  assert.deepEqual(
    recallResult.degraded ?? [],
    ["graph"],
    `向量就绪、PGlite 无 AGE 时仅 graph 应列为降级通道，实际: ${JSON.stringify(recallResult.degraded)}`,
  );

  // 7. Closed org extraction switch enforcement (never bypassed)
  const disableRes = await fetch(`${apiBase}/knowledge-graph/extraction-setting`, {
    method: "PUT",
    headers: authHeaders,
    body: JSON.stringify({ enabled: false }),
  });
  assert.equal(disableRes.status, 200);

  const overviewDisabled = await fetch(`${apiBase}/knowledge-graph/me/overview`, { headers: authHeaders }).then((r) => r.json());
  assert.equal(overviewDisabled.pipelineStatus?.extraction?.orgEnabled, false);
  assert.equal(overviewDisabled.pipelineStatus?.extraction?.active, false);

  const disabledMsgId = "msg_pb07_disabled_001";
  await db.withTenant(toOrgId(orgId), async (s) => {
    await s.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
    await s.query(
      `INSERT INTO chat_messages (id, org_id, thread_id, author_kind, author_id, body, created_at)
       VALUES ($1, $2, $3, 'human', $4, $5, now() + interval '30 seconds')`,
      [disabledMsgId, orgId, extractThreadId, userId, "我们决定下周三下午启动杉木二期安全审计。"],
    );
  });
  await extractionWorker.runOnce();
  const disabledClaims = await db.withTenant(toOrgId(orgId), async (s) => {
    const r = await s.query(
      "SELECT count(*)::int AS n FROM claim_message_evidence WHERE org_id = $1 AND message_id = $2",
      [orgId, disabledMsgId],
    );
    return r.rows[0].n;
  });
  assert.equal(disabledClaims, 0, "关闭组织抽取开关后新消息不得被绕过抽取");

  const nonLoopbackSockets = inspectNonLoopbackSockets([process.pid, ollamaProc.pid]);
  assert.deepEqual(nonLoopbackSockets, [], `检测到非回环套接字: ${JSON.stringify(nonLoopbackSockets)}`);

  const outputDir = resolve(
    values.output ?? join(ROOT, "evidence", "personal-brain", "pb07-local-memory-pipeline"),
  );
  await mkdir(outputDir, { recursive: true });
  const report = {
    pbItem: "PB07",
    issueRef: "#8937",
    startedAt,
    completedAt: new Date().toISOString(),
    offlineEnforcement: {
      mechanism: "macOS sandbox-exec (deny network-outbound (remote ip)) + allow localhost:*",
      preflightChecks,
      nonLoopbackSockets,
    },
    models: {
      chatModel,
      embeddingModel: "qwen3-embedding:0.6b",
      embeddingVersion: "local-1",
      embeddingDims: 1024,
    },
    embeddingRegistration: {
      registeredModels,
      hnswIndexes: hnswIndexes.map((r) => r.indexname),
      doubleOwnerSeedIdempotent: true,
    },
    pipelineStatusInitial: overviewInitial.pipelineStatus,
    extractionVerification: {
      firstRunDurationMs: extractionFirstDurationMs,
      humanExtractedCount: humanSessionClaims.length,
      sampleExtractedStatements: humanSessionClaims.map((c) => ({
        kind: c.claim_kind,
        status: c.status,
        createdBy: c.created_by,
        statement: c.statement,
        excerpt: c.excerpt,
      })),
      agentCommitmentClaimsCount: agentCommitmentClaims.length,
      threePassIdempotent: {
        claimsAfterPass1: snapAfterRun1.claims.length,
        claimsAfterPass3: snapAfterRun3.claims.length,
        objectsAfterPass1: snapAfterRun1.objectCount,
        objectsAfterPass3: snapAfterRun3.objectCount,
        edgesAfterPass1: snapAfterRun1.edgeCount,
        edgesAfterPass3: snapAfterRun3.edgeCount,
      },
    },
    vectorRecallVerification: {
      personalClaimsEmbedded: embStats.cnt,
      minDims: embStats.min_dims,
      maxDims: embStats.max_dims,
      pendingOutboxAfterDrain: overviewIndexed.pipelineStatus?.vector?.pendingOutbox,
      synonymQuery,
      targetClaimId: targetPersonalClaimId,
      targetStatement: personalSeedStatements[0].statement,
      matchedChannels: targetHit.channels,
      matchedScore: targetHit.score,
      degradedChannels: recallResult.degraded ?? [],
    },
    switchEnforcementVerification: {
      orgEnabledAfterDisable: overviewDisabled.pipelineStatus?.extraction?.orgEnabled,
      activeAfterDisable: overviewDisabled.pipelineStatus?.extraction?.active,
      extractedClaimsWhileDisabled: disabledClaims,
    },
  };

  const reportPath = join(outputDir, "report.json");
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(`[PB07] 本地模型接入记忆处理链断网真机验收通过 -> ${reportPath}`);
} finally {
  if (nestApp) {
    try { await nestApp.close(); } catch {}
  }
  if (pgHandle) {
    try { await pgHandle.stop(); } catch {}
  }
  await stopChild(ollamaProc);
  await rm(tempRoot, { recursive: true, force: true });
}
