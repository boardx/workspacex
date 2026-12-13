/**
 * Launch a Node script without going through `node_modules/.bin` shell shims (#4315).
 *
 * `.bin/tsx` and `.bin/next` are `#!/usr/bin/env node` sh scripts on POSIX and `tsx.cmd` on
 * Windows — Node >=18.20 cannot spawn `.cmd` without a shell, so on `windows-latest` the very
 * first migration failed with `spawn …\.bin\tsx ENOENT` and brought down the entire stack (CI
 * verified). Running the package's JS entry directly with the current Node executable behaves
 * identically on both platforms.
 *
 * Electron's embedded Node and the standalone Node shipped in the desktop installer for services
 * may differ in version. The desktop shell prepends the bundled Node to PATH, while the CLI keeps
 * using the Node that launched it.
 */
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

export interface NodeLaunch {
  readonly command: string;
  readonly args: string[];
}

function nodeExecutable(): string {
  return process.versions.electron ? "node" : process.execPath;
}

/**
 * Resolve package entry points via Node's own resolution rules instead of hard-coding directory
 * layout (#4315): under pnpm's default layout `next` lives in `apps/web/node_modules`, whereas
 * under Windows' hoisted bundle layout it is hoisted to the root — hard-coded paths threw
 * MODULE_NOT_FOUND on `windows-latest`. Resolving from the declaring package works in both layouts.
 */
function resolveFrom(pkgDir: string, specifier: string): string {
  return createRequire(join(pkgDir, "package.json")).resolve(specifier);
}

export function tsxLaunch(repoRoot: string, args: readonly string[]): NodeLaunch {
  return { command: nodeExecutable(), args: [resolveFrom(repoRoot, "tsx/cli"), ...args] };
}

export function nextLaunch(repoRoot: string, args: readonly string[]): NodeLaunch {
  return { command: nodeExecutable(), args: [resolveFrom(join(repoRoot, "apps", "web"), "next/dist/bin/next"), ...args] };
}

/**
 * Use pre-bundled `apps/api/dist/main.bundle.mjs` when present to avoid runtime `tsx`
 * transpilation overhead; falls back to `tsxLaunch` in development or unbundled checkouts.
 */
export function apiLaunch(repoRoot: string): NodeLaunch {
  const bundlePath = join(repoRoot, "apps", "api", "dist", "main.bundle.mjs");
  if (existsSync(bundlePath)) {
    return { command: nodeExecutable(), args: [bundlePath] };
  }
  return tsxLaunch(repoRoot, ["src/main.ts"]);
}

/**
 * Use Next.js standalone `server.js` when built (traced minimal runtime); returns null if
 * standalone output is absent so callers fall back to `nextLaunch`.
 */
export function standaloneWebLaunch(repoRoot: string, distDir = ".next"): NodeLaunch | null {
  const serverPath = join(repoRoot, "apps", "web", distDir, "standalone", "apps", "web", "server.js");
  if (!existsSync(serverPath)) return null;
  return { command: nodeExecutable(), args: [serverPath] };
}
