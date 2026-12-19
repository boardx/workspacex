import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// Next runs each compiler in a separate worker. Own both children here so
// neither leaving the server worker nor entering the client stops tsc.
const [command, ...args] = process.argv.slice(2);
if (!command) throw new Error("Missing release build command");
const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc");
const dir = mkdtempSync(join(tmpdir(), "wsx-release-tsc-"));
const children = new Set();

async function run(file, argv, options) {
  const child = spawn(file, argv, { stdio: "inherit", ...options });
  children.add(child);
  try {
    const [code, signal] = await once(child, "close");
    if (code !== 0) throw new Error(`${file} ${argv[0]} failed (${signal ?? code})`);
  } finally {
    children.delete(child);
  }
}

async function check() {
  const start = Date.now();
  console.log("Starting incremental release type check alongside server compilation");
  await run(process.execPath, [
    tsc, "--project", "tsconfig.release-precheck.json", "--noEmit", "--incremental",
    "--tsBuildInfoFile", ".next/cache/.tsbuildinfo", "--diagnostics",
  ], { cwd: resolve("apps/web") });
  console.log(`Release type check finished in ${Math.round((Date.now() - start) / 1000)}s`);
  // Outside of .next: never persist a success flag in BuildKit's cache.
  writeFileSync(join(dir, "ready"), "");
}

try {
  await Promise.all([
    check(),
    run(command, args, { env: { ...process.env, WSX_RELEASE_TSC_DIR: dir } }),
  ]);
} finally {
  for (const child of children) child.kill();
  rmSync(dir, { recursive: true, force: true });
}
