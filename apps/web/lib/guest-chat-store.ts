"use client";

import type {
  GetThreadOut,
  ListPersonalThreadsOut,
  ThreadCard,
} from "@/lib/live-chat";

export const GUEST_CHAT_THREADS_STORAGE_KEY = "wsx.guestChatThreads.v1";
const GUEST_THREAD_CAPABILITY_FLAGS = ["thread.mutate", "composer.send"] as const;

export interface GuestChatMessage {
  readonly id: string;
  readonly role: "user" | "assistant";
  readonly content: string;
  readonly createdAt: string;
}

export interface GuestChatThreadRecord {
  readonly id: string;
  readonly title: string;
  readonly pinned: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly messages: readonly GuestChatMessage[];
  readonly status?: "done" | "not-started";
  readonly subtitle?: string;
}

export interface GuestMcpTool {
  readonly name: string;
  readonly description: string;
  readonly egressScope?: "local" | "network";
  readonly inputSchema?: Record<string, unknown>;
}

export function isGuestLocalSession(bearer?: string | null): boolean {
  return bearer === "guest-local-offline";
}

export function stripThinkTags(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
}

// Workshop correlation ids are reserved by Core. Never classify a user's
// conversation by its title, even when it quotes a workshop instruction.
function isWorkshopRequest(id: string): boolean {
  return id.startsWith("aidt-");
}

function readRecords(storage?: Storage): GuestChatThreadRecord[] {
  const store =
    storage ??
    (typeof window !== "undefined" ? window.localStorage : null);
  if (!store) return [];
  try {
    const raw = store.getItem(GUEST_CHAT_THREADS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as GuestChatThreadRecord[]) : [];
  } catch {
    return [];
  }
}

function writeRecords(records: readonly GuestChatThreadRecord[], storage?: Storage): void {
  const store =
    storage ??
    (typeof window !== "undefined" ? window.localStorage : null);
  if (!store) return;
  try {
    store.setItem(GUEST_CHAT_THREADS_STORAGE_KEY, JSON.stringify(records));
  } catch {
    /* ignore quota errors */
  }
}

function toThreadCard(record: GuestChatThreadRecord): ThreadCard {
  const lastMsg = record.messages[record.messages.length - 1];
  return {
    id: record.id,
    title: record.title,
    subtitle: lastMsg ? lastMsg.content.slice(0, 80) : (record.subtitle ?? ""),
    badges: [],
    status: record.messages.length > 0 || record.status === "done" ? "done" : "not-started",
    artifactCount: 0,
    lastActivityAt: record.updatedAt,
    visibilityScope: "private",
    pinned: Boolean(record.pinned),
  };
}

export function listGuestThreads(
  q?: string | null,
  storage?: Storage,
): ListPersonalThreadsOut {
  const query = q?.trim().toLowerCase() ?? "";
  const all = readRecords(storage)
    .filter(rec => !isWorkshopRequest(rec.id))
    .filter((rec) =>
      query === ""
        ? true
        : rec.title.toLowerCase().includes(query) ||
          rec.messages.some((m) => m.content.toLowerCase().includes(query)),
    )
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  const cards = all.map(toThreadCard);
  return {
    groups: cards.length > 0 ? [{ label: "今天", cards }] : [],
    nextCursor: null,
    capabilities: [...GUEST_THREAD_CAPABILITY_FLAGS],
  } as unknown as ListPersonalThreadsOut;
}

export function getGuestThreadRecord(
  threadId: string,
  storage?: Storage,
): GuestChatThreadRecord | null {
  if (isWorkshopRequest(threadId)) return null;
  return readRecords(storage).find((r) => r.id === threadId) ?? null;
}

export function getGuestThread(
  threadId: string,
  storage?: Storage,
): GetThreadOut | null {
  const record = getGuestThreadRecord(threadId, storage);
  if (!record) return null;
  return {
    thread: {
      id: record.id,
      title: record.title,
      archived: false,
      visibilityScope: "private",
      projectId: null,
      groupId: null,
      phase: "research",
      lastActivityAt: record.updatedAt,
      createdBy: "guest-local-user",
      version: 1,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    },
    messages: record.messages.map((m) => ({
      id: m.id,
      threadId: record.id,
      authorKind: m.role === "user" ? "human" : "agent",
      authorId: m.role === "user" ? "guest-local-user" : "local-assistant",
      agentId: m.role === "user" ? null : "local-assistant",
      text: m.content,
      badges: [],
      skill: null,
      thinkingSummary: null,
      citations: [],
      toolCallSummary: null,
      card: null,
      createdAt: m.createdAt,
      agentRunId: null,
      clientMessageId: m.id,
      rateable: false,
    })),
    capabilities: [...GUEST_THREAD_CAPABILITY_FLAGS].reverse(),
  } as unknown as GetThreadOut;
}

