/**
 * `next start` serves a bundle with the API URL **baked in at build time**, while `up` decides
 * ports at startup time — with nothing guarding the gap between the two.
 *
 * ## What this gap looks like
 *
 * `NEXT_PUBLIC_*` is the only way Next.js inlines values into client bundles (see
 * `apps/web/lib/api-client.ts`). So:
 *
 *   1. User runs `NEXT_PUBLIC_API_URL=http://127.0.0.1:3200 pnpm --filter web build`;
 *   2. Later 3200 is busy, so they restart with `--ports api=3300`;
 *   3. Pages open cleanly, styles load, zero errors — yet **every API request still hits 3200**,
 *      where nothing or another program is listening.
 *
 * Users see spinning login / empty lists, and API logs show nothing because requests never arrive.
 * The desktop shell hits this even more easily because it picks `start` whenever `.next/BUILD_ID` exists.
 *
 * ## Criterion
 *
 * Check whether the expected API origin literal appears in the build output. Present => at least
 * built with that origin; absent => definitely not.
 *
 * ⚠ This is an **existence** check, not an equivalence proof: chunks from older builds may remain.
 *   It catches the exact scenario above, which is the whole real-world shape of this bug.
 * ⚠ Cloud sets `NEXT_PUBLIC_API_URL` to relative `/api` (resolved against `window.location.origin`),
 *   so cloud domain changes need no rebuild. Local connects cross-port (web 3100 -> api 3200),
 *   which is why this check is needed.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/** Output directory of `next build` (relative to `apps/web`). */
export const WEB_BUILD_DIR = ".next";

export function webBuildExists(webAppDir: string, buildDir: string = WEB_BUILD_DIR): boolean {
  return existsSync(join(webAppDir, buildDir, "BUILD_ID"));
}

/**
 * Check whether the literal appears in the build's client chunks.
 *
 * Scans only `static` under the chosen build dir (default `.next/static`) and **skips source maps**:
 * `.map` files embed raw source text (including unreplaced `process.env.NEXT_PUBLIC_API_URL`),
 * which would cause false positives.
 */
export function bakedIntoWebBuild(webAppDir: string, literal: string, buildDir: string = WEB_BUILD_DIR): boolean {
  const staticDir = join(webAppDir, buildDir, "static");
  if (!existsSync(staticDir)) return false;
  for (const file of walk(staticDir)) {
    if (file.endsWith(".map")) continue;
    if (readFileSync(file, "utf8").includes(literal)) return true;
  }
  return false;
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

export interface WebBuildCheck {
  readonly usable: boolean;
  /** When `usable` is false, a concrete message telling the user what to do. */
  readonly reason: string | null;
}

/**
 * Gate that must pass before `next start`.
 *
 * ⚠ When unusable, **do not silently fall back to `next dev`**: dev mode compiles every page on
 *   first visit, making the installed app feel inexplicably slow while hiding the real cause
 *   (bundle was baked for a different port). Better to fail with the exact rebuild command.
 */
export function checkWebBuild(webAppDir: string, expectedApiUrl: string, buildDir: string = WEB_BUILD_DIR): WebBuildCheck {
  if (!webBuildExists(webAppDir, buildDir)) {
    return { usable: false, reason: `${join(webAppDir, buildDir)} 里没有构建产物；先构建，或用 --web dev 启动。` };
  }
  if (bakedIntoWebBuild(webAppDir, expectedApiUrl, buildDir)) return { usable: true, reason: null };
  return {
    usable: false,
    reason:
      `Web 产物不是按 ${expectedApiUrl} 构建的——NEXT_PUBLIC_* 在构建期就被编译进了客户端代码，\n` +
      "  端口对不上时页面能打开、样式正常、一个报错也没有，但每个 API 请求都打向旧地址。\n" +
      `  重新构建：${buildDir === WEB_BUILD_DIR ? "" : `NEXT_DIST_DIR=${buildDir} `}NEXT_PUBLIC_API_URL=${expectedApiUrl} pnpm --filter web build\n` +
      "  或者用 --web dev 启动（首屏慢，但地址在运行期读）。",
  };
}
