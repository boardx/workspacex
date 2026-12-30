#!/usr/bin/env node
/**
 * PB06 —— WorkspaceX v0.3.59 (Tauri 2 + workspacex-core Rust 本地网关) 严格离线双态真机验收探针（Refs #8896）。
 *
 * 在 macOS `sandbox-exec` 内核级禁非回环 IP 出站（仅放行 localhost:* 与 Unix 域套接字）环境下，
 * 针对已发布的 v0.3.59 Rust 核心网关 `workspacex-core` + 本机 `ollama` 进程分别验证：
 *   1. missing-weights（空模型目录）：`/_core/health` 版本为 `0.3.59`；`/_core/mode` 报告
 *      `strict_offline: true` 且禁云端分区；自动更新检查零外发返回 `update_available: false`；
 *      在线拉模型 `/_core/models/pull` fail-closed 403 `STRICT_OFFLINE_BLOCKED`；
 *      免云端账号登录落入 `我的本地工作区`（`org-local-workspace`）；缺模型对话诚实返回
 *      `LOCAL_CHAT_MODEL_UNAVAILABLE` 与「导入离线模型包」引导且不回退云端；项目与大脑接口离线可读；
 *      非回环 TCP 套接字为 0。
 *   2. full-bundle（完整离线模型目录，含 `qwen3.5:4b-mlx`）：在 `sandbox-exec` 完全断网下
 *      通过 `POST /api/copilotkit` 调用本机 `qwen3.5:4b-mlx` 完成真实中文流式问答，非回环套接字为 0。
 */
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import net from "node:net";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

const { values } = parseArgs({
  options: {
    output: { type: "string" },
    "models-source": { type: "string" },
    "core-bin": { type: "string" },
    "inside-sandbox": { type: "boolean" },
  },
});

const SANDBOX_PROFILE = [
  "(version 1)",
  "(allow default)",
  "(deny network-outbound (remote ip))",
  '(allow network-outbound (remote ip "localhost:*"))',
].join("\n");

function resolveCoreBin() {
  const candidates = [
    values["core-bin"] ? resolve(values["core-bin"]) : null,
    join(ROOT, "crates", "workspacex-core", "target", "debug", "workspacex-core"),
    join(ROOT, "target", "debug", "workspacex-core"),
  ].filter(Boolean);
  for (const bin of candidates) {
    if (existsSync(bin)) return bin;
  }
  return null;
}

if (!values["inside-sandbox"]) {
  if (process.platform !== "darwin") {
    console.error("PB06 v0.3.59 离线沙箱探针当前仅支持 macOS (sandbox-exec)。");
    process.exit(2);
  }
  if (!resolveCoreBin()) {
    const build = spawnSync(
      "cargo",
      ["build", "--manifest-path", join(ROOT, "crates", "workspacex-core", "Cargo.toml"), "--bin", "workspacex-core"],
      { stdio: "inherit" },
    );
    if (build.status !== 0) process.exit(build.status ?? 1);
  }
  const childArgs = [
    "-p",
    SANDBOX_PROFILE,
    process.execPath,
    fileURLToPath(import.meta.url),
    "--inside-sandbox",
    ...process.argv.slice(2),
  ];
  const r = spawnSync("/usr/bin/sandbox-exec", childArgs, { stdio: "inherit" });
  process.exit(r.status ?? 1);
}

const coreBin = resolveCoreBin();
assert.ok(coreBin, "未找到编译后的 workspacex-core 二进制文件");

function resolveOllamaBin() {
  const candidates = [
    join(ROOT, "apps", "desktop", "bin", "ollama"),
    "/opt/homebrew/bin/ollama",
    "/usr/local/bin/ollama",
  ];
  for (const bin of candidates) {
    if (existsSync(bin)) return bin;
  }
  const which = spawnSync("which", ["ollama"], { encoding: "utf8" });
  if (which.status === 0 && which.stdout.trim()) return which.stdout.trim();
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
  throw new Error("未找到完整离线模型目录（manifests + blobs）");
}

