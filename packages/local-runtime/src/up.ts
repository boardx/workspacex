/**
 * `up`: the whole local stack on one machine, in dependency order.
 *
 *   PGlite(owner) → migrate + seed → PGlite(app_rw)
 *   → Ollama (if present) → skill sandbox → API → deep-agent (if venv) → Web
 *
 * Each step's readiness is checked before the next starts; a failure stops everything that
 * was started. Missing optional pieces (Ollama, Python venv) are reported loudly but do not
 * abort -- the UI/API surface their own "not configured" states for those capabilities.
 */
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { homedir, platform, totalmem } from "node:os";
import {
  apiEnv, asrEnv, asrGatewayEnv, deepAgentEnv, ollamaEnv, paths, resolveAsrModelDir, sandboxEnv,
  sandboxModulesDir, webEnv, DB_APP_ROLE, DB_OWNER_ROLE, LOCAL_ADMIN_EMAIL, type LocalConfig,
  resolveDeepAgentLaunch, preferredChatModel, preferredMetaModel, MLX_SUFFIX,
} from "./config";
import { capabilityNotices, localCapabilities, type CapabilityStatus } from "./capabilities";
import { findOllama } from "./doctor";
import { importModels } from "./model-bundle";
import { humanBytes, humanEta } from "./model-import";
import { PortsInUseError } from "./startup-failure";
import { chooseOllama, ollamaBinaryVersion, runningOllamaVersion } from "./ollama-version";
import { ensureDatabaseExists, startPgliteServer, type PgliteHandle } from "./pglite-server";
import { clearLedger, reapLedger, recordChild, startedAt } from "./child-ledger";
import { relocateInternalPorts } from "./internal-ports";
import { apiLaunch, nextLaunch, standaloneWebLaunch, tsxLaunch } from "./node-launch";
import {
  assertPortFree, stopListenerOnPort, killTree, startManaged, portInUse, type SpawnSpec,
  waitForHttp, waitForHttpOrExit, runToCompletion, type Managed,
} from "./processes";
import { runMigrations, runOwnerSeeds, readSeedState } from "./seeds";
import { pullModelWithProgress } from "./pull-progress";
import { probeChatModel, probeEmbeddingModel } from "./model-preflight";
import { ensurePrivateUsageSpool } from "./usage-spool";
import { checkWebBuild } from "./web-build";
import { createBackup, type CreateBackupResult } from "./backup";
import { superviseManaged, type ServiceHealth, type Supervised } from "./supervisor";
import { describeServiceFailure, SERVICE_IMPACT } from "./supervisor-policy";
import {
  decideUnload, explainBudget, idleMsFromExpiry, memoryBudgetBytes, parsePs, RECENTLY_USED_MS,
} from "./model-memory-budget";
import { totalmem as osTotalMem } from "node:os";

export interface UpOptions {
  readonly config: LocalConfig;
  readonly log?: (line: string) => void;
  /** `dev` = `next dev` (no build step, slow first paint); `start` = `next start` on a prior `next build`. */
  readonly webMode?: "dev" | "start" | "none";
  readonly bundleBinDir?: string;
  /** Packaged desktop process manager. The CLI keeps using Node to launch services. */
  readonly nativeServiceSupervisor?: string;
  /** Relocatable Python runtime shipped in the bundle (scripts/local-bundle/bundle-python.sh); preferred over apps/deep-agent-service/.venv. */
  readonly bundlePythonDir?: string;
  /** Ollama models shipped in the bundle (scripts/local-bundle/fetch-models.sh); imported into the store the running Ollama uses. */
  readonly bundleModelsDir?: string;
  /** Streaming ASR model shipped in the bundle (scripts/local-bundle/bundle-asr-model.sh); used in place when the data dir has none. */
  readonly bundleAsrModelsDir?: string;
  /** Skip pulling the model even if Ollama is up (tests, offline). */
  readonly pullModel?: boolean;
  readonly preferredInstalledChatModel?: string;
  /** Skip the real model round-trip (tests, offline). Default is to probe. */
  readonly probeModels?: boolean;
  /** Opt out when a caller cannot prove ownership of an alternate Ollama listener. */
  readonly allowAlternateOllamaRestart?: boolean;
  /**
   * Invoked when a service's health changes after startup (crashed / restarting / gave up).
   * Carries **user-facing title and body**, not exit codes — shells can display it directly.
   */
  readonly onServiceHealth?: (h: ServiceHealth) => void;
}

export interface RunningStack {
  /** Actual state of each capability for this launch (`capabilities.ts` is the single source of truth). */
  readonly capabilities: readonly CapabilityStatus[];
  readonly urls: { web: string; api: string; ollama: string | null; deepAgent: string | null; asr: string | null };
  readonly login: { email: string; password: string };
  readonly chatModel: string;
  readonly managedOllamaStore: string | null;
  readonly warnings: readonly string[];
  /**
   * Back up irreplaceable user data into a timestamped directory under `destRoot`, then
   * **immediately re-read and verify**. Excludes models (re-downloadable, ~10 GB) and logs.
   * See the header of `backup.ts`.
   */
  backup(destRoot: string, appVersion: string): Promise<CreateBackupResult>;
  /** Current health of each local service — shells use this to decide whether to surface a problem. */
  health(): readonly ServiceHealth[];
  /**
   * Number of active (or human-paused) AI runs; null if unreadable.
   *
   * The desktop shell queries this **before offline update/rollback** — scorecard dim 8's 9/10 bar
   * requires "updates never interrupt generation", and updating swaps `bundle/` and restarts
   * processes. Callers must treat null as "unknown", never as "idle".
   */
  countActiveRuns(): Promise<number | null>;
  /**
   * Wait for non-blocking background services to become ready too. The UI does not need this,
   * **but benchmarks and e2e automation do** — otherwise tests run skills before the sandbox is up.
   */
  whenFullyReady(): Promise<void>;
  stop(): Promise<void>;
}

