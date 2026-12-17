#!/usr/bin/env node
/**
 * Assembles an isolated, clearly identifiable macOS preview `.app` bundle
 * (`WorkspaceX-AIDT2283-Preview.app`) and renders its companion Darwin Seatbelt
 * sandbox profile (`WorkspaceX-AIDT2283-Preview.isolated.sb`) from `isolated-preview.sb.tmpl`
 * using canonicalized (`fs.realpathSync`) paths and Round 13's `sandbox-exec` verified
 * placeholders, strictly bound to version `0.3.28`.
 *
 * Guarantees:
 * - Strict offline build (`cargo build --release --offline`, zero downloads/installs).
 * - Never touches `/Applications/WorkspaceX.app`, `/Applications/AIDT.app`, or real `$HOME` data dirs.
 * - Uses distinct bundle identifier (`com.workspacex.local.aidt2283preview`) and `0.3.28` build ID.
 * - Renders `isolated-preview.sb.tmpl` substituting `__REAL_USER_HOME__`, `__CORE_GATEWAY_PORT__`,
 *   `__AIDT_ENGINE_PORT__`, and `__WEB_STANDALONE_PORT__` with canonical `realpathSync` paths and
 *   validated isolated loopback ports (never host default ports `11434`, `3200`, or `3100`).
 * - Writes `Contents/Resources/BUILD_IDENTITY.json` and post-sign sidecar
 *   `WorkspaceX-AIDT2283-Preview.BUILD_IDENTITY.json` with SHA-256 hashes.
 *
 * Flags:
 *   --skip-stage             Reuse already-staged `resources/aidt-studio` and `resources/aidt-engine`
 *   --skip-tauri-build       Reuse existing `src-tauri/target/{release,debug}/workspacex-desktop-tauri`
 *   --debug-tauri            Build/use debug `workspacex-desktop-tauri` instead of release
 *   --out-dir <path>         Output directory for `.app`, `.isolated.sb`, and `.BUILD_IDENTITY.json`
 *   --core-port <port>       Isolated `workspacex-core` gateway loopback port (default: 43110)
 *   --aidt-port <port>       Isolated `aidt-engine` sidecar loopback port (default: 43111)
 *   --web-port <port>        Isolated `web-standalone` loopback port (default: 43112)
 *   --real-user-home <path>  Override host real user HOME for SBPL rendering (canonicalized via realpathSync)
 *   --render-seatbelt-only   Only render & verify the SBPL profile without building the `.app`
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const PREVIEW_VERSION = "0.3.28";
export const PREVIEW_BUNDLE_IDENTIFIER = "com.workspacex.local.aidt2283preview";
export const DENIED_HOST_SERVICE_PORTS = Object.freeze(new Set([11434, 3200, 3100]));

export const DEFAULT_ISOLATED_CORE_PORT = 43110;
export const DEFAULT_ISOLATED_AIDT_PORT = 43111;
export const DEFAULT_ISOLATED_WEB_PORT = 43112;

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..", "..", "..");
const TAURI_DIR = join(ROOT, "apps", "desktop-tauri", "src-tauri");
const RESOURCES_DIR = join(TAURI_DIR, "resources");
const STAGE_AIDT_SCRIPT = join(__dirname, "stage-aidt-bundle.mjs");
const SEATBELT_TEMPLATE_PATH = join(__dirname, "isolated-preview.sb.tmpl");

function sha256Buffer(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

function sha256File(filePath) {
  return sha256Buffer(readFileSync(filePath));
}

function validateIsolatedLoopbackPort(label, rawPort) {
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error(`Invalid ${label} port '${rawPort}' (must be an integer in 1024..65535)`);
  }
  if (DENIED_HOST_SERVICE_PORTS.has(port)) {
    throw new Error(
      `Forbidden ${label} port ${port}: collides with denied host service port (11434, 3200, 3100)`,
    );
  }
  return port;
}

/**
 * Renders `isolated-preview.sb.tmpl` with `fs.realpathSync`-canonicalized paths
 * and Round 13's `sandbox-exec` verified placeholders.
 */
