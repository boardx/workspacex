import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const asset = "skills/localizations/work-stack-v2.json";
const checker = fileURLToPath(new URL("../scripts/check-bundle-lean.mjs", import.meta.url));

it("copies the localization directory into electron-builder's runtime bundle", () => {
  const configuration = readFileSync(new URL("../electron-builder.yml", import.meta.url), "utf8");
  expect(configuration).toMatch(/^\s*- "skills\/localizations\/\*\*"/m);
});

it.each(["mac", "win"])("rejects a %s bundle that cannot seed the platform skill catalog", (platform) => {
  const temp = mkdtempSync(join(tmpdir(), "wsx-bundle-seed-"));
  try {
    const app = join(temp, platform === "mac" ? "WorkspaceX.app" : "win-unpacked");
    const resources = join(app, platform === "mac" ? "Contents/Resources" : "resources");
    const bundle = join(resources, "bundle");
    mkdirSync(join(bundle, "node_modules"), { recursive: true });
    mkdirSync(join(resources, "bin"), { recursive: true });
    writeFileSync(join(resources, "bin", platform === "mac" ? "node" : "node.exe"), "");
    writeFileSync(join(resources, "bin", "NODE_LICENSE"), "");
    for (const module of ["pptxgenjs", "docx", "exceljs", "pdf-lib"]) {
      const dir = join(bundle, "apps/skill-sandbox/preinstalled/node_modules", module);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "package.json"), "{}");
    }

    const run = () => spawnSync(process.execPath, [checker, app], { encoding: "utf8" });
    const missing = run();
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain(asset);

    const installed = join(bundle, asset);
    mkdirSync(dirname(installed), { recursive: true });
    writeFileSync(installed, "{}");
    const complete = run();
    expect(complete.status, complete.stderr).toBe(0);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
