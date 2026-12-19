import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const name = "ReleaseTypeCheck";

// Next 14 writes its incremental file before collecting semantic diagnostics.
// Standard tsc saves those diagnostics too. Join before Next opens the same
// cache for its final check, which includes the newly generated route types.
export function releaseTypeCheck(webRoot, tsconfig) {
  return {
    name,
    apply(compiler) {
      const dir = process.env.WSX_RELEASE_TSC_DIR;
      if (dir) {
        // Docker starts the application-only check before server compilation.
        // Only the client waits, after all three webpack compilers have run.
        compiler.hooks.done.tapPromise(name, async () => {
          const deadline = Date.now() + 15 * 60_000;
          while (!existsSync(join(dir, "ready"))) {
            if (!existsSync(dir) || Date.now() >= deadline) {
              throw new Error("Release type check did not complete");
            }
            await delay(100);
          }
        });
        return;
      }
      // Direct next builds have no parent precheck. Start after route generation.
      let child;
      let result;
      compiler.hooks.beforeRun.tap(name, () => {
        const start = Date.now();
        const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc");
        console.log("Starting incremental release type check alongside client compilation");
        child = spawn(process.execPath, [
          tsc, "--project", tsconfig, "--noEmit", "--incremental",
          "--tsBuildInfoFile", ".next/cache/.tsbuildinfo",
        ], { cwd: webRoot, stdio: "inherit" });
        // An early failure must be observed even when webpack is still running.
        result = new Promise((resolve) => {
          child.once("error", resolve);
          child.once("close", (code, signal) => {
            child = undefined;
            console.log(`Release type check finished in ${Math.round((Date.now() - start) / 1000)}s`);
            resolve(code === 0 ? null : new Error(`Release type check failed (${signal ?? code})`));
          });
        });
      });
      compiler.hooks.failed.tap(name, () => child?.kill());
      compiler.hooks.done.tapPromise(name, async () => {
        if (!result) throw new Error("Release type check did not start");
        const failure = await result;
        if (failure) throw failure;
      });
    },
  };
}