/**
 * Lower scheduling priority only for the bundled Windows Ollama binary that we own.
 * Reused external Ollama instances and non-Windows hosts keep their default scheduling (#7908).
 */
export function shouldUseBelowNormalInferenceScheduling(
  ollamaBin: string,
  bundleBinDir: string | undefined,
  targetPlatform: NodeJS.Platform = platform(),
): boolean {
  return targetPlatform === "win32"
    && bundleBinDir !== undefined
    && ollamaBin === join(bundleBinDir, "ollama.exe");
}

export async function up(opts: UpOptions): Promise<RunningStack> {
  let c = opts.config;
  const log = opts.log ?? ((l: string) => process.stdout.write(`${l}\n`));
  const warnings: string[] = [];
  const managed: Managed[] = [];
  let managedOllamaStore: string | null = null;
  /** Launch spec for each child — reused verbatim on restart instead of reconstructed. */
  const specs: SpawnSpec[] = [];
  const ledgerFile = join(c.dataDir, "run", "children.json");
  const supervised: Supervised[] = [];
  /**
   * Readiness checks deferred off the first-paint critical path (#3872 R7).
   *
   * Measured across 15 real startups: median time to UI load was 6.8 s, of which **ASR took 1.8 s
   * (27%)** and **skill-sandbox took 1.2 s (17%)** — 44% combined, yet neither is needed in the
   * first seconds (recording requires navigation; skills require sending a message). Scorecard
   * dim 1's 9/10 bar calls for lazy-loading heavy resources after first paint.
   *
   * ⚠ Deferred does not mean ignored: failures surface via the health channel instead of being
   *   swallowed. Previously they were `await`ed and aborted `up()`; now they emit a named health event.
   */
  const deferredReady: Array<{ name: string; wait: Promise<void> }> = [];
  /*
    ⚠ Attach a catch handler at registration time (#3872 R23). The real handler is attached near
      the end of `up()`, after several `await`s — if a deferred check rejects before then (e.g.
      `--no-pull` with no model installed causes a 404 in tens of ms), Node sees an unhandled
      rejection and kills the **entire `up()` process** (UI, API, DB all gone) over a non-blocking
      probe. This suppresses unhandled-rejection crashes while keeping the original promise intact
      so the health-channel handler still reports the failure.
  */
  const pushDeferred = deferredReady.push.bind(deferredReady);
  deferredReady.push = (...items) => {
    for (const it of items) it.wait.catch(() => undefined);
    return pushDeferred(...items);
  };
  const healthById = new Map<string, ServiceHealth>();
  /** Spawn a child and record it in the ledger so the next launch can reap it if this process is hard-killed (`child-ledger.ts`). */
  const startRecorded = (spec: SpawnSpec): Managed => {
    const m = startManaged(spec, log, opts.nativeServiceSupervisor);
    const pid = m.child.pid;
    const started = pid === undefined ? null : startedAt(pid);
    if (pid !== undefined && started !== null) recordChild(ledgerFile, { name: spec.name, pid, started });
    return m;
  };
  const spawn = (spec: SpawnSpec): Managed => {
    specs.push(spec);
    const m = startRecorded(spec);
    managed.push(m);
    return m;
  };
  let pg: PgliteHandle | null = null;
  let stopping = false;
  let memoryWatchTimer: ReturnType<typeof setInterval> | null = null;
  const stopAll = async (): Promise<void> => {
    stopping = true;
    if (memoryWatchTimer !== null) { clearInterval(memoryWatchTimer); memoryWatchTimer = null; }
    // Stop supervisors first so intentional shutdown exits are not treated as crashes and restarted.
    for (const s of [...supervised].reverse()) await s.stop();
    for (const m of [...managed].reverse()) if (m.child.exitCode === null) await m.stop();
    await pg?.stop();
    clearLedger(ledgerFile);
  };
  // If the supervisor itself dies (uncaught error, SIGKILL is the one thing we cannot catch),
  // the children must not outlive it: an orphaned sandbox/API keeps its port and the next
  // start fails with EADDRINUSE. `exit` is synchronous, so only signal here, no awaiting.
  const killChildrenOnExit = (): void => {
    for (const m of managed) {
      if (m.child.exitCode !== null) continue;
      if (opts.nativeServiceSupervisor) m.child.stdin?.destroy();
      else killTree(m.child, "SIGTERM");
    }
  };
  process.once("exit", killChildrenOnExit);

  for (const d of [paths.objects(c), paths.logs(c), paths.sandboxIn(c), paths.sandboxOut(c), paths.models(c)]) {
    mkdirSync(d, { recursive: true });
  }

  // ⚠ Before anything starts. A port already taken otherwise shows up as "not ready after
  //   180000ms" three minutes into the boot, which reads exactly like a slow machine --
  //   and the second start after a hard kill is the common case, not the exotic one.
  //   Ollama is excluded on purpose: a user's own `ollama serve` is reused, not a conflict.
  // Reap orphans from a previous hard kill first (strictly matching ledger start timestamps so we
  // never touch unrelated processes), otherwise the port check below reports our own leftovers as
  // "another WorkspaceX is running".
  const reaped = await reapLedger(ledgerFile);
  if (reaped.length > 0) log(`[up] 上一次没有正常退出，收掉了残留的：${reaped.join("、")}`);
  // Any internal port still busy after reaping belongs to another program — relocate it so users
  // are never blocked on an internal port they have never heard of.
  const relocated = await relocateInternalPorts(c.ports, (p) => portInUse(p));
  for (const m of relocated.moved) log(`[up] 端口 ${m.from}（${m.name}）被别的程序占用，改用 ${m.to}`);
  if (relocated.moved.length > 0) c = { ...c, ports: relocated.ports };
  await assertPortsFree(c, opts.webMode ?? "dev");

  try {
    // ── phase 1: database as owner, migrate + seed ─────────────────────────────
    const created = await ensureDatabaseExists(paths.pgData(c));
    log(`[pglite] database ${created ? "created" : "present"} at ${paths.pgData(c)}`);
    pg = await startPgliteServer({ dataDir: paths.pgData(c), port: c.ports.postgres, username: DB_OWNER_ROLE });
    log(`[pglite] owner phase on 127.0.0.1:${c.ports.postgres}`);
    await runMigrations(c, log);
    await runOwnerSeeds(c, log);
    await pg.stop();
    pg = null;

    // ── phase 2: database as app role, serve ───────────────────────────────────
    pg = await startPgliteServer({ dataDir: paths.pgData(c), port: c.ports.postgres, username: DB_APP_ROLE });
    log(`[pglite] app phase as ${DB_APP_ROLE} on 127.0.0.1:${c.ports.postgres}`);

    // ── Ollama ────────────────────────────────────────────────────────────────
    const ollamaBin = findOllama(opts.bundleBinDir);
    let ollamaUrl: string | null = null;
    if (ollamaBin) {
      const running = await runningOllamaVersion(`http://127.0.0.1:${c.ports.ollama}`);
      const runningOnAlternate = running === null ? null : await runningOllamaVersion(`http://127.0.0.1:${c.ports.ollama + 1}`);
      const choice = chooseOllama({ running, binary: ollamaBinaryVersion(ollamaBin), port: c.ports.ollama, runningOnAlternate });
      log(`[ollama] ${choice.reason}`);
      let already = choice.reuse;
      if (choice.port !== c.ports.ollama) {
        if (choice.reuse) {
          if (opts.allowAlternateOllamaRestart === false) {
            throw new Error(`Ollama alternate port ${choice.port} is occupied. AIDT will not stop another listener; choose a free --ports ollama=<port>.`);
          }
          // The alternate port is ours alone: what runs there is an earlier instance of this
          // runtime, possibly started before OLLAMA_CONTEXT_LENGTH / KEEP_ALIVE existed. Restart
          // it so the server settings are the ones this build declares (#3749 B1.1).
          log(`[ollama] restarting our earlier instance on ${choice.port} to apply current server settings`);
          await stopListenerOnPort(choice.port);
          already = false;
        }
        await assertPortFree(choice.port, "ollama");
        c = { ...c, ports: { ...c.ports, ollama: choice.port } };
      }
      ollamaUrl = `http://127.0.0.1:${c.ports.ollama}`;
      // Bundled models go into whichever store the Ollama we are about to talk to serves from:
      // ours (data dir) when we spawn it, the user's own (OLLAMA_MODELS or ~/.ollama/models)
      // when one is already running -- copying into ours would be invisible to that one.
      if (opts.bundleModelsDir && !existsSync(opts.bundleModelsDir)) {
        warnings.push(`随包模型目录不存在，跳过导入：${opts.bundleModelsDir}`);
      } else if (opts.bundleModelsDir) {
        const store = already ? (process.env.OLLAMA_MODELS ?? join(homedir(), ".ollama", "models")) : paths.models(c);
        try {
          /*
            First launch copies 7.5 GB. Previously this was a silent synchronous copy — scorecard
            "first run" 9/10 requires deterministic percentage + ETA throughout. Now reports
            byte-level progress for the desktop shell's startup screen (#3872 dim 2).
          */
          const r = await importModels(opts.bundleModelsDir, store, {
            onProgress: (p) => {
              const pct = p.bytesTotal === 0 ? 100 : Math.floor((p.bytesDone / p.bytesTotal) * 100);
              log(`[ollama] 导入随包模型 ${p.model} ${pct}% （${humanBytes(p.bytesDone)} / ${humanBytes(p.bytesTotal)}，${humanEta(p.etaSeconds)}）`);
            },
          });
          if (r.imported.length) log(`[ollama] imported bundled model(s) into ${store}: ${r.imported.join(", ")}`);
          else log(`[ollama] bundled model(s) already in ${store}: ${r.skipped.join(", ")}`);
        } catch (e) {
          const nextStep = opts.pullModel === false ? "可以在模型设置中重新导入" : "将回退到联网拉取";
          warnings.push(`随包模型导入失败（${nextStep}）：${e instanceof Error ? e.message : String(e)}`);
        }
      }
      if (!already) {
        // Keep the desktop database and renderer responsive while the bundled
        // Windows inference workers occupy the CPU (#7908).
        const bundledWindowsModel = shouldUseBelowNormalInferenceScheduling(ollamaBin, opts.bundleBinDir);
        spawn({
          name: "ollama", command: ollamaBin, args: ["serve"], cwd: c.dataDir, env: ollamaEnv(c), logDir: paths.logs(c),
          ...(bundledWindowsModel ? { nativeScheduling: "below-normal" } : {}),
        });
        await waitForHttpOrExit(`${ollamaUrl}/api/tags`, { timeoutMs: 30_000 }, managed[managed.length - 1]!);
        managedOllamaStore = paths.models(c);
      } else {
        log("[ollama] already running, reusing");
      }
      if (opts.pullModel !== false) {
        // The meta model is an OPTIMISATION, never a download: `preferredMetaModel` falls back
        // to the chat model when it is absent, and on a 16 GB machine that fallback is the
        // faster choice anyway. It was in this list while it was still bundled; after it was
        // dropped from the Mac bundle (#3749 R10) every first start pulled 2.6 GB over the
        // network to get something the machine would then decline to use (measured 2026-09-22:
        // user's first startup stalled on "checking local models" for 7 minutes).
        /*
          ⚠ The pull list **must derive from the selection function**, never maintain a second list
            of "which models are needed".

          The note above records the first incident: after dropping the meta model from the Mac
          bundle, first launch kept pulling 2.6 GB for a model the machine refused to use. Removing
          it from the list treated the symptom, not the cause: the list was still a second source
          of truth.

          On 2026-09-24 the same bug struck again: after dropping GGUF from the mac-arm64 bundle
          (size-first decision), the bundle shipped only `qwen3.5:4b-mlx`, yet this loop checked
          `c.chatModel` (`qwen3.5:4b`), found it missing, and **started downloading 3.2 GB from the
          network** — defeating zero-network first launch.

          Now we call `preferredChatModel` first, which knows the `-mlx` variant satisfies the
          requirement on Apple Silicon. One source of truth prevents a third recurrence.
        */
        const presentForPull = await listModels(ollamaUrl);
        const effectiveChat = preferredChatModel({
          configured: c.chatModel,
          memoryGb: totalmem() / 1024 ** 3,
          present: presentForPull,
        });
        if (effectiveChat !== c.chatModel) log(`[ollama] ${effectiveChat} 已随包，不再拉取 ${c.chatModel}`);
        for (const model of [effectiveChat, c.embeddingModel]) {
          const have = await hasModel(ollamaUrl, model);
          if (have) { log(`[ollama] model present: ${model}`); continue; }
          log(`[ollama] pulling ${model} (first start only; several GB for the chat model)`);
          // Stream `POST /api/pull` instead of spawning `ollama pull`: CLI output is terminal-oriented
          // (CR overwrites), fragile to parse, and `runToCompletion` buffers until exit — leaving the
          // startup screen frozen for minutes during a 3+ GB download (observed 2026-09-22).
          const r = await pullModelWithProgress(ollamaUrl, model, log);
          if (!r.ok) warnings.push(`拉取模型 ${model} 失败：${r.detail}`);
        }
      }
    }
    // ⚠ Do not emit "Ollama not found" here. The missing-capabilities inventory has a single
    //   source (`capabilities.ts`), emitted once at the end of `up()` — otherwise `doctor` and
    //   `up()` duplicate it and inevitably drift.

    // Every service we spawn must own its port: a stale process there would answer our
    // readiness probe while our child dies on EADDRINUSE.
    for (const [port, what] of [[c.ports.sandbox, "skill-sandbox"], [c.ports.asr, "asr-gateway"], [c.ports.api, "api"], [c.ports.deepAgent, "deep-agent"], [c.ports.web, "web"]] as const) {
      if (what === "web" && (opts.webMode ?? "dev") === "none") continue;
      await assertPortFree(port, what);
    }

    const present = ollamaUrl ? await listModels(ollamaUrl) : [];
    // #3749 B2.3: use 9B when the machine can carry it and it is already installed; otherwise keep configured. Updating `c` propagates to all derived envs.
    if (ollamaUrl) {
      const memoryGb = totalmem() / 1024 ** 3;
      const chosen = preferredChatModel({
        configured: c.chatModel, memoryGb, present, preferredInstalled: opts.preferredInstalledChatModel,
      });
      if (chosen !== c.chatModel) {
        log(`[ollama] serving installed ${chosen} instead of ${c.chatModel}`);
        c = { ...c, chatModel: chosen };
      }
      // #3749 R9: MLX builds are faster, but having the tag in the store does not guarantee this
      // machine can run it. Warmup verifies it; on failure fall back to non-MLX rather than letting
      // the user's first message hit a broken runner.
      if (chosen.endsWith(MLX_SUFFIX)) {
        const fallback = chosen.slice(0, -MLX_SUFFIX.length);
        if (await warmModel(ollamaUrl, chosen) === null) {
          if (present.includes(fallback)) {
            log(`[ollama] ${chosen} failed to load on this machine; falling back to ${fallback}`);
            c = { ...c, chatModel: fallback };
          } else {
            /*
              After 2026-09-24 this is the **sole** failure exit on mac-arm64: due to the size-first
              decision, mac-arm64 bundles no longer ship a GGUF fallback (see `fetch-models.sh`).
              So this message cannot be a terse log line — it is the **only** explanation the user
              will see: what happened / what still works / what to do next.
            */
            warnings.push(
              `聊天暂时不可用：这台机器无法加载本地模型 ${chosen}。\n`
              + "常见原因是显存/内存不够（本地模型需要约 4 GB 可用），"
              + "或者运行在没有 GPU 直通的虚拟机里。\n"
              + "其余功能不受影响——项目、画布、转写、备份都照常。\n"
              + "要恢复聊天：关掉占内存的其他程序后重启应用；"
              + "或者在这台机器上装 Ollama 并拉一个更小的模型（应用会优先用已在的那个）；"
              + "或者连接 WorkspaceX 云。",
            );
          }
        } else {
          log(`[ollama] ${chosen} loaded (MLX runner)`);
        }
      }
      const meta = preferredMetaModel({ configured: c.metaModel, chatModel: c.chatModel, memoryGb, present });
      if (meta !== c.metaModel) {
        log(`[ollama] meta tasks on ${meta} (${String(Math.round(memoryGb))} GB RAM: the ${c.metaModel} would swap in and out with the chat model)`);
        c = { ...c, metaModel: meta };
      }
    }

    // #3749 R1: pre-load the chat model into memory. Cold load measured 11.7 s (4B, Apple Silicon),
    // which otherwise hits the user's first message (`keep_alive` prevents unload, not initial load).
    // Do not await so startup stays fast; warmup failure only skips pre-loading without breaking anything.
    const chatModelInstalled = present.includes(c.chatModel);
    if (ollamaUrl && !chatModelInstalled) {
      warnings.push(`尚未安装本机聊天模型 ${c.chatModel}。可导入离线模型包或按需下载，选用后重启 WorkspaceX。`);
    }
    if (ollamaUrl && chatModelInstalled) {
      const url = ollamaUrl;
      if (!c.chatModel.endsWith(MLX_SUFFIX)) {
        void warmModel(url, c.chatModel).then((ms) => {
          if (ms !== null) log(`[ollama] ${c.chatModel} warmed in ${String(Math.round(ms / 100) / 10)}s`);
        });
      }
      if (c.metaModel !== c.chatModel) void warmModel(url, c.metaModel);
    }

    /*
      "Tag in list" != "model can reply". See `model-preflight.ts`: many failures pass `/api/tags`
      yet only surface on the user's first message.

      ⚠ **Do not block the UI on this probe** (#3872 R15). A real chat completion loads ~4 GB of
        weights into memory — measured **18 s** on this machine out of a 26 s total startup. R7
        moved ASR (27%) and skill-sandbox (17%) off the critical path, but missed this item which
        cost more than both combined.

        Deferring turns it into **background warmup**: the UI opens in seconds while weights load
        in parallel. Failures still report via the same health channel as crashes.

      Probe installed models in the background; when uninstalled, prompt to import instead of
      reporting an expected 404 as a load failure.

      ⚠ **Must run AFTER model selection** (#3872 R21). Previously it ran before `preferredChatModel`
        and probed configured `qwen3.5:4b` when mac-arm64 only had `qwen3.5:4b-mlx` — reporting
        "model failed to start" 10 s into every launch even while MLX was answering fine.
    */
    if (ollamaUrl !== null && chatModelInstalled && opts.probeModels !== false) {
      const modelBase = `${ollamaUrl}/v1`;
      log(`[model] 正在后台装载 ${c.chatModel}（不挡界面；首次加载权重可能要一分钟）`);
      deferredReady.push({
        name: "model",
        wait: (async () => {
          const chat = await probeChatModel({ baseUrl: modelBase, apiKey: "ollama-local", model: c.chatModel });
          if (!chat.ok) throw new Error(chat.detail ?? `${c.chatModel} 没有回话`);
          log(`[model] ${c.chatModel} 就绪，首个 token 往返 ${chat.elapsedMs} ms`);
          const embed = await probeEmbeddingModel({ baseUrl: modelBase, apiKey: "ollama-local", model: c.embeddingModel });
          // Retrieval/memory degradation should not fail the entire "model" check — chat still works; log honestly.
          if (!embed.ok) log(`[model] ⚠ ${embed.detail ?? ""}——检索与记忆会退化，聊天不受影响`);
        })(),
      });
    }

    const serviceLaunch = tsxLaunch(c.repoRoot, ["src/main.ts"]);
    // ── skill sandbox (L0, loopback child process) ─────────────────────────────
    if (!sandboxModulesDir(c)) {
      warnings.push("skill 沙箱没有预装模块目录：pptx / docx / xlsx / pdf 生成类 skill 会以 MODULE_NOT_FOUND 失败（运行 scripts/local-bundle/prepare-sandbox-modules.sh 后重启）");
    }
    spawn({
      name: "skill-sandbox",
      ...serviceLaunch,
      cwd: join(c.repoRoot, "apps", "skill-sandbox"),
      env: sandboxEnv(c),
      logDir: paths.logs(c),
    });
    deferredReady.push({
      name: "skill-sandbox",
      wait: waitForHttpOrExit(`http://127.0.0.1:${c.ports.sandbox}/`, { timeoutMs: 60_000 }, managed[managed.length - 1]!),
    });

    // ── local ASR gateway (sherpa-onnx streaming), only when the model is on disk ──
    let asrUrl: string | null = null;
    const asrModelDir = resolveAsrModelDir(c, opts.bundleAsrModelsDir);
    if (asrModelDir) {
      asrUrl = `ws://127.0.0.1:${c.ports.asr}`;
      spawn({
        name: "asr-gateway",
        ...serviceLaunch,
        cwd: join(c.repoRoot, "apps", "local-asr-gateway"),
        env: asrGatewayEnv(c, asrModelDir),
        logDir: paths.logs(c),
      });
      deferredReady.push({
        name: "asr-gateway",
        wait: waitForHttpOrExit(`http://127.0.0.1:${c.ports.asr}/healthz`, { timeoutMs: 60_000 }, managed[managed.length - 1]!),
      });
    }

    // Resolve deep-agent availability BEFORE spawning the API so that when no Python runtime
    // is bundled/installed, the API gets an empty KERNEL_DEEP_AGENT_BASE_URL and routes ordinary
    // local chat directly to Ollama instead of failing every message against a closed port.
    const launch = resolveDeepAgentLaunch(c, opts.bundlePythonDir);

    // ── API ───────────────────────────────────────────────────────────────────
    spawn({
      name: "api",
      ...apiLaunch(c.repoRoot),
      cwd: join(c.repoRoot, "apps", "api"),
      env: { ...apiEnv(c, { deepAgentAvailable: launch !== null }), ...(asrUrl ? asrEnv(c) : {}) },
      logDir: paths.logs(c),
    });
    const apiUrl = `http://127.0.0.1:${c.ports.api}`;
    await waitForHttpOrExit(`${apiUrl}/healthz`, { timeoutMs: 180_000 }, managed[managed.length - 1]!);

    // ── deep agent (python) ───────────────────────────────────────────────────
    let deepAgentUrl: string | null = null;
    if (launch) {
      ensurePrivateUsageSpool(paths.usageSpool(c));
      deepAgentUrl = `http://127.0.0.1:${c.ports.deepAgent}`;
      log(`[deep-agent] python runtime: ${launch.source} (${launch.command})`);
      spawn({
        name: "deep-agent",
        command: launch.command,
        args: [...launch.args],
        cwd: join(c.repoRoot, "apps", "deep-agent-service"),
        env: launch.env,
        logDir: paths.logs(c),
      });
      await waitForHttpOrExit(`${deepAgentUrl}/healthz`, { timeoutMs: 120_000 }, managed[managed.length - 1]!);
    }

    // ── Web ───────────────────────────────────────────────────────────────────
    const webMode = opts.webMode ?? "dev";
    const webUrl = `http://127.0.0.1:${c.ports.web}`;
    if (webMode !== "none") {
      const webProcessEnv: Record<string, string> = {
        ...webEnv(c),
        ...(c.profile === "aidt" ? { NODE_ENV: webMode === "start" ? "production" : "development" } : {}),
      };
      if (webMode === "start") {
        // `next start` serves a bundle with the API URL inlined at build time; if the port changed,
        // pages open without error while every request hits the old address. See `web-build.ts`.
        const check = checkWebBuild(join(c.repoRoot, "apps", "web"), webProcessEnv.NEXT_PUBLIC_API_URL!, webProcessEnv.NEXT_DIST_DIR);
        if (!check.usable) throw new Error(`无法用已构建的 Web 产物启动：\n  ${check.reason ?? ""}`);
      }
      // Prefer Next.js standalone server when built (minimal traced runtime); fallback to `next start`.
      const standalone = webMode === "start" ? standaloneWebLaunch(c.repoRoot, webProcessEnv.NEXT_DIST_DIR || ".next") : null;
      spawn({
        name: "web",
        ...(standalone ?? nextLaunch(c.repoRoot, [webMode, "-p", String(c.ports.web), "-H", "127.0.0.1"])),
        cwd: join(c.repoRoot, "apps", "web"),
        env: standalone
          ? { ...webProcessEnv, PORT: String(c.ports.web), HOSTNAME: "127.0.0.1" }
          : webProcessEnv,
        logDir: paths.logs(c),
      });
      await waitForHttpOrExit(webUrl, { timeoutMs: 300_000 }, managed[managed.length - 1]!);
    }

    const state = readSeedState(c);
    if (!state.provisioned) throw new Error("seed state has no provisioned user after seeding");

    // Services that crash after startup are handled by supervision below.
    // ⚠ Do NOT attach a separate `m.exited` listener here: it would conflict with supervision
    //   and duplicate the same fact in two places.
    /*
      ⚠ Passes the weaker evidence ("chat model is installed") here.

        Before R15 this passed "model actually replied", which cost 18 s on the critical path to
        load weights. Now that loading is deferred, `up()` does not yet have that stronger evidence
        at return time, so we report the weaker one honestly; the real result follows via the
        health channel (`SERVICE_IMPACT.model` explains any failure).

        **Do NOT** await the deferred check here — that would put the 18 s right back on startup.
    */
    const capabilities = localCapabilities(c, {
      chatModel: chatModelInstalled,
      // In bundled-Python / bundled-ASR deployments, presence is not just `.venv` or data dir —
      // report what this launch actually resolved.
      toolsAndSkills: launch !== null,
      liveTranscription: asrModelDir !== null,
    });
    /*
      Attach supervision only after everything is ready (#3872 R2).

      Previously, any local service crashing neither restarted nor notified anyone — leaving only
      a log line while the UI hung on "Thinking..." (top-10 offline app defect #3).

      Attached after readiness so startup failures keep their own diagnostic path
      (`waitForHttpOrExit` includes trailing child output); supervision governs post-ready crashes.
    */
    for (let i = 0; i < managed.length; i += 1) {
      const m = managed[i]!;
      const spec = specs[i]!;
      if (m.child.exitCode !== null) continue;   // Already exited during startup; do not supervise
      supervised.push(superviseManaged({
        spec, log, initial: m, start: startRecorded,
        onHealth: (h) => {
          healthById.set(h.name, h);
          if (h.state !== "running" && h.message !== null) {
            log(`[${h.name}] ${h.message.title}：${h.message.body.replace(/\n/g, " ")}`);
          }
          opts.onServiceHealth?.(h);
        },
      }));
    }

    /*
      In-session memory cap for resident models (#3872 R2).

      Measured: the runner grows by ~70 MB per request and never releases it, reaching 9.7 GB on a
      continuously used 16 GB machine. We cannot change Ollama's runner, so we unload the model
      before it grows out of bounds; the next prompt pays one cold load (~2.1–2.4 s) for a clean slate.

      R1's 30m keep-alive bounds **idle** memory; this bounds **in-session** memory.

      "Never unload during generation" derives idle time from Ollama's reported expiry timestamp —
      reusing data we already have without probing process CPU or guessing the runner PID.
      Unparseable expiry is treated as "possibly busy".
    */
    if (ollamaUrl !== null) {
      const keepAliveMs = 30 * 60_000;              // Matches `OLLAMA_KEEP_ALIVE` in config.ts
      let freshBytes: number | null = null;
      let lastUnloadAt: number | null = null;
      let budgetExplained = false;
      const tick = async (): Promise<void> => {
        if (stopping) return;
        try {
          const res = await fetch(`${ollamaUrl}/api/ps`, { signal: AbortSignal.timeout(4000) });
          const loaded = parsePs(await res.json());
          const model = loaded.find((x) => x.name === c.chatModel) ?? loaded[0];
          if (model === undefined) { freshBytes = null; return; }
          if (freshBytes === null || model.sizeBytes < freshBytes) freshBytes = model.sizeBytes;
          const budget = memoryBudgetBytes({ totalBytes: osTotalMem(), freshBytes });
          if (!budgetExplained) {
            log(`[ollama] ${explainBudget({ totalBytes: osTotalMem(), freshBytes })}`);
            budgetExplained = true;
          }
          const idle = idleMsFromExpiry(model.expiresAt, keepAliveMs, Date.now());
          const d = decideUnload({
            currentBytes: model.sizeBytes,
            budgetBytes: budget,
            busy: idle === null || idle < RECENTLY_USED_MS,
            now: Date.now(),
            lastUnloadAt,
          });
          if (d.action !== "unload") return;
          log(`[ollama] ${d.reason}`);
          await fetch(`${ollamaUrl}/api/generate`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ model: model.name, keep_alive: 0 }),
            signal: AbortSignal.timeout(20_000),
          }).catch(() => undefined);
          lastUnloadAt = Date.now();
          freshBytes = null;                         // Re-measure fresh baseline after next load
        } catch {
          // Probe failures are harmless; retry next tick. This path must never crash the app.
        }
      };
      const timer = setInterval(() => { void tick(); }, 60_000);
      timer.unref?.();
      memoryWatchTimer = timer;
    }

    /*
      Watch deferred readiness checks: non-blocking for first paint, yet **must be monitored**.
      Failures go through the same user-facing health channel as crashes instead of sitting in logs.
    */
    for (const d of deferredReady) {
      void d.wait.then(
        () => log(`[${d.name}] 已就绪（没有挡住界面）`),
        (e: unknown) => {
          // During intentional shutdown these waits naturally reject because processes are stopped.
          // Suppress false alarms on exit — same discipline as supervision ignoring planned stops.
          if (stopping) return;
          const why = e instanceof Error ? e.message : String(e);
          log(`[${d.name}] 起不来：${why}`);
          const msg = describeServiceFailure(d.name, { action: "give-up", reason: why }, SERVICE_IMPACT[d.name] ?? "");
          const h: ServiceHealth = { name: d.name, state: "failed", message: { title: msg.title, body: msg.body }, exits: 0 };
          healthById.set(d.name, h);
          opts.onServiceHealth?.(h);
        },
      );
    }

    return {
      capabilities,
      urls: { web: webUrl, api: apiUrl, ollama: ollamaUrl, deepAgent: deepAgentUrl, asr: asrUrl },
      login: { email: LOCAL_ADMIN_EMAIL, password: c.secrets.adminPassword },
      chatModel: c.chatModel,
      managedOllamaStore,
      // Actual startup warnings (e.g. model pull failure) + unified missing-capability notices.
      warnings: [...warnings, ...capabilityNotices(capabilities)],
      async backup(destRoot: string, appVersion: string) {
        if (pg === null) return { ok: false as const, reason: "数据库还没起来，稍后再试" };
        return createBackup({
          destRoot,
          appVersion,
          dumpDatabase: () => pg!.dumpDatabase(),
          countRows: (t) => pg!.countRows(t),
          objectsDir: paths.objects(c),
          log,
        });
      },
      health: () => supervised.map((s) => s.health()),
      // `pg` is guaranteed non-null once up, though typed nullable — return null if unavailable so
      // callers treat it as "unknown" rather than "idle".
      countActiveRuns: async () => (pg === null ? null : pg.countActiveRuns()),
      whenFullyReady: async () => { await Promise.allSettled(deferredReady.map((d) => d.wait)); },
      stop: stopAll,
    };
  } catch (e) {
    await stopAll();
    throw e;
  }
}

