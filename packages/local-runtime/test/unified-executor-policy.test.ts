import { describe, expect, it, vi } from "vitest";
import {
  UnifiedRuntimeExecutor,
  type ModelRoutingPolicy,
} from "../src/unified-executor";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeHybridFlagshipPolicy(overrides?: {
  usedTokens?: number;
  limitTokens?: number | null;
  lockLocalAttachments?: boolean;
  autoDowngradeToLocal?: boolean;
}): ModelRoutingPolicy {
  const now = new Date();
  const resetMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  return {
    version: 1,
    preset: "hybrid-flagship",
    slots: {
      "chat.fast": {
        slotId: "chat.fast",
        target: "local",
        modelId: "qwen3.5:4b",
        costTier: "free",
        costBadge: "本机免费",
        fallbackToLocal: true,
        fallbackToCloud: true,
      },
      "chat.reasoning": {
        slotId: "chat.reasoning",
        target: "cloud",
        modelId: "claude-opus-5-5",
        costTier: "flagship",
        costBadge: "旗舰计费 8x-15x",
        fallbackToLocal: true,
        fallbackToCloud: false,
      },
      "audio.asr": {
        slotId: "audio.asr",
        target: "local",
        modelId: "qwen3-asr-0.6b-int8",
        costTier: "free",
        costBadge: "本机免费",
        fallbackToLocal: true,
        fallbackToCloud: false,
        ttsModel: "qwen3-tts-0.6b-customvoice",
      },
      embedding: {
        slotId: "embedding",
        target: "local",
        modelId: "qwen3-embedding:0.6b",
        costTier: "free",
        costBadge: "本机免费",
        fallbackToLocal: true,
        fallbackToCloud: false,
      },
      "vision.ocr": {
        slotId: "vision.ocr",
        target: "cloud",
        modelId: "gpt-6.1-terra",
        costTier: "flagship",
        costBadge: "旗舰计费 8x-15x",
        fallbackToLocal: true,
        fallbackToCloud: false,
      },
      "image.generate": {
        slotId: "image.generate",
        target: "cloud",
        modelId: "gpt-image-2.6",
        costTier: "flagship",
        costBadge: "旗舰计费 8x-15x",
        fallbackToLocal: true,
        fallbackToCloud: false,
      },
    },
    byok: {
      enabled: true,
      provider: "anthropic",
      endpoint: "https://byok.example.com",
      model: "claude-opus-5-5",
      apiKeyConfigured: true,
      apiKeyMasked: "sk-****1234",
    },
    budget: {
      limitTokens: overrides?.limitTokens === undefined ? 10_000 : overrides.limitTokens,
      usedTokens: overrides?.usedTokens ?? 0,
      resetMonth,
      autoDowngradeToLocal: overrides?.autoDowngradeToLocal ?? true,
    },
    privacyLock: {
      lockLocalAttachments: overrides?.lockLocalAttachments ?? true,
      blockCloudForSensitiveDocs: true,
    },
    fallbackRules: {
      onLocalUnavailable: "fallback-cloud",
      onCloudUnavailable: "fallback-local",
      requireCloudAuthorization: true,
    },
    updatedAt: now.toISOString(),
  };
}

