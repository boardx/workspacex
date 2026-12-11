/**
 * 起一个 Node 脚本，不经过 `node_modules/.bin` 里的 shell 垫片（#4315）。
 *
 * `.bin/tsx`、`.bin/next` 在 POSIX 上是 `#!/usr/bin/env node` 的 sh 脚本，在 Windows 上是
 * `tsx.cmd`——Node ≥18.20 不带 shell 根本 spawn 不了 .cmd，于是 windows-latest 上第一条
 * 迁移就 `spawn …\.bin\tsx ENOENT`，整个栈起不来（CI 实测）。直接用当前的 Node 可执行文件
 * 跑包里的 JS 入口，两边一个样子。
 *
 * Electron 内置的 Node 与桌面安装包中为服务提供的独立 Node 版本可以不同。
 * 桌面外壳将随包的 Node 放到 PATH 前面，命令行继续沿用启动它的 Node。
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
 * 包的入口按 Node 自己的解析规则找，不写死目录形状（#4315）：pnpm 默认布局下 next 在
 * apps/web/node_modules 里，Windows 打包用的 hoisted 布局下它被提到根上——写死的路径在
 * windows-latest 上 MODULE_NOT_FOUND。从「谁依赖它」的那个包出发 resolve，两种布局都对。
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
