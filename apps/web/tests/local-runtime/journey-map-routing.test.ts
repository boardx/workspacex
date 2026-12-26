import { afterEach, expect, it, vi } from "vitest";
import { POST } from "../../app/api/copilotkit/[[...slug]]/route";

vi.hoisted(() => vi.stubEnv("COPILOTKIT_TELEMETRY_DISABLED", "true"));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function runTurn(prompt: string, history = "", signedIn = false) {
  const core = "http://127.0.0.1:17420";
  vi.stubEnv("WORKSPACEX_CORE_URL", core);
  vi.stubEnv("API_INTERNAL_URL", core + "/api");
  const requests: Array<{ url: string; messages: Array<{ role: string; content: string }> }> = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (String(url).includes("/edge/")) return Response.json({ items: [] });
    requests.push({ url: String(url), messages: JSON.parse(String(init.body)).messages });
    if (String(url).endsWith("/image/generate")) return Response.json({ ok: true, imageUrl: "data:image/png,example" });
    const events = ["RUN_STARTED", "RUN_FINISHED"].map((type) =>
      `data: ${JSON.stringify({ type, threadId: "thread", runId: "run" })}\n\n`);
    return new Response(events.join(""), { headers: { "Content-Type": "text/event-stream" } });
  });
  const response = await POST(new Request("http://localhost/api/copilotkit/agent/default/run", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: signedIn ? "Bearer test-session" : "Bearer guest-local-offline",
    },
    body: JSON.stringify({
      threadId: "thread", runId: "run", state: {}, tools: [], context: [],
      messages: [
        ...(history ? [{ id: "history", role: "assistant", content: history }] : []),
        { id: "q", role: "user", content: prompt },
      ],
      forwardedProps: { chatThreadId: "thread", policyPreset: "local-only" },
    }),
  }));
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let events = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    events += typeof value === "string" ? value : decoder.decode(value, { stream: true });
  }
  return { requests, events };
}

// Exercise the actual recommendation text from workspacex-core's local_api.rs.
const recommendedJourney = "请结合当前对话内容，按「用户旅程图」模板生成结构化白板画布。";

it.each([
  [recommendedJourney, "", false],
  [recommendedJourney, "", true],
  [recommendedJourney + "输出中文", "", false],
  ["把用户旅程图做成可编辑的画布，输出中文", "", true],
  ["生成用户旅程图，输出中文", "", false],
  ["用户旅程图，输出中文", "", false],
  ["请按「用户旅程图」模板输出中文", "", false],
  ["请把用户旅程图输出为表格", "", true],
  ["绘制用户旅程地图，输出为报告格式", "", false],
  ["生成用户旅程图，输出中文", "", true],
  ["根据用户画像生成用户旅程图，请输出简体中文，分五个阶段", "", false],
  ["生成用户旅程图，输出为表格，每列一个触点", "", false],
  ["根据用户画像输出用户旅程图，输出中英双语", "", false],
  ["把用户旅程图做成可编辑的画布", "", false],
  ["把用户旅程图做成可编辑的画布", "", true],
  ["先生成用户画像，再把它转成用户旅程地图，输出可编辑的白板画布", "", false],
  ["生成用户路程图画布", "", false],
  ["生成用户路程图，做成可编辑的画布", "", false],
  ["生成用户旅程图，输出五个阶段和每个触点", "", false],
  ["画用户旅程图，不要输出用户画像", "", false],
  ["绘制从注册到付费的用户旅程图", "", true],
  ["生成用户路程图画布", "", true],
  ["基于上文生成路程图", "用户画像为中学教师", false],
  ["基于用户画像生成用户旅程图", "", false],
  ["生成用户旅程地图，做成可编辑的画布", "", false],
  ["根据公交出行用户画像绘制用户旅程地图", "", true],
  ["把用户画像转成用户路程图画布", "", false],
  ["完善上面的旅程图，补充每个阶段的触点", "模板: journey-map", false],
] as const)("routes %s to the editable template (context %s, signed in %s)", async (prompt, history, signedIn) => {
  const { requests, events } = await runTurn(prompt, history, signedIn);
  expect(requests).toHaveLength(1);
  expect(requests[0]?.url).toMatch(signedIn ? /\/api\/copilotkit$/ : /\/chat\/stream$/);
  expect(requests[0]?.messages.at(-1)?.content).toBe(prompt);
  const hint = requests[0]?.messages.find((m) => m.role === "system")?.content;
  expect(hint).toContain("模板: journey-map");
  expect(hint).toContain("阶段5:");
  expect(hint).toContain("## 行为 · 阶段1");
  expect(hint).toContain("## 机会 · 阶段5");
  if (!signedIn) expect(events).toContain("wx_canvas_update");
  expect(events).not.toContain("image-generate");
});

it.each(["生成路程图", "生成路程图，输出中文"])("asks before choosing a canvas or an image for %s", async prompt => {
  const { events, requests } = await runTurn(prompt);
  expect(requests).toEqual([]);
  expect(events).toContain("用户旅程图画布");
  expect(events).toContain("地理路线图");
  expect(events).not.toContain("TOOL_CALL_START");
});

it.each([
  ["基于用户旅程图生成用户画像", "persona"],
  ["生成用户画像，参考用户旅程图", "persona"],
  ["基于用户旅程图输出用户画像，输出中文", "persona"],
  ["先生成用户旅程图，再输出同理心地图", "empathy-map"],
  ["参考用户旅程图，按「用户画像」模板生成结构化白板画布。", "persona"],
  ["先生成用户旅程图，再把它改成用户画像画布", "persona"],
  ["根据用户旅程图生成用户画像，再做成可编辑的画布", "persona"],
  ["把用户路程图画布改成同理心地图", "empathy-map"],
  ["以用户旅程地图为基础绘制商业模式画布", "bmc"],
])("uses the requested template when a journey map is the source: %s", async (prompt, template) => {
  const { requests } = await runTurn(prompt);
  const hint = requests[0]?.messages.find(m => m.role === "system")?.content;
  expect(hint).toContain("模板: " + template);
  expect(hint).not.toContain("模板: journey-map");
});

it("does not inject a journey-map instruction into a signed-in request for a persona", async () => {
  const { requests } = await runTurn("根据用户旅程图生成用户画像", "", true);
  expect(requests[0]?.messages.some(m => m.content.includes("模板: journey-map"))).toBe(false);
});

it.each([
  "生成北京到上海的自驾路线图",
  "根据用户画像绘制北京到上海的路线图",
  "生成上海至杭州路线图",
  "画一张地理路线图，参考用户画像",
  "根据用户旅程图生成一张海报",
  "生成用户旅程的地理路线图",
  "参考用户旅程图生成北京到上海的自驾路线图",
  "先做用户旅程图，再画北京到上海的自驾路线图",
  "先做用户旅程图，再输出北京到上海的自驾路线图，输出中文",
  "根据用户画像画一张北京到上海的地理路线图",
])("keeps geographic requests in the image skill: %s", async prompt => {
  const { requests, events } = await runTurn(prompt, "刚刚做好了用户画像");
  expect(requests).toHaveLength(1);
  expect(requests[0]?.url).toMatch(/\/image\/generate$/);
  expect(events).not.toContain("wx_canvas_update");
});