export function createGuestThread(
  title?: string,
  storage?: Storage,
): { readonly threadId: string } {
  const now = new Date().toISOString();
  const id = `local-thr-${typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : String(Date.now())}`;
  const records = readRecords(storage);
  const next: GuestChatThreadRecord = {
    id,
    title: title?.trim() || "本地离线对话",
    pinned: false,
    createdAt: now,
    updatedAt: now,
    messages: [],
  };
  writeRecords([next, ...records], storage);
  return { threadId: id };
}

export function renameGuestThread(
  threadId: string,
  title: string,
  storage?: Storage,
): void {
  const nextTitle = title.trim();
  if (!nextTitle) return;
  const now = new Date().toISOString();
  const records = readRecords(storage).map((r) =>
    r.id === threadId ? { ...r, title: nextTitle, updatedAt: now } : r,
  );
  writeRecords(records, storage);
}

export function deleteGuestThread(threadId: string, storage?: Storage): void {
  const records = readRecords(storage).filter((r) => r.id !== threadId);
  writeRecords(records, storage);
}

export function setGuestThreadPinned(
  threadId: string,
  pinned: boolean,
  storage?: Storage,
): void {
  const records = readRecords(storage).map((r) =>
    r.id === threadId ? { ...r, pinned } : r,
  );
  writeRecords(records, storage);
}

function extractMessageContentText(raw: unknown): string | null {
  if (typeof raw === "string") return raw;
  if (Array.isArray(raw)) {
    const joined = raw
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && "text" in part && typeof (part as { text?: unknown }).text === "string") {
          return (part as { text: string }).text;
        }
        return "";
      })
      .filter(Boolean)
      .join("\n");
    return joined || null;
  }
  return null;
}

export function syncGuestThreadMessages(
  threadId: string,
  messages: ReadonlyArray<{ readonly id: string; readonly role: string; readonly content?: unknown }>,
  storage?: Storage,
): string {
  if (isWorkshopRequest(threadId)) return threadId;
  const records = readRecords(storage);
  const now = new Date().toISOString();
  const normalized: GuestChatMessage[] = messages
    .map((m) => {
      if (m.role !== "user" && m.role !== "assistant") return null;
      const text = extractMessageContentText(m.content);
      if (text === null) return null;
      return {
        id: m.id,
        role: m.role as "user" | "assistant",
        content: text,
        createdAt: now,
      };
    })
    .filter((m): m is GuestChatMessage => m !== null);

  const firstUser = normalized.find((m) => m.role === "user")?.content.trim() ?? "";
  const derivedTitle = firstUser ? firstUser.slice(0, 28) : "本地离线对话";
  const existingIdx = records.findIndex((r) => r.id === threadId);
  const nextStatus: "done" | "not-started" = normalized.length > 0 ? "done" : "not-started";

  if (existingIdx >= 0) {
    const existing = records[existingIdx]!;
    const title =
      existing.title === "本地离线对话" && firstUser
        ? derivedTitle
        : existing.title;
    const updated: GuestChatThreadRecord = {
      ...existing,
      title,
      updatedAt: now,
      messages: normalized.length > 0 ? normalized : existing.messages,
      status: normalized.length > 0 ? "done" : existing.status,
    };
    writeRecords(
      [updated, ...records.slice(0, existingIdx), ...records.slice(existingIdx + 1)],
      storage,
    );
    return threadId;
  }

  const created: GuestChatThreadRecord = {
    id: threadId,
    title: derivedTitle,
    pinned: false,
    createdAt: now,
    updatedAt: now,
    messages: normalized,
    status: nextStatus,
  };
  writeRecords([created, ...records], storage);
  return threadId;
}

const summarizedGuestThreadIds = new Set<string>();
const summarizingGuestThreadIds = new Set<string>();
let hydratedThreadsFromCore = false;
let hydratingThreadsPromise: Promise<boolean> | null = null;

/**
 * Hydrate local guest chat threads from workspacex-core SQLite (`GET /api/chat/threads`)
 * so historical desktop chats survive port changes, cache clears, and app updates (UB-17).
 */
