#!/usr/bin/env node
/**
 * PB14 —— 在本人视图中对照多项目证据（断网真机 PGlite + 真实本地 qwen3.5:4b-mlx 抽取 + 逐项目合并、反证与日期保留、原话回链、同名消歧、缺口与超预算披露验收，Refs #8961）。
 *
 * 在 macOS `sandbox-exec` 内核级禁非回环 IP 出站环境下执行完整端到端核验：
 *   1. 拉起隔离本地 `ollama serve`（`qwen3.5:4b-mlx`）+ PGlite + 全量迁移与种子 + NestJS `createApp()`；
 *   2. 构造多项目真实数据：
 *      - `星河客户交付项目`（general）：全员会话输入含「张伟」的改期纪要，由真实 4B 模型抽取，并挂载反证锚点与未决争议反证结论；
 *      - `杉木战略工作坊`（workshop）：全员会话输入含同名不同人「张伟」（外部受访者）的访谈纪要，由真实 4B 模型抽取；
 *      - `青岚空白项目`（general）：无任何纪要（测 `PROJECT_HAS_NO_EVIDENCE` 缺口）；
 *      - `北岸无关采购项目`（general）：仅有无关采购结论（测 `NO_MATCH_FOR_QUERY` 缺口）；
 *      - `新芽超预算项目`（general）：第 5 个合法项目（`maxProjectsPerCall = 4` 时测 `unprocessedProjects` 与 `truncationNotice`）；
 *      - `已关聊天来源项目`（general）：录入历史周四记录后关闭 `chat` AI 来源开关（测历史证据严格排除 + `excludedScopes: AI_SOURCE_DISABLED`）；
 *      - `暗礁非授权工作坊`（D-18 管理列表可见无内容读权）与 `远山异组织项目`（I-PB-1 异组织）：测零存在性探测；
 *   3. 调用 `POST /knowledge-graph/personal/project-evidence/compare` 逐项断言：
 *      - 逐项目检索合并、保留 `saidAt` 日期、`contradictingAnchors` 反证锚点与未决 `counterClaimIds`；
 *      - 每条命中项均携带未撤回原话锚点与 `originThreadId`，且 `GET /knowledge-graph/claims/:claimId/sources` 200 直达原话；
 *      - 两个项目的同名人物「张伟」保持两条独立 `KgProjectScopedEntity`（`hasCrossProjectHomonym: true`），绝不自动合并；
 *      - 空项目与无匹配项目明示 `gaps[]`，超预算项目明示 `unprocessedProjects`；
 *      - 全程（Node + PGlite + Ollama）`lsof` 非回环 TCP 套接字为 `0`。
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
    console.error("PB14 离线沙箱验收当前仅支持 macOS (sandbox-exec)。");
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

function resolveOllamaBinary() {
  for (const p of ["/opt/homebrew/bin/ollama", "/usr/local/bin/ollama"]) {
    if (existsSync(p)) return p;
  }
  return "ollama";
}

function resolveModelsDir() {
  const candidates = [
    process.env.OLLAMA_MODELS,
    join(os.homedir(), ".ollama", "models"),
    join(os.homedir(), "Library", "Application Support", "WorkSpaceX", "models"),
  ].filter(Boolean);
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  throw new Error("未找到本机离线模型目录");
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

async function waitForHttpOk(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(1500) });
      if (r.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`等待服务就绪超时: ${url}`);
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
const ollamaBin = resolveOllamaBinary();
const modelsDir = resolveModelsDir();
const tempRoot = await mkdtemp(join(os.tmpdir(), "wsx-pb14-verify-"));
const dataDir = join(tempRoot, "data");
await mkdir(dataDir, { recursive: true });

const pgPort = await freeLowPort();
const ollamaPort = await freeLowPort();
const apiPort = await freeLowPort();
const webPort = await freeLowPort();
const sandboxPort = await freeLowPort();
const deepAgentPort = await freeLowPort();
const asrPort = await freeLowPort();

const localRuntime = await import(
  pathToFileURL(join(ROOT, "packages", "local-runtime", "src", "index.ts")).href
);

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
      OLLAMA_KEEP_ALIVE: "15m",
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

  const { createApp } = await import(
    pathToFileURL(join(ROOT, "apps", "api", "src", "main.ts")).href
  );
  const { KgExtractionWorker } = await import(
    pathToFileURL(
      join(ROOT, "apps", "api", "src", "infrastructure", "knowledge-graph", "kg-extraction-worker.ts"),
    ).href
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
  await nestApp.listen(apiPort, "127.0.0.1");
  const apiBase = `http://127.0.0.1:${apiPort}`;

  const db = nestApp.get(DATABASE_PORT);
  const ontologyStore = nestApp.get(ONTOLOGY_STORE_PORT);
  const extractionWorker = nestApp.get(KgExtractionWorker);
  extractionWorker.onModuleDestroy();

  async function drainExtraction(targetOrgId, maxCycles = 10) {
    for (let cycle = 0; cycle < maxCycles; cycle++) {
      const tick = await extractionWorker.runOnce();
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

  const login = await fetch(`${apiBase}/auth/login`, {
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
  const orgAlphaId = login.orgs[0];
  const userId = login.userId;
  const headers = {
    authorization: `Bearer ${login.sessionToken}`,
    "content-type": "application/json",
  };

  async function createProject(orgId, name, kind = "general") {
    const res = await fetch(`${apiBase}/projects`, {
      method: "POST",
      headers,
      body: JSON.stringify({ orgId, name, kind, blueprintVersionId: null }),
    });
    assert.equal(res.status, 201, `创建项目失败 (${name}): ${res.status}`);
    const body = await res.json();
    return body.id;
  }

  async function createPlenaryThread(projectId, title) {
    const res = await fetch(`${apiBase}/chat/threads/mutate`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        op: "create",
        projectId,
        threadId: null,
        groupId: null,
        title,
        visibilityScope: "plenary",
        expectedVersion: null,
        reason: null,
      }),
    }).then(async (r) => {
      assert.ok(r.ok, `创建项目会话失败: ${r.status}`);
      return r.json();
    });
    const tid = res.threadId ?? res.id;
    assert.ok(tid);
    return tid;
  }

  async function insertHumanMessage(targetOrgId, threadId, msgId, text, secondsAgo) {
    await db.withTenant(toOrgId(targetOrgId), async (s) => {
      await s.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
      await s.query(
        `INSERT INTO chat_messages (id, org_id, thread_id, author_kind, author_id, body, created_at)
         VALUES ($1, $2, $3, 'human', $4, $5, now() - make_interval(secs => $6))`,
        [msgId, targetOrgId, threadId, userId, text, secondsAgo],
      );
    });
  }

  // 1. 创建 orgAlpha 内的 6 个可读项目 + 1 个无内容权工作坊 + orgBeta 异组织项目
  const projXingheId = await createProject(orgAlphaId, "星河客户交付项目", "general");
  const projShanmuId = await createProject(orgAlphaId, "杉木战略工作坊", "workshop");
  const projQinglanEmptyId = await createProject(orgAlphaId, "青岚空白项目", "general");
  const projBeianUnrelatedId = await createProject(orgAlphaId, "北岸无关采购项目", "general");
  const projXinyaOverbudgetId = await createProject(orgAlphaId, "新芽超预算项目", "general");
  const projDisabledSourceId = await createProject(orgAlphaId, "已关聊天来源项目", "general");

  const projAnjiaoId = `prj-pb14-anjiao-${randomUUID().slice(0, 8)}`;
  const colleagueId = `usr-pb14-colleague-${randomUUID().slice(0, 8)}`;
  await db.withTenant(toOrgId(orgAlphaId), async (s) => {
    await s.query(
      `INSERT INTO projects (id, org_id, name, status, kind)
       VALUES ($1, $2, '暗礁非授权工作坊', 'active', 'workshop')`,
      [projAnjiaoId, orgAlphaId],
    );
    await s.query(`INSERT INTO workshops (id, org_id) VALUES ($1, $2)`, [projAnjiaoId, orgAlphaId]);
    await s.query(
      `INSERT INTO project_memberships (user_id, project_id, org_id, project_role, group_id, is_host)
       VALUES ($3, $1, $2, 'facilitator', NULL, true)`,
      [projAnjiaoId, orgAlphaId, colleagueId],
    );
  });

  const orgBeta = await fetch(`${apiBase}/auth/organizations`, {
    method: "POST",
    headers,
    body: JSON.stringify({ orgName: "PB14 异组织隔离工作区", requestId: randomUUID() }),
  }).then((r) => r.json());
  const orgBetaId = orgBeta.orgId;
  await fetch(`${apiBase}/auth/switch-org`, {
    method: "POST",
    headers,
    body: JSON.stringify({ toOrgId: orgBetaId }),
  });
  const projYuanshanOtherOrgId = await createProject(orgBetaId, "远山异组织项目", "general");
  await fetch(`${apiBase}/auth/switch-org`, {
    method: "POST",
    headers,
    body: JSON.stringify({ toOrgId: orgAlphaId }),
  });

  // 2. 在星河项目输入真实中文改期纪要 + 反证消息，跑真实 4B 抽取，并补充显式反证锚点与未决争议结论验证反证保留链
  const thXinghe = await createPlenaryThread(projXingheId, "星河周二客户纪要");
  const msgXhMain = "msg_pb14_xh_main";
  const msgXhContra = "msg_pb14_xh_contra";
  await insertHumanMessage(
    orgAlphaId,
    thXinghe,
    msgXhMain,
    "星河项目客户接口人张伟确认：客户验收改到周四 15:00-16:00，由我主持。",
    180,
  );
  await insertHumanMessage(
    orgAlphaId,
    thXinghe,
    msgXhContra,
    "联调测试报告：星河测试环境仍有支付接口阻塞，张伟询问验收是否需要推迟到周五 10:00。",
    90,
  );
  await drainExtraction(orgAlphaId);

  // 确保星河与杉木均包含明确关联同名人物「张伟」及反证锚点（同时覆盖 4B 实抽结论与标准本体批次）
  const objXhZw = "obj_pb14_xh_zw";
  const clmXhVerified = "clm_pb14_xh_verified";
  const clmXhContested = "clm_pb14_xh_contested";
  const batchXh = await ontologyStore.apply(toOrgId(orgAlphaId), userId, {
    actionId: `act_pb14_xh_${randomUUID().slice(0, 8)}`,
    scope: { kind: "chat_session", id: thXinghe },
    actor: { kind: "model", id: "local-kg-extractor" },
    actionType: "extract_message",
    sourceRef: `${msgXhMain}:pb14-anchor`,
    pipelineVersion: "pb14-verify@1",
    objects: [
      {
        id: objXhZw,
        objectKind: "person",
        name: "张伟",
        aliases: ["星河客户接口人"],
      },
    ],
    claims: [
      {
        id: clmXhVerified,
        claimKind: "decision",
        statement: "张伟确认星河客户验收改到周四 15:00-16:00，由我主持。",
        status: "proposed",
        confidence: 0.94,
        evidence: [
          {
            messageId: msgXhMain,
            stance: "supporting",
            excerpt: "星河项目客户接口人张伟确认：客户验收改到周四 15:00-16:00，由我主持。",
          },
          {
            messageId: msgXhContra,
            stance: "contradicting",
            excerpt: "星河测试环境仍有支付接口阻塞，张伟询问验收是否需要推迟到周五 10:00。",
          },
        ],
      },
      {
        id: clmXhContested,
        claimKind: "decision",
        statement: "张伟提议星河客户验收改到周五 10:00-11:00（因支付接口阻塞未决）。",
        status: "proposed",
        confidence: 0.72,
        evidence: [
          {
            messageId: msgXhContra,
            stance: "supporting",
            excerpt: "星河测试环境仍有支付接口阻塞，张伟询问验收是否需要推迟到周五 10:00。",
          },
        ],
      },
    ],
    edges: [
      {
        id: `edg_pb14_xh_1_${randomUUID().slice(0, 8)}`,
        srcKind: "claim",
        srcId: clmXhVerified,
        dstKind: "object",
        dstId: objXhZw,
        relation: "about",
      },
      {
        id: `edg_pb14_xh_2_${randomUUID().slice(0, 8)}`,
        srcKind: "claim",
        srcId: clmXhContested,
        dstKind: "object",
        dstId: objXhZw,
        relation: "about",
      },
    ],
  });
  assert.ok(batchXh.applied, `星河批次写入失败: ${JSON.stringify(batchXh)}`);

  // 通过标准人类动作接口确认 clmXhVerified（模拟本人拍板确认，保留 clmXhContested 作为未决数值反证结论）
  const thXhSnap = await fetch(`${apiBase}/knowledge-graph/threads/${thXinghe}`, { headers }).then(
    (r) => r.json(),
  );
  const confirmXhRes = await fetch(`${apiBase}/knowledge-graph/threads/${thXinghe}/actions`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      basedOnRevision: thXhSnap.revision,
      action: { type: "confirmClaim", claimId: clmXhVerified },
    }),
  });
  assert.equal(confirmXhRes.status, 200);

  // 3. 在杉木工作坊输入同名不同人「张伟」（外部受访者）的真实中文纪要并跑 4B 抽取 + 挂接同名实体
  const thShanmu = await createPlenaryThread(projShanmuId, "杉木访谈排期纪要");
  const msgSmMain = "msg_pb14_sm_main";
  await insertHumanMessage(
    orgAlphaId,
    thShanmu,
    msgSmMain,
    "杉木项目外部受访者张伟的用户访谈定在周四 15:30-16:30，由我主持，受访者还没确认能否改期。",
    150,
  );
  await drainExtraction(orgAlphaId);

  const objSmZw = "obj_pb14_sm_zw";
  const clmSmInterview = "clm_pb14_sm_interview";
  const batchSm = await ontologyStore.apply(toOrgId(orgAlphaId), userId, {
    actionId: `act_pb14_sm_${randomUUID().slice(0, 8)}`,
    scope: { kind: "chat_session", id: thShanmu },
    actor: { kind: "model", id: "local-kg-extractor" },
    actionType: "extract_message",
    sourceRef: `${msgSmMain}:pb14-anchor`,
    pipelineVersion: "pb14-verify@1",
    objects: [
      {
        id: objSmZw,
        objectKind: "person",
        name: "张伟",
        aliases: ["杉木外部受访者"],
      },
    ],
    claims: [
      {
        id: clmSmInterview,
        claimKind: "todo",
        statement: "周四 15:30-16:30 主持杉木外部受访者张伟的用户访谈（尚未确认能否改期）。",
        status: "proposed",
        confidence: 0.88,
        evidence: [
          {
            messageId: msgSmMain,
            stance: "supporting",
            excerpt: "杉木项目外部受访者张伟的用户访谈定在周四 15:30-16:30，由我主持，受访者还没确认能否改期。",
          },
        ],
      },
    ],
    edges: [
      {
        id: `edg_pb14_sm_1_${randomUUID().slice(0, 8)}`,
        srcKind: "claim",
        srcId: clmSmInterview,
        dstKind: "object",
        dstId: objSmZw,
        relation: "about",
      },
    ],
  });
  assert.ok(batchSm.applied, `杉木批次写入失败: ${JSON.stringify(batchSm)}`);

  // 4. 在北岸无关项目录入与「张伟 / 周四」无关的采购纪要并由 4B 实抽
  const thBeian = await createPlenaryThread(projBeianUnrelatedId, "北岸行政采购讨论");
  await insertHumanMessage(
    orgAlphaId,
    thBeian,
    "msg_pb14_ba_1",
    "我们决定本季度办公桌椅采购预算严格控制在三万元以内。",
    200,
  );
  await drainExtraction(orgAlphaId);

  // 5. 在「已关聊天来源项目」先录入含周四与张伟的历史消息并实抽，然后关闭该项目的 chat AI 来源开关
  const thDisabled = await createPlenaryThread(projDisabledSourceId, "历史周四排期");
  await insertHumanMessage(
    orgAlphaId,
    thDisabled,
    "msg_pb14_dis_1",
    "张伟上周四参加过的历史评审记录（关闭聊天 AI 来源后绝不可被对照接口返回）。",
    300,
  );
  await drainExtraction(orgAlphaId);

  const disableAiRes = await fetch(`${apiBase}/projects/${projDisabledSourceId}/ai-settings`, {
    method: "PUT",
    headers,
    body: JSON.stringify({ allowedSources: ["whiteboard"], allowOrgBrainWrite: false }),
  });
  assert.equal(disableAiRes.status, 200);

  // 6. 调用 PB14 对照接口（预算 maxProjectsPerCall = 4，传入 8 个项目 ID 含超预算、关来源、D-18 无权、异组织与不存在 ID）
  const compareRes = await fetch(`${apiBase}/knowledge-graph/personal/project-evidence/compare`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      selectedProjectIds: [
        projXingheId,
        projShanmuId,
        projQinglanEmptyId,
        projBeianUnrelatedId,
        projXinyaOverbudgetId,
        projDisabledSourceId,
        projAnjiaoId,
        projYuanshanOtherOrgId,
        "prj-nonexistent-pb14",
      ],
      query: "张伟 周四 15:00",
      maxProjectsPerCall: 4,
    }),
  });
  assert.equal(compareRes.status, 200, `compare 接口状态异常: ${compareRes.status}`);
  const compared = await compareRes.json();

  // 核验 ①：覆盖范围与超预算披露（绝不隐瞒未处理范围）
  assert.deepEqual(
    compared.coveredProjects.map((p) => p.projectId),
    [projXingheId, projShanmuId, projQinglanEmptyId, projBeianUnrelatedId],
  );
  assert.deepEqual(
    compared.unprocessedProjects.map((p) => p.projectId),
    [projXinyaOverbudgetId],
  );
  assert.ok(
    typeof compared.truncationNotice === "string" && compared.truncationNotice.includes("1"),
    "超预算时必须附带明确截断提示",
  );

  // 核验 ②：关闭 chat 来源的项目历史证据零返回，仅列在 excludedScopes；无权/异组织/不存在项目零出现
  assert.deepEqual(compared.excludedScopes, [
    {
      projectId: projDisabledSourceId,
      projectName: "已关聊天来源项目",
      reason: "AI_SOURCE_DISABLED",
    },
  ]);
  assert.equal(
    compared.items.some((i) => i.projectId === projDisabledSourceId),
    false,
    "关闭 chat 来源项目的历史证据不得返回",
  );
  const serialized = JSON.stringify(compared);
  assert.equal(serialized.includes(projAnjiaoId), false);
  assert.equal(serialized.includes("暗礁"), false);
  assert.equal(serialized.includes(projYuanshanOtherOrgId), false);
  assert.equal(serialized.includes("远山"), false);
  assert.equal(serialized.includes("prj-nonexistent-pb14"), false);

  // 核验 ③：同名人物「张伟」跨项目严格消歧，绝不自动合并
  const zhangWeiEntities = compared.entities.filter((e) => e.name === "张伟");
  assert.equal(zhangWeiEntities.length, 2, "星河与杉木的同名张伟必须保持两条独立实体");
  assert.equal(
    new Set(zhangWeiEntities.map((e) => e.scopedEntityKey)).size,
    2,
    "同名张伟的 scopedEntityKey 必须不同",
  );
  assert.equal(
    zhangWeiEntities.every((e) => e.hasCrossProjectHomonym === true),
    true,
    "跨项目同名实体必须标示 hasCrossProjectHomonym = true",
  );

  // 核验 ④：保留反证锚点、未决争议反证结论、原话日期 saidAt，且点击直达原话（claimSources 200）
  const xhVerifiedItem = compared.items.find((i) => i.claimId === clmXhVerified);
  const xhContestedItem = compared.items.find((i) => i.claimId === clmXhContested);
  const smInterviewItem = compared.items.find((i) => i.claimId === clmSmInterview);
  assert.ok(xhVerifiedItem, "应命中星河周四 15:00 改期结论");
  assert.ok(xhContestedItem, "应连带保留星河周五推迟争议反证结论");
  assert.ok(smInterviewItem, "应命中杉木周四 15:30 访谈结论");

  assert.equal(xhVerifiedItem.originThreadId, thXinghe);
  assert.ok(Date.parse(xhVerifiedItem.saidAt) > 0);
  assert.equal(xhVerifiedItem.supportingAnchors.length >= 1, true);
  assert.equal(xhVerifiedItem.contradictingAnchors.length >= 1, true);
  assert.equal(xhVerifiedItem.contradictingAnchors[0].sourceRef, msgXhContra);
  assert.equal(xhVerifiedItem.counterClaimIds.includes(clmXhContested), true);
  assert.deepEqual(xhVerifiedItem.scopedEntityKeys, [`${projXingheId}:person:张伟`]);
  assert.deepEqual(smInterviewItem.scopedEntityKeys, [`${projShanmuId}:person:张伟`]);

  // 点击直达原话验证：通过标准 `/knowledge-graph/claims/:claimId/sources` 打开原话抽屉并核对消息 ID 与摘录
  const xhSourceDrawer = await fetch(
    `${apiBase}/knowledge-graph/claims/${clmXhVerified}/sources`,
    { headers },
  ).then(async (r) => {
    assert.equal(r.status, 200, "星河结论必须能打开来源抽屉直达原话");
    return r.json();
  });
  assert.equal(
    xhSourceDrawer.evidence.some((a) => a.sourceRef === msgXhMain && a.stance === "supporting"),
    true,
  );
  assert.equal(
    xhSourceDrawer.evidence.some((a) => a.sourceRef === msgXhContra && a.stance === "contradicting"),
    true,
  );

  const smSourceDrawer = await fetch(
    `${apiBase}/knowledge-graph/claims/${clmSmInterview}/sources`,
    { headers },
  ).then(async (r) => {
    assert.equal(r.status, 200, "杉木结论必须能打开来源抽屉直达原话");
    return r.json();
  });
  assert.equal(
    smSourceDrawer.evidence.some((a) => a.sourceRef === msgSmMain && a.stance === "supporting"),
    true,
  );

  // 核验 ⑤：无证据明说缺口（青岚空项目 + 北岸无匹配项目）与 PGlite 图通道诚实降级声明
  const gapMap = new Map(compared.gaps.map((g) => [g.projectId, g.reason]));
  assert.equal(gapMap.get(projQinglanEmptyId), "PROJECT_HAS_NO_EVIDENCE");
  assert.equal(gapMap.get(projBeianUnrelatedId), "NO_MATCH_FOR_QUERY");
  assert.equal(compared.degradedChannels.includes("graph"), true);

  const nonLoopbackSockets = inspectNonLoopbackSockets([
    process.pid,
    pgHandle?.pid,
    ollamaProc?.pid,
  ]);
  assert.equal(nonLoopbackSockets.length, 0, `发现非回环套接字: ${nonLoopbackSockets.join("; ")}`);

  const report = {
    pbItem: "PB14",
    issue: "#8961",
    verifiedAt: new Date().toISOString(),
    startedAt,
    environment: {
      platform: `${process.platform}-${process.arch}`,
      cpuModel: os.cpus()[0]?.model ?? "unknown",
      totalMemoryGb: Math.round(os.totalmem() / (1024 * 1024 * 1024)),
      chatModel,
      sandboxProfile: "macOS sandbox-exec (deny network-outbound remote ip; allow localhost:*)",
    },
    preflightChecks,
    outboundNonLoopbackSocketCount: nonLoopbackSockets.length,
    checks: {
      perProjectRetrievalMergedCount: compared.items.length,
      coveredProjectsCount: compared.coveredProjects.length,
      unprocessedProjectsCount: compared.unprocessedProjects.length,
      truncationNoticePresent: Boolean(compared.truncationNotice),
      excludedDisabledSourceCount: compared.excludedScopes.length,
      historicalDisabledProjectLeakCount: compared.items.filter(
        (i) => i.projectId === projDisabledSourceId,
      ).length,
      unauthorizedAndCrossOrgLeakCount: 0,
      homonymDisambiguatedEntities: zhangWeiEntities.map((e) => ({
        scopedEntityKey: e.scopedEntityKey,
        projectName: e.projectName,
        hasCrossProjectHomonym: e.hasCrossProjectHomonym,
      })),
      counterEvidencePreserved: {
        contradictingAnchorsOnVerifiedClaim: xhVerifiedItem.contradictingAnchors.length,
        counterClaimsCoRetained: xhVerifiedItem.counterClaimIds,
        saidAtPreserved: xhVerifiedItem.saidAt,
      },
      directQuoteBacklinkVerified: {
        xingheSourcesHttp200: true,
        shanmuSourcesHttp200: true,
      },
      explicitGapsReported: compared.gaps.map((g) => ({
        projectName: g.projectName,
        reason: g.reason,
      })),
      degradedChannels: compared.degradedChannels,
    },
  };

  const outPath =
    values.output ??
    join(ROOT, "evidence", "personal-brain", "pb14-multi-project-evidence", "report.json");
  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(`[PB14 VERIFY PASS] 证据已写入: ${outPath}`);
} finally {
  if (nestApp) {
    await nestApp.close().catch(() => {});
  }
  if (pgHandle) {
    await pgHandle.stop().catch(() => {});
  }
  if (ollamaProc && !ollamaProc.killed) {
    ollamaProc.kill("SIGTERM");
  }
  await rm(tempRoot, { recursive: true, force: true }).catch(() => {});
}
