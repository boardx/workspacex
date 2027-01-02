/**
 * WorkspaceX (desktop) -- Electron main process.
 *
 * Responsibilities, and only these: decide where the bundle and the data dir are, run the
 * hardware doctor, drive `@repo/local-runtime`'s `up()`, show progress while it runs, open
 * the web UI in a BrowserWindow, and stop everything on quit. Everything about ports, env,
 * seeds and process order lives in local-runtime so the CLI and the desktop cannot drift.
 *
 * Night 0 scope (PROP §4): unsigned macOS build, web served by `next start` from a prior
 * `next build` inside the bundle. Auto-update, tray, Windows: R1.
 */
import { app, BrowserWindow, dialog, ipcMain, Menu, shell, type IpcMainInvokeEvent } from "electron";
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import {
  checkWebBuild, dataDirAdvice, dataDirAdviceBody, diagnoseStartupFailure,
  resolveLocalConfig, restoreIntoDataDir, runDoctor, signInLocal, stopListenerOnPort, up,
  verifyBackup, inspectUpdate, readBundleVersion, applyUpdate, rollbackBundle,
  type RunningStack,
} from "@repo/local-runtime";
import { SHUTDOWN_TIMEOUT_MS, shutdownNoticeDataUrl } from "./shutdown-notice";
import { welcomeDataUrl } from "./welcome";
import { isLocalModelReference, readModelSettings, saveModelSettings } from "./workspace-model-settings";
import { createWorkspaceModels, readFreeDiskBytes } from "./workspace-models";
import {
  CANCEL_DESKTOP_UPDATE,
  CANCEL_LOCAL_SPEECH,
  CHECK_DESKTOP_UPDATE,
  CHECK_LOCAL_VOICE,
  CONSUME_LOCAL_SESSION,
  DOWNLOAD_DESKTOP_UPDATE,
  GET_DESKTOP_UPDATE_STATUS,
  GET_DESKTOP_VERSION,
  GET_WORKSPACE_MODE,
  INSTALL_DESKTOP_UPDATE,
  isLocalModelWindowOrigin,
  OPEN_EXTERNAL_URL,
  OPEN_LOCAL_MODELS,
  SIGN_IN_LOCAL_WORKSPACE,
  SPEAK_LOCALLY,
  SWITCH_TO_LOCAL_WORKSPACE,
  SWITCH_TO_ONLINE_WORKSPACE,
} from "./workspace-model-navigation";
import {
  CANCEL_LOCAL_MODEL_PULL,
  DELETE_LOCAL_MODEL,
  GET_LOCAL_MODEL_DISK_SPACE,
} from "./workspace-model-preload";
import {
  type DesktopUpdateCheckResult,
  ElectronDesktopUpdater,
  isNewerDesktopVersion,
  isStrictOfflineDesktopEnv,
  normalizeDesktopHostArch,
  normalizeDesktopHostPlatform,
  parseTrustedUpdateUrl,
  resolveElectronPlatformAsset,
  WORKSPACEX_DESKTOP_FALLBACK_VERSION,
  WORKSPACEX_UPDATE_MANIFEST_URL,
} from "./desktop-updater";
import { createWorkspaceModeController, type WorkspaceModeController } from "./workspace-mode-controller";
import { localSpeechEngineInfo, localSpeechText, synthesizeLocalSpeech } from "./workspace-local-speech";
import { progressState, STARTUP_STEPS } from "./startup-progress";

let stack: RunningStack | null = null;
/**
 * 模块级的日志：`boot()` 里那个 `log` 闭在它自己的作用域里，而备份/恢复这类菜单动作
 * 发生在 `boot()` 之外。写的是同一个文件——**一件事只有一份日志**，不要为了省事
 * 在别处另起一个。
 */
function appendLog(line: string): void {
  try {
    appendFileSync(join(app.getPath("userData"), "local", "desktop.log"), `${new Date().toISOString()} ${line}\n`);
  } catch { /* best effort：日志写不了也不能挡住恢复本身 */ }
}

/** 同一个服务一次会话只打断用户一次——重复弹框会让人直接忽略所有弹框。 */
const reportedFailures = new Set<string>();
let win: BrowserWindow | null = null;
/** 首启那一屏的内容；「帮助 → 显示本地账号」再打开它时读的是同一份。 */
let welcomeUrl: string | null = null;

/** Packaged: resources/bundle is the monorepo subset electron-builder copied (see electron-builder.yml). Dev: the repo itself. */
function bundleRoot(): string {
  const packaged = join(process.resourcesPath ?? "", "bundle");
  if (app.isPackaged && existsSync(packaged)) return packaged;
  return join(__dirname, "..", "..", "..");
}

/** Packaged: resources/models holds the Ollama models fetch-models.sh exported (see electron-builder.yml). Dev: apps/desktop/models if present. */
function bundleModelsDir(): string | undefined {
  const dir = join(process.resourcesPath ?? "", "models");
  if (existsSync(dir)) return dir;
  const dev = join(bundleRoot(), "apps", "desktop", "models");
  return existsSync(dev) ? dev : undefined;
}

/** Packaged: resources/asr-models (bundle-asr-model.sh). Dev: apps/desktop/asr-models if present. */
function bundleAsrModelsDir(): string | undefined {
  const dir = join(process.resourcesPath ?? "", "asr-models");
  if (existsSync(dir)) return dir;
  const dev = join(bundleRoot(), "apps", "desktop", "asr-models");
  return existsSync(dev) ? dev : undefined;
}

/** Packaged: resources/python (bundle-python.sh: cpython/ + site/). Dev: apps/desktop/python if present. */
function bundlePythonDir(): string | undefined {
  const dir = join(process.resourcesPath ?? "", "python");
  if (app.isPackaged && existsSync(dir)) return dir;
  const dev = join(bundleRoot(), "apps", "desktop", "python");
  return existsSync(dev) ? dev : undefined;
}

function bundleBinDir(): string | undefined {
  const dir = join(process.resourcesPath ?? "", "bin");
  return app.isPackaged && existsSync(dir) ? dir : undefined;
}

const SLOGAN_EN = "A New Way to Create Together.";
const SLOGAN_ZH = "一种全新的共同创造方式。";
/** The wordmark from apps/web/public (resized copy in build/logo.png), inlined so the splash needs no server. */
const LOGO_DATA_URL = (() => {
  for (const candidate of [join(__dirname, "..", "build", "logo.png"), join(process.resourcesPath ?? "", "logo.png")]) {
    if (existsSync(candidate)) return `data:image/png;base64,${readFileSync(candidate).toString("base64")}`;
  }
  return null;
})();

function resolveDesktopAppVersion(): string {
  const raw = (typeof app.getVersion === "function" ? app.getVersion() : "").trim();
  return raw || WORKSPACEX_DESKTOP_FALLBACK_VERSION;
}