function allocateFreePort() {
  return new Promise((done, fail) => {
    const srv = net.createServer();
    srv.once("error", fail);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close((err) => (err ? fail(err) : done(port)));
    });
  });
}

async function verifyKernelOffline() {
  const checks = [];
  for (const target of ["https://1.1.1.1", "https://registry.ollama.ai", "https://files.workspacex.cn"]) {
    const started = Date.now();
    try {
      await fetch(target, { signal: AbortSignal.timeout(2500) });
      checks.push({ target, blocked: false, elapsedMs: Date.now() - started, error: null });
    } catch (err) {
      const causeCode = err?.cause?.code ?? err?.code ?? null;
      checks.push({
        target,
        blocked: true,
        elapsedMs: Date.now() - started,
        error: `${causeCode ? `[${causeCode}] ` : ""}${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }
  assert.equal(checks.every((c) => c.blocked), true, `sandbox-exec 未完全阻断公网出站: ${JSON.stringify(checks)}`);
  return checks;
}

function inspectNonLoopbackSockets(pids) {
  const valid = pids.filter((p) => Number.isInteger(p) && p > 0);
  if (valid.length === 0) return [];
  try {
    const out = execFileSync(
      "/usr/sbin/lsof",
      ["-nP", "-iTCP", "-a", "-p", valid.join(",")],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    );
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

async function waitForHttpOk(url, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
      if (res.ok) return res;
    } catch {
      /* wait */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`等待 ${url} 就绪超时 (${timeoutMs}ms)`);
}

async function stopChild(proc) {
  if (!proc || proc.exitCode !== null) return;
  proc.kill("SIGTERM");
  await new Promise((resolveStop) => {
    const timer = setTimeout(() => {
      try {
        proc.kill("SIGKILL");
      } catch {
        /* ignore */
      }
      resolveStop();
    }, 3000);
    proc.once("exit", () => {
      clearTimeout(timer);
      resolveStop();
    });
  });
}

async function runCoreCase({ mode, modelsDir, ollamaBin }) {
  const caseStarted = Date.now();
  const tempRoot = await mkdtemp(join(tmpdir(), `wsx-pb06-v0359-${mode}-`));
  const ollamaPort = await allocateFreePort();
  const corePort = await allocateFreePort();

  let ollamaProc = null;
  let coreProc = null;
  const ollamaLogs = [];
  const coreLogs = [];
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
    ollamaProc.stdout?.on("data", (c) => ollamaLogs.push(c.toString()));
    ollamaProc.stderr?.on("data", (c) => ollamaLogs.push(c.toString()));
    try {
      await waitForHttpOk(`http://127.0.0.1:${ollamaPort}/api/tags`, 30_000);
    } catch (err) {
      throw new Error(`${err.message}\n[ollamaBin=${ollamaBin} exit=${ollamaProc.exitCode}] logs:\n${ollamaLogs.join("").slice(-1500)}`);
    }

    coreProc = spawn(coreBin, [], {
      cwd: tempRoot,
      env: {
        ...process.env,
        WORKSPACEX_STRICT_OFFLINE: "1",
        COPILOTKIT_TELEMETRY_DISABLED: "1",
        DO_NOT_TRACK: "1",
        NEXT_TELEMETRY_DISABLED: "1",
        WORKSPACEX_CORE_HOST: "127.0.0.1",
        WORKSPACEX_CORE_PORT: String(corePort),
        WORKSPACEX_API_UPSTREAM: "",
        WORKSPACEX_DATA_DIR: tempRoot,
        OLLAMA_HOST: `127.0.0.1:${ollamaPort}`,
        WORKSPACEX_KNOWLEDGE_DB: join(tempRoot, "knowledge.sqlite"),
        WORKSPACEX_POLICY_PATH: join(tempRoot, "model-routing.json"),
        WORKSPACEX_MODELS_DIR: modelsDir,
        WORKSPACEX_UPDATE_DOWNLOAD_DIR: join(tempRoot, "updates"),
        WORKSPACEX_WEB_HOTFIX_DIR: join(tempRoot, "hotfix"),
        WORKSPACEX_CLOUD_API_KEY: "sk-should-never-be-used-in-strict-offline",
        WORKSPACEX_CLOUD_BASE_URL: "https://api.openai.com/v1",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    coreProc.stdout?.on("data", (c) => coreLogs.push(c.toString()));
    coreProc.stderr?.on("data", (c) => coreLogs.push(c.toString()));

    const base = `http://127.0.0.1:${corePort}`;
    const healthRes = await waitForHttpOk(`${base}/_core/health`, 15_000);
    const health = await healthRes.json();
    assert.equal(health.version, "0.3.59", `期望 workspacex-core 版本 0.3.59，实际 ${health.version}`);

    const modeJson = await fetch(`${base}/_core/mode`).then((r) => r.json());
    assert.equal(modeJson.ok, true);
    assert.equal(modeJson.strict_offline, true);
    assert.equal(modeJson.cloud_region_selectable, false);

    const updateCheck = await fetch(`${base}/_core/update/check`).then((r) => r.json());
    assert.equal(updateCheck.update_available, false);
    assert.equal(updateCheck.strict_offline, true);

    const pullRes = await fetch(`${base}/_core/models/pull`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "qwen3.5:4b" }),
    });
    assert.equal(pullRes.status, 403);
    const pullJson = await pullRes.json();
    assert.equal(pullJson.errorCode, "STRICT_OFFLINE_BLOCKED");

    const loginRes = await fetch(`${base}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "me@local.workspacex", password: "strict-offline-local" }),
    });
    assert.equal(loginRes.status, 200);
    const loginJson = await loginRes.json();
    assert.equal(loginJson.orgs[0], "org-local-workspace");
    assert.equal(typeof loginJson.sessionToken, "string");
    assert.equal(loginJson.sessionToken.startsWith("wsx-offline-"), true);

    const authHeaders = {
      authorization: `Bearer ${loginJson.sessionToken}`,
      "content-type": "application/json",
    };

    const meRes = await fetch(`${base}/api/identity/me`, { headers: authHeaders });
    assert.equal(meRes.status, 200);
    const meJson = await meRes.json();
    assert.equal(meJson.org?.id, "org-local-workspace");
    assert.equal(meJson.org?.name, "我的本地工作区");

    const tagsJson = await fetch(`http://127.0.0.1:${ollamaPort}/api/tags`).then((r) => r.json());
    const installedModelNames = (tagsJson.models ?? []).map((m) => m.name);

    let chatResult = null;
    if (mode === "missing") {
      assert.equal(installedModelNames.length, 0);
      const sseText = await fetch(`${base}/api/copilotkit`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          messages: [{ role: "user", content: "离线无模型时请告诉我怎么导入模型" }],
        }),
      }).then((r) => r.text());
      assert.equal(sseText.includes("LOCAL_CHAT_MODEL_UNAVAILABLE"), true);
      assert.equal(sseText.includes("导入离线模型包"), true);

      const projectsRes = await fetch(`${base}/api/projects?orgId=org-local-workspace`, { headers: authHeaders });
      assert.equal(projectsRes.status, 200);
      const brainRes = await fetch(`${base}/api/knowledge-graph/personal`, { headers: authHeaders });
      assert.equal(brainRes.status, 200);

      chatResult = {
        ok: false,
        code: "LOCAL_CHAT_MODEL_UNAVAILABLE",
        hasImportGuidance: sseText.includes("导入离线模型包"),
        projectsStatus: projectsRes.status,
        personalBrainStatus: brainRes.status,
      };
    } else {
      const chatModel = installedModelNames.find((n) => n.startsWith("qwen3.5:4b")) ?? "qwen3.5:4b-mlx";
      const polRes = await fetch(`${base}/_core/model-routing-policy`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          preset: "local-only",
          slots: {
            "chat.fast": { target: "local", modelId: chatModel, costTier: "free" },
            "chat.reasoning": { target: "local", modelId: chatModel, costTier: "free" },
          },
        }),
      });
      assert.equal(polRes.ok, true);

      const sseText = await fetch(`${base}/api/copilotkit`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          messages: [{ role: "user", content: "请仅用中文简短回复“严格离线就绪”四个字，不要解释。" }],
        }),
      }).then((r) => r.text());

      assert.equal(sseText.includes("RUN_FINISHED"), true, `期望完整包流式完成 RUN_FINISHED，实际: ${sseText.slice(0, 400)}`);
      const deltas = [];
      for (const line of sseText.split("\n")) {
        if (!line.startsWith("data:")) continue;
        try {
          const evt = JSON.parse(line.slice(5).trim());
          if (evt.type === "TEXT_MESSAGE_CONTENT" && typeof evt.delta === "string") {
            deltas.push(evt.delta);
          }
        } catch {
          /* ignore non-json lines */
        }
      }
      const replyText = deltas.join("").trim();
      assert.ok(replyText.length > 0, "完整包离线问答回复不能为空");
      chatResult = {
        ok: true,
        chatModel,
        replyText,
      };
    }

    const nonLoopbackSockets = inspectNonLoopbackSockets([ollamaProc.pid, coreProc.pid]);
    assert.deepEqual(nonLoopbackSockets, [], `检测到非回环套接字: ${JSON.stringify(nonLoopbackSockets)}`);

    return {
      mode,
      coreVersion: health.version,
      elapsedMs: Date.now() - caseStarted,
      strictOfflineMode: modeJson.strict_offline,
      cloudRegionSelectable: modeJson.cloud_region_selectable,
      updateCheckBlocked: updateCheck.update_available === false && updateCheck.strict_offline === true,
      modelPullStatus: pullRes.status,
      activeOrg: meJson.org,
      installedModels: installedModelNames,
      chatVerification: chatResult,
      nonLoopbackSockets,
    };
  } finally {
    await stopChild(coreProc);
    await stopChild(ollamaProc);
    await rm(tempRoot, { recursive: true, force: true });
  }
}

