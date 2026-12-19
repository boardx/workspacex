import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

it("checks application and generated route types across warm client builds", async () => {
  const root = mkdtempSync(join(tmpdir(), "wsx-release-tsc-"));
  const cache = join(root, ".next/cache");
  const route = join(root, ".next/types/page.ts");
  const page = join(root, "app/page.ts");
  const project = join(root, "tsconfig.release.json");
  const next = () => runTypeCheck(ts, root, ".next", project, cache, true);
  const hooks = compiler(root);
  try {
    mkdirSync(join(root, ".next/types"), { recursive: true });
    mkdirSync(join(root, "app"));
    writeFileSync(project, JSON.stringify({
      compilerOptions: { strict: true, incremental: true, types: [], skipLibCheck: true, lib: ["es5"] },
      include: ["app/**/*.ts", ".next/types/**/*.ts"],
    }));
    const validPage = 'export const title: string = "ok";';
    const validRoute = 'import { title } from "../../app/page"; export const label: string = title;';
    writeFileSync(page, validPage);
    writeFileSync(route, validRoute);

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
