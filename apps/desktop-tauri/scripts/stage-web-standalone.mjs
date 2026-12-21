#!/usr/bin/env node
/**
 * Stage the latest `apps/web` Next.js standalone production server + Node runtime
 * into `apps/desktop-tauri/src-tauri/resources/web-standalone/` for Tauri bundling.
 *
 * Key invariants:
 * 1. Builds `apps/web` with `NEXT_PUBLIC_API_URL=/api` so all browser requests target
 *    the same-origin `workspacex-core` loopback gateway (`http://127.0.0.1:<G>`).
 * 2. Flattens/hoists packages from Next.js standalone's `node_modules/.pnpm` virtual
 *    store into `DEST_DIR/node_modules/<pkg>` (plus nested `node_modules` overrides when
 *    two packages require distinct versions of the same dependency). This avoids both:
 *      - missing transitive dependencies (`styled-jsx`, `@swc/helpers`, etc.) when `.pnpm` is omitted, and
 *      - Windows 260-char NSIS `MAX_PATH` / 2 GB symlink-dereference bloat if `.pnpm` were copied raw.
 * 3. Boots the staged `server.js` using the staged `node[.exe]` binary on an ephemeral
 *    loopback port and verifies `GET /login` returns HTTP 200 before exiting 0.
 */
import { spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
} from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import { basename, dirname, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..", "..", "..");
const WEB_DIR = join(ROOT, "apps", "web");
const TAURI_DIR = join(ROOT, "apps", "desktop-tauri", "src-tauri");
const DEST_DIR = join(TAURI_DIR, "resources", "web-standalone");

export function safeCopyFilter(src) {
  const base = basename(src);
  if (base === ".git" || base === ".DS_Store") return false;
  if (base === ".pnpm") return false;
  if (base === "cache" && src.includes(`${sep}.next${sep}`)) return false;
  if (src.includes(`${sep}apps${sep}desktop-tauri${sep}`)) return false;
  if (src.includes(`${sep}apps${sep}desktop${sep}release`)) return false;
  if (src.includes(`${sep}node_modules${sep}`)) {
    const lower = base.toLowerCase();
    if (
      lower.endsWith(".d.ts") ||
      lower.endsWith(".d.cts") ||
      lower.endsWith(".d.mts") ||
      lower.endsWith(".map") ||
      lower.endsWith(".tsbuildinfo") ||
      lower === "readme.md" ||
      lower === "changelog.md"
    ) {
      return false;
    }
  }
  try {
    const lst = lstatSync(src);
    if (lst.isSymbolicLink() && !existsSync(src)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function listPackagesInNodeModulesDir(nmDir) {
  if (!existsSync(nmDir)) return [];
  const items = [];
  for (const entry of readdirSync(nmDir)) {
    if (entry.startsWith(".")) continue;
    const full = join(nmDir, entry);
    let lst;
    try {
      lst = lstatSync(full);
    } catch {
      continue;
    }
    if (entry.startsWith("@") && lst.isDirectory() && !lst.isSymbolicLink()) {
      for (const sub of readdirSync(full)) {
        if (sub.startsWith(".")) continue;
        const subFull = join(full, sub);
        try {
          const subLst = lstatSync(subFull);
          items.push({
            pkgName: `${entry}/${sub}`,
            path: subFull,
            isSymlink: subLst.isSymbolicLink(),
            isDir: subLst.isDirectory(),
          });
        } catch {}
      }
    } else {
      items.push({
        pkgName: entry,
        path: full,
        isSymlink: lst.isSymbolicLink(),
        isDir: lst.isDirectory(),
      });
    }
  }
  return items;
}

/**
 * Hoists real package directories from `standaloneDir/node_modules/.pnpm/<id>/node_modules/`
 * into flat `destDir/node_modules/<pkg>` and materializes version-divergent peer dependencies
 * into `destDir/node_modules/<owner>/node_modules/<dep>` so every `require()` succeeds
 * without `.pnpm` long paths.
 */
export function hoistPnpmVirtualStore(standaloneDir, destDir) {
  const pnpmDir = join(standaloneDir, "node_modules", ".pnpm");
  if (!existsSync(pnpmDir)) return { hoistedCount: 0, nestedOverrideCount: 0 };

  const destNodeModules = join(destDir, "node_modules");
  mkdirSync(destNodeModules, { recursive: true });

  const virtualEntries = readdirSync(pnpmDir)
    .filter((name) => {
      if (name.startsWith(".")) return false;
      try {
        return statSync(join(pnpmDir, name)).isDirectory();
      } catch {
        return false;
      }
    })
    .sort((a, b) => {
      const priority = (n) =>
        n.startsWith("next@")
          ? 0
          : n.startsWith("react@") || n.startsWith("react-dom@")
            ? 1
            : n.startsWith("styled-jsx@") || n.startsWith("@swc+")
              ? 2
              : 3;
      return priority(a) - priority(b) || a.localeCompare(b);
    });

  const hoistedRealSource = new Map();
  // Record any packages already copied at top-level destDir/node_modules
  for (const existing of listPackagesInNodeModulesDir(destNodeModules)) {
    if (existsSync(existing.path)) {
      try {
        hoistedRealSource.set(existing.pkgName, realpathSync(existing.path));
      } catch {}
    }
  }

  const realVirtualPackages = [];
  let hoistedCount = 0;

  for (const venv of virtualEntries) {
    const venvNm = join(pnpmDir, venv, "node_modules");
    const pkgs = listPackagesInNodeModulesDir(venvNm);
    for (const item of pkgs) {
      if (item.isSymlink || !item.isDir) continue;
      let realSrc;
      try {
        realSrc = realpathSync(item.path);
      } catch {
        continue;
      }
      realVirtualPackages.push({
        pkgName: item.pkgName,
        realSrc,
        venvNm,
        allSiblings: pkgs,
      });
      if (!hoistedRealSource.has(item.pkgName)) {
        const targetDest = join(destNodeModules, ...item.pkgName.split("/"));
        mkdirSync(dirname(targetDest), { recursive: true });
        cpSync(realSrc, targetDest, {
          recursive: true,
          force: true,
          dereference: true,
          filter: safeCopyFilter,
        });
        hoistedRealSource.set(item.pkgName, realSrc);
        hoistedCount += 1;
      }
    }
  }

  // Second pass: if a hoisted package had a sibling symlink pointing to a DIFFERENT version
  // than the top-level hoisted package, place that version inside `<pkg>/node_modules/<dep>`.
  let nestedOverrideCount = 0;
  for (const owner of realVirtualPackages) {
    if (hoistedRealSource.get(owner.pkgName) !== owner.realSrc) continue;
    const ownerDestDir = join(destNodeModules, ...owner.pkgName.split("/"));
    for (const sib of owner.allSiblings) {
      if (sib.pkgName === owner.pkgName || !sib.isSymlink) continue;
      if (!existsSync(sib.path)) continue;
      let sibReal;
      try {
        sibReal = realpathSync(sib.path);
      } catch {
        continue;
      }
      if (hoistedRealSource.get(sib.pkgName) === sibReal) continue;
      const nestedDest = join(ownerDestDir, "node_modules", ...sib.pkgName.split("/"));
      if (existsSync(nestedDest)) continue;
      mkdirSync(dirname(nestedDest), { recursive: true });
      cpSync(sibReal, nestedDest, {
        recursive: true,
        force: true,
        dereference: true,
        filter: safeCopyFilter,
      });
      nestedOverrideCount += 1;
    }
  }

  return { hoistedCount, nestedOverrideCount };
}

// The desktop build runs natively on each target OS. The sherpa wrapper
// expects its platform-specific addon in a sibling package, even under pnpm.
export function stageChatDictation(destDir) {
  const script = join(ROOT, "apps", "local-asr-gateway", "chat-dictation.cjs");
  const wrapper = createRequire(script).resolve("sherpa-onnx-node");
  const platform = process.platform === "win32" ? "win" : process.platform;
  const nativeName = `sherpa-onnx-${platform}-${process.arch}`;
  const native = createRequire(wrapper).resolve(nativeName);
  for (const [name, entry] of [["sherpa-onnx-node", wrapper], [nativeName, native]]) {
    const target = join(destDir, "node_modules", name);
    mkdirSync(target, { recursive: true });
    const source = dirname(entry);
    // Only copy the runtime, never model data or nested node_modules.
    for (const file of readdirSync(source)) {
      if (/^(package\.json|licen[cs]e(\..*)?)$|\.(js|node|dylib|dll|so(\.\d+)*)$/i.test(file)) {
        copyFileSync(join(source, file), join(target, file));
      }
    }
  }
  copyFileSync(script, join(destDir, "chat-dictation.cjs"));
}

function getFreePort() {
  return new Promise((resolvePort, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolvePort(port));
    });
    srv.on("error", reject);
  });
}

async function verifyStagedServerBoot(nodeBin, stagedServerJs) {
  const port = await getFreePort();
  const logs = [];
  const child = spawn(nodeBin, [stagedServerJs], {
    cwd: dirname(stagedServerJs),
    env: {
      ...process.env,
      NODE_ENV: "production",
      HOSTNAME: "127.0.0.1",
      PORT: String(port),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (d) => logs.push(d.toString("utf8")));
  child.stderr.on("data", (d) => logs.push(d.toString("utf8")));

  try {
    const deadline = Date.now() + 25_000;
    let lastStatus = 0;
    while (Date.now() < deadline) {
      if (child.exitCode !== null) {
        throw new Error(
          `Staged server.js exited prematurely with code ${child.exitCode} (signal=${child.signalCode}):\n${logs.join("")}`,
        );
      }
      try {
        const resp = await fetch(`http://127.0.0.1:${port}/login`);
        lastStatus = resp.status;
        if (resp.status === 200) {
          console.log(`[stage-web-standalone] Boot smoke check PASS: GET http://127.0.0.1:${port}/login -> HTTP 200`);
          return;
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 300));
    }
    throw new Error(
      `Timed out waiting for staged server.js GET /login HTTP 200 (lastStatus=${lastStatus}):\n${logs.join("")}`,
    );
  } finally {
    child.kill("SIGTERM");
    await new Promise((r) => setTimeout(r, 400));
    if (child.exitCode === null) child.kill("SIGKILL");
  }
}

async function main() {
  const skipBuild = process.argv.includes("--skip-build");
  const skipSmoke = process.argv.includes("--skip-smoke");

  if (!skipBuild) {
    const nextCli = createRequire(join(WEB_DIR, "package.json")).resolve("next/dist/bin/next");
    console.log("[stage-web-standalone] Building apps/web (WORKSPACEX_DESKTOP_WEB_BUILD=1, NEXT_PUBLIC_API_URL=/api)...");
    const buildResult = spawnSync(process.execPath, [nextCli, "build"], {
      cwd: WEB_DIR,
      env: {
        ...process.env,
        WORKSPACEX_DESKTOP_WEB_BUILD: "1",
        NEXT_PUBLIC_EDITION: "local",
        NEXT_PUBLIC_API_URL: "/api",
        API_INTERNAL_URL: process.env.API_INTERNAL_URL || "http://127.0.0.1:39120/api",
        NEXT_TELEMETRY_DISABLED: "1",
        NODE_OPTIONS: process.env.NODE_OPTIONS || "--max-old-space-size=6144",
      },
      stdio: "inherit",
    });
    if (buildResult.error) throw buildResult.error;
    if (buildResult.signal) {
      console.error(`[stage-web-standalone] Next build terminated by signal ${buildResult.signal}`);
      process.exit(1);
    }
    if ((buildResult.status ?? 1) !== 0) {
      process.exit(buildResult.status ?? 1);
    }
  }

  const standaloneDir = join(WEB_DIR, ".next", "standalone");
  const standaloneServerJs = join(standaloneDir, "apps", "web", "server.js");
  if (!existsSync(standaloneServerJs)) {
    console.error(`[stage-web-standalone] Missing standalone server entry: ${standaloneServerJs}`);
    process.exit(1);
  }

  console.log(`[stage-web-standalone] Staging standalone bundle into ${DEST_DIR}...`);
  mkdirSync(DEST_DIR, { recursive: true });
  for (const entry of readdirSync(DEST_DIR)) {
    if (entry === ".gitignore" || entry === ".gitkeep") continue;
    rmSync(join(DEST_DIR, entry), { recursive: true, force: true });
  }

  cpSync(standaloneDir, DEST_DIR, {
    recursive: true,
    force: true,
    dereference: true,
    filter: safeCopyFilter,
  });

  const { hoistedCount, nestedOverrideCount } = hoistPnpmVirtualStore(standaloneDir, DEST_DIR);
  console.log(
    `[stage-web-standalone] Hoisted ${hoistedCount} runtime packages (${nestedOverrideCount} nested version overrides) from .pnpm virtual store`,
  );

  const destWebDir = join(DEST_DIR, "apps", "web");
  const staticSrc = join(WEB_DIR, ".next", "static");
  const staticDest = join(destWebDir, ".next", "static");
  if (existsSync(staticSrc)) {
    mkdirSync(dirname(staticDest), { recursive: true });
    cpSync(staticSrc, staticDest, {
      recursive: true,
      force: true,
      dereference: true,
      filter: safeCopyFilter,
    });
  }

  const publicSrc = join(WEB_DIR, "public");
  const publicDest = join(destWebDir, "public");
  if (existsSync(publicSrc)) {
    cpSync(publicSrc, publicDest, {
      recursive: true,
      force: true,
      dereference: true,
      filter: safeCopyFilter,
    });
  }

  stageChatDictation(DEST_DIR);
  const nodeRuntime = realpathSync(process.execPath);
  const nodeBinName = process.platform === "win32" ? "node.exe" : "node";
  const nodeDest = join(DEST_DIR, nodeBinName);
  copyFileSync(nodeRuntime, nodeDest);
  if (process.platform !== "win32") {
    chmodSync(nodeDest, 0o755);
  }

  const nodeDir = dirname(nodeRuntime);
  const licenseSrc = [join(nodeDir, "LICENSE"), join(nodeDir, "..", "LICENSE")].find(existsSync);
  if (licenseSrc) {
    copyFileSync(licenseSrc, join(DEST_DIR, "NODE_LICENSE"));
  }

  const stagedServerJs = join(DEST_DIR, "apps", "web", "server.js");
  if (!existsSync(stagedServerJs) || !existsSync(nodeDest)) {
    console.error("[stage-web-standalone] Verification failed: missing server.js or node binary in staged output");
    process.exit(1);
  }

  if (!skipSmoke) {
    const probe = spawnSync(nodeDest, [
      "-e", "if (typeof require('sherpa-onnx-node').OfflineRecognizer !== 'function') process.exit(1)",
    ], { cwd: DEST_DIR, stdio: "inherit", timeout: 30_000 });
    if (probe.status !== 0) throw new Error("Bundled chat dictation addon did not load");
    await verifyStagedServerBoot(nodeDest, stagedServerJs);
  }

  const nodeMb = (statSync(nodeDest).size / (1024 * 1024)).toFixed(1);
  console.log(
    `[stage-web-standalone] Staged OK: server.js + ${nodeBinName} (${nodeMb} MB, Node ${process.versions.node} ${process.platform}/${process.arch})`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error("[stage-web-standalone] Fatal:", err instanceof Error ? err.stack || err.message : String(err));
    process.exit(1);
  });
}
