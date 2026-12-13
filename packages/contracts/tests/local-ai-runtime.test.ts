import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ModelManifestCatalog,
  CapabilityInvokeRequest,
  resolveHardwareTier,
  isCloudFallbackAllowed,
} from "../src/local-ai-runtime";

describe("WorkspaceX Local AI Runtime 2.0 Contract & Model Catalog", () => {
  it("validates model-manifests/catalog.json against ModelManifestCatalog schema", () => {
    const raw = readFileSync(resolve(__dirname, "../../../model-manifests/catalog.json"), "utf8");
    const parsed = ModelManifestCatalog.parse(JSON.parse(raw));

    expect(parsed.schemaVersion).toBe("2.0");
    expect(parsed.storageEngine).toEqual({
      cloud: "postgresql+pgvector",
      localMetadata: "sqlite",
      localVector: "lancedb",
    });

    // Enforce user model decisions: no Z-Image, no SD 1.5, FLUX.2 Klein 4B only, Qwen3.5 4B unified text+vision
    const ids = parsed.models.map((m) => m.identity.id);
    expect(ids).toContain("qwen3.5:4b");
    expect(ids).toContain("flux-2-klein-4b");
    expect(ids.some((id) => id.toLowerCase().includes("z-image"))).toBe(false);
    expect(ids.some((id) => id.toLowerCase().includes("sd1.5") || id.toLowerCase().includes("sd-1.5"))).toBe(false);

    const qwen4 = parsed.models.find((m) => m.identity.id === "qwen3.5:4b")!;
    expect(qwen4.capabilities).toContain("text.generate");
    expect(qwen4.capabilities).toContain("vision.analyze");

    const imageGenerators = parsed.models
      .filter((m) => m.capabilities.includes("image.generate"))
      .map((m) => m.identity.id);
    expect(imageGenerators).toEqual(["flux-2-klein-4b"]);
  });

  it("enforces 4 hardware tiers and strict Local-Only security policy", () => {
    expect(resolveHardwareTier(8)).toBe("lite-8gb");
    expect(resolveHardwareTier(16)).toBe("standard-16gb");
    expect(resolveHardwareTier(32)).toBe("pro-32gb");
    expect(resolveHardwareTier(64)).toBe("studio-64gb");

    expect(isCloudFallbackAllowed({ securityMode: "local-only", cloudAuthorized: true })).toBe(false);
    expect(isCloudFallbackAllowed({ securityMode: "hybrid-ai", cloudAuthorized: false })).toBe(false);
    expect(isCloudFallbackAllowed({ securityMode: "hybrid-ai", cloudAuthorized: true })).toBe(true);
    expect(isCloudFallbackAllowed({ securityMode: "private-ai", cloudAuthorized: false })).toBe(true);

    const req = CapabilityInvokeRequest.parse({
      capability: "text.generate",
      input: { prompt: "hello" },
    });
    expect(req.securityMode).toBe("local-only");
    expect(req.cloudAuthorized).toBe(false);
  });
});
