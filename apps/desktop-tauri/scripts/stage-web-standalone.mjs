#!/usr/bin/env node
/**
 * Stage the latest `apps/web` Next.js standalone production server + Node runtime
 * into `apps/desktop-tauri/src-tauri/resources/web-standalone/` for Tauri bundling.
 *
 * Unlike `apps/desktop/scripts/build-web.mjs` (left untouched for legacy Electron tests),
 * this script builds `apps/web` with `NEXT_PUBLIC_API_URL=/api` so all browser requests
 * target the same-origin `workspacex-core` loopback gateway (`http://127.0.0.1:<G>`).
 */
import { spawnSync } from "node:child_process";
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
import { basename, dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..", "..", "..");
const WEB_DIR = join(ROOT, "apps", "web");
const TAURI_DIR = join(ROOT, "apps", "desktop-tauri", "src-tauri");
const DEST_DIR = join(TAURI_DIR, "resources", "web-standalone");
const skipBuild = process.argv.includes("--skip-build");

function safeCopyFilter(src) {
  const base = basename(src);
  if (base === ".git" || base === ".DS_Store") return false;
  // With dereference: true, every symlink in node_modules/<pkg> is materialized directly;
  // copying node_modules/.pnpm duplicates half the tree AND exceeds Windows 260-char MAX_PATH in NSIS.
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

if (!skipBuild) {
  const nextCli = createRequire(join(WEB_DIR, "package.json")).resolve("next/dist/bin/next");
  console.log("[stage-web-standalone] Building apps/web (WORKSPACEX_DESKTOP_WEB_BUILD=1, NEXT_PUBLIC_API_URL=/api)...");
  const buildResult = spawnSync(process.execPath, [nextCli, "build"], {
    cwd: WEB_DIR,
    env: {
      ...process.env,
      WORKSPACEX_DESKTOP_WEB_BUILD: "1",
      NEXT_PUBLIC_API_URL: "/api",
      API_INTERNAL_URL: process.env.API_INTERNAL_URL || "http://127.0.0.1:3200/api",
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

const nodeMb = (statSync(nodeDest).size / (1024 * 1024)).toFixed(1);
console.log(
  `[stage-web-standalone] Staged OK: server.js + ${nodeBinName} (${nodeMb} MB, Node ${process.versions.node} ${process.platform}/${process.arch})`,
);
