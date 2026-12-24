import { afterEach, expect, it, vi } from "vitest";
import { POST } from "../../app/api/copilotkit/[[...slug]]/route";

vi.hoisted(() => vi.stubEnv("COPILOTKIT_TELEMETRY_DISABLED", "true"));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const question = "  比较这两种方案   ";
const core = "http://127.0.0.1:17420";

async function sendTurn(mode: "local" | "guest" | "cloud" | "mcp" | "file", recall = false) {
  vi.stubEnv("WORKSPACEX_CORE_URL", mode === "cloud" ? "" : core);
  vi.stubEnv("API_INTERNAL_URL", mode === "cloud" ? "https://api.example.test" : core + "/api");
  const guest = mode === "guest" || mode === "file" || mode === "mcp";
  const requests: Array<{ url: string; body: {
    messages: Array<{ content: string }>;
    forwardedProps: Record<string, unknown>;
  } }> = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (String(url).endsWith("/v1/mcp/invoke")) {
      return Response.json({ ok: true, egressScope: "local", result: { hits: ["预算 1200 元"] } });
    }
    if (String(url).endsWith("/edge/ingest")) return Response.json({ ok: true });
    if (String(url).endsWith("/edge/recall")) {
      return Response.json({ items: recall ? [{ statement: "优先考虑预算" }] : [] });
    }
    requests.push({ url: String(url), body: JSON.parse(String(init.body)) });
    const events = ["RUN_STARTED", "RUN_FINISHED"].map((type) =>
      `data: ${JSON.stringify({ type, threadId: "thread", runId: "run" })}\n\n`);
    return new Response(events.join(""), { headers: { "Content-Type": "text/event-stream" } });
  });
  const response = await POST(new Request("http://localhost/api/copilotkit/agent/default/run", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: guest ? "Bearer guest-local-offline" : "Bearer test-session",
    },
    body: JSON.stringify({
      threadId: "thread", runId: "run", state: {}, tools: [], context: [],
      messages: [
        { id: "u1", role: "user", content: "上一个问题" },
        { id: "a1", role: "assistant", content: "上一个回答" },
        { id: "u2", role: "user", content: mode === "file" ? "" : question },
      ],
      forwardedProps: {
        chatThreadId: "thread",
        policyPreset: mode === "cloud" ? "hybrid-cn" : "local-only",
        ...(mode === "mcp" && { skillInvoke: { name: "wx_local_knowledge_search" } }),
        ...((mode === "guest" || mode === "file") && {
          attachments: [{ id: "local_file_1", filename: "预算.txt", extractedText: "预算 1200 元" }],
        }),
      },
    }),
  }));
  expect(response.status).toBe(200);
  const reader = response.body!.getReader();
  while (!(await reader.read()).done) { /* consume the stream */ }
  expect(requests.map((r) => r.url)).toHaveLength(1);
  return requests[0]!;
}

it("keeps signed-in recall in the model prompt and sends the original last user turn for persistence", async () => {
  const { url, body } = await sendTurn("local", true);
  expect(url).toBe(core + "/api/copilotkit");
  expect(body.messages.at(-1)?.content).toContain("优先考虑预算");
  expect(body.forwardedProps).toMatchObject({ chatThreadId: "thread", localOriginalUserText: question });
});

it.each(["guest", "file", "mcp"] as const)("keeps %s evidence separate from guest chat history", async (mode) => {
  const { url, body } = await sendTurn(mode);
  expect(url).toBe(core + "/_core/models/chat/stream");
  expect(body.messages.at(-1)?.content).toContain("预算 1200 元");
  expect(body.messages[0]?.content).toBe("上一个问题");
  expect(body.forwardedProps.localOriginalUserText).toBe(mode === "file" ? "" : question);
});

it.each(["local", "cloud"] as const)("does not duplicate ordinary %s turns", async (mode) => {
  const { body } = await sendTurn(mode);
  expect(body.messages.at(-1)?.content).toBe(question);
  expect(body.forwardedProps).not.toHaveProperty("localOriginalUserText");
});