async function checkOnlineUpdate(desktopUpdater?: ElectronDesktopUpdater): Promise<DesktopUpdateCheckResult> {
  const currentVersion = resolveDesktopAppVersion();
  const label = buildLabel();
  if (desktopUpdater) {
    return desktopUpdater.checkForUpdates({
      currentVersion,
      label,
      platform: process.platform,
      arch: process.arch,
    });
  }
  const platform = normalizeDesktopHostPlatform(process.platform) ?? "macos";
  const arch = normalizeDesktopHostArch(process.arch) ?? "x64";
  if (isStrictOfflineDesktopEnv(process.env)) {
    return {
      currentVersion,
      label,
      platform,
      arch,
      latestVersion: currentVersion,
      hasUpdate: false,
      notes: "",
      releaseDate: "",
      downloadUrl: "",
      filename: "",
      sha256: "",
      offlineMode: true,
    };
  }
  const strictPlatform = normalizeDesktopHostPlatform(process.platform);
  const strictArch = normalizeDesktopHostArch(process.arch);
  if (!strictPlatform || !strictArch) {
    return {
      currentVersion,
      label,
      platform,
      arch,
      latestVersion: currentVersion,
      hasUpdate: false,
      notes: "",
      releaseDate: "",
      downloadUrl: "",
      filename: "",
      sha256: "",
      error: `当前平台/架构 (${process.platform}-${process.arch}) 暂不支持客户端自动更新`,
    };
  }
  try {
    const res = await fetch(`${WORKSPACEX_UPDATE_MANIFEST_URL}?t=${Date.now()}`, {
      headers: { "cache-control": "no-cache" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as {
      version?: string;
      releaseDate?: string;
      notes?: string;
      platforms?: Record<string, { version?: string; filename?: string; url?: string; sha256?: string; size?: number; arch?: string }>;
    };
    const resolved = resolveElectronPlatformAsset(data.platforms, strictPlatform, strictArch);
    if (resolved.error) {
      return {
        currentVersion,
        label,
        platform: strictPlatform,
        arch: strictArch,
        latestVersion: data.version || currentVersion,
        hasUpdate: false,
        notes: data.notes || "",
        releaseDate: data.releaseDate || "",
        downloadUrl: "",
        filename: "",
        sha256: "",
        error: resolved.error,
      };
    }
    const plat = resolved.asset;
    const latestVersion = plat?.version || data.version || currentVersion;
    const newer = isNewerDesktopVersion(latestVersion, currentVersion);
    if (newer && !plat?.url) {
      return {
        currentVersion,
        label,
        platform: strictPlatform,
        arch: strictArch,
        latestVersion,
        hasUpdate: false,
        notes: data.notes || "",
        releaseDate: data.releaseDate || "",
        downloadUrl: "",
        filename: "",
        sha256: "",
        error: `当前平台/架构 (${strictPlatform}-${strictArch}) 暂无可用安装包`,
      };
    }
    return {
      currentVersion,
      label,
      platform: strictPlatform,
      arch: strictArch,
      latestVersion,
      hasUpdate: newer,
      notes: data.notes || "",
      releaseDate: data.releaseDate || "",
      downloadUrl: plat?.url || "",
      filename: plat?.filename || "",
      sha256: plat?.sha256 || "",
      size: typeof plat?.size === "number" ? plat.size : undefined,
    };
  } catch (err) {
    return {
      currentVersion,
      label,
      platform: strictPlatform,
      arch: strictArch,
      latestVersion: currentVersion,
      hasUpdate: false,
      notes: "",
      releaseDate: "",
      downloadUrl: "",
      filename: "",
      sha256: "",
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function runCheckOnlineUpdateDialog(desktopUpdater?: ElectronDesktopUpdater): Promise<void> {
  if (isStrictOfflineDesktopEnv(process.env)) {
    await dialog.showMessageBox({
      type: "info",
      title: "当前处于严格离线模式",
      message: `WorkspaceX v${buildLabel()} 严格离线保护已开启`,
      detail: "严格离线模式下不会连接在线更新服务器。请使用「帮助 → 安装离线更新包…」离线升级，或在允许联网环境将 WORKSPACEX_STRICT_OFFLINE 设为 0 后再检查在线更新。",
    });
    return;
  }
  const result = await checkOnlineUpdate(desktopUpdater);
  if (result.cancelled) return;
  if (result.error) {
    await dialog.showMessageBox({
      type: "warning",
      title: "检查更新失败",
      message: `当前版本：v${result.label}`,
      detail: `无法获取或校验本机 (${result.platform}-${result.arch}) 更新包：${result.error}`,
    });
    return;
  }
  if (!result.hasUpdate) {
    await dialog.showMessageBox({
      type: "info",
      title: "已是最新版本",
      message: `WorkspaceX v${result.label} 已是最新版本`,
      detail: result.notes || "当前已是最新发布的桌面版本。",
    });
    return;
  }
  const picked = await dialog.showMessageBox({
    type: "info",
    title: `发现新版本 v${result.latestVersion}`,
    message: `WorkspaceX v${result.latestVersion} 已发布（当前 v${result.currentVersion}，匹配 ${result.platform}-${result.arch}）`,
    detail: `${result.notes || "点击下方按钮下载并校验最新安装包。"}\n\n安装包：${result.filename || result.downloadUrl}`,
    buttons: ["立即下载并校验更新", "稍后再说"],
    defaultId: 0,
    cancelId: 1,
  });
  if (picked.response !== 0) return;

  if (!desktopUpdater) {
    dialog.showErrorBox("无法启动更新下载", "当前桌面更新器尚未就绪，请从主界面顶部版本按钮发起升级。");
    return;
  }

  const started = desktopUpdater.startDownload({
    url: result.downloadUrl,
    version: result.latestVersion,
    filename: result.filename,
    expected_sha256: result.sha256,
  });
  if (started.status === "error") {
    dialog.showErrorBox("更新包校验失败", started.error || "缺少或无效的 SHA-256 摘要，已拒绝下载。");
    return;
  }

  // Wait for verified download terminal state (up to 10 minutes for large installers).
  const deadline = Date.now() + 10 * 60 * 1000;
  let state = desktopUpdater.getState();
  while (
    (state.status === "downloading" || state.status === "verifying")
    && Date.now() < deadline
  ) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    state = desktopUpdater.getState();
  }
  if (state.status !== "ready" || !state.verified) {
    if (state.status === "idle" && !state.error) return;
    dialog.showErrorBox(
      "更新包下载或校验失败",
      state.error || "安装包未通过 SHA-256 校验，已中止升级，当前应用与数据未受影响。",
    );
    return;
  }

  const installed = await desktopUpdater.installUpdate(state.file_path);
  if (!installed.ok) {
    if (installed.error === "INSTALL_CANCELLED") return;
    dialog.showErrorBox("打开安装包失败", installed.message || installed.error || "无法打开已校验的安装包。");
    return;
  }
  await dialog.showMessageBox({
    type: "info",
    title: "已打开安装包",
    message: `已校验 SHA-256 并打开安装包 ${result.filename || result.latestVersion}`,
    detail: "请按系统安装向导完成更新并重启 WorkspaceX（尚未自动替换当前进程）。",
  });
}

/** `0.2.0 (8c11c8d)`: version from package.json, SHA from build-info.json (dev: git). */
function buildLabel(): string {
  let sha = "";
  for (const candidate of [join(process.resourcesPath ?? "", "build-info.json"), join(__dirname, "..", "build", "build-info.json")]) {
    try { sha = (JSON.parse(readFileSync(candidate, "utf8")) as { sha?: string }).sha ?? ""; if (sha) break; } catch { /* next */ }
  }
  if (!sha) { try { sha = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: bundleRoot(), encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { /* dev without git */ } }
  const ver = resolveDesktopAppVersion();
  return sha ? `${ver} (${sha})` : ver;
}

function progressHtml(lines: string[], state: { startedAt: number; failed: boolean }): string {
  const esc = (s: string) => s.replace(/[&<>]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[ch] ?? ch));
  // 首屏 HTML 与后续每秒推送的更新必须说同一句话——这段计算此前在本文件里抄了两份
  // （`progressState` 一份、这里一份），于是给「拉模型进度」加的那一支只改到了其中一份，
  // 首屏会显示旧文案、一秒后又跳成新文案。同一件事实不许声明在两处。
  const { step, pct, elapsed, current, hint } = progressState(lines, state);
  const total = STARTUP_STEPS.length;
  const logo = LOGO_DATA_URL ? `<img class="logo" src="${LOGO_DATA_URL}" alt="WorkspaceX">` : `<div class="wordmark">WorkspaceX</div>`;
  return `<!doctype html><html lang="zh"><meta charset="utf-8"><title>WorkspaceX</title>
<style>
  body{font:14px -apple-system,system-ui,sans-serif;margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#fff;color:#111827}
  .card{width:min(520px,90vw)}
  .brand{display:flex;flex-direction:column;align-items:flex-start;gap:10px;margin-bottom:30px}
  .ver{font-size:11px;color:#8a8f98;letter-spacing:.02em}
  .logo{width:220px;height:auto}.wordmark{font-size:28px;font-weight:700;color:#ff1f7a}
  .slogan{color:#374151;font-size:15px;letter-spacing:.01em;line-height:1.6}.slogan .zh{color:#9ca3af;font-size:13px}
  .bar{height:6px;border-radius:3px;background:#f1f3f6;overflow:hidden}
  .fill{height:100%;width:${pct}%;background:${state.failed ? "#ef4444" : "linear-gradient(90deg,#ff9a3d,#ff1f7a)"};transition:width .4s}
  .row{display:flex;justify-content:space-between;margin-top:10px;color:#374151}
  .row .t{color:#9ca3af;font-variant-numeric:tabular-nums}
  .steps{display:flex;gap:6px;margin-top:14px}.steps i{flex:1;height:3px;border-radius:2px;background:#f1f3f6}
  .steps i.done{background:#ff5c8a}.steps i.now{background:#ff1f7a}
  .hint{color:#9ca3af;font-size:12px;margin-top:14px}
  details{margin-top:18px}summary{cursor:pointer;color:#9ca3af;font-size:12px}
  pre{white-space:pre-wrap;font:11px ui-monospace,monospace;color:#4b5563;max-height:40vh;overflow:auto;margin:8px 0 0;background:#f6f7f9;padding:10px;border-radius:8px}
  .err{color:#dc2626}
</style>
<body><div class="card">
  <div class="brand">${logo}<div class="slogan">${esc(SLOGAN_EN)}<br><span class="zh">${esc(SLOGAN_ZH)}</span></div><div class="ver">${esc(buildLabel())}</div></div>
  <div class="bar"><div class="fill"></div></div>
  <div class="row"><span class="${state.failed ? "err" : ""}">${esc(current)}</span><span class="t">${elapsed}s</span></div>
  <div class="steps">${STARTUP_STEPS.map((_, i) => `<i class="${i < step ? "done" : i === step && !state.failed ? "now" : ""}"></i>`).join("")}</div>
  <div class="hint">${esc(hint)}</div>
  <details id="log"${state.failed ? " open" : ""}><summary>启动日志</summary><pre id="pre">${esc(lines.slice(-200).join("\n"))}</pre></details>
</div>
<script>
  // In-place updates: the main process calls window.__wsxUpdate(state) instead of reloading the
  // page (a reload per log line flickered visibly, 人类反馈 2026-09-17).
  window.__wsxUpdate = function (u) {
    var fill = document.querySelector(".fill"); if (fill) { fill.style.width = u.pct + "%"; if (u.failed) fill.style.background = "#ef4444"; }
    var row = document.querySelector(".row span"); if (row) { row.textContent = u.current; row.className = u.failed ? "err" : ""; }
    var t = document.querySelector(".row .t"); if (t) t.textContent = u.elapsed + "s";
    document.querySelectorAll(".steps i").forEach(function (el, i) { el.className = i < u.step ? "done" : (i === u.step && !u.failed ? "now" : ""); });
    var hint = document.querySelector(".hint"); if (hint) hint.textContent = u.hint;
    var pre = document.getElementById("pre"); if (pre) pre.textContent = u.log;
    if (u.failed) { var d = document.getElementById("log"); if (d) d.open = true; }
  };
  setInterval(function () { var t = document.querySelector(".row .t"); if (t) t.textContent = (parseInt(t.textContent, 10) + 1) + "s"; }, 1000);
</script>
</body></html>`;
}

/** Point packaged services at the Node staged by the release build. */
function configureNodeRuntime(): void {
  if (!app.isPackaged) return;
  const bundled = bundleBinDir();
  const executable = process.platform === "win32" ? "node.exe" : "node";
  if (!bundled || !existsSync(join(bundled, executable))) {
    throw new Error("安装包缺少 Node 运行时，请重新安装完整的 WorkspaceX。");
  }
  process.env.PATH = `${bundled}${delimiter}${process.env.PATH ?? ""}`;
}

/** The alpha DMGs were named "WorkspaceX Local"; keep those users' data when the product name changed (2026-09-17). */
function migrateLegacyDataDir(dataDir: string): void {
  if (existsSync(dataDir)) return;
  const legacy = join(app.getPath("userData"), "..", "WorkspaceX Local", "local");
  if (!existsSync(legacy)) return;
  try { mkdirSync(join(dataDir, ".."), { recursive: true }); renameSync(legacy, dataDir); } catch { /* fall back to a fresh data dir */ }
}

async function boot(): Promise<void> {
  try {
    configureNodeRuntime();
  } catch (error) {
    dialog.showErrorBox("无法启动 WorkspaceX", error instanceof Error ? error.message : String(error));
    app.quit();
    return;
  }
  const nativeServiceSupervisor = app.isPackaged
    ? join(process.resourcesPath, "bin", process.platform === "win32" ? "workspacex-supervisor.exe" : "workspacex-supervisor")
    : undefined;
  if (nativeServiceSupervisor && !existsSync(nativeServiceSupervisor)) {
    dialog.showErrorBox("无法启动 WorkspaceX", "安装包缺少本机服务监管程序，请重新安装完整的 WorkspaceX。");
    app.quit();
    return;
  }
  const repoRoot = bundleRoot();
  const dataDir = join(app.getPath("userData"), "local");
  migrateLegacyDataDir(dataDir);
  const doctor = runDoctor({ dataDir, repoRoot, bundleBinDir: bundleBinDir(), bundlePythonDir: bundlePythonDir() });
  if (!doctor.ok) {
    await dialog.showMessageBox({ type: "error", title: "这台电脑不满足运行要求", message: doctor.findings.join("\n") });
    app.quit();
    return;
  }

  win = new BrowserWindow({
    width: 1280, height: 860, show: true, title: "WorkspaceX",
    webPreferences: { contextIsolation: true, sandbox: true, preload: join(__dirname, "workspace-model-preload.cjs") },
  });
  const lines: string[] = [];
  const progress = { startedAt: Date.now(), failed: false };
  let pageLoaded = false;
  const render = (): void => {
    if (!win) return;
    if (!pageLoaded) {
      pageLoaded = true;
      void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(progressHtml(lines, progress))}`);
      return;
    }
    // Same state, pushed into the page -- no reload, no flicker.
    void win.webContents.executeJavaScript(`window.__wsxUpdate && window.__wsxUpdate(${JSON.stringify(progressState(lines, progress))})`, true).catch(() => undefined);
  };
  let renderTimer: NodeJS.Timeout | null = null;
  let showingApp = false; // once the web UI is loaded, the progress page must never repaint over it
  // Same lines as the window, on disk: a failure behind a modal dialog is otherwise invisible
  // to anyone not sitting at the screen (Mac实测 2026-09-17, two silent "启动失败" in a row).
  mkdirSync(dataDir, { recursive: true });
  const desktopLog = join(dataDir, "desktop.log");
  const log = (line: string): void => {
    try { appendFileSync(desktopLog, `${new Date().toISOString()} ${line}\n`); } catch { /* best effort */ }
    lines.push(line);
    if (showingApp || renderTimer) return;
    renderTimer = setTimeout(() => { renderTimer = null; if (!showingApp) render(); }, 300);
  };
  render();

  const config = resolveLocalConfig({ repoRoot, dataDir });
  const selectedModel = readModelSettings(dataDir).selected;
  if (nativeServiceSupervisor) log("[runtime] Rust 进程监管已启用");
  // ⚠ 「产物存在」不等于「产物能用」：NEXT_PUBLIC_* 是构建期内联的，按另一个端口烘焙的
  //   产物会让页面正常打开、每个 API 请求打向旧地址、一个报错也没有。所以判据是
  //   checkWebBuild，不是 BUILD_ID 是否存在；退回 dev 时把原因写进启动日志，不静默。
  const webCheck = checkWebBuild(join(repoRoot, "apps", "web"), `http://127.0.0.1:${config.ports.api}`);
  if (!webCheck.usable) log(`[web] 不使用已构建产物：${webCheck.reason ?? ""}`);
  try {
    stack = await up({
      config, log, webMode: webCheck.usable ? "start" : "dev",
      pullModel: false,
      ...(selectedModel ? { preferredInstalledChatModel: selectedModel } : {}),
      bundleBinDir: bundleBinDir(), bundlePythonDir: bundlePythonDir(),
      ...(nativeServiceSupervisor ? { nativeServiceSupervisor } : {}),
      bundleModelsDir: bundleModelsDir(), bundleAsrModelsDir: bundleAsrModelsDir(),
      /*
        起来之后再崩的服务，用户遇到它的形式是「聊天框卡住」「转写没反应」。

        改之前这里说的是「deep-agent 已退出（code 1）」——内部名字加一个退出码，
        对用户不构成信息，只会让人觉得自己没资格用这个软件；而且当时还没有自动重启，
        唯一的出路是「重启应用」。现在文案由 `supervisor-policy.ts` 给出（说人话、三段式），
        服务也会被按策略拉起。

        只在**停手了**的时候打断用户：还在重试的那几秒弹个框，比不说更烦。
      */
      onServiceHealth: (h) => {
        if (h.state !== "failed" || h.message === null) return;
        if (reportedFailures.has(h.name)) return;    // 同一个服务一次会话只说一遍
        reportedFailures.add(h.name);
        void dialog.showMessageBox({
          type: "warning",
          title: h.message.title,
          message: h.message.body,
          detail: `技术细节在日志里：${join(dataDir, "logs", `${h.name}.log`)}`,
        });
      },
    });
  } catch (e) {
    progress.failed = true;
    const raw = e instanceof Error ? e.message : String(e);
    log(`启动失败: ${raw}`);
    if (renderTimer) { clearTimeout(renderTimer); renderTimer = null; }
    render();
    /*
      启动失败不再是死路。

      这台机器上安装版自己的 desktop.log 里累计 14 次启动失败，出路分别是
      「去敲 lsof | xargs kill」和「把数据目录挪走，它会由迁移+种子重建」——
      对独立发布的应用这两句都不成立（见 `startup-failure.ts` 的表）。
      分诊判据在 local-runtime 里（可测），这里只负责把按钮接到动作上。
    */
    const d = diagnoseStartupFailure(e, { hasBackup: lastBackupDir() !== null });
    const r = await dialog.showMessageBox({
      type: "error",
      title: d.title,
      message: d.body,
      detail: d.unknown ? `${raw}\n\n${lines.slice(-30).join("\n")}` : `原始信息：${raw}`,
      buttons: [...d.remedies.map((x) => x.label), "退出"],
      defaultId: 0,
      cancelId: d.remedies.length,
    });
    const chosen = d.remedies[r.response];
    if (chosen === undefined) { app.quit(); return; }
    if (chosen.kind === "reclaim-port") {
      // 只收回我们自己独占的 loopback 端口；占用者一定是上一次没退干净的我们自己。
      for (const port of chosen.ports) {
        const freed = await stopListenerOnPort(port);
        log(`[recover] 收回端口 ${port}: ${freed ? "已释放" : "没找到占用者"}`);
      }
      app.relaunch();
    } else if (chosen.kind === "restore-backup") {
      const dir = lastBackupDir();
      if (dir !== null) { await runRestore(dir); return; }   // runRestore 自己会重启
      app.relaunch();
    } else {
      // move-aside：**挪走，不删**。挪走之后重启，下一次启动会重新建一个空库。
      const pg = join(dataDir, "pgdata");
      if (existsSync(pg)) {
        const aside = `${pg}.broken-${new Date().toISOString().replace(/[:.]/g, "-")}`;
        renameSync(pg, aside);
        log(`[recover] 旧数据目录挪到 ${aside}（没有删除）`);
      }
      app.relaunch();
    }
    app.quit();
    return;
  }
  for (const w of stack.warnings) log(`⚠ ${w}`);
  // 「这一次启动走完了」的唯一标记。没有它时只能拿「3100 有人应答」当就绪——上一次残留的
  // 旧版 next-server 也应答，实测两次把判断带偏（#3872 R21）。只写 ASCII 前缀，方便机器找。
  log(`[boot] ready pid=${process.pid}`);
  // ⚠ Order matters: the warning lines above armed a 300 ms repaint of the progress page; if
  //   the web UI is loaded first, that repaint replaces it and the window looks stuck on the
  //   log forever (人类实测 2026-09-17: every start with a warning "hung" on this page).
  showingApp = true;
  if (renderTimer) { clearTimeout(renderTimer); renderTimer = null; }
  // Single-user desktop: sign in with the account the runtime generated and hand the session
  // over trusted preload IPC (D-PB-01 Option A: never embed bearer tokens in URL fragments,
  // and default into the standard local workspace org `我的本地工作区`).
  const strictOffline = isStrictOfflineDesktopEnv(process.env);
  let pendingLocalSession: unknown | null = null;
  let target = stack.urls.web;
  try {
    pendingLocalSession = await signInLocal(stack.urls.api, stack.login);
    target = `${stack.urls.web}/login`;
  } catch (e) {
    log(`自动登录失败，改为显示登录页: ${e instanceof Error ? e.message : String(e)}`);
  }
  win.webContents.setWindowOpenHandler(({ url }) => { void shell.openExternal(url); return { action: "deny" }; });

  // ⚠ 本地账号的密码是首启随机生成、只落在数据目录里的（0600 的 secrets.json）；CLI 把它
  //   打印在终端，双击安装包的人没有终端。自动登录让首启不必用到它，但「哪天要用」这件事
  //   仍然得有一条人能走的路——那就是下面这一屏 + 「帮助 → 显示本地账号」。
  welcomeUrl = welcomeDataUrl({
    webUrl: stack.urls.web,
    email: stack.login.email,
    password: stack.login.password,
    warnings: stack.warnings,
    dataDir,
  });
  const localWindow = win;
  const localWebUrl = stack.urls.web;
  const speechEngine = app.isPackaged ? localSpeechEngineInfo(process.resourcesPath) : null;
  const speechRoot = speechEngine?.root ?? null;
  const speechReady = speechRoot !== null && stack.urls.asr !== null
    && stack.capabilities.some((capability) => capability.id === "chat-model" && capability.available);
  let speechRequest: AbortController | null = null;
  const trustedLocalPage = (event: IpcMainInvokeEvent): boolean => {
    const frame = event.senderFrame;
    return frame !== null && event.sender === localWindow.webContents
      && frame === event.sender.mainFrame && isLocalModelWindowOrigin(frame.url, localWebUrl);
  };
  const openModels = createWorkspaceModels(localWindow, stack, dataDir, {
    available: speechEngine !== null,
    label: speechEngine?.label,
  }, { strictOffline });
  const modeController = createWorkspaceModeController(localWindow, {
    defaultOnlineUrl: process.env.WORKSPACEX_CLOUD_URL,
  });
  ipcMain.handle(OPEN_LOCAL_MODELS, (event) => {
    if (!trustedLocalPage(event)) return false;
    openModels();
    return true;
  });
  ipcMain.handle(CANCEL_LOCAL_MODEL_PULL, (event, rawModelId?: unknown) => {
    if (!trustedLocalPage(event)) {
      return {
        ok: false,
        status: 403,
        errorCode: "ISOLATED_MODE_BLOCKED",
        error: "仅允许从受信任的本机工作区发起模型操作。",
      };
    }
    const trimmed = typeof rawModelId === "string" ? rawModelId.trim() : "";
    if (!isLocalModelReference(trimmed)) {
      return {
        ok: false,
        status: 400,
        errorCode: "INVALID_MODEL_ID",
        error: "Invalid modelId",
      };
    }
    const settings = readModelSettings(dataDir);
    const hadTransfer = Object.prototype.hasOwnProperty.call(settings.transfers, trimmed);
    if (hadTransfer) {
      delete settings.transfers[trimmed];
      saveModelSettings(dataDir, settings);
    }
    return {
      ok: true,
      status: 200,
      receipt: {
        modelId: trimmed,
        status: hadTransfer ? ("cancelled" as const) : ("not_running" as const),
      },
    };
  });
  ipcMain.handle(DELETE_LOCAL_MODEL, async (event, rawModelId?: unknown) => {
    if (!trustedLocalPage(event)) {
      return {
        ok: false,
        status: 403,
        errorCode: "ISOLATED_MODE_BLOCKED",
        error: "仅允许从受信任的本机工作区发起模型操作。",
      };
    }
    const trimmed = typeof rawModelId === "string" ? rawModelId.trim() : "";
    if (!isLocalModelReference(trimmed)) {
      return {
        ok: false,
        status: 400,
        errorCode: "INVALID_MODEL_ID",
        error: "Invalid modelId",
      };
    }
    const currentStack = stack;
    const settings = readModelSettings(dataDir);
    if (trimmed === currentStack?.chatModel || trimmed === settings.selected) {
      return {
        ok: false,
        status: 409,
        errorCode: "UNKNOWN_ERROR",
        error: "当前使用或待启用的模型不可直接删除，请先切换模型。",
      };
    }
    const ollamaUrl = currentStack?.urls.ollama;
    if (!ollamaUrl) {
      return {
        ok: false,
        status: 503,
        errorCode: "NETWORK_ERROR",
        error: "本机 Ollama 服务暂未就绪。",
      };
    }
    try {
      const resp = await fetch(`${ollamaUrl}/api/delete`, {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model: trimmed }),
        redirect: "error",
        signal: AbortSignal.timeout(30_000),
      });
      if (!resp.ok) {
        return {
          ok: false,
          status: resp.status,
          errorCode:
            resp.status === 404
              ? "MODEL_NOT_FOUND"
              : resp.status === 501
                ? "OLLAMA_DELETE_UNSUPPORTED"
                : "UNKNOWN_ERROR",
          error: resp.status === 404 ? `未找到本地模型 ${trimmed}` : `删除模型失败：HTTP ${resp.status}`,
        };
      }
      if (Object.prototype.hasOwnProperty.call(settings.transfers, trimmed)) {
        delete settings.transfers[trimmed];
        saveModelSettings(dataDir, settings);
      }
      return {
        ok: true,
        status: 200,
        receipt: {
          modelId: trimmed,
          status: "deleted" as const,
        },
      };
    } catch (err) {
      return {
        ok: false,
        status: 0,
        errorCode: "NETWORK_ERROR",
        error: err instanceof Error ? err.message : "CORE_UNAVAILABLE",
      };
    }
  });
  ipcMain.handle(GET_LOCAL_MODEL_DISK_SPACE, async (event, req?: unknown) => {
    if (!trustedLocalPage(event)) return null;
    const payload =
      req && typeof req === "object"
        ? (req as { requiredDiskBytes?: unknown; required_disk_bytes?: unknown })
        : undefined;
    const rawReq = payload?.requiredDiskBytes ?? payload?.required_disk_bytes;
    const requiredDiskBytes =
      typeof rawReq === "number" && Number.isFinite(rawReq) && rawReq >= 0 ? rawReq : null;
    const storePath = stack?.managedOllamaStore ?? dataDir;
    const availableDiskBytes = await readFreeDiskBytes(storePath);
    const insufficient =
      availableDiskBytes !== null
      && requiredDiskBytes !== null
      && availableDiskBytes < requiredDiskBytes;
    return {
      ok: !insufficient,
      availableDiskBytes,
      available_disk_bytes: availableDiskBytes,
      ...(requiredDiskBytes !== null
        ? { requiredDiskBytes, required_disk_bytes: requiredDiskBytes }
        : {}),
      ...(insufficient
        ? {
            errorCode: "INSUFFICIENT_DISK_SPACE",
            error_code: "INSUFFICIENT_DISK_SPACE",
            shortfallBytes: requiredDiskBytes - availableDiskBytes,
          }
        : {}),
    };
  });
  ipcMain.handle(CHECK_LOCAL_VOICE, (event) => trustedLocalPage(event) && speechReady);
  ipcMain.handle(SPEAK_LOCALLY, async (event, value: unknown) => {
    if (!trustedLocalPage(event) || !speechRoot || !speechReady) return null;
    const text = localSpeechText(value);
    if (!text) return null;
    speechRequest?.abort();
    const request = new AbortController();
    speechRequest = request;
    try {
      return await synthesizeLocalSpeech(speechRoot, text, request.signal);
    } finally {
      if (speechRequest === request) speechRequest = null;
    }
  });
  ipcMain.handle(CANCEL_LOCAL_SPEECH, (event) => {
    if (trustedLocalPage(event)) speechRequest?.abort();
  });
  const desktopUpdater = new ElectronDesktopUpdater({
    downloadDir: join(dataDir, "updates"),
    platform: process.platform,
    arch: process.arch,
    currentVersion: resolveDesktopAppVersion(),
    strictOffline,
    openInstallerPath: (filePath) => shell.openPath(filePath),
    revealInFolder: (filePath) => shell.showItemInFolder(filePath),
  });
  const activeStack = stack;
  ipcMain.handle(CONSUME_LOCAL_SESSION, (event) => {
    if (!trustedLocalPage(event)) return null;
    const nextSession = pendingLocalSession;
    pendingLocalSession = null;
    return nextSession;
  });
  ipcMain.handle(SIGN_IN_LOCAL_WORKSPACE, async (event) => {
    if (!trustedLocalPage(event)) return null;
    try {
      return await signInLocal(activeStack.urls.api, activeStack.login);
    } catch (e) {
      log(`手动本地登录失败: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }
  });
  ipcMain.handle(GET_DESKTOP_VERSION, (event) => {
    if (!trustedLocalPage(event)) return null;
    return {
      version: resolveDesktopAppVersion(),
      label: buildLabel(),
      platform: process.platform === "win32" ? "windows" : "macos",
      arch: process.arch === "arm64" ? "arm64" : "x64",
    };
  });
  ipcMain.handle(CHECK_DESKTOP_UPDATE, async (event) => {
    if (!trustedLocalPage(event)) return null;
    return checkOnlineUpdate(desktopUpdater);
  });
  localWindow.webContents.setWindowOpenHandler(({ url }) => {
    const trusted = parseTrustedUpdateUrl(url);
    if (trusted) {
      void shell.openExternal(trusted);
    }
    return { action: "deny" };
  });
  ipcMain.handle(OPEN_EXTERNAL_URL, async (event, rawUrl?: unknown) => {
    if (!trustedLocalPage(event) || strictOffline) return false;
    const trusted = parseTrustedUpdateUrl(rawUrl);
    if (!trusted) return false;
    await shell.openExternal(trusted);
    return true;
  });
  ipcMain.handle(DOWNLOAD_DESKTOP_UPDATE, (event, req?: unknown) => {
    if (!trustedLocalPage(event) || !req || typeof req !== "object") return null;
    const payload = req as {
      url?: unknown;
      version?: unknown;
      filename?: unknown;
      arch?: unknown;
      declaredArch?: unknown;
      expected_sha256?: unknown;
      expectedSha256?: unknown;
    };
    if (typeof payload.url !== "string") return null;
    const expectedSha =
      typeof payload.expected_sha256 === "string" && payload.expected_sha256.trim().length > 0
        ? payload.expected_sha256
        : typeof payload.expectedSha256 === "string"
          ? payload.expectedSha256
          : null;
    return desktopUpdater.startDownload({
      url: payload.url,
      version: typeof payload.version === "string" ? payload.version : null,
      filename: typeof payload.filename === "string" ? payload.filename : null,
      arch: typeof payload.arch === "string" ? payload.arch : null,
      declaredArch: typeof payload.declaredArch === "string" ? payload.declaredArch : null,
      expected_sha256: expectedSha,
    });
  });
  ipcMain.handle(GET_DESKTOP_UPDATE_STATUS, (event) => {
    if (!trustedLocalPage(event)) return null;
    return desktopUpdater.getState();
  });
  ipcMain.handle(INSTALL_DESKTOP_UPDATE, async (event, filePath?: unknown) => {
    if (!trustedLocalPage(event)) return null;
    return desktopUpdater.installUpdate(typeof filePath === "string" ? filePath : null);
  });
  ipcMain.handle(CANCEL_DESKTOP_UPDATE, (event) => {
    if (!trustedLocalPage(event)) return null;
    return desktopUpdater.cancelDownload();
  });
  ipcMain.handle(SWITCH_TO_ONLINE_WORKSPACE, async (event, requestedUrl?: unknown) => {
    if (!trustedLocalPage(event)) {
      return { ok: false, mode: "local", onlineUrl: null, error: "仅允许从本机工作区切换。" };
    }
    return modeController.switchToOnline(requestedUrl);
  });
  ipcMain.handle(SWITCH_TO_LOCAL_WORKSPACE, (event) => {
    if (!trustedLocalPage(event)) {
      return { ok: false, mode: "local", onlineUrl: null, error: "仅允许从本机工作区切换。" };
    }
    return modeController.switchToLocal();
  });
  ipcMain.handle(GET_WORKSPACE_MODE, (event) => {
    if (!trustedLocalPage(event)) return null;
    return modeController.getState();
  });
  localWindow.once("closed", () => {
    speechRequest?.abort();
    desktopUpdater.cancelDownload();
    modeController.dispose();
    ipcMain.removeHandler(OPEN_LOCAL_MODELS);
    ipcMain.removeHandler(CANCEL_LOCAL_MODEL_PULL);
    ipcMain.removeHandler(DELETE_LOCAL_MODEL);
    ipcMain.removeHandler(GET_LOCAL_MODEL_DISK_SPACE);
    ipcMain.removeHandler(CHECK_LOCAL_VOICE);
    ipcMain.removeHandler(SPEAK_LOCALLY);
    ipcMain.removeHandler(CANCEL_LOCAL_SPEECH);
    ipcMain.removeHandler(GET_DESKTOP_VERSION);
    ipcMain.removeHandler(CHECK_DESKTOP_UPDATE);
    ipcMain.removeHandler(OPEN_EXTERNAL_URL);
    ipcMain.removeHandler(DOWNLOAD_DESKTOP_UPDATE);
    ipcMain.removeHandler(GET_DESKTOP_UPDATE_STATUS);
    ipcMain.removeHandler(INSTALL_DESKTOP_UPDATE);
    ipcMain.removeHandler(CANCEL_DESKTOP_UPDATE);
    ipcMain.removeHandler(SWITCH_TO_ONLINE_WORKSPACE);
    ipcMain.removeHandler(SWITCH_TO_LOCAL_WORKSPACE);
    ipcMain.removeHandler(GET_WORKSPACE_MODE);
    ipcMain.removeHandler(CONSUME_LOCAL_SESSION);
    ipcMain.removeHandler(SIGN_IN_LOCAL_WORKSPACE);
  });
  installMenu(openModels, modeController, desktopUpdater);
  // 自动登录失败时 target 退回登录页；那种情况下先给用户看账号密码屏，否则他无从登录。
  await win.loadURL(target === stack.urls.web ? welcomeUrl : target);
}

/**
 * 菜单只加一条：把首启那一屏重新调出来。密码是随机的，人第一次多半没记住，
 * 而唯一的另一条路是去数据目录读一个 0600 的 JSON——那不是一条可以要求用户走的路。
 */
/**
 * 「备份我的数据…」。
 *
 * 为什么放在菜单而不是设置页：本地版把用户的全部数据放在他自己的机器上，
 * 「换一台电脑怎么办 / 硬盘坏了怎么办」是这类应用最高严重度的问题之一
 * （Apple Notes 没有真正的导出，用户被锁死；Bear 的笔记是不透明 SQLite 里的行，
 * 备份工具碰不到）。这条路必须在用户第一次想到它的时候就能找到，而不是藏在某个页里。
 *
 * 三段式回话：发生了什么、对你意味着什么、你现在能做什么。成功时给出收据
 * （备份里有多少条对话、多少个项目），因为一个只说「完成」的备份不会有人信。
 */
async function runBackup(): Promise<void> {
  if (stack === null) {
    await dialog.showMessageBox({
      type: "info", title: "还不能备份",
      message: "本地服务还没启动完。",
      detail: "等启动完成后再试一次即可；这期间你的数据没有任何改动。",
    });
    return;
  }
  const picked = await dialog.showOpenDialog({
    title: "选择备份保存到哪里",
    properties: ["openDirectory", "createDirectory"],
    buttonLabel: "备份到这里",
  });
  if (picked.canceled || picked.filePaths[0] === undefined) return;
  const r = await stack.backup(picked.filePaths[0], app.getVersion());
  if (!r.ok) {
    await dialog.showMessageBox({
      type: "error", title: "备份没有完成",
      message: r.reason,
      detail: "你的数据没有被改动。可以换一个磁盘空间更充裕的位置再试一次。",
    });
    return;
  }
  const counts = Object.entries(r.manifest.rowCounts)
    .map(([t, n]) => `${TABLE_LABELS[t] ?? t} ${n}`).join("　");
  const ans = await dialog.showMessageBox({
    type: "info", title: "备份完成，并已逐个文件校验",
    message: `备份里有：${counts}`,
    detail: `位置：${r.dir}\n大小：约 ${Math.round(r.totalBytes / 1024 / 1024)} MB\n\n`
      + `没有包含本机下载的模型（可重新获取）和运行日志。\n`
      + `换一台电脑时，装好应用后用同一个菜单里的恢复功能读这个目录。`,
    buttons: ["好", "打开所在位置"],
    defaultId: 0,
  });
  rememberBackup(r.dir);
  if (ans.response === 1) void shell.openPath(r.dir);
}

/**
 * 记住最后一次备份放在哪。
 *
 * 备份的位置是用户选的，所以「有没有备份」这件事**没法从磁盘上推**——不记下来的话，
 * 启动失败时就只能假设没有备份，于是那条本来存在的出路对用户不存在。这是本仓
 * 「静态痕迹 ≠ 动态事实」的反面：这里要的恰恰是一条会随状况变化的记录。
 * 目录可能已经被用户挪走或删掉，所以读的时候要重新确认它还在。
 */
function backupPointerPath(): string { return join(app.getPath("userData"), "local", "last-backup.json"); }

function rememberBackup(dir: string): void {
  try { writeFileSync(backupPointerPath(), JSON.stringify({ dir, at: new Date().toISOString() })); }
  catch { /* 记不住不该让备份本身失败 */ }
}

function lastBackupDir(): string | null {
  try {
    const raw: unknown = JSON.parse(readFileSync(backupPointerPath(), "utf8"));
    const dir = typeof raw === "object" && raw !== null ? (raw as { dir?: unknown }).dir : undefined;
    if (typeof dir !== "string") return null;
    return existsSync(join(dir, "manifest.json")) ? dir : null;   // 挪走/删掉了就当没有
  } catch { return null; }
}

/**
 * 「从备份恢复…」。
 *
 * 顺序是刻意的：**先验、再说清代价、最后才动数据。**
 * 1. 先校验那份备份（这一步不动任何东西），把收据读给用户听——他要知道自己要读回什么。
 * 2. 说清代价：现在的数据会被**挪走**（不是删掉），而且恢复后要重启应用。
 * 3. 停栈。PGlite 是单会话所有权，在活着的实例脚下换目录是本仓记过的那一类事故。
 * 4. 恢复并逐张表核对行数，对不上就如实说，并告诉用户原数据在哪。
 * 5. 重启应用——不能在一个已经把数据库停掉的进程里继续跑。
 */
async function runRestore(preset?: string): Promise<void> {
  let backupDir = preset ?? "";
  if (preset === undefined) {
    const picked = await dialog.showOpenDialog({
      title: "选择要恢复的备份目录",
      properties: ["openDirectory"],
      buttonLabel: "读这一份",
    });
    if (picked.canceled || picked.filePaths[0] === undefined) return;
    backupDir = picked.filePaths[0];
  }

  const v = await verifyBackup(backupDir);
  if (!v.ok) {
    await dialog.showMessageBox({
      type: "error", title: "这份备份读不了",
      message: v.reason,
      detail: "你现在的数据没有被改动。请确认选的是备份目录本身（里面应该有一个 manifest.json）。",
    });
    return;
  }
  const counts = Object.entries(v.manifest.rowCounts)
    .map(([t, n]) => `${TABLE_LABELS[t] ?? t} ${n}`).join("　");
  const ok = await dialog.showMessageBox({
    type: "warning", title: "确认要用这份备份覆盖现在的数据吗",
    message: `这份备份里有：${counts}`,
    detail: `备份时间：${v.manifest.createdAt}\n\n`
      + `你现在的数据不会被删除，会被挪到同一目录下带时间戳的文件夹里。\n`
      + `恢复完成后应用会重启。`,
    buttons: ["取消", "恢复"],
    defaultId: 0,
    cancelId: 0,
  });
  if (ok.response !== 1) return;

  // 停栈：PGlite 单会话，不能在活着的实例脚下换目录。
  const running = stack;
  stack = null;
  if (running !== null) await running.stop();

  const r = await restoreIntoDataDir({
    backupDir,
    dataDir: join(app.getPath("userData"), "local"),
    postgresPort: 55432,
    log: (l) => appendLog(l),
  });
  if (!r.ok) {
    await dialog.showMessageBox({
      type: "error", title: "恢复没有完成", message: r.reason,
      detail: "应用会重启。如果重启后数据不对，被挪走的那份原始数据仍在数据目录里。",
    });
  } else {
    await dialog.showMessageBox({
      type: "info", title: "恢复完成，行数与清单一致",
      message: `已读回：${Object.entries(r.verified).map(([t, x]) => `${TABLE_LABELS[t] ?? t} ${x.actual}`).join("　")}`,
      detail: r.movedAsideTo === null ? "应用即将重启。" : `原来的数据已挪到 ${r.movedAsideTo}（没有删除）。\n应用即将重启。`,
    });
  }
  app.relaunch();
  app.quit();
}

/**
 * 打开数据目录——**先说一句再开**。
 *
 * 这个菜单项等于在邀请用户「把这个文件夹拷走当备份」，而实测证明那样拷出来的副本
 * 打不开（见 `data-dir-advice.ts` 的头注：硬杀可恢复，活拷贝不可）。
 * 一次会话只说一遍：重复弹框会让人直接忽略所有弹框。
 */
let dataDirAdviceShown = false;
async function openDataDir(): Promise<void> {
  const dir = join(app.getPath("userData"), "local");
  if (!dataDirAdviceShown) {
    dataDirAdviceShown = true;
    const a = dataDirAdvice();
    const r = await dialog.showMessageBox({
      type: "info", title: a.title, message: dataDirAdviceBody(a),
      buttons: [...a.actions], defaultId: 0, cancelId: 1,
    });
    if (r.response === 0) { void runBackup(); return; }
  }
  void shell.openPath(dir);
}

/** 备份收据上的表名要说人话，用户不认得 `chat_threads`。 */
const TABLE_LABELS: Readonly<Record<string, string>> = {
  organizations: "工作区", projects: "项目", chat_threads: "对话",
  chat_messages: "消息", artifacts: "产物", agents: "智能体",
  skills: "技能", canvas_templates: "画布模板", agent_runs: "运行记录",
};


/**
 * 离线更新与回滚（#3872 R20）。
 *
 * 顺序与备份恢复同一条纪律：**先验、再说清代价、最后才动数据**。
 * 且必须明说哪三样这条路换不了——否则用户会以为所有更新都能这样装。
 */
const UPDATE_HISTORY = (): string => join(app.getPath("userData"), "local", "update-history.json");
const BUNDLE_DIR = (): string => join(process.resourcesPath ?? "", "bundle");


/** 这条路换不了的三样，说给用户听的原话。文案只写一处。 */
const UPDATE_SCOPE_NOTE =
  "离线更新换的是应用逻辑。Electron 外壳、本地模型、Ollama 二进制这三样变了仍然要重新安装——"
  + "那条路要过系统的签名检查，和这里不是一回事。";


/**
 * 更新/回滚都要换掉 `bundle/` 并重启进程 —— 评分卡维度 8 的九分判据里有一条
 * **「更新不打断生成」**，所以动手之前必须问一句「现在有没有 AI 任务在跑」。
 *
 * ⚠ 读不到时（`null`）必须当成**「不知道」**，不能当成「空闲」。
 *   否则一旦这个查询坏掉（表名改了、库连不上），「不打断」就自动退化成
 *   「静默打断」，而且没有任何人会发现——本仓抓过多次的那种失效方向。
 *
 * 返回 true 表示「可以继续」。
 */
async function confirmNoActiveRuns(what: "更新" | "回滚"): Promise<boolean> {
  if (stack === null) return true;   // 栈没起来就没有 run 在跑
  const n = await stack.countActiveRuns();
  if (n === 0) return true;
  const unknown = n === null;
  const r = await dialog.showMessageBox({
    type: "warning",
    title: unknown ? `无法确认现在有没有 AI 任务在跑` : `有 ${String(n)} 个 AI 任务正在进行`,
    message: unknown
      ? `读不到任务状态，所以我不能保证这次${what}不会打断正在跑的东西。`
      : `${what}要重启应用，正在跑的 ${String(n)} 个任务会被中断，已经产出的内容会保留，但没跑完的那一步要重新来。`,
    detail: unknown
      ? `稳妥的做法是先关掉这个窗口、确认没有任务在跑，再回来${what}。`
      : `等它们跑完再${what}最稳妥。你的数据不会丢——中断的只是那几步的进度。`,
    buttons: ["先不要", `仍然${what}`],
    defaultId: 0,
    cancelId: 0,
  });
  return r.response === 1;
}

async function runUpdate(): Promise<void> {
  const picked = await dialog.showOpenDialog({
    title: "选择更新包所在的目录", properties: ["openDirectory"], buttonLabel: "读这一个",
  });
  if (picked.canceled || picked.filePaths[0] === undefined) return;
  const dir = picked.filePaths[0];

  // 先只读地看一眼：这是什么、能不能装。动文件的事交给 applyUpdate（与 CLI 共用一份）。
  const current = await readBundleVersion(BUNDLE_DIR(), app.getVersion());
  const v = await inspectUpdate(dir, current);
  if (!v.ok) {
    await dialog.showMessageBox({
      type: "error", title: "这个更新包装不了", message: v.reason,
      detail: `${UPDATE_SCOPE_NOTE}\n\n你现在的数据和应用都没有被改动。`,
    });
    return;
  }
  const ok = await dialog.showMessageBox({
    type: "warning", title: `确认从 ${current} 更新到 ${v.manifest.version}？`,
    message: `${v.manifest.summary ?? "这一版没有附带说明。"}\n\n装之前会逐个校验文件，任何一个对不上都不会动你的应用。`,
    detail: `当前版本 ${current} 会被**保留**，随时可以从菜单回滚。\n`
      + `更新完成后应用会重启。\n\n${UPDATE_SCOPE_NOTE}`,
    buttons: ["取消", "更新并重启"], defaultId: 0, cancelId: 0,
  });
  if (ok.response !== 1) return;
  if (!await confirmNoActiveRuns("更新")) return;

  const r = await applyUpdate({ bundleDir: BUNDLE_DIR(), packageDir: dir, shellVersion: app.getVersion(), historyPath: UPDATE_HISTORY() });
  if (!r.ok) {
    // applyUpdate 保证 touched=false：失败时应用一个字节都没被动过——所以这句话是真的
    await dialog.showMessageBox({
      type: "error", title: "更新没有完成，应用没有被改动", message: r.reason,
      detail: "应用目录可能是只读的（例如从磁盘映像直接运行），或磁盘空间不足。把应用拖到「应用程序」里、腾出空间后再试。",
    });
    return;
  }
  appendLog(`[update] ${r.from} → ${r.to}（${String(r.files)} 个文件已校验；上一版留在 ${r.keptAt}）`);
  app.relaunch();
  app.exit(0);
}

async function runRollback(): Promise<void> {
  const current = await readBundleVersion(BUNDLE_DIR(), app.getVersion());
  const ok = await dialog.showMessageBox({
    type: "warning", title: "回滚到上一版？",
    message: `当前 ${current} 会被保留（不删除），回滚本身也会记成一次新的更新记录。`,
    detail: "你的数据不受影响——回滚只换应用逻辑。\n完成后应用会重启。",
    buttons: ["取消", "回滚并重启"], defaultId: 0, cancelId: 0,
  });
  if (ok.response !== 1) return;
  if (!await confirmNoActiveRuns("回滚")) return;

  const r = await rollbackBundle({ bundleDir: BUNDLE_DIR(), shellVersion: app.getVersion(), historyPath: UPDATE_HISTORY() });
  if (!r.ok) {
    await dialog.showMessageBox({ type: "info", title: "没有回滚", message: r.reason, detail: UPDATE_SCOPE_NOTE });
    return;
  }
  appendLog(`[update] 回滚 ${r.from} → ${r.to}（${r.from} 留在 ${r.keptAt}）`);
  app.relaunch();
  app.exit(0);
}

function installMenu(
  openModelSettings: () => void,
  modeController: WorkspaceModeController,
  desktopUpdater: ElectronDesktopUpdater,
): void {
  const template = Menu.getApplicationMenu()?.items.map((item) => item) ?? [];
  const help = {
    label: "帮助",
    submenu: [
      {
        label: "显示本地账号",
        click: () => {
          modeController.switchToLocal();
          if (welcomeUrl !== null) void win?.loadURL(welcomeUrl);
        },
      },
      { type: "separator" as const },
      {
        label: "备份我的数据…",
        click: () => { void runBackup(); },
      },
      {
        label: "从备份恢复…",
        click: () => { void runRestore(); },
      },
      {
        label: "打开数据目录",
        click: () => { void openDataDir(); },
      },
      { type: "separator" as const },
      {
        label: `检查更新…（当前 v${resolveDesktopAppVersion()}）`,
        click: () => { void runCheckOnlineUpdateDialog(desktopUpdater); },
      },
      {
        label: "安装离线更新包…",
        click: () => { void runUpdate(); },
      },
      {
        label: "回滚到上一版",
        click: () => { void runRollback(); },
      },
    ],
  };
  const local = {
    label: "本机",
    submenu: [
      {
        label: "切换到本机工作区",
        accelerator: "CmdOrCtrl+Shift+L",
        click: () => { modeController.switchToLocal(); },
      },
      {
        label: "切换到在线工作区",
        accelerator: "CmdOrCtrl+Shift+O",
        click: () => {
          void modeController.switchToOnline().then((result) => {
            if (!result.ok && result.mode === "local") {
              void dialog.showMessageBox({
                type: "info",
                title: "尚未配置在线工作区地址",
                message: result.error ?? "这份安装包还没配在线系统的地址。",
                detail: "本机工作区和模型不受影响，可以继续离线使用。",
              });
            }
          });
        },
      },
      { type: "separator" as const },
      {
        label: "管理本机模型…",
        click: () => {
          modeController.switchToLocal();
          openModelSettings();
        },
      },
    ],
  };
  Menu.setApplicationMenu(Menu.buildFromTemplate([...template, local, help]));
}

const collaborationPreview = !app.isPackaged && process.argv.includes("--desktop-collaboration-preview");
if (collaborationPreview) {
  app.setName("WorkspaceX 协作原型");
  app.setPath("userData", join(app.getPath("temp"), "workspacex-collaboration-preview"));
}

async function openCollaborationPreview(): Promise<void> {
  const url = "http://127.0.0.1:3197/preview/desktop-collaboration";
  win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 760, minHeight: 560, title: "WorkspaceX 桌面协作原型",
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event, destination) => {
    const target = new URL(destination);
    if (target.origin + target.pathname !== url) event.preventDefault();
  });
  await win.loadURL(url);
}

app.whenReady().then(() => {
  if (!collaborationPreview) return boot();
  return openCollaborationPreview().catch(() => {
    dialog.showErrorBox("无法打开协作原型", "请先在端口 3197 启动 WorkspaceX Web 开发服务。");
    app.quit();
  });
});
app.on("window-all-closed", () => app.quit());
// 注销 / 重启 / `kill` 发的是信号，不是「退出」菜单。没有这几行时 Node 的默认行为是当场退出：
// before-quit 不走、PGlite 不收尾，api/web/deep-agent/ollama 全成孤儿占着端口，下次打开就
// 「端口被占用」——实测 2026-09-27，占着 3100 的旧版界面让刚装上的离线更新永远换不上去。
// SIGKILL 接不住，那条由下次启动的子进程台账兜底（local-runtime/src/child-ledger.ts）。
for (const sig of ["SIGTERM", "SIGINT", "SIGHUP"] as const) {
  process.on(sig, () => { appendLog(`[shutdown] 收到 ${sig}，按正常退出收尾`); app.quit(); });
}
app.on("before-quit", (e) => {
  if (!stack) return;
  e.preventDefault();
  const s = stack;
  stack = null;
  // 见 shutdown-notice.ts：这几秒是 PGlite 在收尾，看不见它的用户会去强制退出
  // （这台机器上已因此损坏 6 次）。所以先把一页「正在安全关闭」摆出来，再停栈。
  let notice: BrowserWindow | null = null;
  try {
    notice = new BrowserWindow({
      width: 380, height: 210, show: true, frame: false, resizable: false,
      alwaysOnTop: true, title: "正在安全关闭",
      webPreferences: { contextIsolation: true },
    });
    void notice.loadURL(shutdownNoticeDataUrl());
  } catch { notice = null; }   // 窗口起不来不该拦住关机
  const done = (why: string): void => {
    appendLog(`[shutdown] ${why}`);
    if (notice !== null && !notice.isDestroyed()) notice.destroy();
    app.exit(0);   // 已经 preventDefault 过一次；再 quit() 会再走一遍这个钩子
  };
  // 上限之内等它收尾，超时如实说并放行——挂住不退会教会用户下次直接硬杀。
  const cap = setTimeout(() => done(`收尾超过 ${SHUTDOWN_TIMEOUT_MS}ms，放行退出`), SHUTDOWN_TIMEOUT_MS);
  const startedAt = Date.now();
  void s.stop().then(
    () => { clearTimeout(cap); done(`收尾完成，用了 ${Date.now() - startedAt}ms`); },
    (err: unknown) => { clearTimeout(cap); done(`收尾报错：${String(err)}`); },
  );
});
