import { describe, expect, it, vi } from "vitest";
import {
  buildChatRoutePlan,
  probeLocalRuntimeCapabilities,
} from "../lib/chat-capability-router";

describe("chat-capability-router (RT2-101)", () => {
  it("probes local runtime catalog and extracts available capabilities and text model", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        capabilities: [
          { id: "text.generate", available: true, models: ["qwen3.5:4b"] },
          { id: "embedding.encode", available: true, models: ["qwen3-embedding:0.6b"] },
          { id: "image.generate", available: false, models: ["flux-2-klein-4b"] },
        ],
      }),
    })) as unknown as typeof fetch;

    const probe = await probeLocalRuntimeCapabilities({
      baseUrl: "http://127.0.0.1:17420",
      fetchImpl,
    });

    expect(probe).toEqual({
      healthy: true,
      availableCapabilities: ["text.generate", "embedding.encode"],
      readyTextModelId: "qwen3.5:4b",
    });
  });

  it("returns unhealthy probe gracefully when local runtime is offline", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    }) as unknown as typeof fetch;

    const probe = await probeLocalRuntimeCapabilities({ fetchImpl });
    expect(probe.healthy).toBe(false);
    expect(probe.availableCapabilities).toEqual([]);
  });

  it("builds local zero-credit plan when local-only and qwen3.5:4b is ready", () => {
    const plan = buildChatRoutePlan({
      securityMode: "local-only",
      probe: {
        healthy: true,
        availableCapabilities: ["text.generate"],
        readyTextModelId: "qwen3.5:4b",
      },
      hasAuthenticatedSession: false,
      cloudAuthorized: false,
      locale: "zh",
    });

    expect(plan.target).toBe("local-runtime");
    expect(plan.billingMode).toBe("local-zero-credit");
    expect(plan.badgeLabel).toBe("本地 qwen3.5:4b · 0 积分");
    expect(plan.recoveryAction).toBeNull();
    expect(plan.errorMessage).toBeNull();
  });

  it("returns actionable open-model-manager recovery in local-only when local runtime is down", () => {
    const plan = buildChatRoutePlan({
      securityMode: "local-only",
      probe: {
        healthy: false,
        availableCapabilities: [],
        readyTextModelId: null,
      },
      hasAuthenticatedSession: true,
      cloudAuthorized: true,
      locale: "en",
    });

    expect(plan.target).toBe("blocked");
    expect(plan.reasonCode).toBe("LOCAL_UNAVAILABLE_CLOUD_FORBIDDEN");
    expect(plan.recoveryAction).toBe("open-model-manager");
    expect(plan.errorMessage).toContain("Silent cloud fallback is blocked");
  });

  it("routes to cloud-api in hybrid-ai when authorized and signed in", () => {
    const plan = buildChatRoutePlan({
      securityMode: "hybrid-ai",
      probe: {
        healthy: false,
        availableCapabilities: [],
        readyTextModelId: null,
      },
      hasAuthenticatedSession: true,
      cloudAuthorized: true,
      locale: "zh",
    });

    expect(plan.target).toBe("cloud-api");
    expect(plan.billingMode).toBe("cloud-credit");
    expect(plan.badgeLabel).toBe("云端大模型");
  });
});
