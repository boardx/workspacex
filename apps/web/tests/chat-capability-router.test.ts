import { describe, expect, it, vi } from "vitest";
import { runtimeExecution } from "@repo/contracts";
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

  it("blocks silent fallback in hybrid-ai when local is down and routes to cloud-api only on explicit user selection", () => {
    const blocked = buildChatRoutePlan({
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

    expect(blocked.target).toBe("blocked");
    expect(blocked.billingMode).toBe("local-zero-credit");

    const explicitPlan = buildChatRoutePlan({
      securityMode: "hybrid-ai",
      probe: {
        healthy: false,
        availableCapabilities: [],
        readyTextModelId: null,
      },
      hasAuthenticatedSession: true,
      cloudAuthorized: true,
      cloudSelection: {
        selectionMode: "explicit-user",
        requestedCloudModelId: "gpt-4o-mini",
        requestedCloudProvider: "openai",
        requestedCloudEndpoint: "https://api.workspacex.cn",
        actorUserId: "user-1",
        authorizationBinding: {
          userId: "user-1",
          modelId: "gpt-4o-mini",
          provider: "openai",
          endpoint: "https://api.workspacex.cn",
        },
        explicitUserCloudConsent: true,
        hasLocalAttachment: false,
        isSensitiveDoc: false,
        monthlyBudgetLimitUsd: 50,
        monthlyBudgetRemainingUsd: 25,
        estimatedRequestCostUsd: 0.1,
      },
      locale: "zh",
    });

    expect(explicitPlan.target).toBe("cloud-api");
    expect(explicitPlan.billingMode).toBe("cloud-credit");
    expect(explicitPlan.modelId).toBe("gpt-4o-mini");
  });

  it("links policy preset, cost tier badge, privacy lock, and budget downgrade", () => {
    const base = runtimeExecution.createDefaultPolicyForPreset("hybrid-flagship");
    const flagshipModelId = base.slots["chat.reasoning"].modelId;
    const flagship = buildChatRoutePlan({
      securityMode: "hybrid-ai",
      probe: { healthy: true, availableCapabilities: ["text.generate"], readyTextModelId: "qwen3.5:4b" },
      hasAuthenticatedSession: true,
      cloudAuthorized: true,
      cloudSelection: {
        selectionMode: "explicit-user",
        requestedCloudModelId: flagshipModelId,
        requestedCloudProvider: "openai",
        requestedCloudEndpoint: "https://api.workspacex.cn",
        actorUserId: "user-1",
        authorizationBinding: {
          userId: "user-1",
          modelId: flagshipModelId,
          provider: "openai",
          endpoint: "https://api.workspacex.cn",
        },
        explicitUserCloudConsent: true,
        hasLocalAttachment: false,
        isSensitiveDoc: false,
        monthlyBudgetLimitUsd: 50,
        monthlyBudgetRemainingUsd: 25,
        estimatedRequestCostUsd: 0.5,
      },
      policy: base,
      slotId: "chat.reasoning",
      locale: "zh",
    });
    expect(flagship.target).toBe("cloud-api");
    expect(flagship.costTier).toBe("flagship");
    expect(flagship.costBadge).toContain("旗舰计费 8x-15x");

    const locked = buildChatRoutePlan({
      securityMode: "hybrid-ai",
      probe: { healthy: true, availableCapabilities: ["text.generate"], readyTextModelId: "qwen3.5:4b" },
      hasAuthenticatedSession: true,
      cloudAuthorized: true,
      policy: base,
      slotId: "chat.reasoning",
      hasLocalAttachment: true,
      locale: "zh",
    });
    expect(locked.target).toBe("local-runtime");
    expect(locked.privacyLocked).toBe(true);
    expect(locked.badgeLabel).toContain("隐私锁本地");

    const downgraded = buildChatRoutePlan({
      securityMode: "hybrid-ai",
      probe: { healthy: true, availableCapabilities: ["text.generate"], readyTextModelId: "qwen3.5:4b" },
      hasAuthenticatedSession: true,
      cloudAuthorized: true,
      policy: {
        ...base,
        budget: { ...base.budget, limitTokens: 1000, usedTokens: 1000, autoDowngradeToLocal: true },
      },
      slotId: "chat.reasoning",
      locale: "zh",
    });
    expect(downgraded.target).toBe("local-runtime");
    expect(downgraded.budgetDowngraded).toBe(true);
    expect(downgraded.badgeLabel).toContain("预算降级本机");
  });
});