describe("UnifiedRuntimeExecutor policy linkage", () => {
  it("syncs policy from /v1/runtime/policy and forces local execution when privacy lock triggers", async () => {
    const policy = makeHybridFlagshipPolicy({ lockLocalAttachments: true });
    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      const urlStr = String(url);
      if (urlStr.endsWith("/v1/runtime/policy")) {
        return jsonResponse({ ok: true, policy });
      }
      if (urlStr.endsWith("/v1/runtime/execute")) {
        const sent = JSON.parse(String(init?.body)) as Record<string, unknown>;
        expect(sent.executionMode).toBe("local-only");
        expect(sent.preferredModelId).toBe("qwen3.5:4b");
        expect(sent.cloudEndpoint).toBeUndefined();
        return jsonResponse({
          ok: true,
          capability: "text.structure",
          output: { text: "local-privacy-ok" },
          provenance: {
            timestamp: "1734114000",
            executionMode: "local-only",
            actualTarget: "local",
            fallbackTriggered: false,
            cloudAuthorized: false,
            modelId: "qwen3.5:4b",
            modelVersion: "2.0",
            backend: "ollama",
          },
          latencyMs: 15,
        });
      }
      throw new Error(`Unexpected URL: ${urlStr}`);
    });

    const executor = new UnifiedRuntimeExecutor({
      clientKind: "desktop",
      localGatewayUrl: "http://127.0.0.1:41234",
      fetchImpl: fetchMock,
    });
    const synced = await executor.syncPolicyFromGateway();
    expect(synced?.preset).toBe("hybrid-flagship");

    const res = await executor.execute({
      capability: "text.structure",
      hasLocalAttachment: true,
      input: { prompt: "analyze sensitive attachment" },
    });
    expect(res.ok).toBe(true);
    expect(res.provenance?.actualTarget).toBe("local");
    expect(res.provenance?.privacyLocked).toBe(true);
    expect(res.provenance?.costTier).toBe("free");
    expect(res.provenance?.slotId).toBe("chat.reasoning");
  });

  it("auto-downgrades cloud slots to local when monthly token budget is exhausted", async () => {
    const policy = makeHybridFlagshipPolicy({
      limitTokens: 5000,
      usedTokens: 5000,
      autoDowngradeToLocal: true,
    });
    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      expect(String(url)).toBe("http://127.0.0.1:41234/v1/runtime/execute");
      const sent = JSON.parse(String(init?.body)) as Record<string, unknown>;
      expect(sent.executionMode).toBe("local-only");
      expect(sent.preferredModelId).toBe("qwen3.5:4b");
      return jsonResponse({
        ok: true,
        capability: "chat.reasoning",
        output: { text: "downgraded-local" },
        provenance: {
          timestamp: "1734114000",
          executionMode: "local-only",
          actualTarget: "local",
          fallbackTriggered: false,
          cloudAuthorized: false,
          modelId: "qwen3.5:4b",
          modelVersion: "2.0",
          backend: "ollama",
        },
        latencyMs: 12,
      });
    });

    const executor = new UnifiedRuntimeExecutor({
      clientKind: "browser",
      localGatewayUrl: "http://127.0.0.1:41234",
      policy,
      fetchImpl: fetchMock,
    });

    const res = await executor.execute({
      capability: "chat.reasoning",
      input: { prompt: "deep analysis" },
    });
    expect(res.ok).toBe(true);
    expect(res.provenance?.actualTarget).toBe("local");
    expect(res.provenance?.budgetDowngraded).toBe(true);
    expect(res.provenance?.costTier).toBe("free");
  });

  it("routes flagship cloud slots via BYOK endpoint only with explicit user cloud consent and verified BYOK key", async () => {
    const policy = makeHybridFlagshipPolicy({ limitTokens: 100_000, usedTokens: 100 });
    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      expect(String(url)).toBe("https://byok.example.com/v1/chat/completions");
      const sent = JSON.parse(String(init?.body)) as Record<string, unknown>;
      expect(sent.model).toBe("claude-opus-5-5");
      return jsonResponse({
        model: "claude-opus-5-5",
        choices: [{ message: { role: "assistant", content: "flagship-ok" } }],
      });
    });

    const executor = new UnifiedRuntimeExecutor({
      clientKind: "browser",
      policy,
      fetchImpl: fetchMock,
    });

    const unconsented = await executor.execute({
      capability: "chat.reasoning",
      input: { prompt: "complex architecture" },
    });
    expect(unconsented.ok).toBe(false);
    expect(unconsented.errorCode).toBe("SILENT_FALLBACK_FORBIDDEN");
    expect(fetchMock).not.toHaveBeenCalled();

    const res = await executor.execute({
      capability: "chat.reasoning",
      input: { prompt: "complex architecture" },
      cloudSelection: {
        selectionMode: "explicit-user",
        requestedCloudModelId: "claude-opus-5-5",
        requestedCloudProvider: "anthropic",
        actorUserId: "user-policy-01",
        authorizationBinding: {
          userId: "user-policy-01",
          modelId: "claude-opus-5-5",
          provider: "anthropic",
        },
        explicitUserCloudConsent: true,
        hasLocalAttachment: false,
        isSensitiveDoc: false,
        monthlyBudgetLimitUsd: null,
      },
    });
    expect(res.ok).toBe(true);
    expect(res.output?.text).toBe("flagship-ok");
    expect(res.provenance?.actualTarget).toBe("cloud");
    expect(res.provenance?.costTier).toBe("flagship");
    expect(res.provenance?.policyPreset).toBe("hybrid-flagship");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("never grants implicit cloudAuthorized when byok.apiKeyConfigured is false or requireCloudAuthorization is false (B-02)", async () => {
    const base = makeHybridFlagshipPolicy({ limitTokens: 100_000, usedTokens: 100 });
    const unverifiedByokPolicy: ModelRoutingPolicy = {
      ...base,
      byok: {
        enabled: true,
        provider: "anthropic",
        endpoint: "https://byok.example.com",
        model: "claude-opus-5-5",
        apiKeyConfigured: false,
        apiKeyMasked: null,
      },
      fallbackRules: {
        onLocalUnavailable: "fallback-cloud",
        onCloudUnavailable: "fail",
        requireCloudAuthorization: false,
      },
    };
    const fetchMock = vi.fn<typeof fetch>();

    const defaultExec = new UnifiedRuntimeExecutor({
      clientKind: "browser",
      policy: unverifiedByokPolicy,
      fetchImpl: fetchMock,
    });
    const strictBlocked = await defaultExec.execute({
      capability: "chat.reasoning",
      input: { prompt: "must block unconfigured byok" },
      cloudSelection: {
        selectionMode: "explicit-user",
        requestedCloudModelId: "claude-opus-5-5",
        requestedCloudProvider: "anthropic",
        actorUserId: "user-policy-02",
        authorizationBinding: {
          userId: "user-policy-02",
          modelId: "claude-opus-5-5",
          provider: "anthropic",
        },
        explicitUserCloudConsent: true,
        hasLocalAttachment: false,
        isSensitiveDoc: false,
        monthlyBudgetLimitUsd: null,
      },
    });
    expect(strictBlocked.ok).toBe(false);
    expect(strictBlocked.errorCode).toBe("CLOUD_AUTH_REQUIRED");
    expect(fetchMock).not.toHaveBeenCalled();

    const legacyOptOutExec = new UnifiedRuntimeExecutor({
      clientKind: "browser",
      cloudEndpoint: "https://cloud.example.com",
      policy: unverifiedByokPolicy,
      strictZeroSilentFallback: false,
      fetchImpl: fetchMock,
    });
    const optOutFastBlocked = await legacyOptOutExec.execute({
      capability: "text.generate",
      executionMode: "hybrid-ai",
      input: { prompt: "local slot without verified key" },
    });
    expect(optOutFastBlocked.ok).toBe(false);
    expect(optOutFastBlocked.errorCode).toBe("LOCAL_RUNTIME_UNAVAILABLE");

    const optOutCloudSlotBlocked = await legacyOptOutExec.execute({
      capability: "chat.reasoning",
      input: { prompt: "cloud slot without verified key" },
    });
    expect(optOutCloudSlotBlocked.ok).toBe(false);
    expect(optOutCloudSlotBlocked.errorCode).toBe("CLOUD_AUTHORIZATION_REQUIRED");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
