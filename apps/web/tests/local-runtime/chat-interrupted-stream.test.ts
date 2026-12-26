import { afterEach, expect, it, vi } from "vitest";
import { POST } from "../../app/api/copilotkit/[[...slug]]/route";
import { describeCopilotkitV2RunError } from "../../lib/copilotkit-v2-error-copy";

vi.hoisted(() => vi.stubEnv("COPILOTKIT_TELEMETRY_DISABLED", "true"));
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it.each([
  ["", "LOCAL_STREAM_INTERRUPTED"],
  ['data: {"type":"RUN_FINI', "LOCAL_STREAM_INTERRUPTED"],
  ['data: {"type":"RUN_ERROR","code":"LOCAL_CHAT_OUTPUT_LIMIT","message":"limit"}', "LOCAL_CHAT_OUTPUT_LIMIT"],
] as const)("does not mark incomplete guest replies as finished (tail %s)", async (tail, code) => {
  vi.stubEnv("WORKSPACEX_CORE_URL", "http://127.0.0.1:17420");
  const frames = [
    { type: "TEXT_MESSAGE_START", messageId: "answer", role: "assistant" },
    { type: "TEXT_MESSAGE_CONTENT", messageId: "answer", delta: "部分回答" },
    ...(tail ? [{ type: "TEXT_MESSAGE_END", messageId: "answer" }] : []),
  ];
  const fetch = vi.fn(async (url: string) => {
    if (!String(url).endsWith("/_core/models/chat/stream")) return Response.json({});
    return new Response(
      frames.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("") + tail,
      { headers: { "Content-Type": "text/event-stream" } },
    );
  });
  vi.stubGlobal("fetch", fetch);
  const response = await POST(new Request("http://localhost/api/copilotkit/agent/default/run", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer guest-local-offline" },
    body: JSON.stringify({
      threadId: "thread", runId: "run", state: {}, tools: [], context: [],
      messages: [{ id: "q", role: "user", content: "上次的回答呢？" }],
      forwardedProps: { chatThreadId: "thread", policyPreset: "local-only" },
    }),
  }));
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let data = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    data += typeof value === "string" ? value : decoder.decode(value, { stream: true });
  }
  expect(fetch.mock.calls.filter(([url]) => String(url).includes("/_core/models/"))).toHaveLength(1);
  expect(data).toContain("部分回答");
  expect(data.match(/TEXT_MESSAGE_END/g)).toHaveLength(1);
  expect(data).toContain(code);
  expect(data.match(/RUN_ERROR/g)).toHaveLength(1);
  expect(data).not.toContain("RUN_FINISHED");
  expect(describeCopilotkitV2RunError(code)).toContain("继续");
  expect(describeCopilotkitV2RunError(code, null, "en")).toContain("continue");
});
