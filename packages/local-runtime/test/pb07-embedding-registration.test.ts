import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_EMBEDDING_DIMS, modelEnv, resolveLocalConfig } from "../src/config";

describe("PB07 local embedding model configuration & owner seed wiring", () => {
  it("exports DEFAULT_EMBEDDING_DIMS = 1024 and configures KERNEL_EMBEDDING_DIMS & KG_VECTOR_RECALL_TIMEOUT_MS in modelEnv", () => {
    const repoRoot = join(__dirname, "..", "..", "..");
    const dataDir = mkdtempSync(join(tmpdir(), "wsx-pb07-cfg-"));
    try {
      const cfg = resolveLocalConfig({ repoRoot, dataDir });
      const env = modelEnv(cfg);
      expect(DEFAULT_EMBEDDING_DIMS).toBe(1024);
      expect(env.KERNEL_EMBEDDING_MODEL_ID).toBe("qwen3-embedding:0.6b");
      expect(env.KERNEL_EMBEDDING_MODEL_VERSION).toBe("local-1");
      expect(env.KERNEL_EMBEDDING_DIMS).toBe("1024");
      expect(Number(env.KG_VECTOR_RECALL_TIMEOUT_MS)).toBeGreaterThanOrEqual(2500);
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  });

  it("registers the local embedding model idempotently in seeds.ts via scripts/register-local-embedding-model.ts on every owner boot", () => {
    const repoRoot = join(__dirname, "..", "..", "..");
    const seedsSrc = readFileSync(join(repoRoot, "packages", "local-runtime", "src", "seeds.ts"), "utf8");
    const scriptPath = join(repoRoot, "apps", "api", "scripts", "register-local-embedding-model.ts");
    expect(existsSync(scriptPath)).toBe(true);
    expect(seedsSrc).toContain("scripts/register-local-embedding-model.ts");
    const regIdx = seedsSrc.indexOf("scripts/register-local-embedding-model.ts");
    const gatedIdx = seedsSrc.indexOf("if (!after.modelsSeeded");
    expect(regIdx).toBeGreaterThan(0);
    expect(gatedIdx).toBeGreaterThan(regIdx);
  });
});
