import { afterAll, afterEach, expect, it, vi } from "vitest";
import { POST } from "../../app/api/copilotkit/[[...slug]]/route";

vi.hoisted(() => {
  vi.stubEnv("COPILOTKIT_TELEMETRY_DISABLED", "true");
  vi.stubEnv("WORKSPACEX_CORE_URL", "http://127.0.0.1:17420");
});
afterEach(() => { vi.unstubAllGlobals(); });
afterAll(() => { vi.unstubAllEnvs(); });

async function readStreamText(response: Response): Promise<string> {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let events = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    events += typeof value === "string" ? value : decoder.decode(value, { stream: true });
  }
  return events;
}

async function runTurn(toolReply: unknown, modelAvailable = true, withTool = true) {
  const requests: { path: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const target = new URL(url);
    const path = target.origin === "http://127.0.0.1:17420" ? target.pathname : "unexpected origin";
    requests.push({ path, body: JSON.parse(String(init.body)) });
    if (path === "/v1/mcp/invoke") return Response.json(toolReply);
    if (path === "/v1/runtime/execute") {
      if (!modelAvailable) throw new Error("offline");
      return Response.json({ ok: true, output: { text: "grounded answer" } });
    }
    return Response.json({ reply: "legacy answer" });
  });
  const response = await POST(new Request("http://localhost/api/copilotkit/agent/default/run", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer guest-local-offline" },
    body: JSON.stringify({
      threadId: crypto.randomUUID(), runId: crypto.randomUUID(), state: {}, tools: [], context: [],
      messages: [{ id: "question", role: "user", content: "Find Q4" }],
      forwardedProps: withTool
        ? { skillInvoke: { name: "wx_local_knowledge_search", arguments: { query: "Q4" } } }
        : {},
    }),
  }));
  expect(response.status).toBe(200);
  const events = await readStreamText(response);
  return { requests, events };
}

const evidence = { ok: true, egressScope: "local", result: { hits: ["Q4 plan"] } };

it("passes MCP evidence to Ollama prompt and chat messages without system privileges", async () => {
  const { requests, events } = await runTurn(evidence);
  expect(requests.map(r => r.path)).toEqual(["/v1/mcp/invoke", "/v1/runtime/execute"]);
  expect(requests[0]?.body).toMatchObject({ securityMode: "local-only", arguments: { query: "Q4" } });
  expect(requests[1]?.body).toMatchObject({
    executionMode: "local-only", cloudAuthorized: false,
    input: {
      prompt: expect.stringMatching(/Q4 plan[\s\S]*Find Q4/),
      messages: [{ role: "user", content: "Find Q4" }, { role: "user", content: expect.stringContaining("Q4 plan") }],
    },
  });
  expect(events).toContain("grounded answer");
});

it("keeps raw evidence local when inference fails", async () => {
  const { requests, events } = await runTurn(evidence, false);
  expect(requests.map(r => r.path)).toEqual(["/v1/mcp/invoke", "/v1/runtime/execute"]);
  expect(events).toContain("Q4 plan");
  expect(events).toContain("RUN_FINISHED");
});

it.each([{ ok: false, result: "invalid" }, { ok: true }, { ...evidence, egressScope: "network" }])(
  "does not generate an answer from an invalid tool result %#", async reply => {
    const { requests, events } = await runTurn(reply);
    expect(requests).toHaveLength(1);
    expect(events).toContain("MCP_INVOKE_FAILED");
  },
);

it("preserves plain chat prompt, automatic routing and legacy fallback", async () => {
  const { requests, events } = await runTurn(null, false, false);
  expect(requests.map(r => r.path)).toEqual(["/v1/runtime/execute", "/_core/models/chat"]);
  expect(requests[0]?.body).not.toHaveProperty("executionMode");
  expect(requests[0]?.body.input).toMatchObject({ prompt: "Find Q4" });
  expect(events).toContain("legacy answer");
});

