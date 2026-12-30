#!/usr/bin/env node
/**
 * PB06 —— 严格离线启动与缺件处理真机验收探针（Refs #8896）。
 *
 * 在 macOS `sandbox-exec` 内核级禁非回环 IP 出站（仅放行 localhost:* 与 Unix 域套接字）环境下，
 * 对 Electron 桌面端分别验证：
 *   1. 缺权重包（missing-weights）：冷启动零拉取模型，全进程（electron-main / web / api /
 *      deep-agent / ollama / skill-sandbox / asr-gateway）非回环外联尝试 0 次；首启免登录自动
 *      落入本机标准工作区 `我的本地工作区`；无参 `GET /identity/me` 与 `/identity/local-org/runtime`
 *      均返回 HTTP 200；聊天发送诚实提示缺模型并呈现「打开本机模型管理 / 导入离线模型包」一键入口，
 *      同时 `/brain`、`/projects` 与既有文字仍可正常离线查阅。
 *   2. 完整包（full-bundle）：携带 `qwen3.5:4b-mlx` 与 `qwen3-embedding:0.6b` 离线冷启动 + 热重启，
 *      全进程非回环外联尝试 0 次；本机模型管理面板正确将已安装的 `Qwen3.5 4B MLX` 识别为就绪推荐模型；
 *      真实本地模型完成中文问答。
 */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { constants as fsConstants, existsSync } from "node:fs";
