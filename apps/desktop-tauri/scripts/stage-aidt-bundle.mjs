#!/usr/bin/env node
/**
 * Cross-platform staging script for bundling the single-source AIDT Studio (v2.2.83+)
 * and Rust `aidt-engine` sidecar binary into `apps/desktop-tauri/src-tauri/resources/`
 * for WorkspaceX v0.3.25+.
 *
 * Thin-client guarantee:
 * - Default staging NEVER bundles local AI model weights or heavy local model runtimes
 *   (`ollama-runtime`, `stt-runtime`, `sdcpp-runtime`, `asr-models`, `.gguf`, `.onnx`, etc.).
 * - Embedded WorkspaceX bundle: `VITE_AIDT_ENTRY_MODE=embedded VITE_AIDT_API_BASE=/_aidt/api`
 *   -> staged to `apps/desktop-tauri/src-tauri/resources/aidt-studio/` (including all 351+ public teaching assets).
 * - Standalone AIDT build remains untouched via `pnpm --filter @workspacex/aidt-studio run build:standalone`.
 *
 * Flags:
 *   --skip-web-build    Reuse existing `apps/aidt-studio/dist/` without rebuilding Vite
 *   --skip-cargo-build  Reuse existing `crates/aidt-engine/target/{release,debug}/aidt-engine[.exe]`
 *   --skip-pdf-build    Skip compiling macOS `aidt-pdf` from `crates/aidt-engine/native/PDFExporter.swift`
 *   --debug-bin         Build/copy debug `aidt-engine` instead of `--release` (for lightweight local dev)
 *   --offline           Pass `--offline` to `cargo build` (strict zero-network local build)
 *   --sidecar-dir <dir> Optional explicit directory containing third-party sidecars (non-default opt-in only)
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
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const WORKSPACEX_VERSION = "0.3.25";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..", "..", "..");
const AIDT_STUDIO_DIR = join(ROOT, "apps", "aidt-studio");
const AIDT_ENGINE_DIR = join(ROOT, "crates", "aidt-engine");
const TAURI_RESOURCES = join(ROOT, "apps", "desktop-tauri", "src-tauri", "resources");
const DEST_STUDIO = join(TAURI_RESOURCES, "aidt-studio");
const DEST_ENGINE = join(TAURI_RESOURCES, "aidt-engine");

export function parseStageArgs(argv) {
  let skipWebBuild = false;
  let skipCargoBuild = false;
  let skipPdfBuild = false;
  let useDebugBin = false;
  let cargoOffline = false;
  let explicitSidecarDir = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--skip-web-build") {
      skipWebBuild = true;
    } else if (arg === "--skip-cargo-build") {
      skipCargoBuild = true;
    } else if (arg === "--skip-pdf-build") {
      skipPdfBuild = true;
    } else if (arg === "--debug-bin") {
      useDebugBin = true;
    } else if (arg === "--offline") {
      cargoOffline = true;
    } else if (arg === "--sidecar-dir") {
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        throw new Error("Missing value for --sidecar-dir");
      }
      explicitSidecarDir = next;
      i += 1;
    } else if (arg.startsWith("--sidecar-dir=")) {
      const val = arg.slice("--sidecar-dir=".length);
      if (!val) throw new Error("Missing value for --sidecar-dir=");
      explicitSidecarDir = val;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return {
    skipWebBuild,
    skipCargoBuild,
    skipPdfBuild,
    useDebugBin,
    cargoOffline,
    explicitSidecarDir,
  };
}

function makeBoundedCopyFilter(sourceRoot) {
  const canonicalSourceRoot = realpathSync(sourceRoot);
  return function safeCopyFilter(src) {
    const base = basename(src);
    if (base === ".git" || base === ".DS_Store") return false;
    try {
      const lst = lstatSync(src);
      if (lst.isSymbolicLink()) {
        if (!existsSync(src)) return false;
        const resolved = realpathSync(src);
        const rel = relative(canonicalSourceRoot, resolved);
        if (rel.startsWith("..") || isAbsolute(rel)) {
          throw new Error(`Refusing to dereference escaping symlink during staging: ${src} -> ${resolved}`);
        }
      }
      return true;
    } catch (err) {
      if (err instanceof Error && err.message.startsWith("Refusing to dereference")) {
        throw err;
      }
      return false;
    }
  };
}

function countFilesRecursive(dir) {
  if (!existsSync(dir)) return 0;
  let total = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) total += countFilesRecursive(full);
    else if (entry.isFile()) total += 1;
  }
  return total;
}

function clearStagedDir(dir) {
  mkdirSync(dir, { recursive: true });
  for (const entry of readdirSync(dir)) {
    if (entry === ".gitkeep" || entry === ".gitignore") continue;
    rmSync(join(dir, entry), { recursive: true, force: true });
  }
}

function resolveViteCliPath() {
  const directVite = join(AIDT_STUDIO_DIR, "node_modules", "vite", "bin", "vite.js");
  if (existsSync(directVite)) return directVite;
  const rootVite = join(ROOT, "node_modules", "vite", "bin", "vite.js");
  if (existsSync(rootVite)) return rootVite;
  try {
    const aidtRequire = createRequire(join(AIDT_STUDIO_DIR, "package.json"));
    const vitePkgPath = aidtRequire.resolve("vite/package.json");
    return join(dirname(vitePkgPath), "bin", "vite.js");
  } catch {
    return null;
  }
}

function main() {
  let opts;
  try {
    opts = parseStageArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[stage-aidt-bundle] ${err instanceof Error ? err.message : String(err)}`);
    process.exit(2);
  }

  const binName = process.platform === "win32" ? "aidt-engine.exe" : "aidt-engine";
  const formaName = process.platform === "win32" ? "forma.exe" : "forma";
  const sdCliName = process.platform === "win32" ? "sd-cli.exe" : "sd-cli";
  const sttBinName =
    process.platform === "win32" ? "sherpa-onnx-offline.exe" : "sherpa-onnx-offline";
  const ollamaBinName = process.platform === "win32" ? "ollama.exe" : "ollama";

  // 1. Build apps/aidt-studio in embedded mode (unless --skip-web-build)
  if (!opts.skipWebBuild) {
    console.log("[stage-aidt-bundle] Building apps/aidt-studio (embedded mode, /_aidt/api)...");
    const viteCli = resolveViteCliPath();
    const buildEnv = {
      ...process.env,
      VITE_AIDT_ENTRY_MODE: "embedded",
      VITE_AIDT_API_BASE: "/_aidt/api",
    };
    const webBuild = viteCli
      ? spawnSync(process.execPath, [viteCli, "build"], {
          cwd: AIDT_STUDIO_DIR,
          env: buildEnv,
          stdio: "inherit",
        })
      : spawnSync("pnpm", ["--dir", AIDT_STUDIO_DIR, "exec", "vite", "build"], {
          cwd: ROOT,
          env: buildEnv,
          stdio: "inherit",
          shell: process.platform === "win32",
        });
    if (webBuild.error) throw webBuild.error;
    if ((webBuild.status ?? 1) !== 0) process.exit(webBuild.status ?? 1);
  }

  const studioDist = join(AIDT_STUDIO_DIR, "dist");
  if (!existsSync(join(studioDist, "index.html"))) {
    console.error(
      `[stage-aidt-bundle] Missing embedded AIDT build: ${join(studioDist, "index.html")}`,
    );
    process.exit(1);
  }

  // 2. Stage AIDT Studio dist (including all 351+ teaching media/audio/sample assets)
  console.log(`[stage-aidt-bundle] Staging AIDT Studio dist into ${DEST_STUDIO}...`);
  clearStagedDir(DEST_STUDIO);
  cpSync(studioDist, DEST_STUDIO, {
    recursive: true,
    force: true,
    dereference: true,
    filter: makeBoundedCopyFilter(studioDist),
  });

  const stagedIndex = readFileSync(join(DEST_STUDIO, "index.html"), "utf8");
  if (!stagedIndex.includes("./assets/")) {
    console.error(
      "[stage-aidt-bundle] Verification failed: staged index.html must use relative ./assets/ paths",
    );
    process.exit(1);
  }
  const academyAudioCount = countFilesRecursive(join(DEST_STUDIO, "academy-audio"));
  const assetsAudioCount = countFilesRecursive(join(DEST_STUDIO, "assets", "audio"));
  const discoverySample = join(DEST_STUDIO, "assets", "samples", "discovery.jpg");
  if (academyAudioCount < 272 || assetsAudioCount < 70 || !existsSync(discoverySample)) {
    console.error(
      `[stage-aidt-bundle] Teaching materials verification failed: academy-audio=${academyAudioCount} (expected >=272), assets/audio=${assetsAudioCount} (expected >=70), discovery.jpg=${existsSync(discoverySample)}`,
    );
    process.exit(1);
  }

  // 3. Build Rust crates/aidt-engine (unless --skip-cargo-build)
  const profile = opts.useDebugBin ? "debug" : "release";
  if (!opts.skipCargoBuild) {
    const cargoArgs = ["build", "--manifest-path", join(AIDT_ENGINE_DIR, "Cargo.toml")];
    if (!opts.useDebugBin) cargoArgs.push("--release");
    if (opts.cargoOffline) cargoArgs.push("--offline");
    console.log(
      `[stage-aidt-bundle] Building crates/aidt-engine (${profile}${opts.cargoOffline ? ", offline" : ""})...`,
    );
    const cargoRes = spawnSync("cargo", cargoArgs, {
      cwd: ROOT,
      stdio: "inherit",
    });
    if (cargoRes.error) throw cargoRes.error;
    if ((cargoRes.status ?? 1) !== 0) process.exit(cargoRes.status ?? 1);
  }

  const candidateBins = opts.useDebugBin
    ? [
        join(AIDT_ENGINE_DIR, "target", "debug", binName),
        join(ROOT, "target", "debug", binName),
      ]
    : [
        join(AIDT_ENGINE_DIR, "target", "release", binName),
        join(ROOT, "target", "release", binName),
      ];
  const engineSrcBin = candidateBins.find((p) => existsSync(p));
  if (!engineSrcBin) {
    console.error(
      `[stage-aidt-bundle] Missing compiled aidt-engine binary in: ${candidateBins.join(", ")}`,
    );
    process.exit(1);
  }

  // 4. Stage aidt-engine binary + helper scripts (image-engine/, voice/)
  console.log(`[stage-aidt-bundle] Staging ${binName} into ${DEST_ENGINE}...`);
  clearStagedDir(DEST_ENGINE);
  const engineDestBin = join(DEST_ENGINE, binName);
  copyFileSync(engineSrcBin, engineDestBin);
  if (process.platform !== "win32") {
    chmodSync(engineDestBin, 0o755);
  }

  const nativeScriptsDir = join(AIDT_ENGINE_DIR, "native", "scripts");
  for (const folder of ["image-engine", "voice"]) {
    const srcFolder = join(nativeScriptsDir, folder);
    if (existsSync(srcFolder)) {
      cpSync(srcFolder, join(DEST_ENGINE, folder), {
        recursive: true,
        force: true,
        dereference: true,
        filter: makeBoundedCopyFilter(srcFolder),
      });
    }
  }

  // 5. Compile single-source macOS PDF exporter (`aidt-pdf`) from `crates/aidt-engine/native/PDFExporter.swift`
  const runtimeDestDir = join(DEST_ENGINE, "runtime");
  mkdirSync(runtimeDestDir, { recursive: true });
  let pdfStatus = process.platform === "win32" ? "uses_system_edge_or_chrome" : "missing";
  if (process.platform === "darwin" && !opts.skipPdfBuild) {
    const pdfSwiftSrc = join(AIDT_ENGINE_DIR, "native", "PDFExporter.swift");
    const pdfDestBin = join(runtimeDestDir, "aidt-pdf");
    if (existsSync(pdfSwiftSrc)) {
      console.log(
        "[stage-aidt-bundle] Compiling macOS aidt-pdf from crates/aidt-engine/native/PDFExporter.swift...",
      );
      const swiftRes = spawnSync("swiftc", ["-O", pdfSwiftSrc, "-o", pdfDestBin], {
        cwd: ROOT,
        stdio: "inherit",
      });
      if (swiftRes.error) throw swiftRes.error;
      if ((swiftRes.status ?? 1) !== 0) process.exit(swiftRes.status ?? 1);
      chmodSync(pdfDestBin, 0o755);
      pdfStatus = "compiled_from_single_source";
    }
  } else if (process.platform === "darwin" && opts.skipPdfBuild) {
    pdfStatus = "skipped_by_flag";
  }

  // 6. Optional explicit third-party sidecar staging (opt-in via --sidecar-dir only; never used in default thin-client installer)
  if (opts.explicitSidecarDir) {
    const resolvedSidecar = resolve(opts.explicitSidecarDir);
    const formaSrc = join(resolvedSidecar, "runtime", formaName);
    if (existsSync(formaSrc)) {
      copyFileSync(formaSrc, join(runtimeDestDir, formaName));
      if (process.platform !== "win32") chmodSync(join(runtimeDestDir, formaName), 0o755);
    }
    for (const dirName of ["sdcpp-runtime", "stt-runtime", "ollama-runtime"]) {
      const srcDir = join(resolvedSidecar, dirName);
      if (existsSync(srcDir)) {
        cpSync(srcDir, join(DEST_ENGINE, dirName), {
          recursive: true,
          force: true,
          dereference: true,
          filter: makeBoundedCopyFilter(srcDir),
        });
      }
    }
  }

  const syncMeta = existsSync(join(AIDT_STUDIO_DIR, "UPSTREAM_SYNC.json"))
    ? JSON.parse(readFileSync(join(AIDT_STUDIO_DIR, "UPSTREAM_SYNC.json"), "utf8"))
    : {};

  const nativeComponents = {
    aidtEngine: {
      present: existsSync(engineDestBin),
      profile,
      sizeBytes: statSync(engineDestBin).size,
    },
    aidtPdf: {
      present: process.platform === "win32" || existsSync(join(runtimeDestDir, "aidt-pdf")),
      status: pdfStatus,
    },
    imageEngineScript: {
      present: existsSync(join(DEST_ENGINE, "image-engine", "sd15_lcm_server.py")),
    },
    voiceHelperScript: {
      present: existsSync(join(DEST_ENGINE, "voice", "minicpm_o_server.py")),
    },
    forma3d: {
      present: existsSync(join(runtimeDestDir, formaName)),
      note: "External third-party 3D CAD binary (not bundled in thin-client git repo)",
    },
    sdcppRuntime: {
      present: existsSync(join(DEST_ENGINE, "sdcpp-runtime", sdCliName)),
      note: "Downloaded/managed post-install (excluded from default thin-client installer)",
    },
    sttRuntime: {
      present: existsSync(join(DEST_ENGINE, "stt-runtime", sttBinName)),
      note: "Downloaded/managed post-install (excluded from default thin-client installer)",
    },
    ollamaRuntime: {
      present: existsSync(join(DEST_ENGINE, "ollama-runtime", ollamaBinName)),
      note: "Host or post-install managed runtime (excluded from default thin-client installer)",
    },
  };

  const manifest = {
    workspacexVersion: WORKSPACEX_VERSION,
    aidtVersion: syncMeta.upstreamVersion ?? "v2.2.83",
    upstreamCommit: syncMeta.upstreamCommit ?? "a6f8d9f",
    entryMode: "embedded",
    thinClientDefault: !opts.explicitSidecarDir,
    platform: process.platform,
    arch: process.arch,
    stagedAt: new Date().toISOString(),
    teachingAssets: {
      academyAudioCount,
      assetsAudioCount,
      discoverySample: true,
    },
    nativeComponents,
  };
  writeFileSync(
    join(DEST_ENGINE, "aidt-bundle-manifest.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );

  const binMb = (statSync(engineDestBin).size / (1024 * 1024)).toFixed(2);
  const missingSidecars = Object.entries(nativeComponents)
    .filter(([, v]) => !v.present)
    .map(([k]) => k);
  console.log(
    `[stage-aidt-bundle] Staged OK (WorkspaceX ${WORKSPACEX_VERSION}): aidt-studio (${manifest.aidtVersion}@${manifest.upstreamCommit}, academy-audio=${academyAudioCount}, assets/audio=${assetsAudioCount}) + ${binName} (${binMb} MB, ${profile}) + aidt-pdf=${pdfStatus}`,
  );
  if (missingSidecars.length > 0) {
    console.log(
      `[stage-aidt-bundle] Thin-client excluded / unbundled optional sidecars: ${missingSidecars.join(", ")}`,
    );
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
