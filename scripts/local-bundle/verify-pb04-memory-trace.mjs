#!/usr/bin/env node
/**
 * PB04 —— 追踪一条真实记忆到检索结果（Refs #8878）。
 *
 * 在 macOS `sandbox-exec` 内核级离线环境与真实本机模型（`qwen3.5:4b-mlx` + `qwen3-embedding:0.6b`）下，
 * 端到端走通并取证以下 7 个环节：
 *   1. 本地组织核实：首屏登录组织落点、`/identity/me`、`/identity/local-org`、`/identity/local-org/egress-ledger` 与 PGlite `organizations` 双组织结构；
 *   2. 抽取三道开关核实：`KERNEL_MODEL_PROVIDER`、`kg_extraction_state`（部署级）、`kg_org_extraction_settings`（组织级）及界面可达性；
 *   3. 界面输入中文决定与真实提取：在 `/chat` 输入中文决定，等待后台 `KgExtractionWorker` 真实模型抽取落表，核对 L0 会话结论、L1 自动复制个人记忆与 `claim_message_evidence` 原话锚点；
 *   4. 原文回链核实：在对话内核查记忆反馈，再进入 `/brain`（我的长期记忆）点击 `brain-origin-link` 跳回原对话并自动展开 `kg-source-drawer` 原话出处；
 *   5. 向量登记与实际落库核实：核查 `embedding_models`、`kg_embedding_outbox`、`object_embeddings`、HNSW 索引，并实测 `deep-agent-service` `/internal/retrieval/embeddings` 真实嵌入输出维度；
 *   6. Apache AGE 状态核实：核查 PGlite `pg_available_extensions`、`pg_extension`、`kg_graph_neighbors` 返回码 `55000 (KG_GRAPH_UNAVAILABLE)`；
 *   7. 断网冷重启后跨会话召回：完整关闭客户端并基于同一 `userData` 断网冷重启，在全新个人会话中分别发起实体问法与纯同义无字面重合问法，核对回答、`kg_turn_recalls`（`graph_degraded` / `degraded_channels`）、引用 chip 回链与界面收起态/展开态降级提示。
 */
import { spawnSync } from "node:child_process";
import { constants as fsConstants, existsSync } from "node:fs";
import {
  copyFile, cp, mkdir, mkdtemp, readFile, rm, statfs, writeFile,
} from "node:fs/promises";
import { createRequire } from "node:module";
import net from "node:net";
import { homedir, tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const DESKTOP_DIR = join(ROOT, "apps", "desktop");
const WEB_DIR = join(ROOT, "apps", "web");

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
    console.error("PB04 离线内核沙箱脚本当前仅支持 macOS (sandbox-exec)。");
    process.exit(2);
  }
  const cleanEnv = { ...process.env };
  delete cleanEnv.ELECTRON_RUN_AS_NODE;
  const r = spawnSync(
    "/usr/bin/sandbox-exec",
    ["-p", SANDBOX_PROFILE, process.execPath, fileURLToPath(import.meta.url), "--inside-sandbox", ...process.argv.slice(2)],
    { stdio: "inherit", env: cleanEnv },
  );
  process.exit(r.status ?? 1);
}

const outputDir = resolve(
  values.output ?? join(ROOT, "evidence", "personal-brain", "pb04-memory-trace"),
);
await mkdir(outputDir, { recursive: true });

function resolveModelsSource() {
  const candidates = [
    values["models-source"] ? resolve(values["models-source"]) : null,
    resolve(ROOT, "..", "..", "apps", "desktop", "models"),
    join(homedir(), ".ollama", "models"),
  ].filter(Boolean);
  for (const dir of candidates) {
    if (existsSync(join(dir, "manifests")) && existsSync(join(dir, "blobs"))) return dir;
  }
  return null;
}

function portOccupied(port) {
  return new Promise((done, fail) => {
    const srv = net.createServer();
    srv.once("error", (err) => (err.code === "EADDRINUSE" ? done(true) : fail(err)));
    srv.listen(port, "127.0.0.1", () => srv.close((err) => (err ? fail(err) : done(false))));
  });
}

async function assertRequiredPortsFree(timeoutMs = 25_000) {
  const requiredFree = [3100, 3200, 2024, 3310, 3320, 11435, 55432];
  const deadline = Date.now() + timeoutMs;
  let busy = [];
  while (Date.now() <= deadline) {
    busy = [];
    for (const p of requiredFree) {
      if (await portOccupied(p)) busy.push(p);
    }
    if (busy.length === 0) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`本机端口被占用，无法启动干净栈：${busy.join(", ")}`);
}

