import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createGuestThread,
  deleteGuestThread,
  encodePcm16Wav16k,
  fetchLocalMcpTools,
  getGuestThread,
  getGuestThreadRecord,
  GUEST_CHAT_THREADS_STORAGE_KEY,
  hydrateGuestThreadDetailFromCore,
  hydrateGuestThreadsFromCore,
  invokeLocalMcpTool,
  isGuestLocalSession,
  listGuestThreads,
  renameGuestThread,
  setGuestThreadPinned,
  speakWithDigitalHuman,
  stripThinkTags,
  summarizeAndApplyGuestThreadTitle,
  syncGuestThreadMessages,
  transcribeLocalAudioWav,
} from "../../lib/guest-chat-store";
import { POST as copilotkitPost } from "../../app/api/copilotkit/[[...slug]]/route";

function createStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    removeItem: (key: string) => {
      map.delete(key);
    },
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe("Guest Chat Store, Local Skills, Voice STT/TTS & AG-UI Route (M5)", () => {
  const originalEnv = process.env.WORKSPACEX_CORE_URL;

  afterEach(() => {
    vi.unstubAllEnvs();
    if (originalEnv === undefined) delete process.env.WORKSPACEX_CORE_URL;
    else process.env.WORKSPACEX_CORE_URL = originalEnv;
    vi.restoreAllMocks();
  });

  it("keeps user-authored workshop text but never imports internal AIDT turns from Core", async () => {
    const storage = createStorage();
    const title = "当前环节：整理访谈";
    const { threadId } = createGuestThread(title, storage);
    syncGuestThreadMessages(threadId, [{ id: "m1", role: "user", content: title }], storage);
    const cards = [
      { id: "aidt-internal", title: "Draft interview questions", status: "done" },
      { id: threadId, title, status: "done" },
    ];
    await hydrateGuestThreadsFromCore({
      storage, force: true, fetchImpl: async () => Response.json({ groups: [{ cards }] }),
    });
    expect(getGuestThreadRecord(threadId, storage)?.messages).toHaveLength(1);
    expect(getGuestThreadRecord("aidt-internal", storage)).toBeNull();
    expect(listGuestThreads("访谈", storage).groups[0]?.cards.map(c => c.id)).toEqual([threadId]);
  });

  it("excludes reserved workshop ids even before Core is available", async () => {
    const storage = createStorage();
    const id = "aidt-internal";
    const fetchImpl = vi.fn();
    syncGuestThreadMessages(id, [{ id: "m", role: "user", content: "Draft a guide" }], storage);
    expect(storage.length).toBe(0);
    storage.setItem(GUEST_CHAT_THREADS_STORAGE_KEY, JSON.stringify([{ id, title: "Draft a guide", messages: [] }]));
    expect(listGuestThreads(null, storage).groups).toEqual([]);
    expect(getGuestThreadRecord(id, storage)).toBeNull();
    expect(await hydrateGuestThreadDetailFromCore(id, { storage, fetchImpl })).toBeNull();
    expect(await summarizeAndApplyGuestThreadTitle(id, [
      { role: "user", content: "Draft a guide" }, { role: "assistant", content: "Guide" },
    ], { storage, fetchImpl })).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("ignores snapshots without a user request, including over an existing conversation", () => {
    const storage = createStorage();
    const id = "copilotkit-v2-draft";
    const snapshots = [
      [],
      [{ id: "s1", role: "system", content: "Instructions" }],
      [{ id: "a1", role: "assistant", content: "有什么可以帮你？" }],
      [{ id: "u1", role: "user", content: "  \n\t" }],
      [{ id: "u2", role: "user", content: [{ type: "text", text: "　" }] }],
    ];
    for (const snapshot of snapshots) syncGuestThreadMessages(id, snapshot, storage);
    expect(storage.getItem(GUEST_CHAT_THREADS_STORAGE_KEY)).toBeNull();

    const { threadId } = createGuestThread("原有标题", storage);
    syncGuestThreadMessages(threadId, [{ id: "m1", role: "user", content: "原有消息" }], storage);
    const before = storage.getItem(GUEST_CHAT_THREADS_STORAGE_KEY);
    for (const snapshot of snapshots) syncGuestThreadMessages(threadId, snapshot, storage);
    expect(storage.getItem(GUEST_CHAT_THREADS_STORAGE_KEY)).toBe(before);
  });

  it("creates one thread on the first request and keeps its id through follow-ups and Core hydration", async () => {
    const storage = createStorage();
    const id = "copilotkit-v2-69c20789-937e-46ff-a850-a0e4cec129df";
    const first = { id: "u1", role: "user", content: [{ type: "text", text: "请总结附件" }] };
    syncGuestThreadMessages(id, [first], storage);
    expect(getGuestThreadRecord(id, storage)).toMatchObject({ title: "请总结附件", status: "done" });
    const messages = [first, { id: "a1", role: "assistant", content: "摘要" }, { id: "u2", role: "user", content: "再精简一点" }];
    syncGuestThreadMessages(id, messages, storage);
    syncGuestThreadMessages(id, messages, storage);
    await hydrateGuestThreadsFromCore({
      storage, force: true,
      fetchImpl: async () => Response.json({ groups: [{ cards: [{ id, title: "请总结附件", status: "done" }] }] }),
    });
    expect(listGuestThreads(null, storage).groups[0]?.cards.map(card => card.id)).toEqual([id]);
    expect(getGuestThreadRecord(id, storage)?.messages.map(message => message.id)).toEqual(["u1", "a1", "u2"]);
  });

  it("manages local guest threads in Storage without NestJS calls", () => {
    expect(isGuestLocalSession("guest-local-offline")).toBe(true);
    expect(isGuestLocalSession("real-jwt")).toBe(false);

    const storage = createStorage();
    const { threadId } = createGuestThread("离线探索", storage);
    expect(threadId.startsWith("local-thr-")).toBe(true);

    syncGuestThreadMessages(
      threadId,
      [
        { id: "m1", role: "user", content: "总结今天的任务" },
        { id: "m2", role: "assistant", content: "已完成整理。" },
      ],
      storage,
    );

    const listed = listGuestThreads(null, storage);
    expect(listed.groups[0]?.cards).toHaveLength(1);
    expect(listed.groups[0]?.cards[0]?.id).toBe(threadId);

    renameGuestThread(threadId, "项目复盘", storage);
    setGuestThreadPinned(threadId, true, storage);
    const detail = getGuestThread(threadId, storage);
    const rec = getGuestThreadRecord(threadId, storage);
    expect(rec?.title).toBe("项目复盘");
    expect(detail?.messages).toHaveLength(2);

    deleteGuestThread(threadId, storage);
    expect(listGuestThreads(null, storage).groups).toHaveLength(0);
  });

  it("encodes 16kHz mono PCM16 WAV and invokes /_core/audio/transcribe + /_core/audio/tts + /v1/mcp/*", async () => {
    const samples = new Float32Array(4800);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.sin(i * 0.05) * 0.5;
    const wav = encodePcm16Wav16k(samples, 48_000);
    expect(wav.type).toBe("audio/wav");
    const headerBuf = await wav.arrayBuffer();
    const view = new DataView(headerBuf);
    // Verify RIFF/WAVE & 16000 Hz sample rate
    expect(String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3))).toBe("RIFF");
    expect(view.getUint32(24, true)).toBe(16_000);

    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      const urlStr = String(url);
      if (urlStr.endsWith("/_core/audio/transcribe")) {
        expect(init?.method).toBe("POST");
        return new Response(
          JSON.stringify({ ok: true, engine: "sensevoice-small-int8", text: "你好 WorkSpaceX" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (urlStr.endsWith("/_core/audio/tts")) {
        const body = JSON.parse(String(init?.body)) as { text?: string; speaker?: string };
        expect(body.text).toBe("欢迎使用");
        expect(body.speaker).toBe("vivian");
        return new Response(
          JSON.stringify({ ok: true, audioBase64: "AAAA", mimeType: "audio/wav" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (urlStr.endsWith("/v1/mcp/tools")) {
        return new Response(
          JSON.stringify({ tools: [{ name: "workspace_notes", description: "Read local notes", egressScope: "local" }] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (urlStr.endsWith("/v1/mcp/invoke")) {
        const body = JSON.parse(String(init?.body)) as { toolName?: string; arguments?: unknown };
        expect(body.toolName).toBe("workspace_notes");
        return new Response(
          JSON.stringify({ ok: true, result: { summary: "3 notes found" } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      throw new Error(`Unexpected URL ${urlStr}`);
    });

    const stt = await transcribeLocalAudioWav(wav, { fetchImpl: fetchMock });
    expect(stt).toEqual({ ok: true, text: "你好 WorkSpaceX", engine: "sensevoice-small-int8" });

    const tts = await speakWithDigitalHuman("<think>hidden</think>欢迎使用", { fetchImpl: fetchMock });
    expect(tts.ok).toBe(true);
    expect(tts.engine).toBe("qwen3-tts");
    expect(tts.audioDataUrl).toBe("data:audio/wav;base64,AAAA");

    const tools = await fetchLocalMcpTools({ fetchImpl: fetchMock });
    expect(tools).toHaveLength(1);
    const invoked = await invokeLocalMcpTool("workspace_notes", { query: "test" }, { fetchImpl: fetchMock });
    expect(invoked.ok).toBe(true);
    expect(stripThinkTags("<think>internal reasoning</think>\n真实回答")).toBe("真实回答");
  });

  it.each(["", "Bearer guest-local-offline", "Bearer local-token"])("rejects stale desktop agent calls before local model access (%s)", async authorization => {
    vi.stubEnv("WORKSPACEX_EDITION", "local");
    vi.stubEnv("WORKSPACEX_ISOLATED_MODE", "0");
    vi.stubEnv("WORKSPACEX_CORE_URL", "http://127.0.0.1:17420");
    const response = await copilotkitPost(new Request("http://localhost/api/copilotkit/agent/default/run", {
      method: "POST", headers: authorization ? { authorization } : {},
    }));
    expect(response.status).toBe(401);
  });

  it("streams AG-UI SSE events in isolated preview and strips <think>", async () => {
    vi.stubEnv("WORKSPACEX_EDITION", "local");
    vi.stubEnv("WORKSPACEX_ISOLATED_MODE", "1");
    process.env.WORKSPACEX_CORE_URL = "http://127.0.0.1:17420";

    const coreFetchMock = vi.fn<typeof fetch>(async (url, init) => {
      const urlStr = String(url);
      if (urlStr === "http://127.0.0.1:17420/v1/mcp/tools") {
        return new Response(
          JSON.stringify({ tools: [{ name: "notes_search", canonicalName: "notes_search" }] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (urlStr === "http://127.0.0.1:17420/v1/mcp/invoke") {
        const body = JSON.parse(String(init?.body)) as { toolName?: string };
        expect(body.toolName).toBe("notes_search");
        return new Response(
          JSON.stringify({ ok: true, result: { hits: ["Q4 Plan"] } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (urlStr === "http://127.0.0.1:17420/v1/runtime/execute") {
        const body = JSON.parse(String(init?.body)) as { input?: { think?: boolean } };
        expect(body.input?.think).toBe(false);
        return new Response(
          JSON.stringify({
            ok: true,
            capability: "text.generate",
            output: { text: "<think>step 1</think>已找到 Q4 Plan 笔记。" },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      throw new Error(`Unexpected fetch: ${urlStr}`);
    });
    vi.stubGlobal("fetch", coreFetchMock);

    const request = new Request("http://localhost:3000/api/copilotkit/agent/default/run", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer guest-local-offline",
      },
      body: JSON.stringify({
        threadId: "local-thr-1",
        runId: "run-guest-1",
        state: {},
        messages: [{ id: "u1", role: "user", content: "/skill notes_search Q4" }],
        tools: [],
        context: [],
        forwardedProps: { chatThreadId: "local-thr-1" },
      }),
    });

    const response = await copilotkitPost(request);
    expect(response.status).toBe(200);
    const reader = response.body?.getReader();
    expect(reader).toBeTruthy();
    const decoder = new TextDecoder();
    let sseText = "";
    while (reader) {
      const { value, done } = await reader.read();
      if (done) break;
      sseText += typeof value === "string" ? value : decoder.decode(value, { stream: true });
    }
    expect(sseText).toContain("RUN_STARTED");
    expect(sseText).toContain("TOOL_CALL_START");
    expect(sseText).toContain("TOOL_CALL_RESULT");
    expect(sseText).toContain("TEXT_MESSAGE_CONTENT");
    expect(sseText).toContain("已找到 Q4 Plan 笔记。");
    expect(sseText).not.toContain("<think>");
    expect(sseText).toContain("RUN_FINISHED");
  });
});