export function renderIsolatedPreviewSeatbeltProfile({
  templatePath = SEATBELT_TEMPLATE_PATH,
  realUserHome = process.env.HOME || homedir(),
  outDir,
  profileFilename = "WorkspaceX-AIDT2283-Preview.isolated.sb",
  coreGatewayPort = DEFAULT_ISOLATED_CORE_PORT,
  aidtEnginePort = DEFAULT_ISOLATED_AIDT_PORT,
  webStandalonePort = DEFAULT_ISOLATED_WEB_PORT,
}) {
  const resolvedTpl = resolve(templatePath);
  const tplStat = lstatSync(resolvedTpl);
  if (tplStat.isSymbolicLink() || !tplStat.isFile()) {
    throw new Error(`SBPL template must be a regular non-symlink file: ${resolvedTpl}`);
  }
  const canonicalTemplatePath = realpathSync(resolvedTpl);

  if (!realUserHome || typeof realUserHome !== "string" || !existsSync(realUserHome)) {
    throw new Error(`Real user HOME does not exist or is unreadable: '${realUserHome}'`);
  }
  const canonicalRealUserHome = realpathSync(resolve(realUserHome));
  if (
    !isAbsolute(canonicalRealUserHome) ||
    canonicalRealUserHome === "/" ||
    /["\\\r\n\0]/.test(canonicalRealUserHome)
  ) {
    throw new Error(`Unsafe canonical realUserHome for SBPL profile: '${canonicalRealUserHome}'`);
  }

  const validCorePort = validateIsolatedLoopbackPort("coreGatewayPort", coreGatewayPort);
  const validAidtPort = validateIsolatedLoopbackPort("aidtEnginePort", aidtEnginePort);
  const validWebPort = validateIsolatedLoopbackPort("webStandalonePort", webStandalonePort);

  mkdirSync(resolve(outDir), { recursive: true });
  const canonicalOutDir = realpathSync(resolve(outDir));

  const rawTemplate = readFileSync(canonicalTemplatePath, "utf8");
  const templateSha256 = sha256Buffer(Buffer.from(rawTemplate, "utf8"));

  const rendered = rawTemplate
    .replaceAll("__REAL_USER_HOME__", canonicalRealUserHome)
    .replaceAll("__CORE_GATEWAY_PORT__", String(validCorePort))
    .replaceAll("__AIDT_ENGINE_PORT__", String(validAidtPort))
    .replaceAll("__WEB_STANDALONE_PORT__", String(validWebPort));

  if (/__[A-Z0-9_]+__/.test(rendered)) {
    throw new Error("Rendered SBPL profile still contains unsubstituted __PLACEHOLDER__ tokens");
  }
  if (!rendered.includes("(deny default)")) {
    throw new Error("Rendered SBPL profile is missing required (deny default) directive");
  }
  if (
    !rendered.includes(`(deny file-read* (subpath "${canonicalRealUserHome}"))`) ||
    !rendered.includes(`(deny file-write* (subpath "${canonicalRealUserHome}"))`)
  ) {
    throw new Error("Rendered SBPL profile is missing canonical real user HOME read/write denial");
  }

  const renderedProfilePath = join(canonicalOutDir, profileFilename);
  writeFileSync(renderedProfilePath, rendered, "utf8");
  const canonicalRenderedProfilePath = realpathSync(renderedProfilePath);
  const renderedProfileSha256 = sha256File(canonicalRenderedProfilePath);

  return {
    version: PREVIEW_VERSION,
    canonicalTemplatePath,
    templateSha256,
    canonicalRealUserHome,
    canonicalOutDir,
    renderedProfilePath: canonicalRenderedProfilePath,
    renderedProfileSha256,
    ports: {
      coreGatewayPort: validCorePort,
      aidtEnginePort: validAidtPort,
      webStandalonePort: validWebPort,
    },
  };
}

export function assertManifestVersionParity() {
  for (const relManifest of [
    join(TAURI_DIR, "tauri.conf.json"),
    join(TAURI_DIR, "preview-config", "tauri.conf.json"),
  ]) {
    const parsed = JSON.parse(readFileSync(relManifest, "utf8"));
    if (parsed.version !== PREVIEW_VERSION) {
      throw new Error(
        `Version parity mismatch in ${relManifest}: expected '${PREVIEW_VERSION}', found '${parsed.version}'`,
      );
    }
  }
  const cargoToml = readFileSync(join(TAURI_DIR, "Cargo.toml"), "utf8");
  const versionMatch = cargoToml.match(/^version\s*=\s*"([^"]+)"/m);
  if (!versionMatch || versionMatch[1] !== PREVIEW_VERSION) {
    throw new Error(
      `Version parity mismatch in Cargo.toml: expected '${PREVIEW_VERSION}', found '${versionMatch?.[1] ?? "missing"}'`,
    );
  }
}