it.each(["local-only", "hybrid-cn", "hybrid-flagship", "custom"] as const)(
  "enforces Preset A/B/C/D (%s) zero-silent-fallback when /v1/runtime/execute rejects or is offline",
  async (policyPreset) => {
    const requests: { path: string; body: Record<string, unknown> }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      const target = new URL(url);
      requests.push({ path: target.pathname, body: JSON.parse(String(init.body)) });
      return new Response(
        JSON.stringify({
          ok: false,
          errorCode: "SILENT_FALLBACK_FORBIDDEN",
          errorMessage: "Local runtime unavailable; silent cloud fallback is forbidden",
        }),
        { status: 403, headers: { "Content-Type": "application/json" } },
      );
    });
    const response = await POST(
      new Request("http://localhost/api/copilotkit/agent/default/run", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer guest-local-offline",
        },
        body: JSON.stringify({
          threadId: crypto.randomUUID(),
          runId: crypto.randomUUID(),
          state: {},
          tools: [],
          context: [],
          messages: [{ id: "q-preset", role: "user", content: "Summarize Q4" }],
          forwardedProps: { policyPreset },
        }),
      }),
    );
    expect(response.status).toBe(200);
    const events = await readStreamText(response);
    expect(requests.map((r) => r.path)).toEqual(["/v1/runtime/execute"]);
    expect(requests[0]?.body.cloudAuthorized).toBe(false);
    if (policyPreset === "local-only") {
      expect(requests[0]?.body.executionMode).toBe("local-only");
    }
    expect(events).toContain("RUN_ERROR");
    expect(events).toContain("SILENT_FALLBACK_FORBIDDEN");
  },
);

it("behaves identically across Browser Guest (no WORKSPACEX_CORE_URL) and Desktop/Browser Authenticated modes", async () => {
  const prevCoreUrl = process.env.WORKSPACEX_CORE_URL;
  delete process.env.WORKSPACEX_CORE_URL;
  try {
    // 1. Browser Guest mode (no WORKSPACEX_CORE_URL env) still hits local 127.0.0.1:17420 cleanly
    const browserGuestHits: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      browserGuestHits.push(String(url));
      if (String(url).endsWith("/v1/mcp/invoke")) {
        return Response.json(evidence);
      }
      return Response.json({ ok: true, output: { text: "browser guest local answer" } });
    });
    const guestResp = await POST(
      new Request("http://localhost/api/copilotkit/agent/default/run", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer guest-local-offline",
        },
        body: JSON.stringify({
          threadId: crypto.randomUUID(),
          runId: crypto.randomUUID(),
          state: {},
          tools: [],
          context: [],
          messages: [{ id: "q-bg", role: "user", content: "Find Q4" }],
          forwardedProps: {
            skillInvoke: { name: "wx_local_knowledge_search", arguments: { query: "Q4" } },
          },
        }),
      }),
    );
    expect(await readStreamText(guestResp)).toContain("browser guest local answer");
    expect(browserGuestHits).toEqual([
      "http://127.0.0.1:17420/v1/mcp/invoke",
      "http://127.0.0.1:17420/v1/runtime/execute",
    ]);

    // 2. Desktop & Browser Authenticated mode forwards real Bearer token to /copilotkit/agui even when WORKSPACEX_CORE_URL is set
    process.env.WORKSPACEX_CORE_URL = "http://127.0.0.1:17420";
    const authedCalls: { url: string; auth: string | null }[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      const hdrs = new Headers(init?.headers);
      authedCalls.push({ url: String(url), auth: hdrs.get("authorization") });
      return new Response(
        `data: ${JSON.stringify({ type: "RUN_STARTED", threadId: "t1", runId: "r1" })}\n\ndata: ${JSON.stringify({ type: "RUN_FINISHED", threadId: "t1", runId: "r1" })}\n\n`,
        { status: 200, headers: { "Content-Type": "text/event-stream" } },
      );
    });
    const authedResp = await POST(
      new Request("http://localhost/api/copilotkit/agent/default/run", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer session-jwt-user-123",
        },
        body: JSON.stringify({
          threadId: "t1",
          runId: "r1",
          state: {},
          tools: [],
          context: [],
          messages: [{ id: "q-auth", role: "user", content: "Hello cloud agent" }],
          forwardedProps: {},
        }),
      }),
    );
    expect(authedResp.status).toBe(200);
    await readStreamText(authedResp);
    expect(authedCalls).toHaveLength(1);
    expect(authedCalls[0]?.url).toContain("/copilotkit/agui");
    expect(authedCalls[0]?.auth).toBe("Bearer session-jwt-user-123");
  } finally {
    if (prevCoreUrl !== undefined) {
      process.env.WORKSPACEX_CORE_URL = prevCoreUrl;
    }
  }
});
