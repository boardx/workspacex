import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { apiLaunch, standaloneWebLaunch } from "../src/node-launch";

describe("hybrid local-runtime launchers (Phase 0)", () => {
  it("uses pre-bundled apps/api/dist/main.bundle.mjs when present", () => {
    const root = mkdtempSync(join(tmpdir(), "wsx-api-launch-"));
    try {
      const distDir = join(root, "apps", "api", "dist");
      mkdirSync(distDir, { recursive: true });
      const bundle = join(distDir, "main.bundle.mjs");
      writeFileSync(bundle, "// bundled api\n");
      const launch = apiLaunch(root);
      expect(launch.args).toEqual([bundle]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("uses Next.js standalone server.js when built, and returns null otherwise", () => {
    const root = mkdtempSync(join(tmpdir(), "wsx-web-launch-"));
    try {
      expect(standaloneWebLaunch(root)).toBeNull();
      const standaloneDir = join(root, "apps", "web", ".next", "standalone", "apps", "web");
      mkdirSync(standaloneDir, { recursive: true });
      const server = join(standaloneDir, "server.js");
      writeFileSync(server, "// standalone web\n");
      const launch = standaloneWebLaunch(root);
      expect(launch?.args).toEqual([server]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