import {
  chmod, copyFile, cp, mkdir, mkdtemp, readFile, rm, stat, statfs, writeFile,
} from "node:fs/promises";
import { createRequire } from "node:module";
import net from "node:net";
import { homedir, tmpdir } from "node:os";
import { basename, delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const DESKTOP_DIR = join(ROOT, "apps", "desktop");
const WEB_DIR = join(ROOT, "apps", "web");

const { values } = parseArgs({
  options: {
    output: { type: "string" },
    "models-source": { type: "string" },
    case: { type: "string" },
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
    console.error("PB06 离线内核沙箱脚本当前仅支持 macOS (sandbox-exec)。");
    process.exit(2);
  }
  const childArgs = [
    "-p",
    SANDBOX_PROFILE,
    process.execPath,
    fileURLToPath(import.meta.url),
    "--inside-sandbox",
    ...process.argv.slice(2),
  ];
  const cleanEnv = { ...process.env };
  delete cleanEnv.ELECTRON_RUN_AS_NODE;
  const r = spawnSync("/usr/bin/sandbox-exec", childArgs, { stdio: "inherit", env: cleanEnv });
  process.exit(r.status ?? 1);
}

const selectedCase = values.case ?? "both";
if (!["both", "missing", "full"].includes(selectedCase)) {
  throw new Error(`Invalid --case=${selectedCase}; expected both | missing | full`);
}

const outputDir = resolve(
  values.output ?? join(ROOT, "evidence", "personal-brain", "pb06-strict-offline"),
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

async function verifyKernelOffline() {
  const checks = [];
  for (const target of ["https://1.1.1.1", "https://registry.ollama.ai", "https://files.workspacex.cn"]) {
    const started = Date.now();
    try {
      await fetch(target, { signal: AbortSignal.timeout(3_000) });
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
  if (checks.some((c) => !c.blocked)) {
    throw new Error(`离线沙箱自检失败：存在未被阻断的公网目标 ${JSON.stringify(checks)}`);
  }
  return checks;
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
  throw new Error(`本机端口已被占用，无法执行干净冷启动测算：${busy.join(", ")}`);
}

async function prepareAuditHarness(auditRoot) {
  const binDir = join(auditRoot, "bin");
  await mkdir(binDir, { recursive: true });
  const auditLogPath = join(auditRoot, "outbound-attempts.jsonl");
  const dialogLogPath = join(auditRoot, "native-dialogs.jsonl");
  await writeFile(auditLogPath, "", "utf8");
  await writeFile(dialogLogPath, "", "utf8");

  const nodeHookPath = join(auditRoot, "node-net-audit.cjs");
  await writeFile(
    nodeHookPath,
    `"use strict";
const fs = require("node:fs");
const net = require("node:net");
const dns = require("node:dns");
const dgram = require("node:dgram");

const logFile = process.env.WSX_NET_AUDIT_LOG;
function detectService() {
  if (process.versions && process.versions.electron && process.type === "browser") return "electron-main";
  const argv = process.argv.join(" ");
  const cwd = process.cwd();
  if (argv.includes("skill-sandbox") || cwd.endsWith("skill-sandbox")) return "skill-sandbox";
  if (argv.includes("local-asr-gateway") || cwd.endsWith("local-asr-gateway")) return "asr-gateway";
  if (argv.includes("migrate-cli")) return "seed:migrate";
  if (argv.includes("provision-admin")) return "seed:provision-admin";
  if (argv.includes("seed-local-models")) return "seed:models";
  if (argv.includes("backfill-")) return "seed:backfill";
  if (argv.includes("main.bundle.mjs") || cwd.endsWith("/apps/api")) return "api";
  if (argv.includes("server.js") || argv.includes("next") || cwd.endsWith("/apps/web")) return "web";
  return "node-child";
}
const service = detectService();

function isLoopbackHost(host) {
  if (!host) return true;
  const h = String(host).trim().toLowerCase().replace(/^\\[|\\]$/g, "");
  return (
    h === "127.0.0.1" ||
    h === "::1" ||
    h === "::ffff:127.0.0.1" ||
    h === "0.0.0.0" ||
    h === "::" ||
    h === "localhost" ||
    h.endsWith(".localhost")
  );
}

function record(op, host, port, extra) {
  if (!logFile || isLoopbackHost(host)) return;
  try {
    fs.appendFileSync(
      logFile,
      JSON.stringify({
        ts: new Date().toISOString(),
        layer: "node",
        service,
        pid: process.pid,
        ppid: process.ppid,
        op,
        host: String(host),
        port: port ?? null,
        ...(extra ? { extra } : {}),
      }) + "\\n"
    );
  } catch {}
}

const origConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const first = args[0];
  if (typeof first === "object" && first !== null && !Array.isArray(first)) {
    if (!first.path) record("net.connect", first.host || "127.0.0.1", first.port);
  } else if (typeof first === "number") {
    const host = typeof args[1] === "string" ? args[1] : "127.0.0.1";
    record("net.connect", host, first);
  }
  return origConnect.apply(this, args);
};

const origLookup = dns.lookup;
dns.lookup = function (hostname, ...rest) {
  record("dns.lookup", hostname, null);
  return origLookup.call(this, hostname, ...rest);
};
if (dns.promises && dns.promises.lookup) {
  const origPromLookup = dns.promises.lookup;
  dns.promises.lookup = function (hostname, ...rest) {
    record("dns.promises.lookup", hostname, null);
    return origPromLookup.call(this, hostname, ...rest);
  };
}

const origSend = dgram.Socket.prototype.send;
dgram.Socket.prototype.send = function (...args) {
  if (typeof args[1] === "number" && typeof args[2] === "string") {
    record("dgram.send", args[2], args[1]);
  } else if (typeof args[3] === "number" && typeof args[4] === "string") {
    record("dgram.send", args[4], args[3]);
  }
  return origSend.apply(this, args);
};

if (typeof globalThis.fetch === "function") {
  const origFetch = globalThis.fetch;
  globalThis.fetch = function (input, init) {
    try {
      const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input?.url;
      if (raw) {
        const u = new URL(raw);
        record("fetch", u.hostname, u.port || (u.protocol === "https:" ? 443 : 80), u.href);
      }
    } catch {}
    return origFetch.call(this, input, init);
  };
}
`,
    "utf8",
  );

  const nodeWrapper = join(binDir, "node");
  await writeFile(
    nodeWrapper,
    `#!/bin/sh\nexec "${process.execPath}" --require "${nodeHookPath}" "$@"\n`,
    "utf8",
  );
  await chmod(nodeWrapper, 0o755);

  const electronAppDir = join(auditRoot, "electron-app");
  await mkdir(electronAppDir, { recursive: true });
  const desktopPkg = JSON.parse(await readFile(join(DESKTOP_DIR, "package.json"), "utf8"));
  await writeFile(
    join(electronAppDir, "package.json"),
    JSON.stringify({ name: desktopPkg.name, productName: desktopPkg.productName, version: desktopPkg.version, main: "index.cjs" }, null, 2),
    "utf8",
  );
  await writeFile(
    join(electronAppDir, "index.cjs"),
    `"use strict";
require(${JSON.stringify(nodeHookPath)});
const fs = require("node:fs");
const { app, dialog, powerSaveBlocker, session } = require("electron");
if (process.env.WSX_SHOW_WINDOW !== "1") {
  app.commandLine.appendSwitch("disable-background-timer-throttling");
  app.commandLine.appendSwitch("disable-renderer-backgrounding");
  app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");
  if (app.dock && typeof app.dock.hide === "function") {
    try { app.dock.hide(); } catch {}
  }
  app.on("browser-window-created", (_event, bw) => {
    try {
      bw.setPosition(-12000, -12000, false);
      bw.show = () => {
        try {
          bw.setPosition(-12000, -12000, false);
          bw.showInactive();
        } catch {}
      };
      bw.focus = () => {};
    } catch {}
  });
}
const logFile = process.env.WSX_NET_AUDIT_LOG;
const dialogFile = process.env.WSX_DIALOG_AUDIT_LOG;
function recordDialog(kind, payload) {
  if (!dialogFile) return;
  try {
    fs.appendFileSync(dialogFile, JSON.stringify({ ts: new Date().toISOString(), kind, ...payload }) + "\\n");
  } catch {}
}
dialog.showMessageBox = async function (...args) {
  const opts = (args.length > 1 ? args[1] : args[0]) || {};
  recordDialog("showMessageBox", {
    type: opts.type || null,
    title: opts.title || null,
    message: opts.message || null,
    detail: opts.detail || null,
    buttons: opts.buttons || [],
  });
  const cancelIdx = typeof opts.cancelId === "number" ? opts.cancelId : Math.max(0, (opts.buttons?.length ?? 1) - 1);
  return { response: cancelIdx, checkboxChecked: false };
};
dialog.showErrorBox = function (title, content) {
  recordDialog("showErrorBox", { title, content });
};
function isLoopUrl(u) {
  try {
    const parsed = new URL(u);
    if (["data:", "blob:", "file:", "devtools:", "chrome-extension:"].includes(parsed.protocol)) return true;
    const h = String(parsed.hostname || "").trim().toLowerCase().replace(/^\\[|\\]$/g, "");
    return h === "127.0.0.1" || h === "::1" || h === "localhost" || h.endsWith(".localhost");
  } catch {
    return true;
  }
}
app.whenReady().then(() => {
  for (const [name, ses] of [
    ["defaultSession", session.defaultSession],
    ["workspace-models", session.fromPartition("workspace-models")],
  ]) {
    ses.webRequest.onBeforeRequest((details, callback) => {
      if (logFile && !isLoopUrl(details.url)) {
        try {
          fs.appendFileSync(
            logFile,
            JSON.stringify({
              ts: new Date().toISOString(),
              layer: "electron-webRequest",
              service: "chromium:" + name,
              pid: process.pid,
              op: details.method,
              url: details.url,
              resourceType: details.resourceType,
            }) + "\\n"
          );
        } catch {}
      }
      callback({});
    });
  }
});
require(${JSON.stringify(join(DESKTOP_DIR, "dist", "main.cjs"))});
`,
    "utf8",
  );

  const pythonSiteDir = join(DESKTOP_DIR, "python", "site");
  let cleanupPythonHook = async () => {};
  if (existsSync(pythonSiteDir)) {
    const siteCustomize = join(pythonSiteDir, "sitecustomize.py");
    const hadOriginal = existsSync(siteCustomize);
    const originalContent = hadOriginal ? await readFile(siteCustomize, "utf8") : null;
    await writeFile(
      siteCustomize,
      `import json, os, sys, datetime
_log = os.environ.get("WSX_NET_AUDIT_LOG")
def _is_loopback(h):
    if not h:
        return True
    s = str(h).strip().lower().strip("[]")
    return s in ("127.0.0.1", "::1", "::ffff:127.0.0.1", "0.0.0.0", "::", "localhost") or s.endswith(".localhost")
def _hook(event, args):
    if not _log:
        return
    try:
        if event == "socket.getaddrinfo":
            host, port = args[0], args[1]
            if isinstance(host, bytes):
                host = host.decode("utf-8", "ignore")
            if not _is_loopback(host):
                with open(_log, "a", encoding="utf-8") as f:
                    f.write(json.dumps({"ts": datetime.datetime.now(datetime.timezone.utc).isoformat(), "layer": "python", "service": "deep-agent", "pid": os.getpid(), "op": event, "host": str(host), "port": port}) + "\\n")
        elif event in ("socket.connect", "socket.sendto"):
            addr = args[1]
            if isinstance(addr, tuple) and len(addr) >= 2:
                host, port = addr[0], addr[1]
                if not _is_loopback(host):
                    with open(_log, "a", encoding="utf-8") as f:
                        f.write(json.dumps({"ts": datetime.datetime.now(datetime.timezone.utc).isoformat(), "layer": "python", "service": "deep-agent", "pid": os.getpid(), "op": event, "host": str(host), "port": port}) + "\\n")
    except Exception:
        pass
sys.addaudithook(_hook)
`,
      "utf8",
    );
    cleanupPythonHook = async () => {
      if (hadOriginal && originalContent !== null) await writeFile(siteCustomize, originalContent, "utf8");
      else await rm(siteCustomize, { force: true });
    };
  }

  return { binDir, electronAppDir, auditLogPath, dialogLogPath, cleanupPythonHook };
}

function classifyProcessRole(comm, args) {
  if (args.includes("ollama") && args.includes("serve")) return "ollama";
  if (args.includes("deep_agent_service") || args.includes("uvicorn")) return "deep-agent";
  if (args.includes("skill-sandbox")) return "skill-sandbox";
  if (args.includes("local-asr-gateway")) return "asr-gateway";
  if (args.includes("main.bundle.mjs") || args.includes("apps/api")) return "api";
  if (args.includes("standalone/apps/web/server.js") || args.includes("next")) return "web";
  if (args.includes("--type=renderer")) return "electron-renderer";
  if (args.includes("--type=gpu-process")) return "electron-gpu";
  if (args.includes("--type=utility") && args.includes("network.mojom.NetworkService")) return "electron-network-service";
  if (args.includes("--type=utility")) return "electron-utility";
  if (comm.includes("Electron") || args.includes("dist/main.cjs")) return "electron-main";
  return basename(comm) || "other";
}

function sampleProcessTreeAndSockets(rootPid, ledgerPids) {
  const observedProcesses = new Map();
  const nonLoopbackSockets = [];
  const listeningSockets = [];
  try {
    const psOut = execFileSync("ps", ["-axo", "pid=,ppid=,comm=,args="], { encoding: "utf8" });
    const rows = [];
    for (const line of psOut.split("\n")) {
      const m = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line);
      if (!m) continue;
      rows.push({ pid: Number(m[1]), ppid: Number(m[2]), comm: m[3], args: m[4] });
    }
    const treePids = new Set([rootPid, ...ledgerPids]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const r of rows) {
        if (treePids.has(r.ppid) && !treePids.has(r.pid)) {
          treePids.add(r.pid);
          changed = true;
        }
      }
    }
    for (const r of rows) {
      if (!treePids.has(r.pid)) continue;
      observedProcesses.set(r.pid, {
        pid: r.pid,
        ppid: r.ppid,
        role: classifyProcessRole(r.comm, r.args),
        comm: basename(r.comm),
      });
    }
    if (treePids.size > 0) {
      const pidArg = [...treePids].join(",");
      let lsofOut = "";
      try {
        lsofOut = execFileSync("lsof", ["-a", "-p", pidArg, "-i", "-n", "-P"], {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
        });
      } catch (e) {
        lsofOut = typeof e?.stdout === "string" ? e.stdout : "";
      }
      for (const line of lsofOut.split("\n").slice(1)) {
        if (!line.trim()) continue;
        const parts = line.trim().split(/\s+/);
        const pid = Number(parts[1]);
        const nameField = parts.slice(8).join(" ");
        const procInfo = observedProcesses.get(pid);
        if (nameField.includes("(LISTEN)")) {
          listeningSockets.push({ pid, role: procInfo?.role ?? "unknown", endpoint: nameField });
          continue;
        }
        const arrowIdx = nameField.indexOf("->");
        if (arrowIdx >= 0) {
          const remote = nameField.slice(arrowIdx + 2).split(/\s+/)[0] ?? "";
          const isLoop =
            remote.startsWith("127.0.0.1:") ||
            remote.startsWith("[::1]:") ||
            remote.startsWith("[::ffff:127.0.0.1]:");
          if (!isLoop) {
            nonLoopbackSockets.push({ pid, role: procInfo?.role ?? "unknown", socket: nameField });
          }
        }
      }
    }
  } catch {}
  return { observedProcesses, listeningSockets, nonLoopbackSockets };
}

async function cloneSelectiveModels(sourceStore, bundleModelsDest, profileModelsDest) {
  const wanted = [
    ["qwen3.5", "4b-mlx"],
    ["qwen3-embedding", "0.6b"],
  ];
  await rm(bundleModelsDest, { recursive: true, force: true });
  await mkdir(join(bundleModelsDest, "blobs"), { recursive: true });

  const disk = await statfs(ROOT);
  const freeBytes = disk.bavail * disk.bsize;
  // APFS zero-copy preclone large blobs (>500 MB) so importModels validates manifests cleanly without duplicating 4.6 GB disk blocks
  const precloneLargeBlobs = freeBytes < 35 * 1024 ** 3;
  const preclonedBlobs = [];

  for (const [name, tag] of wanted) {
    const relManifest = join("manifests", "registry.ollama.ai", "library", name, tag);
    const srcManifest = join(sourceStore, relManifest);
    if (!existsSync(srcManifest)) {
      throw new Error(`本机模型库缺少 ${name}:${tag} (${srcManifest})`);
    }
    await mkdir(dirname(join(bundleModelsDest, relManifest)), { recursive: true });
    await copyFile(srcManifest, join(bundleModelsDest, relManifest), fsConstants.COPYFILE_FICLONE);
    const manifest = JSON.parse(await readFile(srcManifest, "utf8"));
    const digests = [manifest.config.digest, ...manifest.layers.map((l) => l.digest)];
    for (const d of digests) {
      const blobName = d.replace(":", "-");
      const srcBlob = join(sourceStore, "blobs", blobName);
      const dstBlob = join(bundleModelsDest, "blobs", blobName);
      if (!existsSync(dstBlob)) {
        await copyFile(srcBlob, dstBlob, fsConstants.COPYFILE_FICLONE);
      }
      const sz = (await stat(srcBlob)).size;
      if (precloneLargeBlobs && sz > 500 * 1024 * 1024) {
        await mkdir(join(profileModelsDest, "blobs"), { recursive: true });
        const profileBlob = join(profileModelsDest, "blobs", blobName);
        if (!existsSync(profileBlob)) {
          await copyFile(srcBlob, profileBlob, fsConstants.COPYFILE_FICLONE);
          preclonedBlobs.push({ model: `${name}:${tag}`, blob: blobName, bytes: sz });
        }
      }
    }
  }
  return { freeBytesBefore: freeBytes, precloneLargeBlobs, preclonedBlobs };
}

function parseOllamaPortFromDesktopLog(desktopLogText) {
  const m = /starting bundled [0-9.]+ on (\d+)/.exec(desktopLogText);
  if (m) return Number(m[1]);
  if (desktopLogText.includes("no Ollama on the port; starting ours")) return 11434;
  return 11435;
}

async function runSingleRun({ mode, modelsSource, caseOutputDir }) {
  await mkdir(caseOutputDir, { recursive: true });
  await assertRequiredPortsFree();

  const requireDesktop = createRequire(join(DESKTOP_DIR, "package.json"));
  const electronExecutable = requireDesktop("electron");
  const requireWeb = createRequire(join(WEB_DIR, "package.json"));
  const { expect } = requireWeb("@playwright/test");
  const { _electron } = createRequire(requireWeb.resolve("@playwright/test"))("playwright");

  const tempRoot = await mkdtemp(join(tmpdir(), `wsx-pb06-${mode}-`));
  const profileDir = join(tempRoot, "user-data");
  const auditDir = join(tempRoot, "audit");
  await mkdir(profileDir, { recursive: true });
  const bundleModelsDir = join(DESKTOP_DIR, "models");

  const { binDir, electronAppDir, auditLogPath, dialogLogPath, cleanupPythonHook } = await prepareAuditHarness(auditDir);

  const tsxCli = createRequire(join(ROOT, "package.json")).resolve("tsx/cli");
  const doctorRun = spawnSync(
    process.execPath,
    [tsxCli, join(ROOT, "packages", "local-runtime", "src", "cli.ts"), "doctor", "--data-dir", join(profileDir, "local"), "--repo-root", ROOT],
    { encoding: "utf8" },
  );
  const doctorPreflight = JSON.parse(doctorRun.stdout);
  if (!doctorPreflight.ok) {
    throw new Error(`runDoctor 硬件预检未通过：${doctorPreflight.findings.join(" | ")}`);
  }

  let diskNote = null;
  if (mode === "missing") {
    await rm(bundleModelsDir, { recursive: true, force: true });
  } else {
    if (!modelsSource) throw new Error("未找到本机 Ollama 模型源目录，无法构造完整包。");
    diskNote = await cloneSelectiveModels(modelsSource, bundleModelsDir, join(profileDir, "local", "models"));
  }

  const allProcesses = new Map();
  const allListening = new Map();
  const allNonLoopbackSockets = [];
  const rendererExternalRequests = [];

  let app = null;
  let sampler = null;
  const electronStdLogs = [];
  const launchStartedAt = Date.now();

  try {
    const childEnv = {
      ...process.env,
      PATH: `${binDir}${delimiter}${join(DESKTOP_DIR, "bin")}${delimiter}${process.env.PATH ?? ""}`,
      WSX_NET_AUDIT_LOG: auditLogPath,
      WSX_DIALOG_AUDIT_LOG: dialogLogPath,
      NEXT_TELEMETRY_DISABLED: "1",
      COPILOTKIT_TELEMETRY_DISABLED: "1",
      WORKSPACEX_STRICT_OFFLINE: "1",
    };
    delete childEnv.WORKSPACEX_CLOUD_URL;
    delete childEnv.ELECTRON_RUN_AS_NODE;

    app = await _electron.launch({
      executablePath: electronExecutable,
      cwd: DESKTOP_DIR,
      args: ["--no-sandbox", electronAppDir, `--user-data-dir=${profileDir}`, "--lang=zh-CN"],
      env: childEnv,
      timeout: 300_000,
    });
    app.process().stdout?.on("data", (chunk) => electronStdLogs.push(`[stdout] ${chunk.toString()}`));
    app.process().stderr?.on("data", (chunk) => electronStdLogs.push(`[stderr] ${chunk.toString()}`));
    app.process().on("exit", (code, signal) => electronStdLogs.push(`[exit] code=${code} signal=${signal}`));

    const mainPid = app.process().pid;
    const pollTree = async () => {
      const ledgerPids = [];
      const ledgerPath = join(profileDir, "local", "run", "children.json");
      if (existsSync(ledgerPath)) {
        try {
          const parsed = JSON.parse(await readFile(ledgerPath, "utf8"));
          if (Array.isArray(parsed)) {
            for (const entry of parsed) {
              const pidNum = Number(entry?.pid);
              if (Number.isInteger(pidNum) && pidNum > 0) {
                ledgerPids.push(pidNum);
                if (typeof entry?.name === "string" && !allProcesses.has(pidNum)) {
                  allProcesses.set(pidNum, { pid: pidNum, ppid: mainPid, role: entry.name, comm: entry.name });
                }
              }
            }
          }
        } catch {}
      }
      if (!allProcesses.has(mainPid)) {
        allProcesses.set(mainPid, { pid: mainPid, ppid: process.pid, role: "electron-main", comm: "Electron" });
      }
      const snap = sampleProcessTreeAndSockets(mainPid, ledgerPids);
      for (const [pid, info] of snap.observedProcesses) allProcesses.set(pid, info);
      for (const ls of snap.listeningSockets) allListening.set(`${ls.role}:${ls.endpoint}`, ls);
      for (const s of snap.nonLoopbackSockets) allNonLoopbackSockets.push({ ts: new Date().toISOString(), ...s });
    };
    await pollTree();
    sampler = setInterval(() => { void pollTree(); }, 500);

    const page = await app.firstWindow({ timeout: 240_000 });
    page.on("request", (req) => {
      const url = req.url();
      try {
        const u = new URL(url);
        if (["http:", "https:", "ws:", "wss:"].includes(u.protocol)) {
          const h = u.hostname.toLowerCase();
          if (h !== "127.0.0.1" && h !== "::1" && h !== "localhost" && !h.endsWith(".localhost")) {
            rendererExternalRequests.push({ ts: new Date().toISOString(), method: req.method(), url, resourceType: req.resourceType() });
          }
        }
      } catch {}
    });

    // D-PB-01 Option A: 断言免登录自动交接成功落入 /home（不得卡在 /login）
    await expect(page).toHaveURL(/http:\/\/127\.0\.0\.1:3100\/(home|projects|chat)/, { timeout: 420_000 });
    const coldStartReadyMs = Date.now() - launchStartedAt;
    // 等待超过 VersionUpdatePill 1500ms 定时器，确认自动更新检查被严格离线模式拦截且 0 外发
    await page.waitForTimeout(3_000);
    const coldStartLandingUrl = page.url();
    const autoSignInSucceeded = !/\/login(?:[?#]|$)/.test(coldStartLandingUrl);
    assert.equal(autoSignInSucceeded, true, `首启免登录未生效，停留在 ${coldStartLandingUrl}`);
    await page.screenshot({ path: join(caseOutputDir, `${mode}-01-auto-signin-home.png`), timeout: 15_000 });

    const uiSession = await page.evaluate(() => {
      try {
        const raw = window.localStorage.getItem("wsx.session");
        const meta = raw ? JSON.parse(raw) : null;
        const sessionToken = window.localStorage.getItem("wsx.sessionToken") ?? meta?.sessionToken ?? null;
        return meta ? { ...meta, sessionToken } : sessionToken ? { sessionToken } : null;
      } catch {
        return null;
      }
    });
    assert.ok(uiSession?.sessionToken, "localStorage wsx.sessionToken 缺少 sessionToken");

    // 断言无参 GET /identity/me 与 GET /identity/local-org/runtime 返回 200，且默认组织是「我的本地工作区」
    const authHeader = { authorization: `Bearer ${uiSession.sessionToken}` };
    const [meNoParamRes, runtimeNoParamRes, ledgerRes] = await Promise.all([
      fetch("http://127.0.0.1:3200/identity/me", { headers: authHeader, signal: AbortSignal.timeout(10_000) }),
      fetch("http://127.0.0.1:3200/identity/local-org/runtime", { headers: authHeader, signal: AbortSignal.timeout(10_000) }),
      fetch("http://127.0.0.1:3200/identity/local-org/egress-ledger", { headers: authHeader, signal: AbortSignal.timeout(10_000) }),
    ]);
    assert.equal(meNoParamRes.status, 200, `无参 GET /identity/me 应返回 200，实际 ${meNoParamRes.status}`);
    assert.equal(runtimeNoParamRes.status, 200, `无参 GET /identity/local-org/runtime 应返回 200，实际 ${runtimeNoParamRes.status}`);
    const meNoParamBody = await meNoParamRes.json();
    const runtimeNoParamBody = await runtimeNoParamRes.json();
    const egressLedgerBody = ledgerRes.ok ? await ledgerRes.json() : { httpStatus: ledgerRes.status };
    assert.equal(meNoParamBody?.org?.name, "我的本地工作区", `首启默认组织应为「我的本地工作区」，实际 ${JSON.stringify(meNoParamBody?.org)}`);

    const desktopLogPath = join(profileDir, "local", "desktop.log");
    const desktopLogInitial = existsSync(desktopLogPath) ? await readFile(desktopLogPath, "utf8") : "";
    const ollamaPort = parseOllamaPortFromDesktopLog(desktopLogInitial);
    const ollamaTags = await (await fetch(`http://127.0.0.1:${ollamaPort}/api/tags`, { signal: AbortSignal.timeout(5_000) })).json();

    // 进入 /chat
    await page.goto("http://127.0.0.1:3100/chat", { waitUntil: "domcontentloaded", timeout: 120_000 });
    const composer = page.getByTestId("copilotkit-v2-input");
    await expect(composer).toBeVisible({ timeout: 90_000 });

    // 检查原生本机模型面板（MLX 推荐识别 & 严格离线禁在线下载按钮）
    let nativeModelPanel = null;
    const [openedWindow] = await Promise.all([
      app.waitForEvent("window", { timeout: 15_000 }),
      page.evaluate(() => window.workspaceXDesktop?.openLocalModels?.()),
    ]);
    await openedWindow.waitForLoadState("domcontentloaded");
    await openedWindow.waitForFunction(() => {
      const note = document.getElementById("recommendation-note")?.innerText?.trim() ?? "";
      return note.length > 0 && !note.includes("正在检查") && !note.includes("正在比较");
    }, { timeout: 30_000 });
    nativeModelPanel = await openedWindow.evaluate(() => ({
      active: document.getElementById("active")?.innerText?.trim() ?? "",
      recommendationNote: document.getElementById("recommendation-note")?.innerText?.trim() ?? "",
      canImportOfflinePackage: !(document.getElementById("import")?.hidden ?? true),
      installed: Array.from(document.querySelectorAll("#installed li")).map((el) => el.innerText.trim()),
      recommended: Array.from(document.querySelectorAll("#recommended li")).map((el) => el.innerText.trim()),
      downloadLinksCount: Array.from(document.querySelectorAll("a")).filter((a) => a.getAttribute("href")?.includes("/download/")).length,
    }));
    assert.equal(nativeModelPanel.downloadLinksCount, 0, "严格离线模式下不应展示在线模型下载链接");
    if (mode === "full") {
      assert.ok(
        nativeModelPanel.recommended.some((t) => t.includes("Qwen3.5 4B MLX") && t.includes("当前使用中")),
        `Apple Silicon 已装 MLX 时推荐栏应识别为当前使用中，实际: ${JSON.stringify(nativeModelPanel.recommended)}`,
      );
    }
    await openedWindow.screenshot({ path: join(caseOutputDir, `${mode}-02-native-models.png`), timeout: 15_000 });
    await openedWindow.close();

    let chatVerification = null;
    if (mode === "missing") {
      // 发送一条中文消息：既落库一条既有会话文字，又触发缺模型时的离线引导横幅
      const missingPrompt = "离线既有纪要：星河项目周五前对齐网关验收清单";
      await composer.fill(missingPrompt);
      await page.getByTestId("copilotkit-v2-send").first().click();

      const openModelsBtn = page.getByTestId("copilotkit-v2-open-local-models");
      await expect(openModelsBtn).toBeVisible({ timeout: 45_000 });
      const failureSurface = page.locator('[data-testid="chat-task-workbench-plan-control"], [data-testid="copilotkit-v2-error"]').first();
      await expect(failureSurface).toBeVisible({ timeout: 15_000 });
      await expect(failureSurface).toContainText("导入离线模型包", { timeout: 15_000 });
      const errorBannerText = (await failureSurface.innerText()).trim();
      const chatMessagesText = (await page.getByTestId("copilotkit-v2-messages").innerText()).trim();
      assert.ok(chatMessagesText.includes(missingPrompt), `缺模型时已发出的既有文字应仍可读，实际: ${chatMessagesText}`);
      await page.screenshot({ path: join(caseOutputDir, `${mode}-03-missing-model-guidance.png`), timeout: 15_000 });

      // 点击一键按钮验证真能唤起本机模型管理窗
      const [fromBannerWin] = await Promise.all([
        app.waitForEvent("window", { timeout: 15_000 }),
        openModelsBtn.click(),
      ]);
      await fromBannerWin.waitForLoadState("domcontentloaded");
      await fromBannerWin.close();

      // 验证 /projects 与 /brain 离线可读
      await page.goto("http://127.0.0.1:3100/projects", { waitUntil: "domcontentloaded", timeout: 120_000 });
      await page.waitForTimeout(1_500);
      const projectsExcerpt = (await page.locator("body").innerText()).slice(0, 400);

      await page.goto("http://127.0.0.1:3100/brain", { waitUntil: "domcontentloaded", timeout: 120_000 });
      await expect(page.getByTestId("brain-screen")).toBeVisible({ timeout: 60_000 });
      const brainExcerpt = (await page.getByTestId("brain-screen").innerText()).slice(0, 500);
      await page.screenshot({ path: join(caseOutputDir, `${mode}-04-brain-readable-offline.png`), timeout: 15_000 });

      chatVerification = {
        ok: false,
        errorBannerText,
        openLocalModelsButtonWorked: true,
        existingMessageReadable: chatMessagesText.includes(missingPrompt),
        offlineReadablePages: {
          projectsReadable: projectsExcerpt.length > 0,
          projectsExcerpt,
          brainReadable: brainExcerpt.includes("大脑") || brainExcerpt.length > 0,
          brainExcerpt,
        },
      };
    } else {
      const prompt = "请只用一句话中文回答：二加三等于几？";
      const sendStartedAt = Date.now();
      await composer.fill(prompt);
      await page.getByTestId("copilotkit-v2-send").first().click();
      const answer = page.getByTestId("copilotkit-v2-messages").getByTestId("chat-ai-markdown").last();
      await expect(answer).toContainText(/5|五/, { timeout: 240_000 });
      await expect(page.getByTestId("copilotkit-v2-running-indicator")).toHaveCount(0, { timeout: 60_000 });
      const replyText = (await answer.innerText()).trim();
      const replyElapsedMs = Date.now() - sendStartedAt;
      await page.screenshot({ path: join(caseOutputDir, `${mode}-03-chat-reply.png`), timeout: 15_000 });
      chatVerification = {
        ok: true,
        prompt,
        replyText,
        elapsedMs: replyElapsedMs,
      };
    }

    await pollTree();
    await page.waitForTimeout(1_500);

    const finalDesktopLog = existsSync(desktopLogPath) ? await readFile(desktopLogPath, "utf8") : "";
    const keyLogLines = finalDesktopLog
      .split("\n")
      .filter((l) => l.includes("⚠") || l.includes("[model]") || l.includes("[ollama]") || l.includes("[boot]"));
    await writeFile(join(caseOutputDir, `${mode}-desktop-key.txt`), keyLogLines.join("\n") + "\n", "utf8");

    const closeElectronCleanly = async () => {
      if (!app) return;
      const proc = app.process();
      await app.close().catch(() => {});
      app = null;
      if (proc && proc.exitCode === null) {
        await new Promise((resolve) => {
          const timer = setTimeout(resolve, 15_000);
          proc.once("exit", () => {
            clearTimeout(timer);
            resolve();
          });
        });
      }
      await new Promise((resolve) => setTimeout(resolve, 1_500));
    };

    await closeElectronCleanly();
    if (sampler) { clearInterval(sampler); sampler = null; }

    // 若是 full 模式，再跑一次同一 profileDir 的断网热重启（验证重启同样不拉模型、零外联、保留已登录会话）
    let warmRestart = null;
    if (mode === "full") {
      await assertRequiredPortsFree();
      const restartStartedAt = Date.now();
      app = await _electron.launch({
        executablePath: electronExecutable,
        cwd: DESKTOP_DIR,
        args: ["--no-sandbox", electronAppDir, `--user-data-dir=${profileDir}`, "--lang=zh-CN"],
        env: childEnv,
        timeout: 240_000,
      });
      const warmPage = await app.firstWindow({ timeout: 180_000 });
      await expect(warmPage).toHaveURL(/http:\/\/127\.0\.0\.1:3100\/(home|projects|chat)/, { timeout: 180_000 });
      await warmPage.waitForTimeout(2_500);
      warmRestart = {
        ok: true,
        warmStartReadyMs: Date.now() - restartStartedAt,
        landingUrl: warmPage.url(),
      };
      await closeElectronCleanly();
    }

    const rawAudit = existsSync(auditLogPath) ? (await readFile(auditLogPath, "utf8")).trim() : "";
    const auditEvents = rawAudit ? rawAudit.split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [];
    const totalExternalAttempts = auditEvents.length + rendererExternalRequests.length + allNonLoopbackSockets.length;

    assert.equal(
      totalExternalAttempts,
      0,
      `PB06 严格离线要求全进程 0 外联尝试，实际检测到 ${totalExternalAttempts} 次: ${JSON.stringify({ auditEvents, rendererExternalRequests, allNonLoopbackSockets })}`,
    );

    return {
      mode,
      coldStartReadyMs,
      coldStartLandingUrl,
      autoSignInSucceeded,
      activeOrg: meNoParamBody.org,
      parameterlessIdentityChecks: {
        identityMeStatus: 200,
        localOrgRuntimeStatus: 200,
        localOrgRuntimeAvailable: runtimeNoParamBody.available,
      },
      egressLedger: egressLedgerBody,
      ollamaPort,
      installedModels: (ollamaTags.models ?? []).map((m) => ({ name: m.name, size: m.size })),
      diskNote,
      nativeModelPanel,
      chatVerification,
      warmRestart,
      outboundAudit: {
        totalExternalAttempts,
        auditEvents,
        rendererExternalRequests,
        nonLoopbackSockets: allNonLoopbackSockets,
      },
    };
  } catch (err) {
    if (typeof electronStdLogs !== "undefined" && electronStdLogs.length > 0) {
      console.error(`[PB06:${mode}] electron stdlogs:\n${electronStdLogs.join("").slice(-4000)}`);
    }
    const failDesktopLogPath = join(profileDir, "local", "desktop.log");
    if (existsSync(failDesktopLogPath)) {
      const tail = (await readFile(failDesktopLogPath, "utf8")).split("\n").slice(-60).join("\n");
      console.error(`[PB06:${mode}] desktop.log tail:\n${tail}`);
    }
    if (existsSync(dialogLogPath)) {
      console.error(`[PB06:${mode}] dialog-audit:\n${await readFile(dialogLogPath, "utf8")}`);
    }
    throw err;
  } finally {
    if (sampler) clearInterval(sampler);
    if (app) await app.close().catch(() => {});
    await cleanupPythonHook().catch(() => {});
    await rm(bundleModelsDir, { recursive: true, force: true }).catch(() => {});
    await rm(tempRoot, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }
}

const startedAt = new Date().toISOString();
const sandboxChecks = await verifyKernelOffline();
const modelsSource = resolveModelsSource();

const results = {};
if (selectedCase === "both" || selectedCase === "missing") {
  console.log("==> [PB06] 开始严格离线实测：缺权重包 (missing-weights)...");
  results.missingWeights = await runSingleRun({
    mode: "missing",
    modelsSource,
    caseOutputDir: join(outputDir, "missing"),
  });
  console.log(`✓ [PB06] 缺权重包通过：冷启动 ${results.missingWeights.coldStartReadyMs} ms，全进程外联 ${results.missingWeights.outboundAudit.totalExternalAttempts} 次`);
}

if (selectedCase === "both" || selectedCase === "full") {
  console.log("==> [PB06] 开始严格离线实测：完整包冷启动 + 热重启 (full-bundle)...");
  results.fullBundle = await runSingleRun({
    mode: "full",
    modelsSource,
    caseOutputDir: join(outputDir, "full"),
  });
  console.log(`✓ [PB06] 完整包冷启 + 热重启通过：冷启动 ${results.fullBundle.coldStartReadyMs} ms，全进程外联 ${results.fullBundle.outboundAudit.totalExternalAttempts} 次`);
}

const report = {
  pbItem: "PB06",
  issueRef: "#8896",
  startedAt,
  completedAt: new Date().toISOString(),
  host: {
    platform: process.platform,
    arch: process.arch,
    nodeVersion: process.version,
  },
  offlineEnforcement: {
    mechanism: "macOS sandbox-exec (deny network-outbound (remote ip)) + allow localhost:*",
    preflightChecks: sandboxChecks,
  },
  results,
};

const reportPath = join(outputDir, "report.json");
await writeFile(reportPath, JSON.stringify(report, null, 2) + "\n", "utf8");
console.log(`✅ [PB06] 严格离线实测报告已写入：${reportPath}`);
