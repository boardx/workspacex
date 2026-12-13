#!/usr/bin/env -S pnpm exec tsx
/**
 * `pnpm local-runtime <cmd>` -- the same orchestration the desktop shell uses, without Electron.
 *
 *   up       start the whole stack; Ctrl-C stops it
 *   doctor   hardware / toolchain self-check, exit 1 when below minimum
 *   env      print the env the API would receive (secrets redacted)
 *
 * Flags: --data-dir <path> (default ~/.workspacex-local) --repo-root <path> --web dev|start|none --no-pull
 *        --ports api=3200,web=3100,deepAgent=2024,...   override any port from DEFAULT_PORTS
 *        --models-bundle <dir>   Ollama models shipped with the app (imported before the pull step)
 *        --asr-bundle <dir>      streaming ASR model shipped with the app (used in place when the data dir has none)
 *        --bundle-bin <dir>      directory holding the bundled ollama binary (apps/desktop/bin)
 *        --bundle-python <dir>   relocatable Python runtime from scripts/local-bundle/bundle-python.sh (apps/desktop/python)
 *   export-models [--source <ollama store>] [--dest <dir>] [--models a,b]   build-machine: copy models into the bundle
 */
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { apiEnv, resolveLocalConfig, type LocalPorts } from "./config";
import { runDoctor } from "./doctor";
import { up } from "./up";
import { exportModels } from "./model-bundle";
import { createBackup, RECEIPT_TABLES } from "./backup";
import { restoreIntoDataDir } from "./restore";
import { verifyBackup } from "./backup";
import { applyUpdate, makeUpdatePackage, readBundleVersion, rollbackBundle } from "./update-package";
import { startPgliteServer, ensureDatabaseExists } from "./pglite-server";
import { DB_OWNER_ROLE } from "./config";

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const cmd = process.argv[2] ?? "help";
const repoRoot = resolve(flag("repo-root") ?? join(fileURLToPath(new URL("../../..", import.meta.url))));
const dataDir = resolve(flag("data-dir") ?? join(homedir(), ".workspacex-local"));
const ports: Partial<LocalPorts> = {};
for (const pair of (flag("ports") ?? "").split(",").filter(Boolean)) {
  const [k, v] = pair.split("=");
  const n = Number(v);
  if (!k || !Number.isInteger(n) || n <= 0) { console.error(`bad --ports entry: ${pair}`); process.exit(2); }
  (ports as Record<string, number>)[k] = n;
}