export async function hydrateGuestThreadsFromCore(options?: {
  readonly baseUrl?: string;
  readonly fetchImpl?: typeof fetch;
  readonly storage?: Storage;
  readonly force?: boolean;
}): Promise<boolean> {
  if (hydratedThreadsFromCore && !options?.force) return false;
  if (hydratingThreadsPromise && !options?.force) return hydratingThreadsPromise;
  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== "function") return false;

  const task = (async () => {
    try {
      const base = (options?.baseUrl ?? "").replace(/\/+$/, "");
      const resp = await fetchFn(`${base}/api/chat/threads`, {
        method: "GET",
        headers: { Authorization: "Bearer guest-local-offline" },
      });
      if (!resp.ok) return false;
      const data = (await resp.json()) as {
        groups?: Array<{
          cards?: Array<{
            id?: string;
            title?: string;
            subtitle?: string;
            status?: string;
            pinned?: boolean;
            lastActivityAt?: string;
          }>;
        }>;
      };
      const cards = (data.groups ?? []).flatMap((g) => g.cards ?? []);
      hydratedThreadsFromCore = true;
      const coreIds = new Set(cards.map((c) => c.id).filter((id): id is string => Boolean(id)));

      const existing = readRecords(options?.storage);
      const byId = new Map(existing.map((r) => [r.id, r]));
      let changed = false;

      // Remove polluted non-guest / AIDT-internal / test threads that no longer belong to guest-local.
      for (const [id, rec] of Array.from(byId.entries())) {
        const isPolluted =
          id.startsWith("live-stream-proof-") ||
          isWorkshopRequest(id) ||
          (rec.messages.length === 0 && !coreIds.has(id));
        if (isPolluted) {
          byId.delete(id);
          changed = true;
        }
      }

      for (const card of cards) {
        if (!card.id || isWorkshopRequest(card.id)) continue;
        const cardStatus: "done" | "not-started" = card.status === "done" ? "done" : "not-started";
        const existingRec = byId.get(card.id);
        if (existingRec) {
          if (existingRec.status !== cardStatus && (cardStatus === "done" || existingRec.messages.length === 0)) {
            byId.set(card.id, {
              ...existingRec,
              status: cardStatus,
              subtitle: existingRec.subtitle || card.subtitle || "",
            });
            changed = true;
          }
          continue;
        }
        const ts = card.lastActivityAt || new Date().toISOString();
        byId.set(card.id, {
          id: card.id,
          title: card.title?.trim() || "本地离线对话",
          pinned: Boolean(card.pinned),
          createdAt: ts,
          updatedAt: ts,
          messages: [],
          status: cardStatus,
          subtitle: card.subtitle || "",
        });
        changed = true;
      }
      if (changed) {
        const merged = Array.from(byId.values()).sort((a, b) =>
          b.updatedAt.localeCompare(a.updatedAt),
        );
        writeRecords(merged, options?.storage);
      }
      return changed;
    } catch {
      return false;
    } finally {
      hydratingThreadsPromise = null;
    }
  })();

  hydratingThreadsPromise = task;
  return task;
}

/**
 * Hydrate messages for a single thread from workspacex-core SQLite (`GET /api/chat/threads/:id`)
 * when the thread was restored from SQLite and has no localStorage messages yet.
 */
export async function hydrateGuestThreadDetailFromCore(
  threadId: string,
  options?: {
    readonly baseUrl?: string;
    readonly fetchImpl?: typeof fetch;
    readonly storage?: Storage;
  },
): Promise<GetThreadOut | null> {
  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== "function" || !threadId || isWorkshopRequest(threadId)) return null;
  try {
    const base = (options?.baseUrl ?? "").replace(/\/+$/, "");
    const resp = await fetchFn(`${base}/api/chat/threads/${encodeURIComponent(threadId)}`, {
      method: "GET",
      headers: { Authorization: "Bearer guest-local-offline" },
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      thread?: { id?: string; title?: string; createdAt?: string; updatedAt?: string };
      messages?: Array<{
        id?: string;
        authorKind?: string;
        text?: string;
        createdAt?: string;
      }>;
    };
    const rawMsgs = Array.isArray(data.messages) ? data.messages : [];
    const normalized: GuestChatMessage[] = rawMsgs
      .filter((m) => typeof m.text === "string" && m.text.trim().length > 0)
      .map((m, idx) => ({
        id: m.id || `sqlite-msg-${idx}`,
        role: m.authorKind === "human" ? "user" : "assistant",
        content: m.text!,
        createdAt: m.createdAt || new Date().toISOString(),
      }));
    const records = readRecords(options?.storage);
    const idx = records.findIndex((r) => r.id === threadId);
    const now = data.thread?.updatedAt || new Date().toISOString();
    const title = data.thread?.title?.trim() || records[idx]?.title || "本地离线对话";
    if (idx >= 0) {
      records[idx] = {
        ...records[idx]!,
        title,
        updatedAt: now,
        messages: normalized.length > 0 ? normalized : records[idx]!.messages,
      };
      writeRecords(records, options?.storage);
    } else {
      writeRecords(
        [
          {
            id: threadId,
            title,
            pinned: false,
            createdAt: data.thread?.createdAt || now,
            updatedAt: now,
            messages: normalized,
          },
          ...records,
        ],
        options?.storage,
      );
    }
    return getGuestThread(threadId, options?.storage);
  } catch {
    return null;
  }
}

