#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const crate = new URL("native-supervisor/", root);
const target = new URL("target/", crate);
const bin = new URL("bin/", root);
const name = process.platform === "win32" ? "workspacex-supervisor.exe" : "workspacex-supervisor";
const result = spawnSync("cargo", ["build", "--locked", "--release", "--target-dir", fileURLToPath(target)], {
  cwd: crate,
  stdio: "inherit",
});
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
mkdirSync(bin, { recursive: true });
copyFileSync(new URL(`release/${name}`, target), new URL(name, bin));