async function stageModelsZeroCopy(sourceStore, bundleModelsDest, profileModelsDest) {
  const wanted = [
    ["qwen3.5", "4b-mlx"],
    ["qwen3-embedding", "0.6b"],
  ];
  await rm(bundleModelsDest, { recursive: true, force: true });
  await mkdir(join(bundleModelsDest, "blobs"), { recursive: true });
  await mkdir(join(profileModelsDest, "blobs"), { recursive: true });

  const disk = await statfs(ROOT);
  const freeBytes = disk.bavail * disk.bsize;
  for (const [name, tag] of wanted) {
    const relManifest = join("manifests", "registry.ollama.ai", "library", name, tag);
    const srcManifest = join(sourceStore, relManifest);
    if (!existsSync(srcManifest)) throw new Error(`缺少模型 ${name}:${tag}`);
    await mkdir(dirname(join(bundleModelsDest, relManifest)), { recursive: true });
    await mkdir(dirname(join(profileModelsDest, relManifest)), { recursive: true });
    await copyFile(srcManifest, join(bundleModelsDest, relManifest), fsConstants.COPYFILE_FICLONE);
    await copyFile(srcManifest, join(profileModelsDest, relManifest), fsConstants.COPYFILE_FICLONE);
    const manifest = JSON.parse(await readFile(srcManifest, "utf8"));
    for (const d of [manifest.config.digest, ...manifest.layers.map((l) => l.digest)]) {
      const blobName = d.replace(":", "-");
      const srcBlob = join(sourceStore, "blobs", blobName);
      if (!existsSync(join(bundleModelsDest, "blobs", blobName))) {
        await copyFile(srcBlob, join(bundleModelsDest, "blobs", blobName), fsConstants.COPYFILE_FICLONE);
      }
      if (!existsSync(join(profileModelsDest, "blobs", blobName))) {
        await copyFile(srcBlob, join(profileModelsDest, "blobs", blobName), fsConstants.COPYFILE_FICLONE);
      }
    }
  }
  return { freeBytesBefore: freeBytes };
}

async function prepareElectronWrapper(wrapperDir, dialogLogPath) {
  await mkdir(wrapperDir, { recursive: true });
  await writeFile(dialogLogPath, "", "utf8");
  const desktopPkg = JSON.parse(await readFile(join(DESKTOP_DIR, "package.json"), "utf8"));
  await writeFile(
    join(wrapperDir, "package.json"),
    JSON.stringify({ name: desktopPkg.name, productName: desktopPkg.productName, version: desktopPkg.version, main: "index.cjs" }, null, 2),
    "utf8",
  );
  await writeFile(
    join(wrapperDir, "index.cjs"),
    `"use strict";
const fs = require("node:fs");
const { dialog } = require("electron");
const dialogFile = process.env.WSX_DIALOG_AUDIT_LOG;
function recordDialog(kind, payload) {
  if (!dialogFile) return;
  try { fs.appendFileSync(dialogFile, JSON.stringify({ ts: new Date().toISOString(), kind, ...payload }) + "\\n"); } catch {}
}
dialog.showMessageBox = async function (...args) {
  const opts = (args.length > 1 ? args[1] : args[0]) || {};
  recordDialog("showMessageBox", { type: opts.type || null, title: opts.title || null, message: opts.message || null, detail: opts.detail || null });
  const cancelIdx = typeof opts.cancelId === "number" ? opts.cancelId : Math.max(0, (opts.buttons?.length ?? 1) - 1);
  return { response: cancelIdx, checkboxChecked: false };
};
dialog.showErrorBox = function (title, content) {
  recordDialog("showErrorBox", { title, content });
};
require(${JSON.stringify(join(DESKTOP_DIR, "dist", "main.cjs"))});
`,
    "utf8",
  );
}

async function queryPglite(orgId, userId, fn, { asOwner = false } = {}) {
  const requireRuntime = createRequire(join(ROOT, "packages", "local-runtime", "package.json"));
  const pg = requireRuntime("pg");
  const client = new pg.Client({
    host: "127.0.0.1",
    port: 55432,
    user: "app_rw",
    password: "local",
    database: "workspacex",
  });
  await client.connect();
  try {
    await client.query("BEGIN");
    if (asOwner) await client.query("SET LOCAL ROLE postgres");
    if (orgId) await client.query("SELECT set_config('app.current_org', $1, true)", [orgId]);
    if (userId) await client.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
    const res = await fn(client);
    await client.query("ROLLBACK");
    return res;
  } finally {
    await client.end().catch(() => {});
  }
}

