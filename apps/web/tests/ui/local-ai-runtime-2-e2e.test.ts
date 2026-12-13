import { describe, expect, it, vi } from "vitest";
import {
  invokeCapabilityWithPolicy,
  LocalOnlyCloudForbiddenError,
} from "@/lib/local-ai-runtime-client";

describe("Local AI Runtime 2.0 Capability SDK Client", () => {
  it("returns local result directly when Rust runtime succeeds", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ok: true,
        capability: "text.generate",
        output: { text: "本地 Qwen3.5 4B 回复" },
        provenance: {
          timestamp: "1797160000",
          modelId: "qwen3.5:4b",
          modelVersion: "q4_k_m",
          backend: "ollama",
          securityMode: "local-only",
        },
        latencyMs: 120,
      }),
    });

    const cloudFallback = vi.fn();
    const res = await invokeCapabilityWithPolicy({
      request: {
        capability: "text.generate",
        securityMode: "local-only",
        cloudAuthorized: false,
        input: { prompt: "你好" },
      },
      options: { baseUrl: "http://127.0.0.1:54580", fetchImpl: fetchMock as unknown as typeof fetch },
      cloudFallback,
    });

    expect(res.ok).toBe(true);
    expect(res.provenance?.modelId).toBe("qwen3.5:4b");
    expect(cloudFallback).not.toHaveBeenCalled();
  });

  it("strictly forbids silent cloud fallback in local-only mode", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ok: false,
        capability: "image.generate",
        latencyMs: 5,
        errorCode: "LOCAL_RUNTIME_UNAVAILABLE",
      }),
    });
    const cloudFallback = vi.fn();

    await expect(
      invokeCapabilityWithPolicy({
        request: {
          capability: "image.generate",
          securityMode: "local-only",
          cloudAuthorized: true,
          input: { prompt: "sketch" },
        },
        options: { baseUrl: "http://127.0.0.1:54580", fetchImpl: fetchMock as unknown as typeof fetch },
        cloudFallback,
      }),
    ).rejects.toThrow(LocalOnlyCloudForbiddenError);
    expect(cloudFallback).not.toHaveBeenCalled();
  });

  it("allows cloud fallback in hybrid-ai mode ONLY when explicitly authorized", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ok: false,
        capability: "vision.analyze",
        latencyMs: 8,
        errorCode: "LOCAL_RUNTIME_UNAVAILABLE",
      }),
    });
    const cloudFallback = vi.fn().mockResolvedValue({
      ok: true,
      capability: "vision.analyze",
      output: { text: "云端授权回复" },
      latencyMs: 310,
    });

    const unauthorized = await invokeCapabilityWithPolicy({
      request: {
        capability: "vision.analyze",
        securityMode: "hybrid-ai",
        cloudAuthorized: false,
        input: { prompt: "分析白板" },
      },
      options: { baseUrl: "http://127.0.0.1:54580", fetchImpl: fetchMock as unknown as typeof fetch },
      cloudFallback,
    });
    expect(unauthorized.ok).toBe(false);
    expect(cloudFallback).not.toHaveBeenCalled();

    const authorized = await invokeCapabilityWithPolicy({
      request: {
        capability: "vision.analyze",
        securityMode: "hybrid-ai",
        cloudAuthorized: true,
        input: { prompt: "分析白板" },
      },
      options: { baseUrl: "http://127.0.0.1:54580", fetchImpl: fetchMock as unknown as typeof fetch },
      cloudFallback,
    });
    expect(authorized.ok).toBe(true);
    expect(cloudFallback).toHaveBeenCalledTimes(1);
  });
});