/**
 * Asynchronously summarize a guest/local thread title via `POST /_core/models/title`
 * (local Ollama first, automatic cloud fallback in workspacex-core).
 * Never blocks message streaming and never overwrites a user-renamed title.
 */
export async function summarizeAndApplyGuestThreadTitle(
  threadId: string,
  messages: ReadonlyArray<{ readonly role: string; readonly content?: unknown }>,
  options?: {
    readonly baseUrl?: string;
    readonly fetchImpl?: typeof fetch;
    readonly storage?: Storage;
  },
): Promise<string | null> {
  if (!threadId || isWorkshopRequest(threadId) || summarizedGuestThreadIds.has(threadId) || summarizingGuestThreadIds.has(threadId)) {
    return null;
  }
  const userMsg = messages.find(
    (m) => m.role === "user" && typeof m.content === "string" && m.content.trim().length > 0,
  );
  if (!userMsg || typeof userMsg.content !== "string") {
    return null;
  }
  const firstUser = userMsg.content.trim();
  const assistantMsg = messages.find(
    (m) => m.role === "assistant" && typeof m.content === "string" && m.content.trim().length > 0,
  );
  const firstAssistant =
    assistantMsg && typeof assistantMsg.content === "string" ? assistantMsg.content.trim() : undefined;

  const existing = getGuestThreadRecord(threadId, options?.storage);
  const expectedRawPrefix = firstUser.slice(0, 28);
  if (
    existing &&
    existing.title !== "本地离线对话" &&
    existing.title !== "新对话" &&
    existing.title !== expectedRawPrefix
  ) {
    summarizedGuestThreadIds.add(threadId);
    return null;
  }

  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== "function") return null;

  summarizingGuestThreadIds.add(threadId);
  try {
    const base = (options?.baseUrl ?? "").replace(/\/+$/, "");
    const resp = await fetchFn(`${base}/_core/models/title`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        threadId,
        text: firstUser,
        ...(firstAssistant ? { assistantText: firstAssistant } : {}),
        messages: [
          { role: "user", content: firstUser },
          ...(firstAssistant ? [{ role: "assistant", content: firstAssistant }] : []),
        ],
      }),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      ok?: boolean;
      title?: string;
      summarized?: boolean;
    };
    const nextTitle = typeof data.title === "string" ? data.title.trim() : "";
    if (!data.ok || !nextTitle) return null;
    summarizedGuestThreadIds.add(threadId);
    if (existing && nextTitle !== existing.title) {
      renameGuestThread(threadId, nextTitle, options?.storage);
      return nextTitle;
    }
    return null;
  } catch {
    return null;
  } finally {
    summarizingGuestThreadIds.delete(threadId);
  }
}

export async function fetchLocalMcpTools(options?: {
  readonly baseUrl?: string;
  readonly fetchImpl?: typeof fetch;
}): Promise<GuestMcpTool[]> {
  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== "function") return [];
  const base = (options?.baseUrl ?? "").replace(/\/+$/, "");
  try {
    const resp = await fetchFn(`${base}/v1/mcp/tools`, { method: "GET" });
    if (!resp.ok) return [];
    const data = (await resp.json()) as { tools?: GuestMcpTool[] };
    return Array.isArray(data.tools) ? data.tools : [];
  } catch {
    return [];
  }
}

export async function invokeLocalMcpTool(
  name: string,
  args: Record<string, unknown>,
  options?: {
    readonly baseUrl?: string;
    readonly fetchImpl?: typeof fetch;
  },
): Promise<{ readonly ok: boolean; readonly output?: unknown; readonly error?: string }> {
  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== "function") return { ok: false, error: "FETCH_UNAVAILABLE" };
  const base = (options?.baseUrl ?? "").replace(/\/+$/, "");
  try {
    const resp = await fetchFn(`${base}/v1/mcp/invoke`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ toolName: name, arguments: args }),
    });
    const data = (await resp.json()) as {
      ok?: boolean;
      result?: unknown;
      output?: unknown;
      error?: string;
    };
    if (!resp.ok || data.ok === false) {
      return { ok: false, error: data.error ?? `HTTP_${resp.status}` };
    }
    return { ok: true, output: data.result ?? data.output ?? data };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "MCP_INVOKE_FAILED" };
  }
}

