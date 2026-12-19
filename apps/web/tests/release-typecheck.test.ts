import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { runTypeCheck } from "next/dist/lib/typescript/runTypeCheck";
import ts from "typescript";
import { expect, it, vi } from "vitest";
// @ts-expect-error The webpack plugin is loaded as ESM by next.config.mjs.
import { releaseTypeCheck } from "../scripts/release-typecheck.mjs";

function compiler(root: string) {
  let start!: () => void;
  let done!: () => Promise<void>;
  let failed!: () => void;
  releaseTypeCheck(root, "tsconfig.release.json").apply({ hooks: {
    beforeRun: { tap: (_: string, fn: typeof start) => { start = fn; } },
    done: { tapPromise: (_: string, fn: typeof done) => { done = fn; } },
    failed: { tap: (_: string, fn: typeof failed) => { failed = fn; } },
  } });
  return { start, done, failed };
}

const validPage = 'export const title: string = "ok";';
const validRoute = 'import { title } from "../../app/page"; export const label: string = title;';

function fixture(root: string) {
  const cache = join(root, ".next/cache");
  const route = join(root, ".next/types/page.ts");
  const page = join(root, "app/page.ts");
  const project = join(root, "tsconfig.release.json");
  const next = () => runTypeCheck(ts, root, ".next", project, cache, true);
  mkdirSync(join(root, ".next/types"), { recursive: true });
  mkdirSync(join(root, "app"));
  writeFileSync(project, JSON.stringify({
    compilerOptions: { strict: true, incremental: true, types: [], skipLibCheck: true, lib: ["es5"] },
    include: ["app/**/*.ts", ".next/types/**/*.ts"],
  }));
  writeFileSync(page, validPage);
  writeFileSync(route, validRoute);
  return { cache, page, route, next };
}

it("checks application and generated route types across warm client builds", async () => {
  const root = mkdtempSync(join(tmpdir(), "wsx-release-tsc-"));
  const hooks = compiler(root);
  try {
    const { cache, page, route, next } = fixture(root);
    await expect(hooks.done()).rejects.toThrow(/did not start/);
    // The child starts without blocking webpack, and writes the cache before done is called.
    const info = join(cache, ".tsbuildinfo");
    expect(existsSync(info)).toBe(false);
    expect(hooks.start()).toBeUndefined();
    await vi.waitFor(() => expect(existsSync(info)).toBe(true), { timeout: 15_000 });
    await hooks.done();
    await expect(next()).resolves.toMatchObject({ incremental: true, inputFilesCount: 2 });

    writeFileSync(route, validRoute.replace("label: string", "label: number"));
    hooks.start();
    await expect(hooks.done()).rejects.toThrow(/Release type check failed/);
    await expect(next()).rejects.toThrow(/not assignable/);

    writeFileSync(route, validRoute);
    writeFileSync(page, "export const title: string = 42;");
    hooks.start();
    await expect(hooks.done()).rejects.toThrow(/Release type check failed/);

    writeFileSync(page, validPage);
    hooks.start();
    await hooks.done();
    await expect(next()).resolves.toMatchObject({ incremental: true, inputFilesCount: 2 });
  } finally {
    hooks.failed();
    rmSync(root, { recursive: true, force: true });
  }
}, 60_000);

it("waits for the Docker application precheck and leaves generated routes to Next", async () => {
  const repo = mkdtempSync(join(tmpdir(), "wsx-release-build-"));
  const root = join(repo, "apps/web");
  const wrapper = fileURLToPath(new URL("../scripts/with-release-typecheck.mjs", import.meta.url));
  const plugin = new URL("../scripts/release-typecheck.mjs", import.meta.url).href;
  const client = `
    import assert from "node:assert/strict";
    import { readFileSync } from "node:fs";
    import { releaseTypeCheck } from ${JSON.stringify(plugin)};
    assert.ok(process.env.WSX_RELEASE_TSC_DIR);
    let done;
    releaseTypeCheck("apps/web", "tsconfig.release.json").apply({
      hooks: { done: { tapPromise: (_, fn) => { done = fn; } } },
    });
    await done();
    const info = JSON.parse(readFileSync("apps/web/.next/cache/.tsbuildinfo", "utf8"));
    assert.ok(info.fileNames.some(file => file.endsWith("app/page.ts")));
    assert.ok(!info.fileNames.some(file => file.endsWith("types/page.ts")));
  `;
  function run(command: string) {
    const result = spawnSync(process.execPath, [
      wrapper, process.execPath, "--input-type=module", "-e", command,
    ], { cwd: repo, encoding: "utf8", timeout: 20_000 });
    expect(result.error).toBeUndefined();
    expect(result.signal).toBeNull();
    return { status: result.status, log: result.stdout + result.stderr };
  }
  try {
    const { page, route, next } = fixture(root);
    const precheck = "tsconfig.release-precheck.json";
    copyFileSync(new URL(`../${precheck}`, import.meta.url), join(root, precheck));
    writeFileSync(route, validRoute.replace("label: string", "label: number"));
    const cold = run(client);
    expect(cold.status, cold.log).toBe(0);
    await expect(next()).rejects.toThrow(/not assignable/);

    writeFileSync(route, validRoute);
    const warm = run(client);
    expect(warm.status, warm.log).toBe(0);
    await expect(next()).resolves.toMatchObject({ incremental: true, inputFilesCount: 2 });

    const failedBuild = run(client + "process.exitCode = 17;");
    expect(failedBuild.status).not.toBe(0);
    expect(failedBuild.log).toContain("failed (17)");

    writeFileSync(page, "export const title: string = 42;");
    const failedCheck = run("process.exitCode = 0;");
    expect(failedCheck.status).not.toBe(0);
    expect(failedCheck.log).toMatch(/app\/page\.ts.*TS2322/);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
}, 60_000);