if (cmd === "doctor") {
  const r = runDoctor({ dataDir, repoRoot });
  console.log(JSON.stringify(r, null, 2));
  process.exit(r.ok ? 0 : 1);
} else if (cmd === "env") {
  const c = resolveLocalConfig({ repoRoot, dataDir, ports });
  const env = apiEnv(c);
  for (const k of Object.keys(env).sort()) {
    const secret = /SECRET|KEY|PASSWORD/.test(k);
    console.log(`${k}=${secret ? "<redacted>" : env[k]}`);
  }
} else if (cmd === "up") {
  const c = resolveLocalConfig({ repoRoot, dataDir, ports });
  const webMode = (flag("web") ?? "dev") as "dev" | "start" | "none";
  const bundleModelsDir = flag("models-bundle");
  const bundleAsrModelsDir = flag("asr-bundle");
  const bundleBinDir = flag("bundle-bin");
  const bundlePythonDir = flag("bundle-python");
  const pullModel = process.argv.includes("--pull") && !process.argv.includes("--no-pull");
  const stack = await up({ config: c, webMode, pullModel, ...(bundleModelsDir ? { bundleModelsDir: resolve(bundleModelsDir) } : {}), ...(bundleAsrModelsDir ? { bundleAsrModelsDir: resolve(bundleAsrModelsDir) } : {}), ...(bundleBinDir ? { bundleBinDir: resolve(bundleBinDir) } : {}), ...(bundlePythonDir ? { bundlePythonDir: resolve(bundlePythonDir) } : {}) });
  console.log("\n✅ WorkspaceX Local 已启动");
  console.log(`   打开：${stack.urls.web}`);
  console.log(`   登录：${stack.login.email} / ${stack.login.password}`);
  console.log(`   API：${stack.urls.api}   Ollama：${stack.urls.ollama ?? "未运行"}   deep-agent：${stack.urls.deepAgent ?? "未运行"}   ASR：${stack.urls.asr ?? "未运行"}`);
  for (const w of stack.warnings) console.log(`   ⚠ ${w}`);
  const shutdown = async (): Promise<void> => {
    console.log("\n停止中……");
    await stack.stop();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
  process.on("uncaughtException", (e) => { console.error(e); void shutdown(); });
  process.on("unhandledRejection", (e) => { console.error(e); void shutdown(); });
} else if (cmd === "web-build-env") {
  /*
    Environment variables required when building the web bundle before packaging.

    ⚠ `NEXT_PUBLIC_*` values are **inlined at build time**: a bundle baked with a different port
      opens cleanly, sends every API request to the old address, and throws zero errors. That is
      why `checkWebBuild` checks not only BUILD_ID but also that the expected URL literal appears
      under `static/` — observed 2026-09-23: a bare `next build` had BUILD_ID without the literal,
      causing the app to **silently fall back to next dev** and compile every page on first click.

      The sole reason this command exists is to avoid declaring the port in two places: the
      packaging script reads from here, the runtime reads from the same config, so they cannot drift.
  */
  const c = resolveLocalConfig({ repoRoot, dataDir, ports });
  const api = `http://127.0.0.1:${c.ports.api}`;
  console.log(`NEXT_PUBLIC_API_URL=${api}`);
  console.log(`NEXT_PUBLIC_API_WS_URL=${api}`);
} else if (cmd === "backup" || cmd === "restore") {
  /*
    Backup/restore previously existed **only in the desktop menu**, making it impossible to cover
    in automated end-to-end tests and leaving no scriptable escape hatch when things went wrong
    (#3872 R14).

    Both commands require the stack to be **stopped**: PGlite has single-session ownership, so
    swapping directories under a live instance causes the class of corruption recorded in this
    repo; nor can backup copy a live directory (R6 verified: hard kill is recoverable, live copy
    is not). Therefore this command opens the data dir exclusively once and closes it when done.
  */
  const c = resolveLocalConfig({ repoRoot, dataDir, ports });
  if (cmd === "restore") {
    const from = flag("from");
    if (from === undefined) { console.error("restore 需要 --from <备份目录>"); process.exit(2); }
    const v = await verifyBackup(resolve(from));
    if (!v.ok) { console.error(`这份备份读不了：${v.reason}`); process.exit(1); }
    console.log(`备份时间 ${v.manifest.createdAt}，内含：${Object.entries(v.manifest.rowCounts).map(([t, n]) => `${t} ${n}`).join("  ")}`);
    const r = await restoreIntoDataDir({ backupDir: resolve(from), dataDir, postgresPort: c.ports.postgres, log: (l) => console.log(l) });
    if (!r.ok) { console.error(`恢复没有完成：${r.reason}`); process.exit(1); }
    console.log(`✅ 已读回：${Object.entries(r.verified).map(([t, x]) => `${t} ${x.actual}`).join("  ")}`);
    if (r.movedAsideTo !== null) console.log(`原来的数据挪到了 ${r.movedAsideTo}（没有删除）`);
  } else {
    const to = flag("to");
    if (to === undefined) { console.error("backup 需要 --to <目标目录>"); process.exit(2); }
    await ensureDatabaseExists(join(dataDir, "pgdata"));
    const pg = await startPgliteServer({ dataDir: join(dataDir, "pgdata"), port: c.ports.postgres, username: DB_OWNER_ROLE });
    try {
      const r = await createBackup({
        destRoot: resolve(to), appVersion: flag("app-version") ?? "cli",
        dumpDatabase: () => pg.dumpDatabase(), countRows: (t) => pg.countRows(t),
        objectsDir: join(dataDir, "objects"), log: (l) => console.log(l),
      });
      if (!r.ok) { console.error(`备份没有完成：${r.reason}`); process.exit(1); }
      console.log(`✅ 备份在 ${r.dir}（${(r.totalBytes / 1024 / 1024).toFixed(0)} MB）`);
      console.log(`   收据：${Object.entries(r.manifest.rowCounts).map(([t, n]) => `${t} ${n}`).join("  ")}`);
    } finally { await pg.stop(); }
  }
  void RECEIPT_TABLES;
} else if (cmd === "make-update" || cmd === "update" || cmd === "rollback") {
  /*
    Scriptable entry point for offline updates (#3872 R20). Shares the local-runtime core with the
    desktop menu and only handles argument parsing and user-facing output — same pattern as
    backup/restore.

      make-update --from <dir> --to <out-dir> --version x.y.z [--summary <one-liner>]
      update      --bundle <bundle-dir> --from <package-dir> --shell-version x.y.z
      rollback    --bundle <bundle-dir> --shell-version x.y.z

    update / rollback require the app to be **stopped**: swapping the bundle while tsx is reading
    from it is the same class of hazard as PGlite single-session ownership. History is stored in
    `<data-dir>/update-history.json`.
  */
  const history = join(dataDir, "update-history.json");
  if (cmd === "make-update") {
    const from = flag("from"), to = flag("to"), version = flag("version");
    if (!from || !to || !version) { console.error("make-update 需要 --from --to --version"); process.exit(2); }
    const m = await makeUpdatePackage({ fromDir: resolve(from), outDir: resolve(to), version, ...(flag("summary") ? { summary: flag("summary")! } : {}) });
    console.log(`✅ 更新包 ${m.version}：${String(Object.keys(m.files).length)} 个文件，已写到 ${resolve(to)}`);
  } else {
    const bundle = flag("bundle"), shell = flag("shell-version");
    if (!bundle || !shell) { console.error(`${cmd} 需要 --bundle --shell-version`); process.exit(2); }
    const before = await readBundleVersion(resolve(bundle), shell);
    if (cmd === "update") {
      const from = flag("from");
      if (!from) { console.error("update 需要 --from <更新包目录>"); process.exit(2); }
      const r = await applyUpdate({ bundleDir: resolve(bundle), packageDir: resolve(from), shellVersion: shell, historyPath: history });
      if (!r.ok) { console.error(`没有更新（应用没有被改动）：${r.reason}`); process.exit(1); }
      console.log(`✅ ${r.from} → ${r.to}，校验 ${String(r.files)} 个文件；上一版留在 ${r.keptAt}`);
    } else {
      const r = await rollbackBundle({ bundleDir: resolve(bundle), shellVersion: shell, historyPath: history });
      if (!r.ok) { console.error(r.reason); process.exit(1); }
      console.log(`✅ 回滚 ${r.from} → ${r.to}；${r.from} 留在 ${r.keptAt}`);
    }
    console.log(`   bundle 版本：${before} → ${await readBundleVersion(resolve(bundle), shell)}`);
  }
} else if (cmd === "export-models") {
  // Build-machine step (scripts/local-bundle/fetch-models.sh): copy the configured models out
  // of an Ollama store into the bundle dir that electron-builder ships as resources/models.
  const source = resolve(flag("source") ?? process.env.OLLAMA_MODELS ?? join(homedir(), ".ollama", "models"));
  const dest = resolve(flag("dest") ?? join(repoRoot, "apps", "desktop", "models"));
  const c = resolveLocalConfig({ repoRoot, dataDir, ports });
  const models = (flag("models") ?? `${c.chatModel},${c.embeddingModel}`).split(",").filter(Boolean);
  for (const r of exportModels(source, dest, models)) console.log(`exported ${r.model}: ${r.blobs} blob(s), ${(r.bytes / 1024 / 1024).toFixed(0)} MB -> ${dest}`);
} else {
  console.log("usage: local-runtime up|doctor|env|web-build-env|backup|restore|make-update|update|rollback|export-models [--data-dir <path>] [--repo-root <path>] [--web dev|start|none] [--no-pull] [--models-bundle <dir>] [--source <store>] [--dest <dir>] [--models a,b] [--to <dir>] [--from <dir>]");
  process.exit(cmd === "help" ? 0 : 2);
}
