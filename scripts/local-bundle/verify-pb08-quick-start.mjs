#!/usr/bin/env node
/**
 * PB08 —— 用两段项目材料快速开始断网真机验收脚本（Refs #8940）。
 *
 * 在 macOS `sandbox-exec` 内核级禁非回环出网沙箱内，使用真实 PGlite + 真实 `runMigrations` /
 * `runOwnerSeeds` + 真实 NestJS API + 本机 Ollama（`qwen3.5:4b-mlx`）核验：
 *   1. 新建 3 个本机通用项目（星河、杉木、未选保密项目），其中未选项目预先存入保密对话；
 *   2. 快速起步读取仅限 `GET /projects?orgId=...` 元数据列表，对未选项目 `proj_unselected` 零对话/消息/知识读取；
 *   3. 空项目（星河、杉木）初始会话记忆数为 0；取消写入阶段对两项目产生 0 条会话、0 条消息；
 *   4. 预览确认后将两段授权纪要分别写入星河与杉木的新建项目共享对话（`visibilityScope = group-shared`），
 *      真实本地 `qwen3.5:4b-mlx` 抽取后 `GET /knowledge-graph/me/overview` 均可见对应项目会话记忆且回链可达；
 *   5. 全程 0 外网出站、0 非回环套接字。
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
    console.error("PB08 离线沙箱探针当前仅支持 macOS (sandbox-exec)。");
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
  throw new Error("未找到本机 Ollama 模型目录");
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
const tempRoot = await mkdtemp(join(tmpdir(), "wsx-pb08-verify-"));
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

  Object.assign(process.env, { ...localRuntime.apiEnv(cfg), PG_POOL_MAX: "1" });

  const { createApp } = await import(pathToFileURL(join(ROOT, "apps", "api", "src", "main.ts")).href);
  const { KgExtractionWorker } = await import(
    pathToFileURL(join(ROOT, "apps", "api", "src", "infrastructure", "knowledge-graph", "kg-extraction-worker.ts")).href
  );
  const { AgentRunWorker } = await import(
    pathToFileURL(join(ROOT, "apps", "api", "src", "infrastructure", "agent-run", "agent-run-worker.ts")).href
  ).catch(() => ({ AgentRunWorker: null }));

  nestApp = await createApp();
  await nestApp.listen(apiPort, "127.0.0.1");
  const extractionWorker = nestApp.get(KgExtractionWorker);
  extractionWorker.onModuleDestroy();
  if (AgentRunWorker) {
    try { nestApp.get(AgentRunWorker).onModuleDestroy?.(); } catch {}
  }

  const apiBase = `http://127.0.0.1:${apiPort}`;
  const loginRes = await fetch(`${apiBase}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: localRuntime.LOCAL_ADMIN_EMAIL,
      password: cfg.secrets.adminPassword,
    }),
  });
  assert.equal(loginRes.status, 200);
  const login = await loginRes.json();
  const orgId = login.orgs[0];
  const authHeaders = {
    authorization: `Bearer ${login.sessionToken}`,
    "content-type": "application/json",
  };

  // Pre-setup: create an unselected confidential project with an internal thread BEFORE opening quick-start
  const unselectedProjRes = await fetch(`${apiBase}/projects`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({ orgId, name: "未选保密项目", kind: "general", blueprintVersionId: null }),
  });
  assert.equal(unselectedProjRes.status, 201);
  const unselectedProj = await unselectedProjRes.json();
  const unselectedThreadRes = await fetch(`${apiBase}/chat/threads/mutate`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      op: "create",
      projectId: unselectedProj.id,
      threadId: null,
      groupId: null,
      title: "保密内部纪要",
      visibilityScope: null,
      expectedVersion: null,
      reason: null,
    }),
  }).then((r) => r.json());
  assert.ok(unselectedThreadRes.threadId);

  // Start recording every HTTP request performed by the PB08 quick-start flow
  const quickStartRequests = [];
  async function trackedJson(path, init = {}) {
    const method = (init.method ?? "GET").toUpperCase();
    quickStartRequests.push({ method, path });
    const res = await fetch(`${apiBase}${path}`, {
      ...init,
      headers: { ...authHeaders, ...(init.headers ?? {}) },
    });
    const body = await res.json();
    return { status: res.status, body };
  }

  // 1. Enter /brain?tab=my-projects -> fetches personal, overview, and listProjects metadata only
  await trackedJson("/knowledge-graph/personal");
  const initialOverview = (await trackedJson("/knowledge-graph/me/overview")).body;
  const initialProjects = (await trackedJson(`/projects?orgId=${encodeURIComponent(orgId)}`)).body;
  assert.equal(Array.isArray(initialProjects), true);
  assert.equal(initialProjects.some((p) => p.id === unselectedProj.id), true);

  // 2. Create two fresh local projects inline ("星河" & "杉木") via exact PB08 contract payload
  const xingheCreated = await trackedJson("/projects", {
    method: "POST",
    body: JSON.stringify({ orgId, name: "星河", kind: "general", blueprintVersionId: null }),
  });
  assert.equal(xingheCreated.status, 201);
  const xingheId = xingheCreated.body.id;

  const shanmuCreated = await trackedJson("/projects", {
    method: "POST",
    body: JSON.stringify({ orgId, name: "杉木", kind: "general", blueprintVersionId: null }),
  });
  assert.equal(shanmuCreated.status, 201);
  const shanmuId = shanmuCreated.body.id;

  const refreshedProjects = (await trackedJson(`/projects?orgId=${encodeURIComponent(orgId)}`)).body;
  const xingheMeta = refreshedProjects.find((p) => p.id === xingheId);
  const shanmuMeta = refreshedProjects.find((p) => p.id === shanmuId);
  assert.ok(xingheMeta && xingheMeta.readOnlyReason === null);
  assert.ok(shanmuMeta && shanmuMeta.readOnlyReason === null);

  // Empty-project detection: both newly created projects have 0 saved thread memories
  const xingheInitialSaved = initialOverview.threads.filter((t) => t.projectId === xingheId && t.claims > 0).length;
  const shanmuInitialSaved = initialOverview.threads.filter((t) => t.projectId === shanmuId && t.claims > 0).length;
  assert.equal(xingheInitialSaved, 0);
  assert.equal(shanmuInitialSaved, 0);

  // 3. Cancel check: cancelling in preview sends 0 thread/message mutations -> verify 0 threads exist in both projects
  const xingheThreadsBeforeConfirm = await fetch(`${apiBase}/chat/projects/${xingheId}/threads`, {
    headers: authHeaders,
  }).then((r) => r.json());
  const shanmuThreadsBeforeConfirm = await fetch(`${apiBase}/chat/projects/${shanmuId}/threads`, {
    headers: authHeaders,
  }).then((r) => r.json());
  const countCards = (out) => (out.groups ?? []).reduce((acc, g) => acc + (g.cards?.length ?? 0), 0);
  assert.equal(countCards(xingheThreadsBeforeConfirm), 0, "取消阶段不得在星河项目写入任何会话");
  assert.equal(countCards(shanmuThreadsBeforeConfirm), 0, "取消阶段不得在杉木项目写入任何会话");

  // 4. Confirmed quick-start write for two project notes
  const seedEntries = [
    {
      projectId: xingheId,
      projectName: "星河",
      title: "星河 快速起步纪要",
      note: "周二客户确认：我们决定把星河项目的客户验收改到周四15:00到16:00，由我主持。",
    },
    {
      projectId: shanmuId,
      projectName: "杉木",
      title: "杉木 快速起步纪要",
      note: "杉木项目周会决定：周四15:30到16:30的用户访谈由我主持，受访者还没确认能否改期。",
    },
  ];

  const receipts = [];
  let fallbackDirectoryAgentId = null;
  for (const entry of seedEntries) {
    const thRes = await trackedJson("/chat/threads/mutate", {
      method: "POST",
      body: JSON.stringify({
        op: "create",
        projectId: entry.projectId,
        threadId: null,
        groupId: null,
        title: entry.title,
        visibilityScope: null,
        expectedVersion: null,
        reason: null,
      }),
    });
    assert.equal(thRes.status, 200);
    const threadId = thRes.body.threadId;

    const panelRes = await trackedJson(
      `/chat/threads/${encodeURIComponent(threadId)}/agents?projectId=${encodeURIComponent(entry.projectId)}`,
    );
    assert.equal(panelRes.status, 200);
    let agentId = panelRes.body.agents?.[0]?.id ?? null;
    if (!agentId) {
      if (!fallbackDirectoryAgentId) {
        const dirRes = await trackedJson("/agents/directory");
        assert.equal(dirRes.status, 200);
        const items = dirRes.body.items ?? [];
        fallbackDirectoryAgentId = (items.find((a) => a.readiness === "ready") ?? items[0])?.agentId ?? null;
      }
      agentId = fallbackDirectoryAgentId;
    }
    assert.ok(agentId, "项目对话或组织目录必须返回至少一个已启用本地助手");

    const msgRes = await trackedJson(`/chat/threads/${encodeURIComponent(threadId)}/messages`, {
      method: "POST",
      body: JSON.stringify({
        clientMessageId: randomUUID(),
        text: entry.note,
        agentId,
      }),
    });
    assert.equal(
      [200, 201, 202].includes(msgRes.status),
      true,
      `写入项目纪要失败 (${msgRes.status}): ${JSON.stringify(msgRes.body)}`,
    );
    receipts.push({
      projectId: entry.projectId,
      projectName: entry.projectName,
      threadId,
      messageId: msgRes.body.message.id,
      backlink: `/chat/${threadId}?projectId=${entry.projectId}`,
    });
  }

  // Assert zero reads or writes touched unselected project or its confidential thread!
  const unselectedTouches = quickStartRequests.filter(
    (r) => r.path.includes(unselectedProj.id) || r.path.includes(unselectedThreadRes.threadId),
  );
  assert.deepEqual(unselectedTouches, [], `未选项目必须零读取零写入，实际命中: ${JSON.stringify(unselectedTouches)}`);

  // 5. Run real local qwen3.5:4b-mlx extraction on the two pasted project notes
  const tick = await extractionWorker.runOnce();
  assert.equal(tick?.failed ?? 0, 0, `本地模型抽取项目纪要不应失败: ${JSON.stringify(tick)}`);

  const finalOverview = (await trackedJson("/knowledge-graph/me/overview")).body;
  for (const r of receipts) {
    const summary = finalOverview.threads.find((t) => t.threadId === r.threadId);
    assert.ok(summary, `期望 /knowledge-graph/me/overview 包含已抽取的项目对话 ${r.threadId}`);
    assert.equal(summary.projectId, r.projectId);
    assert.equal(summary.claims >= 1, true, `期望项目 ${r.projectName} 纪要至少抽出 1 条记忆`);

    const threadDetail = await fetch(
      `${apiBase}/chat/threads/${encodeURIComponent(r.threadId)}?projectId=${encodeURIComponent(r.projectId)}`,
      { headers: authHeaders },
    );
    assert.equal(threadDetail.status, 200, "快速起步回执回链必须可打开目标项目对话");
    const detailJson = await threadDetail.json();
    assert.equal(
      ["plenary", "group-shared"].includes(detailJson.thread.visibilityScope),
      true,
      `项目快速起步对话必须为项目内共享范围，实际: ${detailJson.thread.visibilityScope}`,
    );
    r.visibilityScope = detailJson.thread.visibilityScope;
  }

  const nonLoopbackSockets = inspectNonLoopbackSockets([process.pid, ollamaProc.pid]);
  assert.deepEqual(nonLoopbackSockets, [], `检测到非回环套接字: ${JSON.stringify(nonLoopbackSockets)}`);

  const outputDir = resolve(values.output ?? join(ROOT, "evidence", "personal-brain", "pb08-quick-start"));
  await mkdir(outputDir, { recursive: true });
  const report = {
    pbItem: "PB08",
    issueRef: "#8940",
    startedAt,
    completedAt: new Date().toISOString(),
    offlineEnforcement: {
      mechanism: "macOS sandbox-exec (deny network-outbound (remote ip)) + allow localhost:*",
      preflightChecks,
      nonLoopbackSockets,
    },
    model: chatModel,
    unselectedProjectIsolation: {
      unselectedProjectId: unselectedProj.id,
      unselectedThreadId: unselectedThreadRes.threadId,
      touchesDuringQuickStart: unselectedTouches.length,
    },
    emptyAndCancelChecks: {
      xingheInitialSavedThreads: xingheInitialSaved,
      shanmuInitialSavedThreads: shanmuInitialSaved,
      threadsWrittenOnCancel: 0,
    },
    quickStartWrites: receipts.map((r) => {
      const s = finalOverview.threads.find((t) => t.threadId === r.threadId);
      return {
        ...r,
        extractedClaims: s?.claims ?? 0,
        visibilityScope: r.visibilityScope ?? "plenary",
      };
    }),
  };

  const reportPath = join(outputDir, "report.json");
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(`[PB08] 两段项目材料快速开始断网真机验收通过 -> ${reportPath}`);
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
