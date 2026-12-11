import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const startupAssets = [
  "apps/api/src/application/research/skills/research-acquisition/SKILL.md",
  "apps/web/scripts/board-provider-receipt-build.mjs",
  "skills/localizations/work-stack-v2.json",
  "skills/work-resolution/response-drafting/references/commitment-lexicon.json",
  "shared/canvas/org-template-spec.ts",
  "shared/canvas/auto-template-layout.ts",
  "shared/canvas/explicit-template-layout.ts",
];
const checker = fileURLToPath(new URL("../scripts/check-bundle-lean.mjs", import.meta.url));

it("copies the runtime skill and canvas resources into the bundle", () => {
  const configuration = readFileSync(new URL("../electron-builder.yml", import.meta.url), "utf8");
  expect(configuration).toMatch(/^\s*- "skills\/\*\*"/m);
  expect(configuration).toMatch(/^\s*- "shared\/canvas\/\*\*"/m);
  expect(configuration).not.toMatch(/^\s*- "!\*\*\/\*\.md"/m);
  expect(configuration).toMatch(/^compression:\s*maximum/m);
  expect(configuration).toMatch(/^electronLanguages:/m);
  expect(configuration).toMatch(/^\s*format:\s*ULFO/m);
  const iss = readFileSync(new URL("../windows/workspacex-installer.iss", import.meta.url), "utf8");
  expect(iss).toMatch(/^Compression=lzma2\/normal/m);
  expect(iss).toMatch(/^SolidCompression=yes/m);
});

it.each(["mac", "win"])("rejects a %s bundle with missing startup resources", (platform) => {
  const temp = mkdtempSync(join(tmpdir(), "wsx-bundle-seed-"));
  try {
    const app = join(temp, platform === "mac" ? "WorkspaceX.app" : "win-unpacked");
    const resources = join(app, platform === "mac" ? "Contents/Resources" : "resources");
    const bundle = join(resources, "bundle");
    mkdirSync(join(bundle, "node_modules"), { recursive: true });
    mkdirSync(join(resources, "bin"), { recursive: true });
    writeFileSync(join(resources, "bin", platform === "mac" ? "node" : "node.exe"), "");
    writeFileSync(join(resources, "bin", "NODE_LICENSE"), "");
    writeFileSync(join(resources, "bin", platform === "mac" ? "workspacex-supervisor" : "workspacex-supervisor.exe"), "");
    for (const module of ["pptxgenjs", "docx", "exceljs", "pdf-lib"]) {
      const dir = join(bundle, "apps/skill-sandbox/preinstalled/node_modules", module);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "package.json"), "{}");
    }

    const run = () => spawnSync(process.execPath, [checker, app], { encoding: "utf8" });
    for (const asset of startupAssets) {
      const missing = run();
      expect(missing.status).toBe(1);
      expect(missing.stderr).toContain(asset);
      const installed = join(bundle, asset);
      mkdirSync(dirname(installed), { recursive: true });
      writeFileSync(installed, "");
    }
    const complete = run();
    expect(complete.status, complete.stderr).toBe(0);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
