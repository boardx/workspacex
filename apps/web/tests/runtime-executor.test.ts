import { describe, expect, it, vi } from "vitest";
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

  it("prefers local gateway in hybrid-ai mode and falls back only when cloudAuthorized is true", async () => {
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
    expect(denied.errorCode).toBe("CLOUD_AUTHORIZATION_REQUIRED");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock
      .mockRejectedValueOnce(new Error("ECONNREFUSED"))
      .mockResolvedValueOnce(
        jsonResponse({
          model: "gpt-4o-mini",
          choices: [{ message: { role: "assistant", content: "cloud-summary" } }],
        }),
      );

    const allowed = await executor.execute({
      capability: "text.generate",
      executionMode: "hybrid-ai",
      cloudAuthorized: true,
      input: { prompt: "summarize" },
    });
    expect(allowed.ok).toBe(true);
    expect(allowed.output?.text).toBe("cloud-summary");
    expect(allowed.provenance?.actualTarget).toBe("cloud");
    expect(allowed.provenance?.fallbackTriggered).toBe(true);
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
});
