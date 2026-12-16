import { describe, expect, it, vi } from "vitest";
import { createDefaultPolicyForPreset } from "@repo/contracts/runtime-execution";
import { createWebRuntimeExecutor } from "../lib/runtime-executor";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("WebRuntimeExecutor", () => {
  it("blocks cloud egress in local-only mode even when cloudAuthorized is true", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const executor = createWebRuntimeExecutor({
      cloudEndpoint: "https://api.workspacex.cn",
      fetchImpl: fetchMock,
    });

    const res = await executor.execute({
      capability: "text.generate",
      executionMode: "local-only",
      cloudAuthorized: true,
      input: { prompt: "confidential draft" },
    });

    expect(res.ok).toBe(false);
    expect(res.errorCode).toBe("LOCAL_ONLY_CLOUD_BLOCKED");
    expect(res.provenance?.actualTarget).toBe("local");
    expect(res.provenance?.fallbackTriggered).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("blocks silent cloud fallback in hybrid-ai when local gateway fails and allows only explicit user cloud selection", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    fetchMock.mockRejectedValueOnce(new Error("ECONNREFUSED"));

    const executor = createWebRuntimeExecutor({
      localGatewayUrl: "http://127.0.0.1:41234",
      cloudEndpoint: "https://api.workspacex.cn",
      fetchImpl: fetchMock,
    });

    const denied = await executor.execute({
      capability: "text.generate",
      executionMode: "hybrid-ai",
      cloudAuthorized: false,
      input: { prompt: "summarize" },
    });
    expect(denied.ok).toBe(false);
    expect(denied.errorCode).toBe("LOCAL_ONLY_SILENT_FALLBACK_FORBIDDEN");
    expect(denied.provenance?.fallbackTriggered).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        model: "gpt-4o-mini",
        choices: [{ message: { role: "assistant", content: "cloud-summary" } }],
      }),
    );

    const allowed = await executor.execute({
      capability: "text.generate",
      executionMode: "hybrid-ai",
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
      input: { prompt: "summarize" },
    });
    expect(allowed.ok).toBe(true);
    expect(allowed.output?.text).toBe("cloud-summary");
    expect(allowed.provenance?.actualTarget).toBe("cloud");
    expect(allowed.provenance?.fallbackTriggered).toBe(false);
  });

  it("executes cloud-only directly when authorized and configured", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      expect(String(url)).toBe("https://api.workspacex.cn/v1/embeddings");
      return jsonResponse({
        data: [{ embedding: [0.5, 0.25] }],
      });
    });

    const executor = createWebRuntimeExecutor({
      cloudEndpoint: "https://api.workspacex.cn",
      fetchImpl: fetchMock,
    });

    const res = await executor.execute({
      capability: "embedding.encode",
      executionMode: "cloud-only",
      cloudAuthorized: true,
      input: { text: "hello vector" },
    });

    expect(res.ok).toBe(true);
    expect(res.output?.embedding).toEqual([0.5, 0.25]);
    expect(res.provenance?.actualTarget).toBe("cloud");
    expect(res.provenance?.fallbackTriggered).toBe(false);
  });

  it("enforces privacy lock and monthly budget auto-downgrade when policy is attached", async () => {
    const base = createDefaultPolicyForPreset("hybrid-flagship");
    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      expect(String(url)).toBe("http://127.0.0.1:17420/v1/runtime/execute");
      const sent = JSON.parse(String(init?.body)) as Record<string, unknown>;
      expect(sent.executionMode).toBe("local-only");
      return jsonResponse({
        ok: true,
        capability: "text.structure",
        output: { text: "local-safe" },
        provenance: {
          timestamp: "1734114000",
          executionMode: "local-only",
          actualTarget: "local",
          fallbackTriggered: false,
          cloudAuthorized: false,
          modelId: "qwen3.5:9b",
          modelVersion: "2.0",
          backend: "ollama",
        },
        latencyMs: 9,
      });
    });

    const executor = createWebRuntimeExecutor({
      localGatewayUrl: "http://127.0.0.1:17420",
      cloudEndpoint: "https://api.workspacex.cn",
      policy: base,
      fetchImpl: fetchMock,
    });

    const locked = await executor.execute({
      capability: "text.structure",
      hasLocalAttachment: true,
      input: { prompt: "secret attachment" },
    });
    expect(locked.ok).toBe(true);
    expect(locked.provenance?.privacyLocked).toBe(true);
    expect(locked.provenance?.actualTarget).toBe("local");

    executor.setPolicy({
      ...base,
      budget: { ...base.budget, limitTokens: 500, usedTokens: 500, autoDowngradeToLocal: true },
    });
    const downgraded = await executor.execute({
      capability: "chat.reasoning",
      input: { prompt: "reason locally" },
    });
    expect(downgraded.ok).toBe(true);
    expect(downgraded.provenance?.budgetDowngraded).toBe(true);
    expect(downgraded.provenance?.costTier).toBe("free");
  });
});