export function parseAssembleArgs(argv) {
  let skipStage = false;
  let skipTauriBuild = false;
  let debugTauri = false;
  let renderSeatbeltOnly = false;
  let outDir = join(TAURI_DIR, "target", "isolated-preview");
  let realUserHome = process.env.HOME || homedir();
  let coreGatewayPort =
    Number(process.env.WORKSPACEX_ISOLATED_CORE_PORT) || DEFAULT_ISOLATED_CORE_PORT;
  let aidtEnginePort =
    Number(process.env.WORKSPACEX_ISOLATED_AIDT_PORT) || DEFAULT_ISOLATED_AIDT_PORT;
  let webStandalonePort =
    Number(process.env.WORKSPACEX_ISOLATED_WEB_PORT) || DEFAULT_ISOLATED_WEB_PORT;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--skip-stage") {
      skipStage = true;
    } else if (arg === "--skip-tauri-build") {
      skipTauriBuild = true;
    } else if (arg === "--debug-tauri") {
      debugTauri = true;
    } else if (arg === "--render-seatbelt-only") {
      renderSeatbeltOnly = true;
    } else if (arg === "--out-dir") {
      if (!argv[i + 1] || argv[i + 1].startsWith("--")) throw new Error("Missing value for --out-dir");
      outDir = argv[i + 1];
      i += 1;
    } else if (arg.startsWith("--out-dir=")) {
      outDir = arg.slice("--out-dir=".length);
    } else if (arg === "--real-user-home") {
      if (!argv[i + 1] || argv[i + 1].startsWith("--")) {
        throw new Error("Missing value for --real-user-home");
      }
      realUserHome = argv[i + 1];
      i += 1;
    } else if (arg.startsWith("--real-user-home=")) {
      realUserHome = arg.slice("--real-user-home=".length);
    } else if (arg === "--core-port") {
      coreGatewayPort = validateIsolatedLoopbackPort("coreGatewayPort", argv[i + 1]);
      i += 1;
    } else if (arg.startsWith("--core-port=")) {
      coreGatewayPort = validateIsolatedLoopbackPort(
        "coreGatewayPort",
        arg.slice("--core-port=".length),
      );
    } else if (arg === "--aidt-port") {
      aidtEnginePort = validateIsolatedLoopbackPort("aidtEnginePort", argv[i + 1]);
      i += 1;
    } else if (arg.startsWith("--aidt-port=")) {
      aidtEnginePort = validateIsolatedLoopbackPort(
        "aidtEnginePort",
        arg.slice("--aidt-port=".length),
      );
    } else if (arg === "--web-port") {
      webStandalonePort = validateIsolatedLoopbackPort("webStandalonePort", argv[i + 1]);
      i += 1;
    } else if (arg.startsWith("--web-port=")) {
      webStandalonePort = validateIsolatedLoopbackPort(
        "webStandalonePort",
        arg.slice("--web-port=".length),
      );
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return {
    skipStage,
    skipTauriBuild,
    debugTauri,
    renderSeatbeltOnly,
    outDir,
    realUserHome,
    coreGatewayPort: validateIsolatedLoopbackPort("coreGatewayPort", coreGatewayPort),
    aidtEnginePort: validateIsolatedLoopbackPort("aidtEnginePort", aidtEnginePort),
    webStandalonePort: validateIsolatedLoopbackPort("webStandalonePort", webStandalonePort),
  };
}

function runOrFail(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, { stdio: "inherit", ...opts });
  if (res.error) throw res.error;
  if ((res.status ?? 1) !== 0) process.exit(res.status ?? 1);
}

