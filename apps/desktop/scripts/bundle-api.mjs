#!/usr/bin/env node
/**
 * Bundle apps/api/src/main.ts into a single ESM artifact (`apps/api/dist/main.bundle.mjs`)
 * for local desktop execution without runtime `tsx` transpilation overhead.
 *
 * Workspace `@repo/*` packages expose raw TypeScript entrypoints (`./src/index.ts`), so they
 * must be bundled into `main.bundle.mjs` (avoiding Node 22 strip-only crashes on TypeScript
 * parameter properties), while third-party `node_modules` packages remain external.
 */
import { statSync } from "node:fs";
import { isAbsolute, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const entry = join(ROOT, "apps", "api", "src", "main.ts");
const outfile = join(ROOT, "apps", "api", "dist", "main.bundle.mjs");

const externalThirdPartyPlugin = {
  name: "external-third-party",
  setup(buildCtx) {
    buildCtx.onResolve({ filter: /.*/ }, (args) => {
      if (args.kind === "entry-point") return null;
      if (args.path.startsWith(".") || isAbsolute(args.path)) return null;
      if (args.path.startsWith("@repo/")) return null;
      return { path: args.path, external: true };
    });
  },
};

const started = Date.now();
await build({
  entryPoints: [entry],
  bundle: true,
  minify: true,
  keepNames: true,
  platform: "node",
  target: "node22",
  format: "esm",
  plugins: [externalThirdPartyPlugin],
  outfile,
  logLevel: "warning",
});

const sizeMb = (statSync(outfile).size / 1024 / 1024).toFixed(2);
console.log(`[build:api] bundled ${outfile} (${sizeMb} MB in ${Date.now() - started}ms)`);
