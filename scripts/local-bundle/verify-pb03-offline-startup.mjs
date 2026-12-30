#!/usr/bin/env node
/**
 * PB03 —— 断网核查桌面端完整包与缺权重包首次启动及模型调用（Refs #8868）。
 *
 * 在 macOS `sandbox-exec` 内核级禁非回环 IP 出站（仅放行 127.0.0.1 / ::1 / localhost 与本机 Unix 套接字）
 * 的离线环境中，对桌面端（Electron `apps/desktop` + `@repo/local-runtime`）分别执行：
 *   1. 缺权重包（missing-weights）：无随包 LLM/嵌入权重、全新空 userData 目录冷启动；
 *   2. 完整包（full-bundle）：携带 `qwen3.5:4b-mlx` 与 `qwen3-embedding:0.6b` 随包权重、全新 userData 冷启动。
 *
 * 同时通过四层探针逐进程记录外联尝试：
 *   - 内核层：`sandbox-exec` 阻断一切非回环 IP 出网（启动前自检公网 IP / 域名必须 EPERM 失败）；
 *   - Node 子进程层：前置临时 `PATH/node` 包装器注入 `--require node-net-audit.cjs`，拦截所有 Node 子进程
 *     （api / web / skill-sandbox / asr-gateway / seeds）的非回环 `net.connect`、`dns`、`dgram`、`fetch`；
 *   - Python 层：在 `apps/desktop/python/site/sitecustomize.py` 临时挂载 PEP 578 `sys.addaudithook`，
 *     记录 `deep-agent-service` 的非回环 `socket.getaddrinfo` / `socket.connect` / `socket.sendto`；
 *   - Electron / Chromium 与套接字层：挂载 `session.defaultSession`、`workspace-models` 分区 `webRequest`
 *     与 Playwright `page.on("request")`，并以 500ms 周期采样进程树与 `lsof -i -n -P`（覆盖 Go `ollama serve`）。
 */
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { constants as fsConstants, existsSync } from "node:fs";
import {
  chmod, copyFile, cp, mkdir, mkdtemp, readFile, readdir, rm, stat, statfs, writeFile,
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
    console.error("PB03 离线内核沙箱脚本当前仅支持 macOS (sandbox-exec)。");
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
  values.output ?? join(ROOT, "evidence", "personal-brain", "pb03-offline-startup"),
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
  for (const target of ["https://1.1.1.1", "https://registry.ollama.ai"]) {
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

async function assertRequiredPortsFree(timeoutMs = 20_000) {
  // 11434 允许宿主机已有 ollama，local-runtime 会自动启用 11435 独立实例；其余端口必须空闲。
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
  // send(msg, offset, length, port, address, cb) or send(msg, port, address, cb)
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

  // Electron 主进程零侵入引导目录：保留 apps/desktop 的 name/version，在 main.cjs 加载前挂载网络与 webRequest 探针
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
const { app, dialog, session } = require("electron");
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

  // Python PEP 578 audit hook inside bundled python site/sitecustomize.py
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
            if isinstance(addr, tuple) and len(addr) >= 2 and not _is_loopback(addr[0]):
                with open(_log, "a", encoding="utf-8") as f:
                    f.write(json.dumps({"ts": datetime.datetime.now(datetime.timezone.utc).isoformat(), "layer": "python", "service": "deep-agent", "pid": os.getpid(), "op": event, "host": str(addr[0]), "port": addr[1]}) + "\\n")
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
        // e.g. TCP 192.168.1.5:54321->93.184.216.34:443 (SYN_SENT)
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
  // mac-arm64 标准随包组合：聊天模型 qwen3.5:4b-mlx + 嵌入模型 qwen3-embedding:0.6b
  const wanted = [
    ["qwen3.5", "4b-mlx"],
    ["qwen3-embedding", "0.6b"],
  ];
  await rm(bundleModelsDest, { recursive: true, force: true });
  await mkdir(join(bundleModelsDest, "blobs"), { recursive: true });

  const disk = await statfs(ROOT);
  const freeBytes = disk.bavail * disk.bsize;
  // 若磁盘剩余低于 9 GiB，先把 >1 GB 的大权重 blob 以 APFS COPYFILE_FICLONE 预克隆进目标 blobs 目录（不含 manifest），
  // 从而让 importModels 仍然完整执行 planImport、校验并流式拷贝 639 MB 嵌入模型与配置层、写入全部 manifests，且不会打爆磁盘。
  const precloneLargeBlobs = freeBytes < 9 * 1024 ** 3;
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
      if (precloneLargeBlobs && sz > 1024 * 1024 * 1024) {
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

async function runSingleColdStart({ mode, modelsSource, caseOutputDir }) {
  await mkdir(caseOutputDir, { recursive: true });
  await assertRequiredPortsFree();

  const requireDesktop = createRequire(join(DESKTOP_DIR, "package.json"));
  const electronExecutable = requireDesktop("electron");
  const requireWeb = createRequire(join(WEB_DIR, "package.json"));
  const { expect } = requireWeb("@playwright/test");
  const { _electron } = createRequire(requireWeb.resolve("@playwright/test"))("playwright");

  const tempRoot = await mkdtemp(join(tmpdir(), `wsx-pb03-${mode}-`));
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
    throw new Error(`runDoctor 硬件预检未通过（会触发桌面端阻塞弹窗）：${doctorPreflight.findings.join(" | ")}`);
  }
  let diskNote = null;
  if (mode === "missing") {
    await rm(bundleModelsDir, { recursive: true, force: true });
  } else {
    if (!modelsSource) throw new Error("未找到本机 Ollama 模型源目录，无法构造完整包。");
    diskNote = await cloneSelectiveModels(
      modelsSource,
      bundleModelsDir,
      join(profileDir, "local", "models"),
    );
  }

  const allProcesses = new Map();
  const allListening = new Map();
  const allNonLoopbackSockets = [];
  const rendererExternalRequests = [];
  const webRequestExternal = [];

  let app = null;
  let sampler = null;
  const launchStartedAt = Date.now();

  try {
    const childEnv = {
      ...process.env,
      PATH: `${binDir}${delimiter}${join(DESKTOP_DIR, "bin")}${delimiter}${process.env.PATH ?? ""}`,
      WSX_NET_AUDIT_LOG: auditLogPath,
      WSX_DIALOG_AUDIT_LOG: dialogLogPath,
      NEXT_TELEMETRY_DISABLED: "1",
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

    const mainPid = app.process().pid;
    const pollTree = async () => {
      let ledgerPids = [];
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

    // 等待冷启动完成：记录首屏落地 URL（检验 #wsx-local-session 自动登录交接在非 isolated 模式下的真实行为）
    await expect(page).toHaveURL(/http:\/\/127\.0\.0\.1:3100\/(home|chat|login)/, { timeout: 240_000 });
    const coldStartReadyMs = Date.now() - launchStartedAt;
    await page.waitForTimeout(2_000);
    const coldStartLandingUrl = page.url();
    const autoSignInSucceeded = !/\/login(?:[?#]|$)/.test(coldStartLandingUrl);
    await page.screenshot({ path: join(caseOutputDir, `${mode}-00-cold-start-landing.png`), timeout: 15_000 });

    if (!autoSignInSucceeded) {
      const secrets = JSON.parse(await readFile(join(profileDir, "local", "secrets.json"), "utf8"));
      await page.getByRole("textbox", { name: /邮箱|Email/i }).fill("me@local.workspacex");
      await page.getByRole("textbox", { name: /密码|Password/i }).fill(secrets.adminPassword);
      await page.getByRole("button", { name: /^(登录|Sign in)$/i }).click();
      await expect(page).toHaveURL(/http:\/\/127\.0\.0\.1:3100\/(home|chat|projects)/, { timeout: 60_000 });
      await page.waitForTimeout(1_500);
    }
    const uiSessionAfterLogin = await page.evaluate(() => {
      try {
        const raw = window.localStorage.getItem("wsx.session");
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return {
          userId: parsed.userId ?? null,
          currentOrgId: parsed.currentOrgId ?? null,
          orgs: parsed.orgs ?? [],
        };
      } catch {
        return null;
      }
    });
    await page.screenshot({ path: join(caseOutputDir, `${mode}-01-home.png`), timeout: 15_000 });

    const desktopLogPath = join(profileDir, "local", "desktop.log");
    const desktopLogInitial = existsSync(desktopLogPath) ? await readFile(desktopLogPath, "utf8") : "";
    const ollamaPort = parseOllamaPortFromDesktopLog(desktopLogInitial);

    // 读本机隔离 Ollama 的 /api/tags 与 /api/ps
    const ollamaTagsResp = await fetch(`http://127.0.0.1:${ollamaPort}/api/tags`, { signal: AbortSignal.timeout(5_000) });
    const ollamaTags = await ollamaTagsResp.json();

    // 进入 /chat（dev 模式下首次按需编译路由可能超过 30s，显式放宽导航超时）
    await page.goto("http://127.0.0.1:3100/chat", { waitUntil: "domcontentloaded", timeout: 120_000 });
    const composer = page.getByTestId("copilotkit-v2-input");
    await expect(composer).toBeVisible({ timeout: 90_000 });

    // 检查原生「本机模型」管理窗口（通过 Electron preload window.workspaceXDesktop.openLocalModels()）
    let nativeModelPanel = null;
    try {
      const [openedWindow] = await Promise.all([
        app.waitForEvent("window", { timeout: 15_000 }),
        page.evaluate(async () => {
          if (typeof window.workspaceXDesktop?.openLocalModels === "function") {
            return window.workspaceXDesktop.openLocalModels();
          }
          return false;
        }),
      ]);
      if (openedWindow) {
        await openedWindow.waitForLoadState("domcontentloaded");
        await openedWindow.waitForTimeout(2_500);
        nativeModelPanel = await openedWindow.evaluate(() => ({
          device: document.getElementById("device")?.innerText?.trim() ?? "",
          active: document.getElementById("active")?.innerText?.trim() ?? "",
          status: document.getElementById("status")?.innerText?.trim() ?? "",
          recommendationNote: document.getElementById("recommendation-note")?.innerText?.trim() ?? "",
          speechInput: document.getElementById("speech-input")?.innerText?.trim() ?? "",
          speechOutput: document.getElementById("speech-output")?.innerText?.trim() ?? "",
          voiceDialogue: document.getElementById("voice-dialogue")?.innerText?.trim() ?? "",
          canImportOfflinePackage: !(document.getElementById("import")?.hidden ?? true),
          installed: Array.from(document.querySelectorAll("#installed li")).map((el) => el.innerText.trim()),
          recommended: Array.from(document.querySelectorAll("#recommended li")).map((el) => el.innerText.trim()),
        }));
        await openedWindow.screenshot({ path: join(caseOutputDir, `${mode}-02-native-models.png`), timeout: 15_000 });
        await openedWindow.close();
      }
    } catch (err) {
      nativeModelPanel = { error: err instanceof Error ? err.message : String(err) };
    }

    // 同时检查 Web 顶栏「模型管理」对话框（如果当前页面渲染了 local-model-manager-btn）
    let webModelDialogText = null;
    const webModelBtn = page.getByTestId("local-model-manager-btn").first();
    if (await webModelBtn.isVisible().catch(() => false)) {
      await webModelBtn.click();
      const dlg = page.getByTestId("local-model-manager-dialog");
      if (await dlg.isVisible({ timeout: 5_000 }).catch(() => false)) {
        await page.waitForTimeout(800);
        webModelDialogText = (await dlg.innerText()).slice(0, 1500);
        await page.screenshot({ path: join(caseOutputDir, `${mode}-02b-web-model-dialog.png`), timeout: 15_000 });
        await page.keyboard.press("Escape");
        await page.waitForTimeout(300);
      }
    }

    // 首条消息调用测试
    const prompt = "请只用一句话中文回答：二加三等于几？";
    const sendStartedAt = Date.now();
    await composer.fill(prompt);
    await page.getByTestId("copilotkit-v2-send").first().click();

    let firstReply = null;
    if (mode === "full") {
      const messages = page.getByTestId("copilotkit-v2-messages");
      const answer = messages.getByTestId("chat-ai-markdown").last();
      await expect(answer).toContainText(/5|五/, { timeout: 240_000 });
      await expect(page.getByTestId("copilotkit-v2-running-indicator")).toHaveCount(0, { timeout: 60_000 });
      const replyElapsedMs = Date.now() - sendStartedAt;
      const replyText = (await answer.innerText()).trim();
      const psResp = await fetch(`http://127.0.0.1:${ollamaPort}/api/ps`, { signal: AbortSignal.timeout(5_000) });
      const ollamaPs = await psResp.json();
      firstReply = {
        ok: true,
        prompt,
        replyText,
        elapsedMs: replyElapsedMs,
        threadUrl: page.url(),
        ollamaPsModels: (ollamaPs.models ?? []).map((m) => ({
          name: m.name,
          model: m.model,
          size: m.size,
          sizeVram: m.size_vram,
        })),
      };
      await page.screenshot({ path: join(caseOutputDir, `${mode}-03-chat-reply.png`), timeout: 15_000 });
    } else {
      // 缺权重包：等待错误提示或运行指示器结束，验证无云端回退、记录界面反馈
      await page.waitForTimeout(4_000);
      await expect(page.getByTestId("copilotkit-v2-running-indicator")).toHaveCount(0, { timeout: 45_000 }).catch(() => {});
      await page.waitForTimeout(1_500);
      const replyElapsedMs = Date.now() - sendStartedAt;
      const bodyText = await page.locator("main").innerText().catch(() => page.locator("body").innerText());
      const psResp = await fetch(`http://127.0.0.1:${ollamaPort}/api/ps`, { signal: AbortSignal.timeout(5_000) });
      const ollamaPs = await psResp.json();
      firstReply = {
        ok: false,
        prompt,
        elapsedMs: replyElapsedMs,
        threadUrl: page.url(),
        visibleMainTextExcerpt: bodyText.slice(0, 1500),
        ollamaPsModels: ollamaPs.models ?? [],
      };
      await page.screenshot({ path: join(caseOutputDir, `${mode}-03-missing-model-chat.png`), timeout: 15_000 });

      // 验证缺模型时已有文字与界面（/brain、/projects）仍可离线正常查阅
      await page.goto("http://127.0.0.1:3100/brain", { waitUntil: "domcontentloaded", timeout: 120_000 });
      await expect(page.getByTestId("brain-screen")).toBeVisible({ timeout: 60_000 });
      await page.waitForTimeout(1_000);
      const brainHeading = (await page.getByTestId("brain-screen").innerText()).slice(0, 600);
      await page.screenshot({ path: join(caseOutputDir, `${mode}-04-brain-readable.png`), timeout: 15_000 });
      firstReply.existingTextReadableOffline = {
        brainScreenVisible: true,
        brainExcerpt: brainHeading,
      };
    }

    await pollTree();

    // 同步核对 API 自身出站账本与运行时视图（对照四层进程级外联探针）
    let apiLocalAudit = null;
    try {
      const secretsPath = join(profileDir, "local", "secrets.json");
      if (existsSync(secretsPath)) {
        const secrets = JSON.parse(await readFile(secretsPath, "utf8"));
        const loginRes = await fetch("http://127.0.0.1:3200/auth/login", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: "me@local.workspacex", password: secrets.adminPassword }),
          signal: AbortSignal.timeout(8_000),
        });
        if (loginRes.ok) {
          const sess = await loginRes.json();
          const authHeader = { authorization: `Bearer ${sess.sessionToken}` };
          const localOrgRes = await fetch("http://127.0.0.1:3200/identity/local-org", {
            headers: authHeader,
            signal: AbortSignal.timeout(8_000),
          });
          if (localOrgRes.ok) {
            const { org } = await localOrgRes.json();
            if (sess.orgs?.[0] !== org?.id && org?.id) {
              await fetch("http://127.0.0.1:3200/auth/switch-org", {
                method: "POST",
                headers: { ...authHeader, "content-type": "application/json" },
                body: JSON.stringify({ toOrgId: org.id }),
                signal: AbortSignal.timeout(8_000),
              });
            }
          }
          const [ledgerRes, runtimeRes] = await Promise.all([
            fetch("http://127.0.0.1:3200/identity/local-org/egress-ledger", { headers: authHeader, signal: AbortSignal.timeout(8_000) }),
            fetch("http://127.0.0.1:3200/identity/local-org/runtime", { headers: authHeader, signal: AbortSignal.timeout(8_000) }),
          ]);
          apiLocalAudit = {
            egressLedger: ledgerRes.ok ? await ledgerRes.json() : { httpStatus: ledgerRes.status },
            runtimeStatus: runtimeRes.ok ? await runtimeRes.json() : { httpStatus: runtimeRes.status },
          };
        }
      }
    } catch (err) {
      apiLocalAudit = { error: err instanceof Error ? err.message : String(err) };
    }

    // 采集日志摘要（等待后台 model preflight 落入日志）
    await page.waitForTimeout(2_000);
    const finalDesktopLog = existsSync(desktopLogPath) ? await readFile(desktopLogPath, "utf8") : "";
    const warningLines = finalDesktopLog
      .split("\n")
      .filter((l) => l.includes("⚠") || l.includes("[model]") || l.includes("[ollama]") || l.includes("[boot]") || l.includes("[web]"));
    await writeFile(join(caseOutputDir, `${mode}-desktop-key.txt`), warningLines.join("\n") + "\n", "utf8");

    const ollamaLogPath = join(profileDir, "local", "logs", "ollama.log");
    const ollamaLogLines = existsSync(ollamaLogPath)
      ? (await readFile(ollamaLogPath, "utf8")).split("\n").filter((l) => /pull|registry|cloud|error|warn|GIN/i.test(l)).slice(-60)
      : [];

    await app.close();
    app = null;
    if (sampler) { clearInterval(sampler); sampler = null; }

    // 解析 native-dialogs.jsonl
    const rawDialogs = existsSync(dialogLogPath) ? (await readFile(dialogLogPath, "utf8")).trim() : "";
    const nativeDialogs = rawDialogs
      ? rawDialogs.split("\n").filter(Boolean).map((line) => JSON.parse(line))
      : [];

    // 解析 outbound-attempts.jsonl
    const rawAudit = existsSync(auditLogPath) ? (await readFile(auditLogPath, "utf8")).trim() : "";
    const auditEvents = rawAudit
      ? rawAudit.split("\n").filter(Boolean).map((line) => JSON.parse(line))
      : [];
    for (const ev of auditEvents) {
      if (ev.layer === "electron-webRequest") webRequestExternal.push(ev);
    }

    // 按进程角色汇总外联尝试
    const roleSummary = {};
    for (const info of allProcesses.values()) {
      if (!roleSummary[info.role]) {
        roleSummary[info.role] = { role: info.role, processCount: 0, outboundAttempts: 0, targets: [] };
      }
      roleSummary[info.role].processCount += 1;
    }
    // 确保核心角色都在表里（PGlite 嵌入在 electron-main 内运行）
    for (const coreRole of ["electron-main", "electron-renderer", "ollama", "api", "deep-agent", "web", "skill-sandbox", "asr-gateway"]) {
      if (!roleSummary[coreRole]) {
        roleSummary[coreRole] = { role: coreRole, processCount: 0, outboundAttempts: 0, targets: [] };
      }
    }
    for (const ev of auditEvents) {
      const key = ev.service || ev.layer || "unknown";
      if (!roleSummary[key]) roleSummary[key] = { role: key, processCount: 1, outboundAttempts: 0, targets: [] };
      roleSummary[key].outboundAttempts += 1;
      const t = ev.url || `${ev.host ?? ""}${ev.port ? `:${ev.port}` : ""}`;
      if (t && !roleSummary[key].targets.includes(t)) roleSummary[key].targets.push(t);
    }
    for (const req of rendererExternalRequests) {
      roleSummary["electron-renderer"].outboundAttempts += 1;
      if (!roleSummary["electron-renderer"].targets.includes(req.url)) {
        roleSummary["electron-renderer"].targets.push(req.url);
      }
    }
    for (const sock of allNonLoopbackSockets) {
      const key = sock.role || "unknown";
      if (!roleSummary[key]) roleSummary[key] = { role: key, processCount: 1, outboundAttempts: 0, targets: [] };
      roleSummary[key].outboundAttempts += 1;
      if (!roleSummary[key].targets.includes(sock.socket)) roleSummary[key].targets.push(sock.socket);
    }

    return {
      mode,
      doctorPreflight: {
        ok: doctorPreflight.ok,
        memoryGb: doctorPreflight.memoryGb,
        freeDiskGb: doctorPreflight.freeDiskGb,
        ollama: doctorPreflight.ollama,
        python: doctorPreflight.python,
        asrModel: doctorPreflight.asrModel,
      },
      coldStartReadyMs,
      coldStartLandingUrl,
      autoSignInSucceeded,
      uiSessionAfterLogin,
      ollamaPort,
      installedModelsInIsolatedStore: (ollamaTags.models ?? []).map((m) => ({ name: m.name, size: m.size })),
      diskNote,
      startupKeyLines: warningLines,
      ollamaLogKeyLines: ollamaLogLines,
      nativeDialogs,
      nativeModelPanel,
      webModelDialogExcerpt: webModelDialogText,
      firstReply,
      apiLocalAudit,
      listeningEndpoints: [...allListening.values()],
      outboundAudit: {
        totalExternalAttempts: auditEvents.length + rendererExternalRequests.length + allNonLoopbackSockets.length,
        auditEvents,
        rendererExternalRequests,
        nonLoopbackSockets: allNonLoopbackSockets,
        byProcessRole: Object.values(roleSummary),
      },
    };
  } catch (err) {
    const desktopLogPath = join(profileDir, "local", "desktop.log");
    if (existsSync(desktopLogPath)) {
      await copyFile(desktopLogPath, join(caseOutputDir, `${mode}-crash-desktop.log`)).catch(() => {});
    }
    if (existsSync(dialogLogPath)) {
      await copyFile(dialogLogPath, join(caseOutputDir, `${mode}-crash-dialogs.jsonl`)).catch(() => {});
    }
    if (existsSync(auditLogPath)) {
      await copyFile(auditLogPath, join(caseOutputDir, `${mode}-crash-outbound.jsonl`)).catch(() => {});
    }
    const logsDir = join(profileDir, "local", "logs");
    if (existsSync(logsDir)) {
      await cp(logsDir, join(caseOutputDir, `${mode}-crash-logs`), { recursive: true }).catch(() => {});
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
  console.log("==> [PB03] 开始断网冷启动实测：缺权重包 (missing-weights)...");
  results.missingWeights = await runSingleColdStart({
    mode: "missing",
    modelsSource,
    caseOutputDir: join(outputDir, "missing"),
  });
  console.log(`✓ [PB03] 缺权重包完成：冷启动 ${results.missingWeights.coldStartReadyMs} ms，外联尝试 ${results.missingWeights.outboundAudit.totalExternalAttempts} 次`);
}

if (selectedCase === "both" || selectedCase === "full") {
  console.log("==> [PB03] 开始断网冷启动实测：完整包 (full-bundle)...");
  results.fullBundle = await runSingleColdStart({
    mode: "full",
    modelsSource,
    caseOutputDir: join(outputDir, "full"),
  });
  console.log(`✓ [PB03] 完整包完成：冷启动 ${results.fullBundle.coldStartReadyMs} ms，外联尝试 ${results.fullBundle.outboundAudit.totalExternalAttempts} 次`);
}

const report = {
  pbItem: "PB03",
  issueRef: "#8868",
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
  packagingObservation: {
    electronBuilderShipsModelsByDefault: false,
    detail: "apps/desktop/electron-builder.yml 已移除 extraResources 中的 models 目录（默认产出缺权重安装包）；完整包需在 Resources/models 或 apps/desktop/models 预置权重目录。",
  },
  results,
};

const reportPath = join(outputDir, "report.json");
await writeFile(reportPath, JSON.stringify(report, null, 2) + "\n", "utf8");
console.log(`✅ [PB03] 实测报告已写入：${reportPath}`);