/**
 * Downsample Float32 PCM samples to 16kHz mono PCM16 WAV (AIDT `encodeWav16k` parity).
 * Ensures macOS WKWebView & Windows WebView2 never depend on external ffmpeg.
 */
export function encodePcm16Wav16k(
  inputSamples: Float32Array,
  inputSampleRate: number,
): Blob {
  const targetRate = 16_000;
  let samples: Float32Array;
  if (inputSampleRate === targetRate || inputSampleRate <= 0) {
    samples = inputSamples;
  } else {
    const ratio = inputSampleRate / targetRate;
    const outLen = Math.max(1, Math.round(inputSamples.length / ratio));
    samples = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const start = Math.floor(i * ratio);
      const end = Math.min(inputSamples.length, Math.floor((i + 1) * ratio));
      let sum = 0;
      let count = 0;
      for (let j = start; j < end; j++) {
        sum += inputSamples[j] ?? 0;
        count++;
      }
      samples[i] = count > 0 ? sum / count : (inputSamples[start] ?? 0);
    }
  }

  const dataByteLength = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);
  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, "RIFF");
  view.setUint32(4, 36 + dataByteLength, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeString(36, "data");
  view.setUint32(40, dataByteLength, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i] ?? 0));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: "audio/wav" });
}

export async function transcribeLocalAudioWav(
  wavBlob: Blob,
  options?: {
    readonly baseUrl?: string;
    readonly fetchImpl?: typeof fetch;
    readonly dictationLanguage?: "zh" | "en" | "auto";
    readonly signal?: AbortSignal;
  },
): Promise<{ readonly ok: boolean; readonly text: string; readonly engine?: string; readonly code?: string; readonly error?: string }> {
  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== "function") {
    return { ok: false, text: "", error: "FETCH_UNAVAILABLE" };
  }
  const base = (options?.baseUrl ?? "").replace(/\/+$/, "");
  const form = new FormData();
  if (options?.dictationLanguage) {
    form.append("local_dictation", "1");
    form.append("language", options.dictationLanguage);
  }
  form.append("file", wavBlob, "recording.wav");
  try {
    const resp = await fetchFn(`${base}/_core/audio/transcribe`, {
      method: "POST",
      body: form,
      signal: options?.signal,
    });
    const data = (await resp.json()) as {
      ok?: boolean;
      text?: string;
      transcript?: string;
      engine?: string;
      code?: string;
      error?: string;
    };
    const text = (data.text ?? data.transcript ?? "").trim();
    if (!resp.ok || data.ok === false) {
      return { ok: false, text, engine: data.engine, code: data.code, error: data.error ?? `HTTP_${resp.status}` };
    }
    return { ok: true, text, engine: data.engine ?? "sensevoice-small-int8" };
  } catch (err) {
    return {
      ok: false,
      text: "",
      error: err instanceof Error ? err.message : "TRANSCRIBE_FAILED",
    };
  }
}

export async function speakWithDigitalHuman(
  text: string,
  options?: {
    readonly baseUrl?: string;
    readonly voice?: string;
    readonly fetchImpl?: typeof fetch;
  },
): Promise<{ readonly ok: boolean; readonly engine: "qwen3-tts" | "browser-tts"; readonly audioDataUrl?: string }> {
  const cleaned = stripThinkTags(text);
  if (!cleaned) return { ok: false, engine: "browser-tts" };

  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  const base = (options?.baseUrl ?? "").replace(/\/+$/, "");

  if (typeof fetchFn === "function") {
    try {
      const resp = await fetchFn(`${base}/_core/audio/tts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: cleaned,
          speaker: options?.voice ?? "vivian",
        }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as {
          ok?: boolean;
          audioBase64?: string;
          mimeType?: string;
        };
        if (data.ok !== false && typeof data.audioBase64 === "string" && data.audioBase64.length > 0) {
          const mime = data.mimeType ?? "audio/wav";
          const audioDataUrl = data.audioBase64.startsWith("data:")
            ? data.audioBase64
            : `data:${mime};base64,${data.audioBase64}`;
          return { ok: true, engine: "qwen3-tts", audioDataUrl };
        }
      }
    } catch {
      /* fallback to browser speechSynthesis */
    }
  }

  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(cleaned);
      utterance.lang = /[\u4e00-\u9fa5]/.test(cleaned) ? "zh-CN" : "en-US";
      window.speechSynthesis.speak(utterance);
      return { ok: true, engine: "browser-tts" };
    } catch {
      return { ok: false, engine: "browser-tts" };
    }
  }

  return { ok: false, engine: "browser-tts" };
}
