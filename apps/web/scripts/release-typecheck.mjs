import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const name = "ReleaseTypeCheck";

// Next 14 writes its incremental file before collecting semantic diagnostics.
// Standard tsc saves those diagnostics too. Start it after the server and edge
// compilers have emitted route types, while webpack builds the client. Join
// before Next opens the same cache for its own final type and lint checks.
export function releaseTypeCheck(webRoot, tsconfig) {
  return {
    name,
    apply(compiler) {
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