function gitShortSha() {
  const res = spawnSync("git", ["-C", ROOT, "rev-parse", "--short", "HEAD"], {
    encoding: "utf8",
  });
  return res.status === 0 ? res.stdout.trim() : "unknown";
}

function main() {
  if (process.platform !== "darwin") {
    console.error("[assemble-isolated-macos-preview] This preview bundler only runs on macOS.");
    process.exit(1);
  }

  let opts;
  try {
    opts = parseAssembleArgs(process.argv.slice(2));
  } catch (err) {
    console.error(
      `[assemble-isolated-macos-preview] ${err instanceof Error ? err.message : String(err)}`,
    );
    process.exit(2);
  }

  assertManifestVersionParity();

  const seatbeltProfile = renderIsolatedPreviewSeatbeltProfile({
    templatePath: SEATBELT_TEMPLATE_PATH,
    realUserHome: opts.realUserHome,
    outDir: opts.outDir,
    coreGatewayPort: opts.coreGatewayPort,
    aidtEnginePort: opts.aidtEnginePort,
    webStandalonePort: opts.webStandalonePort,
  });

  if (opts.renderSeatbeltOnly) {
    console.log(JSON.stringify({ ok: true, seatbeltProfile }, null, 2));
    return;
  }

  const shortSha = gitShortSha();
  const buildId = `${PREVIEW_VERSION}-aidt2283-preview-${shortSha}`;

  // 1. Stage AIDT Studio + aidt-engine + aidt-pdf (unless --skip-stage)
  if (!opts.skipStage) {
    runOrFail(process.execPath, [STAGE_AIDT_SCRIPT, "--offline"], { cwd: ROOT });
  }

  const stagedStudio = join(RESOURCES_DIR, "aidt-studio");
  const stagedEngine = join(RESOURCES_DIR, "aidt-engine");
  if (
    !existsSync(join(stagedStudio, "index.html")) ||
    !existsSync(join(stagedEngine, "aidt-engine"))
  ) {
    console.error(
      "[assemble-isolated-macos-preview] Missing staged aidt-studio or aidt-engine resources.",
    );
    process.exit(1);
  }

  // 2. Compile Tauri desktop binary offline with `isolated-preview` feature (unless --skip-tauri-build)
  const tauriProfile = opts.debugTauri ? "debug" : "release";
  if (!opts.skipTauriBuild) {
    const cargoArgs = [
      "build",
      "--offline",
      "--features",
      "isolated-preview",
      "--manifest-path",
      join(TAURI_DIR, "Cargo.toml"),
    ];
    if (!opts.debugTauri) cargoArgs.push("--release");
    console.log(
      `[assemble-isolated-macos-preview] Building workspacex-desktop-tauri (${tauriProfile}, offline, feature=isolated-preview, version=${PREVIEW_VERSION})...`,
    );
    runOrFail("cargo", cargoArgs, {
      cwd: ROOT,
      env: {
        ...process.env,
        WORKSPACEX_BUILD_ID: buildId,
      },
    });
  }

  const candidateBins = [
    join(TAURI_DIR, "target", tauriProfile, "workspacex-desktop-tauri"),
    join(ROOT, "target", tauriProfile, "workspacex-desktop-tauri"),
  ];
  const tauriBinSrc = candidateBins.find((p) => existsSync(p));
  if (!tauriBinSrc) {
    console.error(
      `[assemble-isolated-macos-preview] Missing compiled Tauri binary in: ${candidateBins.join(", ")}`,
    );
    process.exit(1);
  }

  // 3. Assemble isolated .app inside canonicalized output directory
  const outRoot = seatbeltProfile.canonicalOutDir;
  const appBundleLexical = join(outRoot, "WorkspaceX-AIDT2283-Preview.app");
  rmSync(appBundleLexical, { recursive: true, force: true });
  mkdirSync(join(appBundleLexical, "Contents", "MacOS"), { recursive: true });
  mkdirSync(join(appBundleLexical, "Contents", "Resources"), { recursive: true });

  const appBundle = realpathSync(appBundleLexical);
  const contentsDir = join(appBundle, "Contents");
  const macosDir = join(contentsDir, "MacOS");
  const resDir = join(contentsDir, "Resources");

  const tauriBinDest = join(macosDir, "workspacex-desktop-tauri");
  copyFileSync(realpathSync(tauriBinSrc), tauriBinDest);
  chmodSync(tauriBinDest, 0o755);

  const iconSrc = join(TAURI_DIR, "icons", "icon.icns");
  if (existsSync(iconSrc)) {
    copyFileSync(realpathSync(iconSrc), join(resDir, "icon.icns"));
  }

  cpSync(realpathSync(stagedStudio), join(resDir, "aidt-studio"), {
    recursive: true,
    force: true,
    dereference: true,
  });
  cpSync(realpathSync(stagedEngine), join(resDir, "aidt-engine"), {
    recursive: true,
    force: true,
    dereference: true,
  });

  const webStandaloneDir = join(RESOURCES_DIR, "web-standalone");
  const webStandaloneExists = existsSync(join(webStandaloneDir, "apps", "web", "server.js"));
  if (webStandaloneExists) {
    cpSync(realpathSync(webStandaloneDir), join(resDir, "web-standalone"), {
      recursive: true,
      force: true,
      dereference: true,
    });
  }

  const infoPlist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>zh_CN</string>
  <key>CFBundleDisplayName</key>
  <string>WorkspaceX ${PREVIEW_VERSION} AIDT 2.2.83 Preview</string>
  <key>CFBundleExecutable</key>
  <string>workspacex-desktop-tauri</string>
  <key>CFBundleIconFile</key>
  <string>icon.icns</string>
  <key>CFBundleIdentifier</key>
  <string>${PREVIEW_BUNDLE_IDENTIFIER}</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>WorkspaceX-AIDT2283-Preview</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>${PREVIEW_VERSION}</string>
  <key>CFBundleVersion</key>
  <string>${buildId}</string>
  <key>LSMinimumSystemVersion</key>
  <string>12.0</string>
  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
`;
  writeFileSync(join(contentsDir, "Info.plist"), infoPlist);

  const aidtManifestPath = join(resDir, "aidt-engine", "aidt-bundle-manifest.json");
  const aidtManifest = existsSync(aidtManifestPath)
    ? JSON.parse(readFileSync(aidtManifestPath, "utf8"))
    : null;

  const bundledAidtBin = realpathSync(join(resDir, "aidt-engine", "aidt-engine"));
  const bundledPdfCandidate = join(resDir, "aidt-engine", "runtime", "aidt-pdf");
  const bundledPdfBin = existsSync(bundledPdfCandidate) ? realpathSync(bundledPdfCandidate) : null;
  const builtAt = new Date().toISOString();

  // 4. Sign nested sidecar Mach-O binaries FIRST so their final post-sign SHA-256 hashes are stable
  console.log("[assemble-isolated-macos-preview] Ad-hoc signing nested sidecars...");
  runOrFail("codesign", ["--force", "--sign", "-", bundledAidtBin]);
  if (bundledPdfBin) {
    runOrFail("codesign", ["--force", "--sign", "-", bundledPdfBin]);
  }

  const signedSidecars = {
    aidtEngine: {
      sizeBytes: statSync(bundledAidtBin).size,
      sha256: sha256File(bundledAidtBin),
      signed: true,
    },
    aidtPdf: bundledPdfBin
      ? { sizeBytes: statSync(bundledPdfBin).size, sha256: sha256File(bundledPdfBin), signed: true }
      : { present: false },
  };

  const postSignIdentityPath = join(outRoot, "WorkspaceX-AIDT2283-Preview.BUILD_IDENTITY.json");
  const preSealMetadata = {
    artifactName: "WorkspaceX-AIDT2283-Preview.app",
    artifactPath: appBundle,
    version: PREVIEW_VERSION,
    bundleIdentifier: PREVIEW_BUNDLE_IDENTIFIER,
    buildId,
    workspaceBaseCommit: shortSha,
    workspaceDirtyTree: true,
    builtAt,
    platform: `${process.platform}/${process.arch}`,
    tauriProfile,
    tauriFeatures: ["isolated-preview"],
    compiledTauriIdentifier: PREVIEW_BUNDLE_IDENTIFIER,
    failClosedWithoutIsolatedProfileDir: true,
    failClosedOnOutOfRootEnvOverrides: true,
    webviewIncognito: true,
    webStandaloneBundled: webStandaloneExists,
    seatbeltProfile,
    hashStage:
      "pre-app-seal (authoritative final post-sign hashes live outside the sealed bundle in WorkspaceX-AIDT2283-Preview.BUILD_IDENTITY.json)",
    postSignIdentitySidecar: postSignIdentityPath,
    signedSidecars,
    aidtBundleManifest: aidtManifest,
  };
  writeFileSync(
    join(resDir, "BUILD_IDENTITY.json"),
    `${JSON.stringify(preSealMetadata, null, 2)}\n`,
  );

  // 5. Ad-hoc sign main executable & outer .app bundle, then strictly verify bundle signature.
  console.log("[assemble-isolated-macos-preview] Ad-hoc signing main executable and .app bundle...");
  runOrFail("codesign", ["--force", "--sign", "-", tauriBinDest]);
  runOrFail("codesign", ["--force", "--sign", "-", appBundle]);
  runOrFail("codesign", ["--verify", "--deep", "--strict", appBundle]);

  // 6. Compute FINAL POST-SIGN Mach-O & CodeResources SHA-256 hashes AFTER codesign completes.
  const codeResourcesPath = join(appBundle, "Contents", "_CodeSignature", "CodeResources");
  const postSignIdentity = {
    artifactName: "WorkspaceX-AIDT2283-Preview.app",
    artifactPath: appBundle,
    version: PREVIEW_VERSION,
    bundleIdentifier: PREVIEW_BUNDLE_IDENTIFIER,
    buildId,
    workspaceBaseCommit: shortSha,
    workspaceDirtyTree: true,
    builtAt,
    platform: `${process.platform}/${process.arch}`,
    tauriProfile,
    tauriFeatures: ["isolated-preview"],
    compiledTauriIdentifier: PREVIEW_BUNDLE_IDENTIFIER,
    failClosedWithoutIsolatedProfileDir: true,
    failClosedOnOutOfRootEnvOverrides: true,
    webviewIncognito: true,
    webStandaloneBundled: webStandaloneExists,
    seatbeltProfile,
    hashStage: "final-post-sign",
    binaries: {
      workspacexDesktopTauri: {
        relativePath: "Contents/MacOS/workspacex-desktop-tauri",
        canonicalPath: realpathSync(tauriBinDest),
        sizeBytes: statSync(tauriBinDest).size,
        sha256: sha256File(tauriBinDest),
        signed: true,
      },
      aidtEngine: {
        relativePath: "Contents/Resources/aidt-engine/aidt-engine",
        canonicalPath: bundledAidtBin,
        sizeBytes: statSync(bundledAidtBin).size,
        sha256: sha256File(bundledAidtBin),
        signed: true,
      },
      aidtPdf: bundledPdfBin
        ? {
            relativePath: "Contents/Resources/aidt-engine/runtime/aidt-pdf",
            canonicalPath: bundledPdfBin,
            sizeBytes: statSync(bundledPdfBin).size,
            sha256: sha256File(bundledPdfBin),
            signed: true,
          }
        : { present: false },
    },
    codeResourcesSha256: existsSync(codeResourcesPath) ? sha256File(codeResourcesPath) : null,
    aidtBundleManifest: aidtManifest,
  };
  writeFileSync(postSignIdentityPath, `${JSON.stringify(postSignIdentity, null, 2)}\n`);

  runOrFail("codesign", ["--verify", "--deep", "--strict", appBundle]);

  console.log(`[assemble-isolated-macos-preview] Ready: ${appBundle}`);
  console.log(`[assemble-isolated-macos-preview] Seatbelt profile: ${seatbeltProfile.renderedProfilePath}`);
  console.log(`[assemble-isolated-macos-preview] Post-sign identity: ${postSignIdentityPath}`);
  console.log(`[assemble-isolated-macos-preview] Version: ${PREVIEW_VERSION} (Build ID: ${buildId})`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