/**
 * Every loopback port this run intends to BIND must be free.
 *
 * ⚠ Ollama is deliberately absent: `up` reuses an already-running `ollama serve` rather than
 *   treating it as a conflict, so a busy 11434 is the normal case, not a failure.
 * ⚠ PostgreSQL is checked here too AND again inside `startPgliteServer`; that second check
 *   is not redundant -- it is the one that protects a caller who does not go through `up`.
 */
async function assertPortsFree(c: LocalConfig, webMode: "dev" | "start" | "none"): Promise<void> {
  const wanted: { name: string; port: number }[] = [
    { name: "PostgreSQL (PGlite)", port: c.ports.postgres },
    { name: "API", port: c.ports.api },
    { name: "Skill 沙箱", port: c.ports.sandbox },
  ];
  if (webMode !== "none") wanted.push({ name: "Web", port: c.ports.web });
  const probe = (globalThis as { __wsxPortInUse?: (p: number) => boolean }).__wsxPortInUse
    ?? ((p: number) => portInUse(p));
  const taken = (await Promise.all(wanted.map(async (w) => ({ ...w, busy: await probe(w.port) }))))
    .filter((w) => w.busy);
  if (taken.length === 0) return;
  // Throw structured port data: desktop shell uses it for "reclaim and retry", while copy can
  // change anytime (see `PortsInUseError` in startup-failure.ts: parsing copy broke R10).
  throw new PortsInUseError(
    `以下端口已被占用，无法启动：\n${taken.map((t) => `  ${t.port}  ${t.name}`).join("\n")}\n` +
      "多半是上一个 WorkspaceX Local 还在跑（在它的终端里 Ctrl-C），" +
      `或者别的程序占了这些端口（可用 --ports ${taken.map((t) => `${portFlagName(t.name)}=<新端口>`).join(",")} 换开）。`,
    taken.map((t) => ({ port: t.port, name: t.name })),
  );
}

