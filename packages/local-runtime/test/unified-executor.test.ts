import { describe, expect, it, vi } from "vitest";
import {
  UnifiedRuntimeExecutor,
  createDefaultPolicyForPreset,
  evaluateExecutionPolicy,
  type ModelPolicyPreset,
} from "../src/unified-executor";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("UnifiedRuntimeExecutor", () => {
  it("never uploads data to cloud in local-only mode even if cloudAuthorized is true", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const executor = new UnifiedRuntimeExecutor({
      clientKind: "browser",
      cloudEndpoint: "https://cloud.example.com",
      fetchImpl: fetchMock,
    });

    const res = await executor.execute({
      capability: "text.generate",
      executionMode: "local-only",
      cloudAuthorized: true,
      input: { prompt: "private note" },
    });

    expect(res.ok).toBe(false);
    expect(res.errorCode).toBe("LOCAL_ONLY_CLOUD_BLOCKED");
    expect(res.provenance?.actualTarget).toBe("local");
    expect(res.provenance?.fallbackTriggered).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("delegates desktop execution to local Rust gateway /v1/runtime/execute", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      expect(String(url)).toBe("http://127.0.0.1:41234/v1/runtime/execute");
      const sent = JSON.parse(String(init?.body)) as Record<string, unknown>;
      expect(sent.executionMode).toBe("local-only");
      expect(sent.cloudEndpoint).toBeUndefined();
      return jsonResponse({
        ok: true,
        capability: "text.generate",
        output: { text: "from-rust-gateway" },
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
      clientKind: "desktop",
      localGatewayUrl: "http://127.0.0.1:41234",
      cloudEndpoint: "https://cloud.example.com",
      fetchImpl: fetchMock,
    });

    const res = await executor.execute({
      capability: "text.generate",
      executionMode: "local-only",
      input: { prompt: "hello" },
    });

    expect(res.ok).toBe(true);
    expect(res.output?.text).toBe("from-rust-gateway");
    expect(res.provenance?.actualTarget).toBe("local");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("enforces zero silent cloud fallback by default across policy-free and Presets A/B/C/D even when cloudAuthorized is true", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const defaultExecutor = new UnifiedRuntimeExecutor({
      clientKind: "browser",
      cloudEndpoint: "https://cloud.example.com",
      fetchImpl: fetchMock,
    });

    const policyFreeSilent = await defaultExecutor.execute({
      capability: "text.generate",
      executionMode: "hybrid-ai",
      cloudAuthorized: true,
      input: { prompt: "hello" },
    });
    expect(policyFreeSilent.ok).toBe(false);
    expect(policyFreeSilent.errorCode).toBe("LOCAL_ONLY_SILENT_FALLBACK_FORBIDDEN");
    expect(fetchMock).not.toHaveBeenCalled();

    const presets: readonly ModelPolicyPreset[] = ["local-only", "hybrid-cn", "hybrid-flagship", "custom"];
    for (const preset of presets) {
      const policy = createDefaultPolicyForPreset(preset);
      const presetExecutor = new UnifiedRuntimeExecutor({
        clientKind: "browser",
        cloudEndpoint: "https://cloud.example.com",
        policy,
        fetchImpl: fetchMock,
      });
      const res = await presetExecutor.execute({
        capability: "text.generate",
        executionMode: "hybrid-ai",
        cloudAuthorized: true,
        input: { prompt: "unconsented hybrid turn" },
      });
      expect(res.ok).toBe(false);
      expect(res.errorCode).toBe(
        preset === "local-only" ? "LOCAL_ONLY_SILENT_FALLBACK_FORBIDDEN" : "SILENT_FALLBACK_FORBIDDEN",
      );
      expect(res.auditFlags?.silentFallbackUsed).toBe(false);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("requires explicit cloudAuthorized in legacy opt-out hybrid-ai adapter mode when local is unavailable", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const executor = new UnifiedRuntimeExecutor({
      clientKind: "browser",
      cloudEndpoint: "https://cloud.example.com",
      strictZeroSilentFallback: false,
      fetchImpl: fetchMock,
    });

    const blocked = await executor.execute({
      capability: "text.generate",
      executionMode: "hybrid-ai",
      cloudAuthorized: false,
      input: { prompt: "hello" },
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.errorCode).toBe("CLOUD_AUTHORIZATION_REQUIRED");
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        model: "gpt-4o-mini",
        choices: [{ message: { role: "assistant", content: "cloud-ok" } }],
      }),
    );

    const allowed = await executor.execute({
      capability: "text.generate",
      executionMode: "hybrid-ai",
      cloudAuthorized: true,
      input: { prompt: "hello" },
    });
    expect(allowed.ok).toBe(true);
    expect(allowed.output?.text).toBe("cloud-ok");
    expect(allowed.provenance?.actualTarget).toBe("cloud");
    expect(allowed.provenance?.fallbackTriggered).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("routes private-ai directly to configured private org endpoint", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      expect(String(url)).toBe("https://private.org.internal/v1/chat/completions");
      return jsonResponse({
        model: "org-llm",
        choices: [{ message: { role: "assistant", content: "private-ok" } }],
      });
    });

    const executor = new UnifiedRuntimeExecutor({
      clientKind: "browser",
      privateAiEndpoint: "https://private.org.internal",
      fetchImpl: fetchMock,
    });

    const res = await executor.execute({
      capability: "text.generate",
      executionMode: "private-ai",
      input: { prompt: "internal memo" },
    });
    expect(res.ok).toBe(true);
    expect(res.output?.text).toBe("private-ok");
    expect(res.provenance?.actualTarget).toBe("private");
    expect(res.provenance?.backend).toBe("private-ai");
  });

  it("policy evaluator matches strict zero-egress contract", () => {
    expect(evaluateExecutionPolicy("local-only", true, true).allowCloudEgress).toBe(false);
    expect(evaluateExecutionPolicy("hybrid-ai", true, true).fallbackTarget).toBe("cloud");
    expect(evaluateExecutionPolicy("cloud-only", false, true).allowed).toBe(false);
  });
});
