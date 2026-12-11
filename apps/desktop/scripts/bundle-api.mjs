#!/usr/bin/env node
/**
 * Bundle apps/api/src/main.ts into a single ESM artifact (`apps/api/dist/main.bundle.mjs`)
 * for local desktop execution without runtime `tsx` transpilation overhead.
 *
 * Cloud / Docker deployments continue using their existing entrypoint untouched.
 */
import { statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const entry = join(ROOT, "apps", "api", "src", "main.ts");
const outfile = join(ROOT, "apps", "api", "dist", "main.bundle.mjs");

const started = Date.now();
await build({
  entryPoints: [entry],
  bundle: true,
  minify: true,
  keepNames: true,
  platform: "node",
  target: "node22",
  format: "esm",
  packages: "external",
  outfile,
  logLevel: "warning",
});

const sizeMb = (statSync(outfile).size / 1024 / 1024).toFixed(2);
console.log(`[build:api] bundled ${outfile} (${sizeMb} MB in ${Date.now() - started}ms)`);