/**
 * Test helper: runs the **real** `assertPortsFree` with a mock port probe and returns what it throws.
 *
 * Rationale in `test/startup-failure.test.ts`: hand-copied error fixtures go stale and leave dead
 * triage code green. Letting production code throw directly keeps triage honest.
 */
export async function assertPortsFreeForTest(
  ports: { postgres: number; api: number; sandbox: number; web: number },
  busy: (port: number) => boolean,
): Promise<unknown> {
  const real = portInUse;
  try {
    (globalThis as { __wsxPortInUse?: (p: number) => boolean }).__wsxPortInUse = busy;
    await assertPortsFree({ ports } as unknown as LocalConfig, "start");
    return null;
  } catch (e) {
    return e;
  } finally {
    delete (globalThis as { __wsxPortInUse?: unknown }).__wsxPortInUse;
    void real;
  }
}

function portFlagName(serviceName: string): string {
  return serviceName.startsWith("API") ? "api"
    : serviceName.startsWith("Web") ? "web"
    : serviceName.startsWith("Skill") ? "sandbox"
    : "postgres";
}

/**
 * One-token completion so llama.cpp maps the weights before a human is waiting on them.
 * Returns the load time, or null when it failed (a warmup is never a startup failure).
 */
async function warmModel(ollamaUrl: string, model: string): Promise<number | null> {
  const started = Date.now();
  try {
    const res = await fetch(`${ollamaUrl}/v1/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model, messages: [{ role: "user", content: "hi" }], max_tokens: 1, stream: false }),
      signal: AbortSignal.timeout(180_000),
    });
    return res.ok ? Date.now() - started : null;
  } catch {
    return null;
  }
}

async function listModels(ollamaUrl: string): Promise<readonly string[]> {
  try {
    const res = await fetch(`${ollamaUrl}/api/tags`, { signal: AbortSignal.timeout(3000) });
    const body = (await res.json()) as { models?: { name: string }[] };
    return (body.models ?? []).map((m) => m.name);
  } catch {
    return [];
  }
}

async function hasModel(ollamaUrl: string, model: string): Promise<boolean> {
  try {
    const res = await fetch(`${ollamaUrl}/api/tags`, { signal: AbortSignal.timeout(3000) });
    const body = (await res.json()) as { models?: { name: string }[] };
    const want = model.includes(":") ? model : `${model}:latest`;
    return (body.models ?? []).some((m) => m.name === want || m.name === model);
  } catch {
    return false;
  }
}