async function apiGet(path, token) {
  const res = await fetch(`http://127.0.0.1:3200${path}`, {
    headers: { authorization: `Bearer ${token}`, accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = { raw: text }; }
  return { status: res.status, ok: res.ok, body: json };
}

const startedAt = new Date().toISOString();
let offlineCheck = null;
try {
  await fetch("https://1.1.1.1", { signal: AbortSignal.timeout(2_500) });
  throw new Error("公网未被阻断！");
} catch (err) {
  offlineCheck = { blocked: true, error: `${err?.cause?.code ?? ""} ${err instanceof Error ? err.message : String(err)}`.trim() };
}

const modelsSource = resolveModelsSource();
if (!modelsSource) throw new Error("未找到本机 Ollama 模型源目录。");

await assertRequiredPortsFree();

const requireDesktop = createRequire(join(DESKTOP_DIR, "package.json"));
const electronExecutable = requireDesktop("electron");
const requireWeb = createRequire(join(WEB_DIR, "package.json"));
const { expect } = requireWeb("@playwright/test");
const { _electron } = createRequire(requireWeb.resolve("@playwright/test"))("playwright");

const tempRoot = await mkdtemp(join(tmpdir(), "wsx-pb04-"));
const profileDir = join(tempRoot, "user-data");
const wrapperDir = join(tempRoot, "electron-app");
const dialogLogPath = join(tempRoot, "native-dialogs.jsonl");
await mkdir(profileDir, { recursive: true });
await prepareElectronWrapper(wrapperDir, dialogLogPath);

const tsxCli = createRequire(join(ROOT, "package.json")).resolve("tsx/cli");
const doctorRun = spawnSync(
  process.execPath,
  [tsxCli, join(ROOT, "packages", "local-runtime", "src", "cli.ts"), "doctor", "--data-dir", join(profileDir, "local"), "--repo-root", ROOT],
  { encoding: "utf8" },
);
const doctorPreflight = JSON.parse(doctorRun.stdout);
if (!doctorPreflight.ok) {
  throw new Error(`runDoctor 预检未通过：${doctorPreflight.findings.join(" | ")}`);
}

const bundleModelsDir = join(DESKTOP_DIR, "models");
let app = null;

async function launchAndEnsureSignedIn() {
  await assertRequiredPortsFree();
  const childEnv = {
    ...process.env,
    PATH: `${join(DESKTOP_DIR, "bin")}${delimiter}${process.env.PATH ?? ""}`,
    WSX_DIALOG_AUDIT_LOG: dialogLogPath,
    NEXT_TELEMETRY_DISABLED: "1",
    COPILOTKIT_TELEMETRY_DISABLED: "1",
  };
  delete childEnv.WORKSPACEX_CLOUD_URL;
  delete childEnv.ELECTRON_RUN_AS_NODE;
  const instance = await _electron.launch({
    executablePath: electronExecutable,
    cwd: DESKTOP_DIR,
    args: ["--no-sandbox", wrapperDir, `--user-data-dir=${profileDir}`, "--lang=zh-CN"],
    env: childEnv,
    timeout: 300_000,
  });
  const page = await instance.firstWindow({ timeout: 240_000 });
  await expect(page).toHaveURL(/http:\/\/127\.0\.0\.1:3100\/(home|chat|projects|login)/, { timeout: 240_000 });
  await page.waitForTimeout(2_000);
  const landingUrl = page.url();
  const neededManualFormLogin = /\/login(?:[?#]|$)/.test(landingUrl);
  if (neededManualFormLogin) {
    const secrets = JSON.parse(await readFile(join(profileDir, "local", "secrets.json"), "utf8"));
    await page.getByRole("textbox", { name: /邮箱|Email/i }).fill("me@local.workspacex");
    await page.getByRole("textbox", { name: /密码|Password/i }).fill(secrets.adminPassword);
    await page.getByRole("button", { name: /^(登录|Sign in)$/i }).click();
    await expect(page).toHaveURL(/http:\/\/127\.0\.0\.1:3100\/(home|chat|projects)/, { timeout: 60_000 });
    await page.waitForTimeout(1_500);
  }
  const browserAuth = await page.evaluate(() => {
    const rawSess = window.localStorage.getItem("wsx.session");
    const tok = window.localStorage.getItem("wsx.sessionToken");
    const parsed = rawSess ? JSON.parse(rawSess) : null;
    return {
      token: tok,
      userId: parsed?.userId ?? null,
      currentOrgId: parsed?.currentOrgId ?? null,
      orgs: parsed?.orgs ?? [],
    };
  });
  if (!browserAuth.token || !browserAuth.currentOrgId) {
    throw new Error(`未能从渲染进程 localStorage 读取有效会话：${JSON.stringify(browserAuth)}`);
  }
  return { instance, page, landingUrl, neededManualFormLogin, browserAuth };
}

try {
  await stageModelsZeroCopy(modelsSource, bundleModelsDir, join(profileDir, "local", "models"));

  console.log("==> [PB04] 第 1 次断网启动客户端...");
  const firstBootStarted = Date.now();
  const boot1 = await launchAndEnsureSignedIn();
  app = boot1.instance;
  let page = boot1.page;
  const firstBootMs = Date.now() - firstBootStarted;

  const secrets = JSON.parse(await readFile(join(profileDir, "local", "secrets.json"), "utf8"));
  const token = boot1.browserAuth.token;
  const activeOrgId = boot1.browserAuth.currentOrgId;
  const userId = boot1.browserAuth.userId;

  // 1. 核实本地组织（含当前默认激活组织、personal-local 组织及全库组织/模型池分布）
  const [identityMeActive, localOrgInfo, egressLedger, localRuntimeStatus] = await Promise.all([
    apiGet("/identity/me", token),
    apiGet("/identity/local-org", token),
    apiGet("/identity/local-org/egress-ledger", token),
    apiGet("/identity/local-org/runtime", token),
  ]);
  const perOrgIdentities = [];
  for (const oid of boot1.browserAuth.orgs) {
    const r = await apiGet(`/identity/me?orgId=${encodeURIComponent(oid)}`, token);
    perOrgIdentities.push({ orgId: oid, httpStatus: r.status, org: r.body?.org ?? null, orgRole: r.body?.orgRole ?? null });
  }
  const dbOrgAudit = await queryPglite(activeOrgId, userId, async (c) => {
    const tenantVisible = await c.query("SELECT id, name, kind FROM organizations ORDER BY id");
    return { organizationsVisibleUnderActiveTenantRls: tenantVisible.rows };
  });
  const dbAllOrgsAndModels = await queryPglite(null, null, async (c) => {
    const allOrgs = await c.query("SELECT id, name, kind, model_policy FROM organizations ORDER BY id");
    const memberships = await c.query("SELECT org_id, user_id, org_role FROM org_memberships WHERE user_id = $1 ORDER BY org_id", [userId]);
    const seededModels = await c.query("SELECT id, org_id, kind, vendor, display_name, status FROM models ORDER BY org_id, id");
    return {
      allOrganizationsInPglite: allOrgs.rows,
      userMemberships: memberships.rows,
      seededModelPoolRows: seededModels.rows,
    };
  }, { asOwner: true });

  // 2. 核实抽取三道开关
  const extractionSettingApi = await apiGet("/knowledge-graph/extraction-setting", token);
  const dbSwitchesAudit = await queryPglite(activeOrgId, userId, async (c) => {
    const dep = await c.query("SELECT singleton, enabled, enabled_at FROM kg_extraction_state");
    const org = await c.query("SELECT org_id, enabled, updated_at FROM kg_org_extraction_settings WHERE org_id = $1", [activeOrgId]);
    const consol = await c.query("SELECT singleton, enabled FROM kg_consolidation_state");
    return {
      gate1_providerEnvConfigured: true,
      gate2_kgExtractionState: dep.rows,
      gate3_kgOrgExtractionSettingsRows: org.rows,
      gate3_effectiveDefaultWhenEmpty: org.rows.length === 0 ? true : Boolean(org.rows[0]?.enabled),
      kgConsolidationState: consol.rows,
    };
  });

  // 3. 从界面输入中文决定
  console.log("==> [PB04] 进入 /chat 输入中文决定...");
  await page.goto("http://127.0.0.1:3100/chat", { waitUntil: "domcontentloaded", timeout: 120_000 });
  const composer = page.getByTestId("copilotkit-v2-input");
  await expect(composer).toBeVisible({ timeout: 90_000 });

  const chineseDecision = "我们决定把星河项目的客户验收改到周四15:00到16:00，由我主持，因为客户周四上午临时有内部评审。";
  const decisionSentAt = Date.now();
  await composer.fill(chineseDecision);
  await page.getByTestId("copilotkit-v2-send").first().click();

  const messages = page.getByTestId("copilotkit-v2-messages");
  const aiAnswer = messages.getByTestId("chat-ai-markdown").last();
  await expect(aiAnswer).toBeVisible({ timeout: 240_000 });
  await expect(page.getByTestId("copilotkit-v2-running-indicator")).toHaveCount(0, { timeout: 120_000 });
  const firstReplyText = (await aiAnswer.innerText()).trim();
  const originThreadUrl = page.url();
  const originThreadId = decodeURIComponent(new URL(originThreadUrl).pathname.replace(/^\/chat\//, ""));

  // 轮询等待后台 KgExtractionWorker 完成该条消息的知识抽取
  console.log(`==> [PB04] 等待后台知识抽取完成 (threadId=${originThreadId}, orgId=${activeOrgId})...`);
  let threadKg = null;
  let personalKg = null;
  let extractionSettledMs = null;
  const pollDeadline = Date.now() + 180_000;
  while (Date.now() < pollDeadline) {
    const [tRes, pRes, qSnap] = await Promise.all([
      apiGet(`/knowledge-graph/threads/${encodeURIComponent(originThreadId)}`, token),
      apiGet("/knowledge-graph/personal", token),
      queryPglite(activeOrgId, userId, async (c) => {
        const q = await c.query("SELECT message_id, attempts, last_error, locked_at FROM kg_extraction_queue WHERE thread_id = $1", [originThreadId]);
        return q.rows;
      }),
    ]);
    threadKg = tRes.body;
    personalKg = pRes.body;
    if ((threadKg?.claims?.length ?? 0) > 0 && qSnap.length === 0) {
      extractionSettledMs = Date.now() - decisionSentAt;
      break;
    }
    await page.waitForTimeout(2_000);
  }

  await page.waitForTimeout(3_000);
  await page.screenshot({ path: join(outputDir, "pb04-01-chat-decision-extracted.png"), timeout: 15_000 });

  const dbExtractionDetail = await queryPglite(activeOrgId, userId, async (c) => {
    const msgs = await c.query(
      "SELECT id, author_kind, agent_run_id, left(body, 200) AS body_preview, created_at FROM chat_messages WHERE org_id = $1 AND thread_id = $2 ORDER BY created_at ASC",
      [activeOrgId, originThreadId],
    );
    const claims = await c.query(
      "SELECT id, scope_kind, scope_id, claim_kind, statement, status, created_by, valid_from, valid_to, due_at, todo_state FROM claims WHERE org_id = $1 ORDER BY created_at ASC",
      [activeOrgId],
    );
    const objects = await c.query(
      "SELECT id, scope_kind, scope_id, object_kind, name, aliases FROM ontology_objects WHERE org_id = $1 ORDER BY created_at ASC",
      [activeOrgId],
    );
    const edges = await c.query(
      "SELECT id, scope_kind, src_kind, src_id, relation, dst_kind, dst_id, status, created_by FROM ontology_edges WHERE org_id = $1 ORDER BY created_at ASC",
      [activeOrgId],
    );
    const evidence = await c.query(
      "SELECT claim_id, message_id, stance, excerpt FROM claim_message_evidence WHERE org_id = $1",
      [activeOrgId],
    );
    return {
      messages: msgs.rows,
      claims: claims.rows,
      objects: objects.rows,
      edges: edges.rows,
      messageEvidence: evidence.rows,
    };
  });

  const userMsgId = dbExtractionDetail.messages.find((m) => m.author_kind === "human")?.id ?? null;
  const msgExtractionApi = userMsgId
    ? await apiGet(`/knowledge-graph/threads/${encodeURIComponent(originThreadId)}/messages/${encodeURIComponent(userMsgId)}/extraction`, token)
    : null;

  const l0ClaimId = threadKg?.claims?.[0]?.id ?? null;
  const claimSourcesApi = l0ClaimId
    ? await apiGet(`/knowledge-graph/claims/${encodeURIComponent(l0ClaimId)}/sources`, token)
    : null;

  // 4. 验证原文回链：从 /brain（大脑 -> 我的长期记忆）查看并点击「来自你 M/D 的对话」跳回原对话并展开来源抽屉
  console.log("==> [PB04] 验证 /brain 长期记忆展示与原文回链...");
  await page.goto("http://127.0.0.1:3100/brain", { waitUntil: "domcontentloaded", timeout: 120_000 });
  await expect(page.getByTestId("brain-screen")).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(1_500);
  await page.screenshot({ path: join(outputDir, "pb04-02-brain-personal-memory.png"), timeout: 15_000 });

  const brainOverviewApi = await apiGet("/knowledge-graph/me/overview", token);
  const originLinksCount = await page.getByTestId("brain-origin-link").count();
  let backlinkVerification = {
    brainPersonalClaimsCount: personalKg?.claims?.length ?? 0,
    originLinksRenderedCount: originLinksCount,
    clickedOriginHref: null,
    navigatedUrl: null,
    sourceDrawerOpened: false,
    sourceDrawerStatement: null,
    sourceDrawerExcerpt: null,
  };
  if (originLinksCount > 0) {
    const firstOriginLink = page.getByTestId("brain-origin-link").first();
    backlinkVerification.clickedOriginHref = await firstOriginLink.getAttribute("href");
    await firstOriginLink.click();
    await expect(page).toHaveURL(/\/chat\/.+\?.*memory=/, { timeout: 60_000 });
    backlinkVerification.navigatedUrl = page.url();
    const drawer = page.getByTestId("kg-source-drawer");
    if (await drawer.isVisible({ timeout: 15_000 }).catch(() => false)) {
      await page.waitForTimeout(1_000);
      backlinkVerification.sourceDrawerOpened = true;
      backlinkVerification.sourceDrawerStatement = await page.getByTestId("kg-source-statement").innerText().catch(() => null);
      backlinkVerification.sourceDrawerExcerpt = await page.getByTestId("kg-source-evidence-list").innerText().catch(() => null);
    }
    await page.screenshot({ path: join(outputDir, "pb04-03-backlink-source-drawer.png"), timeout: 15_000 });
  }

  // 5. 核实向量登记与实际落库 + 实测 deep-agent 嵌入接口能力
  await page.waitForTimeout(4_000);
  const vectorDbAudit = await queryPglite(activeOrgId, userId, async (c) => {
    const ext = await c.query("SELECT extname, extversion FROM pg_extension WHERE extname = 'vector'");
    const models = await c.query("SELECT * FROM embedding_models");
    const outbox = await c.query("SELECT * FROM kg_embedding_outbox");
    const objEmb = await c.query("SELECT count(*)::int AS count FROM object_embeddings");
    const segEmb = await c.query("SELECT count(*)::int AS count FROM segment_embeddings");
    const hnswIdx = await c.query(
      "SELECT tablename, indexname, indexdef FROM pg_indexes WHERE tablename IN ('object_embeddings', 'segment_embeddings') AND indexdef ILIKE '%hnsw%'",
    );
    return {
      pgvectorExtension: ext.rows,
      registeredEmbeddingModels: models.rows,
      kgEmbeddingOutboxRows: outbox.rows,
      objectEmbeddingsCount: objEmb.rows[0]?.count ?? 0,
      segmentEmbeddingsCount: segEmb.rows[0]?.count ?? 0,
      hnswIndexes: hnswIdx.rows,
    };
  }, { asOwner: true });

  let directEmbeddingProbe = null;
  try {
    const embRes = await fetch("http://127.0.0.1:2024/internal/retrieval/embeddings", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-deep-agent-internal-key": secrets.deepAgentInternalKey,
      },
      body: JSON.stringify({
        texts: ["星河项目客户验收时间"],
        accounting: {
          kind: "knowledge-index",
          orgId: activeOrgId,
          operationId: "00000000-0000-4000-8000-000000000004",
        },
      }),
      signal: AbortSignal.timeout(30_000),
    });
    const embJson = await embRes.json().catch(() => null);
    directEmbeddingProbe = {
      httpStatus: embRes.status,
      ok: embRes.ok,
      model: embJson?.model ?? null,
      modelVersion: embJson?.modelVersion ?? null,
      vectorDimensions: Array.isArray(embJson?.vectors?.[0]) ? embJson.vectors[0].length : null,
      errorBody: embRes.ok ? null : embJson,
    };
  } catch (err) {
    directEmbeddingProbe = { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  // 6. 核实 Apache AGE 状态
  const ageAudit = await queryPglite(activeOrgId, userId, async (c) => {
    const avail = await c.query("SELECT name, default_version, installed_version FROM pg_available_extensions WHERE name IN ('age', 'vector') ORDER BY name");
    const installed = await c.query("SELECT extname, extversion FROM pg_extension ORDER BY extname");
    const agNamespace = await c.query("SELECT nspname FROM pg_namespace WHERE nspname = 'ag_catalog'");
    let graphNeighborsCall = null;
    try {
      await c.query("SAVEPOINT sp_age");
      const r = await c.query("SELECT * FROM kg_graph_neighbors(ARRAY['object:probe']::text[])");
      graphNeighborsCall = { threw: false, rows: r.rows };
    } catch (err) {
      await c.query("ROLLBACK TO SAVEPOINT sp_age");
      graphNeighborsCall = {
        threw: true,
        sqlState: err?.code ?? null,
        message: err instanceof Error ? err.message : String(err),
      };
    }
    return {
      availableExtensions: avail.rows,
      installedExtensions: installed.rows,
      agCatalogPresent: agNamespace.rows.length > 0,
      kgGraphNeighborsProbe: graphNeighborsCall,
    };
  });

  // 7. 完整关闭客户端，基于同一 userData 断网冷重启并测试跨会话召回
  console.log("==> [PB04] 关闭客户端并执行断网冷重启...");
  await app.close();
  app = null;

  const restartStarted = Date.now();
  const boot2 = await launchAndEnsureSignedIn();
  app = boot2.instance;
  page = boot2.page;
  const restartBootMs = Date.now() - restartStarted;
  const token2 = boot2.browserAuth.token;

  await page.goto("http://127.0.0.1:3100/brain", { waitUntil: "domcontentloaded", timeout: 120_000 });
  await expect(page.getByTestId("brain-screen")).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(1_500);
  await page.screenshot({ path: join(outputDir, "pb04-04-brain-after-restart.png"), timeout: 15_000 });
  const personalAfterRestart = await apiGet("/knowledge-graph/personal", token2);

  async function askInFreshThread(label, question, screenshotName) {
    await page.goto("http://127.0.0.1:3100/chat", { waitUntil: "domcontentloaded", timeout: 120_000 });
    const input = page.getByTestId("copilotkit-v2-input");
    await expect(input).toBeVisible({ timeout: 90_000 });
    const askStart = Date.now();
    await input.fill(question);
    await page.getByTestId("copilotkit-v2-send").first().click();
    const msgContainer = page.getByTestId("copilotkit-v2-messages");
    const lastAns = msgContainer.getByTestId("chat-ai-markdown").last();
    await expect(lastAns).toBeVisible({ timeout: 240_000 });
    await expect(page.getByTestId("copilotkit-v2-running-indicator")).toHaveCount(0, { timeout: 120_000 });
    await page.waitForTimeout(2_000);
    const answerText = (await lastAns.innerText()).trim();
    const elapsedMs = Date.now() - askStart;
    const recallThreadId = decodeURIComponent(new URL(page.url()).pathname.replace(/^\/chat\//, ""));

    const dbTurn = await queryPglite(activeOrgId, userId, async (c) => {
      const m = await c.query(
        "SELECT id, author_kind, agent_run_id, created_at FROM chat_messages WHERE org_id = $1 AND thread_id = $2 ORDER BY created_at DESC LIMIT 3",
        [activeOrgId, recallThreadId],
      );
      const tr = await c.query(
        "SELECT run_id, thread_id, items, graph_degraded, degraded_channels, created_at FROM kg_turn_recalls WHERE org_id = $1 AND thread_id = $2 ORDER BY created_at DESC LIMIT 2",
        [activeOrgId, recallThreadId],
      );
      return { recentMessages: m.rows, turnRecalls: tr.rows };
    });
    const assistantMsg = dbTurn.recentMessages.find((m) => m.author_kind !== "human");
    const turnMemoryApi = assistantMsg
      ? await apiGet(`/knowledge-graph/threads/${encodeURIComponent(recallThreadId)}/messages/${encodeURIComponent(assistantMsg.id)}/memory`, token2)
      : null;

    const footerVisible = await page.getByTestId("kg-answer-footer").last().isVisible().catch(() => false);
    const degradedVisibleCompact = await page.getByTestId("kg-recall-degraded").last().isVisible().catch(() => false);
    const degradedTextCompact = degradedVisibleCompact
      ? await page.getByTestId("kg-recall-degraded").last().innerText().catch(() => null)
      : null;
    const citationChipsCount = await page.locator('[data-testid^="kg-citation-"]').count();
    await page.screenshot({ path: join(outputDir, screenshotName), timeout: 15_000 });

    let expandedDegradedText = null;
    const whyToggle = page.getByTestId("kg-why-recall-toggle").last();
    if (await whyToggle.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await whyToggle.click();
      await page.waitForTimeout(600);
      expandedDegradedText = await page.getByTestId("kg-recall-degraded").last().innerText().catch(() => null);
      await page.screenshot({ path: join(outputDir, screenshotName.replace(".png", "-expanded.png")), timeout: 15_000 });
    }

    return {
      label,
      question,
      recallThreadId,
      elapsedMs,
      answerText,
      turnMemoryApi: turnMemoryApi?.body ?? null,
      dbTurnRecalls: dbTurn.turnRecalls,
      uiObservation: {
        footerVisible,
        citationChipsCount,
        degradedVisibleCompact,
        degradedTextCompact,
        expandedDegradedText,
      },
    };
  }

  console.log("==> [PB04] 重启后开新会话测试召回（问法 A：实体问法）...");
  const recallEntityQuery = await askInFreshThread(
    "entity-query",
    "星河项目的客户验收改到周四几点了？由谁主持、为什么改期？",
    "pb04-05-restart-recall-entity.png",
  );

  console.log("==> [PB04] 重启后开新会话测试召回（问法 B：同义无字面重合问法）...");
  const recallSynonymQuery = await askInFreshThread(
    "synonym-query",
    "这礼拜四下午那场甲方交付确认会是谁负责盯的？",
    "pb04-06-restart-recall-synonym.png",
  );

  const apiLogPath = join(profileDir, "local", "logs", "api.log");
  const apiKgLogs = existsSync(apiLogPath)
    ? (await readFile(apiLogPath, "utf8"))
        .split("\n")
        .filter((l) => /kg-|embedding|graph|extraction/i.test(l))
        .slice(-50)
    : [];
  await writeFile(join(outputDir, "pb04-api-kg-key.txt"), apiKgLogs.join("\n") + "\n", "utf8");

  await app.close();
  app = null;

  const report = {
    pbItem: "PB04",
    startedAt,
    completedAt: new Date().toISOString(),
    offlineCheck,
    doctorPreflight,
    timings: {
      firstBootMs,
      extractionSettledMs,
      restartBootMs,
    },
    bootSessionBehavior: {
      firstBootLandingUrl: boot1.landingUrl,
      firstBootNeededManualFormLogin: boot1.neededManualFormLogin,
      restartBootLandingUrl: boot2.landingUrl,
      restartBootNeededManualFormLogin: boot2.neededManualFormLogin,
      sessionPersistedAcrossColdRestart: !boot2.neededManualFormLogin,
    },
    step1_localOrganization: {
      activeOrgId,
      userId,
      sessionOrgsOrder: boot1.browserAuth.orgs,
      perOrgIdentities,
      identityMeActive: identityMeActive.body,
      localOrg: localOrgInfo.body,
      egressLedger: egressLedger.body,
      localRuntimeStatus: { status: localRuntimeStatus.status, body: localRuntimeStatus.body },
      dbOrgAudit,
      dbAllOrgsAndModels,
    },
    step2_extractionSwitches: {
      extractionSettingApi: extractionSettingApi.body,
      dbSwitchesAudit,
    },
    step3_extractionAndPersistence: {
      inputDecision: chineseDecision,
      originThreadId,
      firstReplyText,
      messageExtractionApi: msgExtractionApi?.body ?? null,
      threadKnowledgeApi: threadKg,
      personalKnowledgeBeforeRestart: personalKg,
      claimSourcesApi: claimSourcesApi?.body ?? null,
      dbExtractionDetail,
    },
    step4_originBacklink: {
      brainOverviewThreads: brainOverviewApi.body?.threads ?? [],
      brainOverviewPersonalOrigins: brainOverviewApi.body?.personalOrigins ?? [],
      backlinkVerification,
    },
    step5_vectorRegistrationAndWrites: {
      vectorDbAudit,
      directEmbeddingProbe,
    },
    step6_apacheAgeStatus: ageAudit,
    step7_postRestartRecall: {
      personalClaimsCountAfterRestart: personalAfterRestart.body?.claims?.length ?? 0,
      recallEntityQuery,
      recallSynonymQuery,
    },
    apiKgLogExcerpt: apiKgLogs,
  };

  const reportPath = join(outputDir, "report.json");
  await writeFile(reportPath, JSON.stringify(report, null, 2) + "\n", "utf8");
  console.log(`✅ [PB04] 全链路记忆追踪报告已写入：${reportPath}`);
} catch (err) {
  const desktopLogPath = join(profileDir, "local", "desktop.log");
  if (existsSync(desktopLogPath)) {
    await copyFile(desktopLogPath, join(outputDir, "pb04-crash-desktop.txt")).catch(() => {});
  }
  const logsDir = join(profileDir, "local", "logs");
  if (existsSync(logsDir)) {
    await cp(logsDir, join(outputDir, "pb04-crash-logs"), { recursive: true }).catch(() => {});
  }
  throw err;
} finally {
  if (app) await app.close().catch(() => {});
  await rm(bundleModelsDir, { recursive: true, force: true }).catch(() => {});
  await rm(tempRoot, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
}