const startedAt = new Date().toISOString();
const preflightChecks = await verifyKernelOffline();
const ollamaBin = resolveOllamaBin();
const fullModelsDir = resolveModelsSource();
const emptyModelsRoot = await mkdtemp(join(tmpdir(), "wsx-pb06-v0359-empty-models-"));

let missingWeights;
let fullBundle;
try {
  missingWeights = await runCoreCase({
    mode: "missing",
    modelsDir: emptyModelsRoot,
    ollamaBin,
  });
  fullBundle = await runCoreCase({
    mode: "full",
    modelsDir: fullModelsDir,
    ollamaBin,
  });
} finally {
  await rm(emptyModelsRoot, { recursive: true, force: true });
}

const outputDir = resolve(
  values.output ?? join(ROOT, "evidence", "personal-brain", "pb06-strict-offline"),
);
await mkdir(outputDir, { recursive: true });
const reportPath = join(outputDir, "v0359-core-report.json");
const report = {
  pbItem: "PB06",
  desktopStack: "apps/desktop-tauri + crates/workspacex-core v0.3.59",
  issueRef: "#8896",
  startedAt,
  completedAt: new Date().toISOString(),
  offlineEnforcement: {
    mechanism: "macOS sandbox-exec (deny network-outbound (remote ip)) + allow localhost:*",
    preflightChecks,
  },
  results: {
    missingWeights,
    fullBundle,
  },
};
await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
console.log(`[PB06 v0.3.59] 严格离线双态真机验收通过 -> ${reportPath}`);
