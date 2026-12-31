#!/usr/bin/env node
/**
 * PB09 —— 让本人用一句话维护个人档案真机断网 + 冷重启验收脚本（Refs #8942）。
 *
 * 在 macOS `sandbox-exec` 内核级禁非回环 IP 出站（仅放行 localhost:* 与 Unix 域套接字）环境下，
 * 使用真实 PGlite + 真实 `runMigrations` / `runOwnerSeeds` + 真实 NestJS API + 本机 Ollama
 * （`qwen3.5:4b-mlx` + `qwen3-embedding:0.6b`）端到端核验：
 *   1. I-PB-5：引用他人引号内的「我…」与假设条件句（「假如我是…，我的目标是…」）不会产出任何本人第一人称自述结论，
 *      也不会自动复制进个人空间或变成 `accepted`；
 *   2. GAP-PB04-02 + 原话摘录下发：本人表达目标、偏好与第一人称约束后，`getMessageExtraction` 下发原话 `excerpt`
 *      与 `personalCopyClaimId`，个人约束同步进入个人空间（`AboutMe` 的 `identity` 分组），`getClaimSources` 可回溯原话；
 *   3. D-PB-04 / I-PB-6：同一条人类消息共同抽出的 `decision` 与支撑原因 `fact` 自动建立 `supported_by` 边，
 *      成对复制进个人空间；
 *   4. 一键确认与一句话纠正：`revisePersonalClaim` 确认/改写后生成 `accepted` 新条目、旧条目转 `superseded`（进入 `replaced`），
 *      新条目继续保留原对话 `excerpt` 来源；
 *   5. 完整关闭 NestJS 与 PGlite 并基于同一 `pgDataDir` 冷重启后，在全新个人会话中跑 `recallThreadKnowledge`：
 *      - 提问个人目标时只召回改写后的新说法，旧说法 0 召回；
 *      - 提问决定时（与原因子句零字面重合），决定与同源支撑原因 `fact` 一并联合召回（I-PB-6）；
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
    console.error("PB09 离线沙箱探针当前仅支持 macOS (sandbox-exec)。");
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
const tempRoot = await mkdtemp(join(tmpdir(), "wsx-pb09-verify-"));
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
const contracts = await import(pathToFileURL(join(ROOT, "packages", "contracts", "src", "index.ts")).href);

let ollamaProc = null;
let pgHandle = null;
let nestApp = null;

try {
  // 1. 启动隔离的本机离线 Ollama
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
  assert.equal(
    presentModels.some((n) => n.startsWith("qwen3-embedding:0.6b")),
    true,
    `本机模型库缺少 qwen3-embedding:0.6b: ${presentModels.join(", ")}`,
  );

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

  // 2. Owner 阶段：PGlite 迁移 + runOwnerSeeds（含本地 1024 维 embedding 模型登记）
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

  // 3. App 阶段（第 1 进程生命周期）：以 app_rw 打开 PGlite 并启动真实 NestJS API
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
    assert.equal(r.status, 200, `本地登录失败: HTTP ${r.status}`);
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
  const embeddingWorker1 = nestApp.get(KgEmbeddingWorker);
  extractionWorker1.onModuleDestroy();
  embeddingWorker1.onModuleDestroy();

  const threadGuardRes = await fetch(`${apiBase1}/chat/threads/mutate`, {
    method: "POST",
    headers: authHeaders1,
    body: JSON.stringify({
      op: "create",
      projectId: null,
      threadId: null,
      groupId: null,
      title: "PB09 转述与假设反证会话",
      visibilityScope: "private",
      expectedVersion: null,
      reason: null,
    }),
  }).then((r) => r.json());
  const threadGuardId = threadGuardRes.threadId ?? threadGuardRes.id;
  assert.ok(threadGuardId, `创建反证个人线程失败: ${JSON.stringify(threadGuardRes)}`);

  const threadARes = await fetch(`${apiBase1}/chat/threads/mutate`, {
    method: "POST",
    headers: authHeaders1,
    body: JSON.stringify({
      op: "create",
      projectId: null,
      threadId: null,
      groupId: null,
      title: "PB09 个人档案维护与决定原因验证",
      visibilityScope: "private",
      expectedVersion: null,
      reason: null,
    }),
  }).then((r) => r.json());
  const threadAId = threadARes.threadId ?? threadARes.id;
  assert.ok(threadAId, `创建个人线程失败: ${JSON.stringify(threadARes)}`);

  // 4. I-PB-5：发送转述他人引号内的「我」与假设条件句（同处 threadGuardId 以同时验证跨轮次历史上下文不误抄）
  const quotedMsgId = "msg_pb09_quoted_001";
  const hypoMsgId = "msg_pb09_hypo_001";
  const quotedText = "客户王总在电话里说：“我的目标是月底结项，我每周三下午都有预算会，我更喜欢当面沟通。”";
  const hypoText = "假如我是财务负责人，我的目标是先把差旅预算砍半，假设我每周只有周末有空。";

  await db1.withTenant(toOrgId(orgId), async (s) => {
    await s.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
    await s.query(
      `INSERT INTO chat_messages (id, org_id, thread_id, author_kind, author_id, body, created_at)
       VALUES ($1, $2, $3, 'human', $4, $5, now() - interval '20 seconds'),
              ($6, $2, $3, 'human', $4, $7, now() - interval '18 seconds')`,
      [quotedMsgId, orgId, threadGuardId, userId, quotedText, hypoMsgId, hypoText],
    );
  });

  const guardTick = await extractionWorker1.runOnce();
  assert.equal(guardTick?.failed ?? 0, 0, `转述/假设抽取批次不应失败: ${JSON.stringify(guardTick)}`);

  const guardAudit = await db1.withTenant(toOrgId(orgId), async (s) => {
    await s.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
    const sessionRes = await s.query(
      `SELECT c.id, c.claim_kind, c.statement, c.status, e.message_id
         FROM claims c
         JOIN claim_message_evidence e ON e.org_id = c.org_id AND e.claim_id = c.id
        WHERE c.org_id = $1 AND e.message_id IN ($2, $3)`,
      [orgId, quotedMsgId, hypoMsgId],
    );
    const personalRes = await s.query(
      `SELECT id, claim_kind, statement, status FROM claims WHERE org_id = $1 AND scope_kind = 'personal' AND scope_id = $2`,
      [orgId, userId],
    );
    return { sessionClaims: sessionRes.rows, personalClaims: personalRes.rows };
  });

  const leakedFirstPersonSession = guardAudit.sessionClaims.filter((c) => /^我(?!们)/.test(c.statement.trim()));
  assert.equal(
    leakedFirstPersonSession.length,
    0,
    `I-PB-5 违反：他人引号或假设句产出了第一人称本人结论: ${JSON.stringify(leakedFirstPersonSession)}`,
  );
  assert.equal(
    guardAudit.personalClaims.length,
    0,
    `I-PB-5 违反：他人引号或假设句被自动复制进了个人档案: ${JSON.stringify(guardAudit.personalClaims)}`,
  );

  // 5. 本人用单句维护目标、单句维护偏好、单句维护个人约束 + 带独立原因事实的决定（测试 GAP-PB04-02、原话下发与 D-PB-04 supported_by）
  const goalMsgId = "msg_pb09_goal_001";
  const prefMsgId = "msg_pb09_pref_001";
  const profileMsgId = "msg_pb09_profile_001";
  const decisionMsgId = "msg_pb09_decision_001";
  const goalText = "我的目标是本季度把新成员上手时间缩短到三天以内。";
  const prefText = "我更喜欢先看结论再看细节。";
  const profileText = "我是华东交付组负责人，我不能在对外周报里提内部代号。";
  const decisionText = "我们决定把星河项目的客户验收改到周四15:00到16:00。原因是凌云网关周四上午有断网演练。";

  await db1.withTenant(toOrgId(orgId), async (s) => {
    await s.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
    await s.query(
      `INSERT INTO chat_messages (id, org_id, thread_id, author_kind, author_id, body, created_at)
       VALUES ($1, $2, $3, 'human', $4, $5, now() - interval '14 seconds'),
              ($6, $2, $3, 'human', $4, $7, now() - interval '12 seconds'),
              ($8, $2, $3, 'human', $4, $9, now() - interval '10 seconds'),
              ($10, $2, $3, 'human', $4, $11, now() - interval '8 seconds')`,
      [goalMsgId, orgId, threadAId, userId, goalText, prefMsgId, prefText, profileMsgId, profileText, decisionMsgId, decisionText],
    );
  });

  const profileTick = await extractionWorker1.runOnce();
  assert.equal(profileTick?.failed ?? 0, 0, `档案与决定抽取不应失败: ${JSON.stringify(profileTick)}`);

  const goalExtraction = await fetch(
    `${apiBase1}/knowledge-graph/threads/${threadAId}/messages/${goalMsgId}/extraction`,
    { headers: authHeaders1 },
  ).then(async (r) => {
    assert.equal(r.status, 200);
    return r.json();
  });
  assert.equal(goalExtraction.status, "written");
  assert.equal(goalExtraction.claims.length >= 1, true, `一句话目标消息应抽出目标: ${JSON.stringify(goalExtraction)}`);
  assert.equal(
    goalExtraction.claims.every((c) => typeof c.excerpt === "string" && c.excerpt.length > 0 && c.triState === "pending"),
    true,
    `目标消息 getMessageExtraction 应下发非空原话 excerpt 且初始为 pending: ${JSON.stringify(goalExtraction.claims)}`,
  );

  const prefExtraction = await fetch(
    `${apiBase1}/knowledge-graph/threads/${threadAId}/messages/${prefMsgId}/extraction`,
    { headers: authHeaders1 },
  ).then(async (r) => {
    assert.equal(r.status, 200);
    return r.json();
  });
  assert.equal(prefExtraction.status, "written");
  assert.equal(prefExtraction.claims.length >= 1, true, `一句话偏好消息应抽出偏好: ${JSON.stringify(prefExtraction)}`);

  const profileExtraction = await fetch(
    `${apiBase1}/knowledge-graph/threads/${threadAId}/messages/${profileMsgId}/extraction`,
    { headers: authHeaders1 },
  ).then(async (r) => {
    assert.equal(r.status, 200);
    return r.json();
  });
  assert.equal(profileExtraction.status, "written");
  assert.equal(profileExtraction.claims.length >= 1, true, `一句话约束消息应抽出约束: ${JSON.stringify(profileExtraction)}`);
  assert.equal(
    profileExtraction.claims.every((c) => typeof c.excerpt === "string" && c.excerpt.length > 0 && c.triState === "pending"),
    true,
    `getMessageExtraction 应下发非空原话 excerpt 且初始为 pending: ${JSON.stringify(profileExtraction.claims)}`,
  );

  const decisionExtraction = await fetch(
    `${apiBase1}/knowledge-graph/threads/${threadAId}/messages/${decisionMsgId}/extraction`,
    { headers: authHeaders1 },
  ).then(async (r) => {
    assert.equal(r.status, 200);
    return r.json();
  });
  assert.equal(decisionExtraction.status, "written");
  const extractedDec = decisionExtraction.claims.find((c) => c.kind === "decision");
  const extractedReasonFact = decisionExtraction.claims.find((c) => c.kind === "fact");
  assert.ok(
    extractedDec && extractedReasonFact,
    `真实模型应从决定消息同时抽出 decision 与支撑原因 fact: ${JSON.stringify(decisionExtraction.claims)}`,
  );
  assert.ok(extractedDec.personalCopyClaimId, "decision 应自动复制入个人空间");
  assert.ok(extractedReasonFact.personalCopyClaimId, "D-PB-04：同消息共抽出的支撑原因 fact 应随 decision 一并复制入个人空间");

  // 核验 chat_session 层已建立 decision --supported_by--> fact 边
  const supportedByCount = await db1.withTenant(toOrgId(orgId), async (s) => {
    await s.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
    const r = await s.query(
      `SELECT count(*)::int AS n
         FROM ontology_edges
        WHERE org_id = $1 AND scope_kind = 'chat_session' AND scope_id = $2
          AND src_kind = 'claim' AND src_id = $3
          AND dst_kind = 'claim' AND dst_id = $4
          AND relation = 'supported_by' AND status = 'active'`,
      [orgId, threadAId, extractedDec.claimId, extractedReasonFact.claimId],
    );
    return r.rows[0].n;
  });
  assert.equal(supportedByCount, 1, "同消息抽出的 decision 与 fact 之间必须建立 supported_by 边");

  // 6. 读取个人空间：验证目标/偏好/约束（identity）均已进入个人档案且未自动标 accepted
  const personalBefore = await fetch(`${apiBase1}/knowledge-graph/personal`, {
    headers: authHeaders1,
  }).then((r) => r.json());
  assert.equal(
    personalBefore.claims.every((c) => c.status === "proposed" && c.triState === "pending"),
    true,
    "未经本人确认的自动复制条目必须全部保持 proposed / pending",
  );

  const personalGoal = personalBefore.claims.find((c) => c.kind === "goal");
  const personalConstraint =
    personalBefore.claims.find(
      (c) => contracts.knowledgeGraph.kgProfileSection(c.kind, c.statement) === "identity",
    ) ??
    personalBefore.claims.find(
      (c) =>
        ["identity", "preferences"].includes(contracts.knowledgeGraph.kgProfileSection(c.kind, c.statement) ?? "") &&
        c.statement.includes("不能"),
    );
  assert.ok(personalGoal, `个人空间应有目标条目: ${JSON.stringify(personalBefore.claims)}`);
  assert.ok(personalConstraint, `个人空间应有第一人称个人约束条目（identity 分组）: ${JSON.stringify(personalBefore.claims)}`);

  // 验证查看原话（getClaimSources）
  const constraintSources = await fetch(
    `${apiBase1}/knowledge-graph/claims/${personalConstraint.id}/sources`,
    { headers: authHeaders1 },
  ).then(async (r) => {
    assert.equal(r.status, 200);
    return r.json();
  });
  assert.equal(
    constraintSources.evidence.some((e) => e.excerpt && e.excerpt.length > 0),
    true,
    "个人约束条目必须能回溯原对话摘录",
  );

  // 一键确认个人约束（statement 不变 -> 生成 accepted 新条目、旧条目转 superseded）
  const confirmRes = await fetch(
    `${apiBase1}/knowledge-graph/personal/claims/${personalConstraint.id}/revise`,
    {
      method: "POST",
      headers: authHeaders1,
      body: JSON.stringify({ statement: personalConstraint.statement }),
    },
  ).then(async (r) => {
    assert.equal(r.status, 200);
    return r.json();
  });
  assert.ok(confirmRes.claimId);

  // 一句话纠正个人目标（产生新说法并取代旧说法，同时保留原对话 excerpt）
  const oldGoalStatement = personalGoal.statement;
  const revisedGoalStatement = "我的目标是本季度把新成员上手时间缩短到两天以内并配齐离线手册";
  const reviseGoalRes = await fetch(
    `${apiBase1}/knowledge-graph/personal/claims/${personalGoal.id}/revise`,
    {
      method: "POST",
      headers: authHeaders1,
      body: JSON.stringify({ statement: revisedGoalStatement }),
    },
  ).then(async (r) => {
    assert.equal(r.status, 200);
    return r.json();
  });
  const revisedGoalClaimId = reviseGoalRes.claimId;
  assert.ok(revisedGoalClaimId && revisedGoalClaimId !== personalGoal.id);

  // 同步改写会话层对应目标（与聊天反馈条 ExtractionFeedbackChip 行为一致）
  const sessionGoalItem = goalExtraction.claims.find((c) => c.kind === "goal") ?? profileExtraction.claims.find((c) => c.kind === "goal");
  if (sessionGoalItem) {
    const tk = await fetch(`${apiBase1}/knowledge-graph/threads/${threadAId}`, {
      headers: authHeaders1,
    }).then((r) => r.json());
    const actRes = await fetch(`${apiBase1}/knowledge-graph/threads/${threadAId}/actions`, {
      method: "POST",
      headers: authHeaders1,
      body: JSON.stringify({
        basedOnRevision: tk.revision,
        action: {
          type: "reviseClaim",
          claimId: sessionGoalItem.claimId,
          statement: revisedGoalStatement,
        },
      }),
    });
    assert.equal(actRes.status, 200);
  }

  const personalAfterRevise = await fetch(`${apiBase1}/knowledge-graph/personal`, {
    headers: authHeaders1,
  }).then((r) => r.json());
  const liveStatements = personalAfterRevise.claims.map((c) => c.statement);
  assert.equal(liveStatements.includes(revisedGoalStatement), true, "改写后的新目标必须在活记忆列表中");
  assert.equal(liveStatements.includes(oldGoalStatement), false, "被取代的旧目标不得仍留在活记忆列表中");
  assert.equal(
    personalAfterRevise.replaced.some(
      (r) => r.replaces?.statement === oldGoalStatement && r.byClaimId === revisedGoalClaimId,
    ),
    true,
    `旧目标必须进入 replaced 列表并指向新目标，实际: ${JSON.stringify(personalAfterRevise.replaced)}`,
  );
  const confirmedConstraint = personalAfterRevise.claims.find((c) => c.id === confirmRes.claimId);
  assert.equal(confirmedConstraint?.status, "accepted");
  assert.equal(confirmedConstraint?.triState, "confirmed");

  const revisedGoalSources = await fetch(
    `${apiBase1}/knowledge-graph/claims/${revisedGoalClaimId}/sources`,
    { headers: authHeaders1 },
  ).then(async (r) => {
    assert.equal(r.status, 200);
    return r.json();
  });
  assert.equal(
    revisedGoalSources.evidence.some((e) => e.excerpt && e.excerpt.length > 0),
    true,
    "一句话纠正后的新目标必须继续保留原话摘录来源",
  );

  // 7. 完整关闭第 1 个 NestJS 进程实例与 PGlite，并基于同一 pgDataDir 执行真实冷重启！
  await nestApp.close();
  nestApp = null;
  await pgHandle.stop();
  pgHandle = null;

  const cfgRestart = {
    ...cfg,
    ports: {
      ...cfg.ports,
      api: apiPort2,
    },
  };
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
  }).then(async (r) => {
    assert.equal(r.status, 200);
    return r.json();
  });
  const authHeaders2 = {
    authorization: `Bearer ${login2.sessionToken}`,
    "content-type": "application/json",
  };

  const db2 = nestApp.get(DATABASE_PORT);
  const extractionWorker2 = nestApp.get(KgExtractionWorker);
  const embeddingWorker2 = nestApp.get(KgEmbeddingWorker);
  extractionWorker2.onModuleDestroy();
  embeddingWorker2.onModuleDestroy();
  const embeddingsPort2 = nestApp.get(EMBEDDING_PORT);

  // 新建一个全新的个人对话线程，验证冷重启后的跨会话召回
  const threadBRes = await fetch(`${apiBase2}/chat/threads/mutate`, {
    method: "POST",
    headers: authHeaders2,
    body: JSON.stringify({
      op: "create",
      projectId: null,
      threadId: null,
      groupId: null,
      title: "PB09 冷重启后全新个人对话召回核验",
      visibilityScope: "private",
      expectedVersion: null,
      reason: null,
    }),
  }).then((r) => r.json());
  const threadBId = threadBRes.threadId ?? threadBRes.id;
  assert.ok(threadBId);

  const recallPort2 = new PgKnowledgeRecall(db2, embeddingsPort2 ?? null, false);

  // 7a. 提问目标：冷重启后新会话只召回新说法，旧说法 0 命中
  const goalRecall = await recallThreadKnowledge(
    recallPort2,
    {
      orgId: toOrgId(orgId),
      userId,
      threadId: threadBId,
      query: "本季度我的目标是什么？",
      personalThread: true,
      accounting: {
        orgId,
        runId: "run-pb09-goal-recall",
        attemptId: "run-pb09-goal-recall:0",
        leaseEpoch: 1,
      },
    },
    () => {},
  );
  const goalRecalledStatements = goalRecall.items.map((x) => x.claim.statement);
  assert.equal(
    goalRecalledStatements.includes(revisedGoalStatement),
    true,
    `冷重启后新会话必须召回改写后的新目标，实际: ${JSON.stringify(goalRecalledStatements)}`,
  );
  assert.equal(
    goalRecalledStatements.includes(oldGoalStatement),
    false,
    `冷重启后新会话严禁再召回已被取代的旧目标，实际: ${JSON.stringify(goalRecalledStatements)}`,
  );

  // 7b. 提问决定（与「凌云网关 / 断网演练」零字面重合）：冷重启后新会话联合召回决定与同源支撑原因 fact（I-PB-6）
  const decisionRecall = await recallThreadKnowledge(
    recallPort2,
    {
      orgId: toOrgId(orgId),
      userId,
      threadId: threadBId,
      query: "星河项目的客户验收改到什么时候了？",
      personalThread: true,
      accounting: {
        orgId,
        runId: "run-pb09-dec-recall",
        attemptId: "run-pb09-dec-recall:0",
        leaseEpoch: 1,
      },
    },
    () => {},
  );
  const decisionRecalledIds = decisionRecall.items.map((x) => x.claim.id);
  assert.equal(
    decisionRecalledIds.includes(extractedDec.personalCopyClaimId),
    true,
    `冷重启后新会话必须召回决定 ${extractedDec.personalCopyClaimId}，实际: ${JSON.stringify(decisionRecall.items.map((i) => i.claim))}`,
  );
  assert.equal(
    decisionRecalledIds.includes(extractedReasonFact.personalCopyClaimId),
    true,
    `I-PB-6：冷重启后新会话提问决定时，必须连带召回同源支撑原因 fact ${extractedReasonFact.personalCopyClaimId}，实际: ${JSON.stringify(decisionRecall.items.map((i) => i.claim))}`,
  );

  const nonLoopbackSockets = inspectNonLoopbackSockets([process.pid, ollamaProc.pid]);
  assert.deepEqual(nonLoopbackSockets, [], `检测到非回环套接字: ${JSON.stringify(nonLoopbackSockets)}`);

  const outputDir = resolve(
    values.output ?? join(ROOT, "evidence", "personal-brain", "pb09-personal-profile"),
  );
  await mkdir(outputDir, { recursive: true });
  const report = {
    pbItem: "PB09",
    issueRef: "#8942",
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
      embeddingDims: 1024,
    },
    quotedAndHypotheticalGuard: {
      quotedInput: quotedText,
      hypotheticalInput: hypoText,
      leakedFirstPersonSessionClaims: leakedFirstPersonSession.length,
      autoCopiedPersonalClaims: guardAudit.personalClaims.length,
      nonSelfSessionClaimsPreserved: guardAudit.sessionClaims.map((c) => ({
        kind: c.claim_kind,
        status: c.status,
        statement: c.statement,
      })),
    },
    profileAndExcerptVerification: {
      goalInput: goalText,
      preferenceInput: prefText,
      profileInput: profileText,
      extractedClaimsWithExcerpts: [...goalExtraction.claims, ...prefExtraction.claims, ...profileExtraction.claims].map((c) => ({
        kind: c.kind,
        triState: c.triState,
        hasPersonalCopy: Boolean(c.personalCopyClaimId),
        statement: c.statement,
        excerpt: c.excerpt,
      })),
      confirmedConstraintId: confirmRes.claimId,
      confirmedConstraintStatement: confirmedConstraint?.statement,
      confirmedConstraintStatus: confirmedConstraint?.status,
      oldGoalStatement,
      revisedGoalClaimId,
      revisedGoalStatement,
      preservedExcerptCountAfterRevise: revisedGoalSources.evidence.filter((e) => e.excerpt?.length > 0).length,
    },
    decisionSupportedByFactVerification: {
      decisionInput: decisionText,
      sessionDecisionClaimId: extractedDec.claimId,
      sessionReasonFactClaimId: extractedReasonFact.claimId,
      supportedByEdgeCreated: supportedByCount === 1,
      personalDecisionClaimId: extractedDec.personalCopyClaimId,
      personalReasonFactClaimId: extractedReasonFact.personalCopyClaimId,
    },
    coldRestartRecallVerification: {
      coldRestartedOnSamePgDataDir: true,
      newThreadId: threadBId,
      goalQuery: "本季度我的目标是什么？",
      recalledNewGoal: goalRecalledStatements.includes(revisedGoalStatement),
      recalledSupersededOldGoal: goalRecalledStatements.includes(oldGoalStatement),
      decisionQuery: "星河项目的客户验收改到什么时候了？",
      recalledDecisionWithSupportingReasonFact:
        decisionRecalledIds.includes(extractedDec.personalCopyClaimId) &&
        decisionRecalledIds.includes(extractedReasonFact.personalCopyClaimId),
      recalledItemsOnDecisionQuery: decisionRecall.items.map((x) => ({
        id: x.claim.id,
        kind: x.claim.kind,
        statement: x.claim.statement,
        channels: x.channels,
      })),
    },
  };

  const reportPath = join(outputDir, "report.json");
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(`[PB09] 一句话维护个人档案断网真机 + 冷重启验收通过 -> ${reportPath}`);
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
